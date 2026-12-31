<?php

namespace App\Domains\CAL\Controllers;

use App\Domains\CAL\Services\InpatientBillingService;
use App\Domains\CAL\Services\OutboundMessagingService;
use App\Domains\CRM\Services\CustomerLookupService;
use App\Domains\IAM\Services\AuditLogger;
use App\Domains\INV\Services\StockGuardService;
use App\Http\Controllers\Controller;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class CalendarController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $locationId = $request->query('locationId');

        $query = DB::table('appointments as a')
            ->join('customers as c', 'c.id', '=', 'a.customer_id')
            ->join('services as s', 's.id', '=', 'a.service_id')
            ->leftJoin('customer_sub_accounts as sa', 'sa.id', '=', 'a.sub_account_id')
            ->leftJoin('staff_profiles as st', 'st.id', '=', 'a.staff_id')
            ->leftJoin('facilities as f', 'f.id', '=', 'a.facility_id')
            ->where('a.tenant_id', $ctx['tenantId'])
            ->whereNull('a.deleted_at');

        if ($locationId) {
            $query->where('a.location_id', $locationId);
        }
        if ($ctx['restrictToOwnBookings'] && $ctx['staffId']) {
            $query->where('a.staff_id', $ctx['staffId']);
        }

        $rows = $query
            ->select(
                'a.*',
                'c.first_name as cust_first',
                'c.last_name as cust_last',
                'sa.name as patient_name',
                'sa.species',
                's.name as service_name',
                's.color_hex as service_color',
                'st.first_name as staff_first',
                'st.last_name as staff_last',
                'f.name as facility_name'
            )
            ->orderBy('a.start_at')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'locationId' => $r->location_id,
                'facilityId' => $r->facility_id,
                'facilityName' => $r->facility_name,
                'customerId' => $r->customer_id,
                'customerName' => trim("{$r->cust_first} {$r->cust_last}"),
                'subAccountId' => $r->sub_account_id,
                'patientName' => $r->patient_name,
                'species' => $r->species,
                'serviceId' => $r->service_id,
                'serviceName' => $r->service_name,
                'serviceColor' => $r->service_color,
                'staffId' => $r->staff_id,
                'staffName' => $r->staff_first ? trim("{$r->staff_first} {$r->staff_last}") : null,
                'status' => $r->status,
                'queueStage' => $r->queue_stage ?? 'SCHEDULED',
                'isConfirmed' => (bool) ($r->is_confirmed ?? false),
                'isWalkIn' => (bool) ($r->is_walk_in ?? false),
                'isEmergency' => (bool) ($r->is_emergency ?? false),
                'isOffsite' => (bool) ($r->is_offsite ?? false),
                'isNoSaleRequired' => (bool) ($r->is_no_sale_required ?? false),
                'visitReason' => $r->visit_reason ?? null,
                'startAt' => Carbon::parse($r->start_at)->toIso8601String(),
                'endAt' => Carbon::parse($r->end_at)->toIso8601String(),
                'bufferBeforeMin' => (int) $r->buffer_before_min,
                'bufferAfterMin' => (int) $r->buffer_after_min,
                'externalSource' => $r->external_source,
                'repeatGroupId' => $r->repeat_group_id ?? null,
                'repeatRule' => $r->repeat_rule_json ? json_decode($r->repeat_rule_json, true) : null,
                'notes' => $r->notes,
            ]);

        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function store(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'locationId' => ['required', 'uuid'],
            'facilityId' => ['nullable', 'uuid'],
            'customerId' => ['required', 'uuid'],
            'subAccountId' => ['nullable', 'uuid'],
            'subAccountIds' => ['nullable', 'array', 'min:1', 'max:20'],
            'subAccountIds.*' => ['uuid'],
            'serviceId' => ['required', 'uuid'],
            'staffId' => ['nullable', 'uuid'],
            'startAt' => ['required', 'date'],
            'endAt' => ['required', 'date', 'after:startAt'],
            'notes' => ['nullable', 'string'],
            'isOffsite' => ['nullable', 'boolean'],
            'isConfirmed' => ['nullable', 'boolean'],
            'isWalkIn' => ['nullable', 'boolean'],
            'isNoSaleRequired' => ['nullable', 'boolean'],
            'isEmergency' => ['nullable', 'boolean'],
            'queueStage' => ['nullable', 'in:ONLINE,SCHEDULED,ARRIVED'],
            'visitReason' => ['nullable', 'string', 'max:180'],
            'repeatConfig' => ['nullable', 'array'],
            'repeatConfig.period' => ['nullable', 'in:NONE,DAILY,WEEKLY,MONTHLY'],
            'repeatConfig.occurrences' => ['nullable', 'integer', 'min:1', 'max:12'],
        ]);

        $service = DB::table('services')->where('id', $validated['serviceId'])->where('tenant_id', $ctx['tenantId'])->firstOrFail();
        $baseStartAt = Carbon::parse($validated['startAt']);
        $baseEndAt = Carbon::parse($validated['endAt']);
        $repeatPeriod = $validated['repeatConfig']['period'] ?? 'NONE';
        $occurrences = ($repeatPeriod !== 'NONE') ? (int) ($validated['repeatConfig']['occurrences'] ?? 2) : 1;
        $repeatGroupId = $occurrences > 1 ? (string) Str::uuid() : null;

        for ($occ = 0; $occ < $occurrences; $occ++) {
            $startAt = match ($repeatPeriod) {
                'DAILY' => $baseStartAt->copy()->addDays($occ),
                'WEEKLY' => $baseStartAt->copy()->addWeeks($occ),
                'MONTHLY' => $baseStartAt->copy()->addMonths($occ),
                default => $baseStartAt->copy(),
            };
            $endAt = match ($repeatPeriod) {
                'DAILY' => $baseEndAt->copy()->addDays($occ),
                'WEEKLY' => $baseEndAt->copy()->addWeeks($occ),
                'MONTHLY' => $baseEndAt->copy()->addMonths($occ),
                default => $baseEndAt->copy(),
            };
            $effectiveStart = $startAt->copy()->subMinutes($service->buffer_before_minutes);
            $effectiveEnd = $endAt->copy()->addMinutes($service->buffer_after_minutes);

            $closed = DB::table('closed_dates')
                ->where('tenant_id', $ctx['tenantId'])
                ->whereNull('deleted_at')
                ->where(function ($q) use ($validated) {
                    $q->where('location_id', $validated['locationId']);
                    if (! empty($validated['facilityId'])) {
                        $q->orWhere('facility_id', $validated['facilityId']);
                    }
                })
                ->where('start_at', '<', $effectiveEnd)
                ->where('end_at', '>', $effectiveStart)
                ->exists();

            if ($closed) {
                return response()->json(['success' => false, 'error' => ['code' => 'CLOSED_DATE_CONFLICT', 'message' => 'Lokasi atau fasilitas tutup pada rentang waktu tersebut']], 409);
            }

            if (! empty($validated['staffId']) && $service->service_type === 'SERVICE') {
                $staffConflict = DB::table('appointments')
                    ->where('tenant_id', $ctx['tenantId'])
                    ->where('staff_id', $validated['staffId'])
                    ->whereNull('deleted_at')
                    ->whereIn('status', ['CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS'])
                    ->where('start_at', '<', $effectiveEnd)
                    ->where('end_at', '>', $effectiveStart)
                    ->exists();

                if ($staffConflict) {
                    return response()->json(['success' => false, 'error' => ['code' => 'SCHEDULING_CONFLICT', 'message' => 'Staf sudah memiliki booking aktif pada slot tersebut']], 409);
                }

                $staffProfile = DB::table('staff_profiles')->where('id', $validated['staffId'])->first();
                if ($staffProfile && $staffProfile->daily_booking_limit > 0) {
                    $dailyCount = DB::table('appointments')
                        ->where('tenant_id', $ctx['tenantId'])
                        ->where('staff_id', $validated['staffId'])
                        ->whereDate('start_at', $startAt->toDateString())
                        ->whereIn('status', ['CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS', 'COMPLETED'])
                        ->count();
                    if ($dailyCount >= $staffProfile->daily_booking_limit) {
                        return response()->json(['success' => false, 'error' => ['code' => 'DAILY_LIMIT_REACHED', 'message' => 'Batas booking harian staf telah tercapai']], 409);
                    }
                }
            }

            if (! empty($validated['facilityId'])) {
                $facility = DB::table('facilities')->where('id', $validated['facilityId'])->firstOrFail();
                $overlapping = DB::table('appointments')
                    ->where('tenant_id', $ctx['tenantId'])
                    ->where('facility_id', $validated['facilityId'])
                    ->whereNull('deleted_at')
                    ->whereIn('status', ['CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS'])
                    ->where('start_at', '<', $endAt)
                    ->where('end_at', '>', $startAt)
                    ->count();

                if ($overlapping >= $facility->capacity) {
                    return response()->json(['success' => false, 'error' => ['code' => 'FACILITY_AT_CAPACITY', 'message' => 'Kapasitas fasilitas penuh pada jam tersebut']], 409);
                }
            }
        }

        $stage = $validated['queueStage'] ?? 'SCHEDULED';
        $isConfirmed = $validated['isConfirmed'] ?? ($stage !== 'ONLINE');
        $targetSubIds = ! empty($validated['subAccountIds'])
            ? array_values(array_unique($validated['subAccountIds']))
            : [$validated['subAccountId'] ?? null];

        if (! empty($validated['subAccountIds'])) {
            $ownedCount = DB::table('customer_sub_accounts')
                ->where('customer_id', $validated['customerId'])
                ->where('tenant_id', $ctx['tenantId'])
                ->whereIn('id', $targetSubIds)
                ->count();
            if ($ownedCount !== count($targetSubIds)) {
                return response()->json(['success' => false, 'error' => ['code' => 'INVALID_SUB_ACCOUNT', 'message' => 'Sebagian sub-akun pasien tidak dimiliki oleh klien terpilih.']], 422);
            }
        }

        $createdIds = [];

        DB::transaction(function () use ($ctx, $validated, $service, $baseStartAt, $baseEndAt, $repeatPeriod, $occurrences, $repeatGroupId, $stage, $isConfirmed, $targetSubIds, &$createdIds) {
            for ($occ = 0; $occ < $occurrences; $occ++) {
                $startAt = match ($repeatPeriod) {
                    'DAILY' => $baseStartAt->copy()->addDays($occ),
                    'WEEKLY' => $baseStartAt->copy()->addWeeks($occ),
                    'MONTHLY' => $baseStartAt->copy()->addMonths($occ),
                    default => $baseStartAt->copy(),
                };
                $endAt = match ($repeatPeriod) {
                    'DAILY' => $baseEndAt->copy()->addDays($occ),
                    'WEEKLY' => $baseEndAt->copy()->addWeeks($occ),
                    'MONTHLY' => $baseEndAt->copy()->addMonths($occ),
                    default => $baseEndAt->copy(),
                };

                $occStage = $occ === 0 ? $stage : 'SCHEDULED';
                $occConfirmed = $occ === 0 ? $isConfirmed : true;

                foreach ($targetSubIds as $subAccId) {
                    $id = (string) Str::uuid();
                    $createdIds[] = $id;

                    DB::table('appointments')->insert([
                        'id' => $id,
                        'tenant_id' => $ctx['tenantId'],
                        'location_id' => $validated['locationId'],
                        'facility_id' => $validated['facilityId'] ?? null,
                        'customer_id' => $validated['customerId'],
                        'sub_account_id' => $subAccId,
                        'service_id' => $validated['serviceId'],
                        'staff_id' => $validated['staffId'] ?? null,
                        'event_type' => 'APPOINTMENT',
                        'status' => 'CONFIRMED',
                        'queue_stage' => $occStage,
                        'is_confirmed' => $occConfirmed,
                        'is_walk_in' => $validated['isWalkIn'] ?? false,
                        'is_no_sale_required' => $validated['isNoSaleRequired'] ?? false,
                        'is_emergency' => $validated['isEmergency'] ?? false,
                        'arrived_at' => $occStage === 'ARRIVED' ? now() : null,
                        'start_at' => $startAt,
                        'end_at' => $endAt,
                        'buffer_before_min' => $service->buffer_before_minutes,
                        'buffer_after_min' => $service->buffer_after_minutes,
                        'visit_reason' => $validated['visitReason'] ?? null,
                        'repeat_rule_json' => ($occurrences > 1) ? json_encode(['period' => $repeatPeriod, 'occurrences' => $occurrences, 'index' => $occ + 1]) : null,
                        'repeat_group_id' => $repeatGroupId,
                        'external_source' => $occStage === 'ONLINE' ? 'SWEETPEW' : 'INTERNAL',
                        'is_offsite' => $validated['isOffsite'] ?? false,
                        'notes' => $validated['notes'] ?? null,
                        'created_by' => $ctx['userId'],
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);

                    DB::table('appointment_services')->insert([
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $ctx['tenantId'],
                        'appointment_id' => $id,
                        'service_id' => $validated['serviceId'],
                        'staff_id' => $validated['staffId'] ?? null,
                        'duration_minutes' => $service->duration_minutes ?? 30,
                        'unit_price' => $service->base_price ?? 0,
                        'created_at' => now(),
                    ]);
                }
            }
        });

        return response()->json(['success' => true, 'data' => ['id' => $createdIds[0], 'createdIds' => $createdIds, 'createdCount' => count($createdIds), 'status' => 'CONFIRMED']], 201);
    }

    public function update(Request $request, string $appointmentId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $appt = DB::table('appointments')
            ->where('id', $appointmentId)
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->first();

        if (! $appt) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Appointment tidak ditemukan']], 404);
        }

        $validated = $request->validate([
            'locationId' => ['nullable', 'uuid'],
            'facilityId' => ['nullable', 'uuid'],
            'subAccountId' => ['nullable', 'uuid'],
            'serviceId' => ['nullable', 'uuid'],
            'staffId' => ['nullable', 'uuid'],
            'leadDoctorId' => ['nullable', 'uuid'],
            'startAt' => ['required', 'date'],
            'endAt' => ['required', 'date', 'after:startAt'],
            'notes' => ['nullable', 'string'],
            'visitReason' => ['nullable', 'string', 'max:180'],
            'queueStage' => ['nullable', 'in:ONLINE,SCHEDULED,ARRIVED,STARTED,DISPENSE,PAYMENT,DONE,INPATIENT'],
            'isConfirmed' => ['nullable', 'boolean'],
            'isWalkIn' => ['nullable', 'boolean'],
            'isEmergency' => ['nullable', 'boolean'],
            'isOffsite' => ['nullable', 'boolean'],
            'isNoSaleRequired' => ['nullable', 'boolean'],
            'repeatScope' => ['nullable', 'in:THIS_ONLY,THIS_AND_FOLLOWING,ALL'],
            'services' => ['nullable', 'array', 'min:1'],
            'services.*.serviceId' => ['required_with:services', 'uuid'],
            'services.*.staffId' => ['nullable', 'uuid'],
            'services.*.durationMinutes' => ['nullable', 'integer', 'min:1', 'max:1440'],
            'services.*.unitPrice' => ['nullable', 'numeric', 'min:0'],
        ]);

        if (! empty($validated['subAccountId'])) {
            DB::table('customer_sub_accounts')
                ->where('id', $validated['subAccountId'])
                ->where('customer_id', $appt->customer_id)
                ->firstOrFail();
        }

        $updatedCount = 1;
        DB::transaction(function () use ($ctx, $appt, $validated, $request, &$updatedCount) {
            $update = [
                'facility_id' => array_key_exists('facilityId', $validated) ? $validated['facilityId'] : $appt->facility_id,
                'staff_id' => array_key_exists('staffId', $validated) ? $validated['staffId'] : $appt->staff_id,
                'start_at' => Carbon::parse($validated['startAt']),
                'end_at' => Carbon::parse($validated['endAt']),
                'notes' => array_key_exists('notes', $validated) ? $validated['notes'] : $appt->notes,
                'updated_at' => now(),
            ];

            if (array_key_exists('locationId', $validated) && ! empty($validated['locationId'])) {
                $update['location_id'] = $validated['locationId'];
            }
            if (array_key_exists('subAccountId', $validated)) {
                $update['sub_account_id'] = $validated['subAccountId'];
            }
            if (array_key_exists('leadDoctorId', $validated)) {
                $update['lead_doctor_id'] = $validated['leadDoctorId'];
            }
            if (array_key_exists('visitReason', $validated)) {
                $update['visit_reason'] = $validated['visitReason'];
            }
            if (array_key_exists('isWalkIn', $validated)) {
                $update['is_walk_in'] = (bool) $validated['isWalkIn'];
            }
            if (array_key_exists('isEmergency', $validated)) {
                $update['is_emergency'] = (bool) $validated['isEmergency'];
            }
            if (array_key_exists('isOffsite', $validated)) {
                $update['is_offsite'] = (bool) $validated['isOffsite'];
            }
            if (array_key_exists('isNoSaleRequired', $validated)) {
                $update['is_no_sale_required'] = (bool) $validated['isNoSaleRequired'];
            }
            if (array_key_exists('isConfirmed', $validated)) {
                $update['is_confirmed'] = (bool) $validated['isConfirmed'];
            }
            if (! empty($validated['queueStage'])) {
                $stage = $validated['queueStage'];
                $update['queue_stage'] = $stage;
                $update['status'] = match ($stage) {
                    'ONLINE' => 'PENDING',
                    'SCHEDULED' => ($update['is_confirmed'] ?? $appt->is_confirmed) ? 'CONFIRMED' : 'PENDING',
                    'ARRIVED' => 'CHECKED_IN',
                    'STARTED', 'DISPENSE', 'PAYMENT', 'INPATIENT' => 'IN_PROGRESS',
                    'DONE' => 'COMPLETED',
                    default => $appt->status,
                };
            } elseif (array_key_exists('isConfirmed', $validated) && ($appt->queue_stage === 'SCHEDULED' || $appt->queue_stage === 'ONLINE')) {
                $update['status'] = $validated['isConfirmed'] ? 'CONFIRMED' : 'PENDING';
            }

            if (! empty($validated['services'])) {
                $svcRows = $validated['services'];
                $update['service_id'] = $svcRows[0]['serviceId'];
                if (! empty($svcRows[0]['staffId'])) {
                    $update['staff_id'] = $svcRows[0]['staffId'];
                }

                DB::table('appointment_services')->where('appointment_id', $appt->id)->delete();
                foreach ($svcRows as $idx => $line) {
                    $svc = DB::table('services')->where('id', $line['serviceId'])->where('tenant_id', $ctx['tenantId'])->firstOrFail();
                    DB::table('appointment_services')->insert([
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $ctx['tenantId'],
                        'appointment_id' => $appt->id,
                        'service_id' => $svc->id,
                        'staff_id' => $line['staffId'] ?? $update['staff_id'] ?? null,
                        'duration_minutes' => (int) ($line['durationMinutes'] ?? $svc->duration_minutes ?? 30),
                        'unit_price' => isset($line['unitPrice']) ? (float) $line['unitPrice'] : (float) $svc->base_price,
                        'created_at' => now()->addSeconds($idx),
                    ]);
                }
            } elseif (! empty($validated['serviceId'])) {
                $svc = DB::table('services')->where('id', $validated['serviceId'])->where('tenant_id', $ctx['tenantId'])->firstOrFail();
                $update['service_id'] = $svc->id;

                $firstSvcRow = DB::table('appointment_services')
                    ->where('appointment_id', $appt->id)
                    ->orderBy('created_at')
                    ->first();

                if ($firstSvcRow && $firstSvcRow->service_id !== $svc->id) {
                    DB::table('appointment_services')->where('id', $firstSvcRow->id)->update([
                        'service_id' => $svc->id,
                        'staff_id' => $update['staff_id'] ?? $firstSvcRow->staff_id,
                        'duration_minutes' => (int) ($svc->duration_minutes ?? 30),
                        'unit_price' => (float) $svc->base_price,
                    ]);
                } elseif (! $firstSvcRow) {
                    DB::table('appointment_services')->insert([
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $ctx['tenantId'],
                        'appointment_id' => $appt->id,
                        'service_id' => $svc->id,
                        'staff_id' => $update['staff_id'] ?? null,
                        'duration_minutes' => (int) ($svc->duration_minutes ?? 30),
                        'unit_price' => (float) $svc->base_price,
                        'created_at' => now(),
                    ]);
                }
            }

            DB::table('appointments')->where('id', $appt->id)->update($update);

            $repeatScope = $validated['repeatScope'] ?? 'THIS_ONLY';
            if (! empty($appt->repeat_group_id) && $repeatScope !== 'THIS_ONLY') {
                $newStart = Carbon::parse($validated['startAt']);
                $newEnd = Carbon::parse($validated['endAt']);
                $startDeltaSec = $newStart->getTimestamp() - Carbon::parse($appt->start_at)->getTimestamp();
                $durationSec = max(900, $newEnd->getTimestamp() - $newStart->getTimestamp());

                $siblings = DB::table('appointments')
                    ->where('tenant_id', $ctx['tenantId'])
                    ->where('repeat_group_id', $appt->repeat_group_id)
                    ->where('id', '!=', $appt->id)
                    ->whereNull('deleted_at')
                    ->whereNotIn('status', ['COMPLETED', 'CANCELLED'])
                    ->when($repeatScope === 'THIS_AND_FOLLOWING', fn ($q) => $q->where('start_at', '>=', $appt->start_at))
                    ->get();

                foreach ($siblings as $sib) {
                    $sibStart = Carbon::parse($sib->start_at)->addSeconds($startDeltaSec);
                    $sibEnd = $sibStart->copy()->addSeconds($durationSec);
                    $sibUpdate = [
                        'location_id' => $update['location_id'] ?? $sib->location_id,
                        'facility_id' => $update['facility_id'],
                        'staff_id' => $update['staff_id'],
                        'start_at' => $sibStart,
                        'end_at' => $sibEnd,
                        'notes' => $update['notes'],
                        'updated_at' => now(),
                    ];
                    foreach (['lead_doctor_id', 'visit_reason', 'is_walk_in', 'is_emergency', 'is_offsite', 'is_no_sale_required'] as $f) {
                        if (array_key_exists($f, $update)) {
                            $sibUpdate[$f] = $update[$f];
                        }
                    }
                    if (! empty($update['service_id'])) {
                        $sibUpdate['service_id'] = $update['service_id'];
                    }

                    DB::table('appointments')->where('id', $sib->id)->update($sibUpdate);

                    if (! empty($validated['services'])) {
                        DB::table('appointment_services')->where('appointment_id', $sib->id)->delete();
                        foreach ($validated['services'] as $idx => $line) {
                            $svc = DB::table('services')->where('id', $line['serviceId'])->where('tenant_id', $ctx['tenantId'])->firstOrFail();
                            DB::table('appointment_services')->insert([
                                'id' => (string) Str::uuid(),
                                'tenant_id' => $ctx['tenantId'],
                                'appointment_id' => $sib->id,
                                'service_id' => $svc->id,
                                'staff_id' => $line['staffId'] ?? $sibUpdate['staff_id'] ?? null,
                                'duration_minutes' => (int) ($line['durationMinutes'] ?? $svc->duration_minutes ?? 30),
                                'unit_price' => isset($line['unitPrice']) ? (float) $line['unitPrice'] : (float) $svc->base_price,
                                'created_at' => now()->addSeconds($idx),
                            ]);
                        }
                    }
                    $updatedCount++;
                }
            }

            AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'CAL', 'appointments', $appt->id, 'APPOINTMENT_UPDATED', [
                'serviceId' => $appt->service_id,
                'subAccountId' => $appt->sub_account_id,
                'startAt' => (string) $appt->start_at,
                'queueStage' => $appt->queue_stage,
                'repeatScope' => $repeatScope,
            ], $update, $request);
        });

        return response()->json(['success' => true, 'data' => ['id' => $appointmentId, 'updatedCount' => $updatedCount]]);
    }

    public function destroy(Request $request, string $appointmentId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $deleted = DB::table('appointments')->where('id', $appointmentId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->update(['deleted_at' => now(), 'status' => 'CANCELLED', 'updated_at' => now()]);
        if (! $deleted) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Appointment tidak ditemukan']], 404);
        }
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    public function updateStatus(Request $request, string $appointmentId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'status' => ['required', 'in:CONFIRMED,CHECKED_IN,IN_PROGRESS,COMPLETED,CANCELLED,NO_SHOW,REJECTED'],
        ]);

        $appt = DB::table('appointments')->where('id', $appointmentId)->where('tenant_id', $ctx['tenantId'])->first();
        if (! $appt) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Appointment tidak ditemukan']], 404);
        }

        DB::transaction(function () use ($ctx, $appt, $validated) {
            $stageUpdate = match ($validated['status']) {
                'CHECKED_IN' => ['queue_stage' => 'ARRIVED', 'is_confirmed' => true, 'arrived_at' => now()],
                'IN_PROGRESS' => ['queue_stage' => 'STARTED', 'is_confirmed' => true, 'started_at' => now()],
                'COMPLETED' => ['queue_stage' => 'DONE', 'completed_at' => now()],
                'CONFIRMED' => ['queue_stage' => 'SCHEDULED', 'is_confirmed' => true],
                default => [],
            };
            DB::table('appointments')->where('id', $appt->id)->update(array_merge([
                'status' => $validated['status'],
                'updated_at' => now(),
            ], $stageUpdate));

            if ($validated['status'] === 'CHECKED_IN') {
                $today = now()->toDateString();
                $existsToken = DB::table('queue_tokens')->where('appointment_id', $appt->id)->where('queue_date', $today)->exists();
                if (! $existsToken) {
                    $lastSeq = (int) DB::table('queue_tokens')->where('tenant_id', $ctx['tenantId'])->where('location_id', $appt->location_id)->where('queue_date', $today)->where('token_prefix', 'A')->max('sequence_no');
                    $nextSeq = $lastSeq + 1;
                    DB::table('queue_tokens')->insert([
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $ctx['tenantId'],
                        'location_id' => $appt->location_id,
                        'appointment_id' => $appt->id,
                        'customer_id' => $appt->customer_id,
                        'sub_account_id' => $appt->sub_account_id,
                        'queue_date' => $today,
                        'lane_name' => 'CONSULTATION',
                        'token_prefix' => 'A',
                        'sequence_no' => $nextSeq,
                        'display_code' => sprintf('A-%03d', $nextSeq),
                        'status' => 'WAITING',
                        'checked_in_at' => now(),
                    ]);
                }
            }
        });

        return response()->json(['success' => true, 'data' => ['id' => $appt->id, 'status' => $validated['status']]]);
    }

    // --- WAITLIST ---
    public function waitlist(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('appointment_waitlist as aw')
            ->join('customers as c', 'c.id', '=', 'aw.customer_id')
            ->join('services as s', 's.id', '=', 'aw.service_id')
            ->leftJoin('customer_sub_accounts as sa', 'sa.id', '=', 'aw.sub_account_id')
            ->where('aw.tenant_id', $ctx['tenantId'])
            ->select('aw.*', 'c.first_name', 'c.last_name', 'sa.name as patient_name', 's.name as service_name')
            ->orderBy('aw.preferred_date')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'locationId' => $r->location_id,
                'customerId' => $r->customer_id,
                'subAccountId' => $r->sub_account_id,
                'serviceId' => $r->service_id,
                'customerName' => trim("{$r->first_name} {$r->last_name}"),
                'patientName' => $r->patient_name,
                'serviceName' => $r->service_name,
                'preferredDate' => $r->preferred_date,
                'status' => $r->status,
                'notes' => $r->notes,
            ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeWaitlist(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'locationId' => ['required', 'uuid'],
            'customerId' => ['required', 'uuid'],
            'subAccountId' => ['nullable', 'uuid'],
            'subAccountIds' => ['nullable', 'array', 'min:1', 'max:20'],
            'subAccountIds.*' => ['uuid'],
            'serviceId' => ['required', 'uuid'],
            'preferredDate' => ['required', 'date'],
            'notes' => ['nullable', 'string'],
        ]);
        $id = (string) Str::uuid();
        DB::table('appointment_waitlist')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'location_id' => $validated['locationId'],
            'customer_id' => $validated['customerId'],
            'sub_account_id' => $validated['subAccountId'] ?? null,
            'service_id' => $validated['serviceId'],
            'preferred_date' => $validated['preferredDate'],
            'notes' => $validated['notes'] ?? null,
            'status' => 'WAITING',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroyWaitlist(Request $request, string $waitlistId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('appointment_waitlist')->where('id', $waitlistId)->where('tenant_id', $ctx['tenantId'])->update(['status' => 'CANCELLED', 'updated_at' => now()]);
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    public function convertWaitlist(Request $request, string $waitlistId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'staffId' => ['nullable', 'uuid'],
            'startAt' => ['nullable', 'date'],
        ]);

        $wl = DB::table('appointment_waitlist')->where('id', $waitlistId)->where('tenant_id', $ctx['tenantId'])->firstOrFail();
        $svc = DB::table('services')->where('id', $wl->service_id)->firstOrFail();
        $startAt = ! empty($validated['startAt']) ? Carbon::parse($validated['startAt']) : Carbon::parse("{$wl->preferred_date} 09:00:00");
        $endAt = $startAt->copy()->addMinutes((int) $svc->duration_minutes);
        $apptId = (string) Str::uuid();

        DB::transaction(function () use ($ctx, $wl, $svc, $validated, $startAt, $endAt, $apptId) {
            DB::table('appointments')->insert([
                'id' => $apptId,
                'tenant_id' => $ctx['tenantId'],
                'location_id' => $wl->location_id,
                'customer_id' => $wl->customer_id,
                'sub_account_id' => $wl->sub_account_id,
                'service_id' => $wl->service_id,
                'staff_id' => $validated['staffId'] ?? $wl->preferred_staff_id,
                'event_type' => 'APPOINTMENT',
                'status' => 'CONFIRMED',
                'start_at' => $startAt,
                'end_at' => $endAt,
                'buffer_before_min' => $svc->buffer_before_minutes,
                'buffer_after_min' => $svc->buffer_after_minutes,
                'external_source' => 'INTERNAL',
                'notes' => $wl->notes,
                'created_by' => $ctx['userId'],
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            DB::table('appointment_waitlist')->where('id', $wl->id)->update([
                'status' => 'CONVERTED',
                'converted_appointment_id' => $apptId,
                'updated_at' => now(),
            ]);
        });

        return response()->json(['success' => true, 'data' => ['appointmentId' => $apptId, 'status' => 'CONVERTED']], 201);
    }

    // --- CLINICAL NOTES (SOAP) ---
    public function clinicalNotes(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('patient_clinical_notes as pcn')
            ->join('customer_sub_accounts as sa', 'sa.id', '=', 'pcn.sub_account_id')
            ->join('customers as c', 'c.id', '=', 'pcn.customer_id')
            ->join('staff_profiles as sp', 'sp.id', '=', 'pcn.staff_id')
            ->where('pcn.tenant_id', $ctx['tenantId'])
            ->select('pcn.*', 'sa.name as patient_name', 'c.first_name', 'c.last_name', 'sp.first_name as doc_first')
            ->orderByDesc('pcn.created_at')
            ->get();
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeClinicalNote(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'customerId' => ['required', 'uuid'],
            'subAccountId' => ['required', 'uuid'],
            'appointmentId' => ['nullable', 'uuid'],
            'diagnosisCode' => ['nullable', 'string', 'max:40'],
            'diagnosisLabel' => ['required', 'string', 'max:255'],
            'noteCategory' => ['nullable', 'string', 'max:40'],
            'subjectiveText' => ['nullable', 'string'],
            'objectiveText' => ['nullable', 'string'],
            'assessmentText' => ['nullable', 'string'],
            'planText' => ['nullable', 'string'],
            'anatomicalAnnotations' => ['nullable', 'array'],
        ]);
        $staffId = $ctx['staffId'] ?? DB::table('staff_profiles')->where('tenant_id', $ctx['tenantId'])->value('id');
        $id = (string) Str::uuid();
        DB::table('patient_clinical_notes')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'customer_id' => $validated['customerId'],
            'sub_account_id' => $validated['subAccountId'],
            'appointment_id' => $validated['appointmentId'] ?? null,
            'staff_id' => $staffId,
            'diagnosis_code' => $validated['diagnosisCode'] ?? null,
            'diagnosis_label' => $validated['diagnosisLabel'],
            'note_category' => $validated['noteCategory'] ?? 'Umum',
            'subjective_text' => $validated['subjectiveText'] ?? null,
            'objective_text' => $validated['objectiveText'] ?? null,
            'assessment_text' => $validated['assessmentText'] ?? null,
            'plan_text' => $validated['planText'] ?? null,
            'anatomical_annotations_json' => isset($validated['anatomicalAnnotations']) ? json_encode($validated['anatomicalAnnotations']) : null,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        if (! empty($validated['appointmentId'])) {
            DB::table('appointments')->where('id', $validated['appointmentId'])->where('tenant_id', $ctx['tenantId'])->update([
                'diagnosis_text' => $validated['diagnosisLabel'],
                'updated_at' => now(),
            ]);
            AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'CAL', 'appointments', $validated['appointmentId'], 'CLINICAL_NOTE_ADDED', null, ['diagnosis' => $validated['diagnosisLabel'], 'category' => $validated['noteCategory'] ?? 'Umum'], $request);
        }
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    // --- MESSAGE HUB ---
    public function messageThreads(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $folder = $request->query('folder', 'ALL');

        $rows = DB::table('message_threads as mt')
            ->leftJoin('customers as c', 'c.id', '=', 'mt.customer_id')
            ->leftJoin('partners as p', 'p.id', '=', 'mt.partner_id')
            ->where('mt.tenant_id', $ctx['tenantId'])
            ->when($folder === 'STARRED', fn ($q) => $q->where('mt.is_starred', true))
            ->when($folder === 'IMPORTANT', fn ($q) => $q->where('mt.is_important', true))
            ->when($folder === 'CUSTOMER', fn ($q) => $q->where('mt.category', 'CUSTOMER'))
            ->when($folder === 'PARTNER', fn ($q) => $q->where('mt.category', 'PARTNER'))
            ->select('mt.*', 'c.first_name', 'c.last_name', 'p.name as partner_name')
            ->orderByDesc('mt.last_message_at')
            ->get()
            ->map(function ($t) {
                $messages = DB::table('messages')->where('thread_id', $t->id)->orderBy('created_at')->get();
                return [
                    'id' => $t->id,
                    'category' => $t->category,
                    'subject' => $t->subject ?? '(Tanpa Subjek)',
                    'participantName' => $t->partner_name ?: trim("{$t->first_name} {$t->last_name}") ?: 'System',
                    'isStarred' => (bool) $t->is_starred,
                    'isImportant' => (bool) $t->is_important,
                    'lastMessageAt' => $t->last_message_at,
                    'messages' => $messages,
                ];
            });

        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function sendMessage(Request $request, OutboundMessagingService $dispatcher): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'category' => ['required', 'in:CUSTOMER,PARTNER,SYSTEM'],
            'customerId' => ['nullable', 'uuid'],
            'partnerId' => ['nullable', 'uuid'],
            'channel' => ['required', 'in:IN_APP,EMAIL,SMS,WHATSAPP'],
            'subject' => ['nullable', 'string', 'max:255'],
            'bodyText' => ['required', 'string'],
            'isDraft' => ['nullable', 'boolean'],
            'recipientAddr' => ['nullable', 'string', 'max:255'],
        ]);

        $isDraft = (bool) ($validated['isDraft'] ?? false);
        $subject = $validated['subject'] ?? 'Pesan Baru';
        $dispatch = $isDraft
            ? ['status' => 'DRAFT', 'recipientAddr' => $validated['recipientAddr'] ?? null, 'externalId' => null, 'error' => null]
            : $dispatcher->dispatch(
                $ctx['tenantId'],
                $validated['channel'],
                $validated['customerId'] ?? null,
                $subject,
                $validated['bodyText'],
                $validated['recipientAddr'] ?? null,
            );

        $threadId = (string) Str::uuid();
        DB::transaction(function () use ($ctx, $validated, $threadId, $isDraft, $subject, $dispatch) {
            DB::table('message_threads')->insert([
                'id' => $threadId,
                'tenant_id' => $ctx['tenantId'],
                'category' => $validated['category'],
                'customer_id' => $validated['customerId'] ?? null,
                'partner_id' => $validated['partnerId'] ?? null,
                'subject' => $subject,
                'last_message_at' => now(),
                'created_at' => now(),
            ]);

            DB::table('messages')->insert([
                'id' => (string) Str::uuid(),
                'tenant_id' => $ctx['tenantId'],
                'thread_id' => $threadId,
                'folder' => $isDraft ? 'DRAFTS' : 'SENT',
                'direction' => 'OUTBOUND',
                'channel' => $validated['channel'],
                'sender_user_id' => $ctx['userId'],
                'recipient_addr' => $dispatch['recipientAddr'],
                'body_text' => $validated['bodyText'],
                'delivery_status' => $dispatch['status'],
                'external_message_id' => $dispatch['externalId'],
                'error_message' => $dispatch['error'],
                'is_read' => true,
                'sent_at' => ($isDraft || $dispatch['status'] !== 'SENT') ? null : now(),
                'created_at' => now(),
            ]);
        });

        return response()->json([
            'success' => true,
            'data' => [
                'threadId' => $threadId,
                'deliveryStatus' => $dispatch['status'],
                'externalMessageId' => $dispatch['externalId'],
                'errorMessage' => $dispatch['error'],
            ],
        ], 201);
    }

    public function toggleThreadFlags(Request $request, string $threadId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'isStarred' => ['sometimes', 'boolean'],
            'isImportant' => ['sometimes', 'boolean'],
        ]);
        $update = [];
        if (array_key_exists('isStarred', $validated)) $update['is_starred'] = $validated['isStarred'];
        if (array_key_exists('isImportant', $validated)) $update['is_important'] = $validated['isImportant'];
        DB::table('message_threads')->where('id', $threadId)->where('tenant_id', $ctx['tenantId'])->update($update);
        return response()->json(['success' => true, 'data' => $update]);
    }

    // --- MESSAGE TEMPLATES & CHANNELS ---
    public function messageTemplates(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('message_templates')->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->orderBy('name')->get();
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeMessageTemplate(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'triggerEvent' => ['required', 'string', 'max:50'],
            'channel' => ['required', 'in:IN_APP,EMAIL,SMS,WHATSAPP'],
            'subjectTpl' => ['nullable', 'string', 'max:255'],
            'bodyTpl' => ['required', 'string'],
        ]);
        $id = (string) Str::uuid();
        DB::table('message_templates')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'name' => $validated['name'],
            'trigger_event' => $validated['triggerEvent'],
            'channel' => $validated['channel'],
            'subject_tpl' => $validated['subjectTpl'] ?? null,
            'body_tpl' => $validated['bodyTpl'],
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroyMessageTemplate(Request $request, string $templateId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('message_templates')->where('id', $templateId)->where('tenant_id', $ctx['tenantId'])->update(['deleted_at' => now(), 'updated_at' => now()]);
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    public function messagingChannels(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $tenantCode = DB::table('tenants')->where('id', $ctx['tenantId'])->value('code') ?: 'assya-clinic';
        $rows = DB::table('messaging_channel_configs')->where('tenant_id', $ctx['tenantId'])->get()->map(fn ($r) => [
            'id' => $r->id,
            'channel' => $r->channel,
            'providerName' => $r->provider_name,
            'isActive' => (bool) $r->is_active,
            'hasWebhookSecret' => ! empty($r->webhook_secret ?? null),
            'webhookPath' => $r->channel === 'WHATSAPP' ? "/api/v1/public/webhooks/whatsapp/{$tenantCode}" : null,
            'updatedAt' => $r->updated_at,
        ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function updateMessagingChannel(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'channel' => ['required', 'in:EMAIL,SMS,WHATSAPP'],
            'providerName' => ['required', 'string', 'max:60'],
            'apiKeyOrConfig' => ['required', 'string'],
            'webhookSecret' => ['nullable', 'string', 'max:120'],
            'isActive' => ['required', 'boolean'],
        ]);

        $existing = DB::table('messaging_channel_configs')
            ->where('tenant_id', $ctx['tenantId'])
            ->where('channel', $validated['channel'])
            ->first();

        DB::table('messaging_channel_configs')->updateOrInsert(
            ['tenant_id' => $ctx['tenantId'], 'channel' => $validated['channel']],
            [
                'id' => $existing->id ?? (string) Str::uuid(),
                'provider_name' => $validated['providerName'],
                'config_encrypted' => encrypt($validated['apiKeyOrConfig']),
                'webhook_secret' => array_key_exists('webhookSecret', $validated) && $validated['webhookSecret'] !== null && $validated['webhookSecret'] !== ''
                    ? $validated['webhookSecret']
                    : ($existing?->webhook_secret ?? null),
                'is_active' => $validated['isActive'],
                'updated_at' => now(),
            ]
        );
        return response()->json(['success' => true, 'data' => ['channel' => $validated['channel'], 'isActive' => $validated['isActive']]]);
    }

    public function replyToThread(Request $request, string $threadId, OutboundMessagingService $dispatcher): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $thread = DB::table('message_threads')
            ->where('id', $threadId)
            ->where('tenant_id', $ctx['tenantId'])
            ->firstOrFail();

        $validated = $request->validate([
            'channel' => ['required', 'in:IN_APP,EMAIL,SMS,WHATSAPP'],
            'bodyText' => ['required', 'string'],
            'recipientAddr' => ['nullable', 'string', 'max:255'],
        ]);

        $fallbackRecipient = $validated['recipientAddr'] ?? DB::table('messages')
            ->where('thread_id', $thread->id)
            ->whereNotNull('recipient_addr')
            ->orderByDesc('created_at')
            ->value('recipient_addr');

        $dispatch = $dispatcher->dispatch(
            $ctx['tenantId'],
            $validated['channel'],
            $thread->customer_id,
            $thread->subject ?: 'Balasan Klinik',
            $validated['bodyText'],
            $fallbackRecipient,
        );

        $messageId = (string) Str::uuid();
        DB::transaction(function () use ($ctx, $thread, $validated, $dispatch, $messageId) {
            DB::table('messages')->insert([
                'id' => $messageId,
                'tenant_id' => $ctx['tenantId'],
                'thread_id' => $thread->id,
                'folder' => 'SENT',
                'direction' => 'OUTBOUND',
                'channel' => $validated['channel'],
                'sender_user_id' => $ctx['userId'],
                'recipient_addr' => $dispatch['recipientAddr'],
                'body_text' => $validated['bodyText'],
                'delivery_status' => $dispatch['status'],
                'external_message_id' => $dispatch['externalId'],
                'error_message' => $dispatch['error'],
                'is_read' => true,
                'sent_at' => $dispatch['status'] === 'SENT' ? now() : null,
                'created_at' => now(),
            ]);

            DB::table('messages')
                ->where('thread_id', $thread->id)
                ->where('direction', 'INBOUND')
                ->where('is_read', false)
                ->update(['is_read' => true]);

            DB::table('message_threads')
                ->where('id', $thread->id)
                ->update(['last_message_at' => now()]);
        });

        return response()->json([
            'success' => true,
            'data' => [
                'messageId' => $messageId,
                'threadId' => $thread->id,
                'deliveryStatus' => $dispatch['status'],
                'externalMessageId' => $dispatch['externalId'],
                'errorMessage' => $dispatch['error'],
            ],
        ], 201);
    }

    /**
     * Public 2-Way WhatsApp Inbound Webhook (Fonnte / Wablas / Meta / Generic JSON).
     * Automatically matches customer thread, logs INBOX message, and processes YA / BATAL booking confirmation keywords.
     */
    public function inboundWhatsAppWebhook(Request $request, string $tenantCode): JsonResponse
    {
        $tenant = DB::table('tenants')
            ->whereRaw('LOWER(code) = ?', [strtolower(trim($tenantCode))])
            ->where('status', 'ACTIVE')
            ->first();

        if (! $tenant) {
            return response()->json(['success' => false, 'error' => ['code' => 'TENANT_NOT_FOUND', 'message' => 'Tenant tidak ditemukan.']], 404);
        }

        $channelCfg = DB::table('messaging_channel_configs')
            ->where('tenant_id', $tenant->id)
            ->where('channel', 'WHATSAPP')
            ->first();

        if (empty($channelCfg?->webhook_secret)) {
            return response()->json(['success' => false, 'error' => ['code' => 'WEBHOOK_SECRET_NOT_CONFIGURED', 'message' => 'Webhook secret WhatsApp belum dikonfigurasi.']], 403);
        }

        $providedSecret = (string) ($request->header('X-Webhook-Secret') ?: $request->post('secret', ''));

        if ($providedSecret === '' || ! hash_equals((string) $channelCfg->webhook_secret, $providedSecret)) {
            return response()->json(['success' => false, 'error' => ['code' => 'INVALID_WEBHOOK_SECRET', 'message' => 'Webhook secret tidak valid.']], 401);
        }

        $rawSender = trim((string) (
            $request->input('sender')
            ?? $request->input('from')
            ?? $request->input('phone')
            ?? data_get($request->all(), 'data.from')
            ?? ''
        ));
        $messageText = trim((string) (
            $request->input('message')
            ?? $request->input('text')
            ?? $request->input('body')
            ?? data_get($request->all(), 'data.message')
            ?? ''
        ));
        $externalId = $request->input('id') ?? $request->input('message_id') ?? null;

        if ($rawSender === '' || $messageText === '') {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'INVALID_PAYLOAD', 'message' => 'Payload wajib memuat nomor pengirim (sender/from/phone) dan pesan (message/text/body).'],
            ], 422);
        }

        $digits = preg_replace('/\D+/', '', $rawSender);
        $phoneCandidates = array_values(array_filter(array_unique([
            $rawSender,
            $digits,
            str_starts_with($digits, '62') ? ('0' . substr($digits, 2)) : null,
            str_starts_with($digits, '0') ? ('62' . substr($digits, 1)) : null,
        ])));

        $matchedContact = DB::table('customer_contacts as cc')
            ->join('customers as c', 'c.id', '=', 'cc.customer_id')
            ->where('cc.tenant_id', $tenant->id)
            ->whereNull('c.deleted_at')
            ->where('cc.contact_type', 'PHONE')
            ->whereIn('cc.contact_value', $phoneCandidates)
            ->select('cc.customer_id', 'c.first_name', 'c.last_name')
            ->first();

        $customerId = $matchedContact?->customer_id;
        $customerLabel = $matchedContact
            ? trim("{$matchedContact->first_name} {$matchedContact->last_name}")
            : $rawSender;

        $threadId = null;
        $messageId = (string) Str::uuid();
        $autoAction = null;
        $affectedAppointmentId = null;

        DB::transaction(function () use (
            $tenant,
            $customerId,
            $customerLabel,
            $rawSender,
            $messageText,
            $externalId,
            $messageId,
            &$threadId,
            &$autoAction,
            &$affectedAppointmentId
        ) {
            if ($customerId) {
                $existingThread = DB::table('message_threads')
                    ->where('tenant_id', $tenant->id)
                    ->where('customer_id', $customerId)
                    ->orderByDesc('last_message_at')
                    ->first();
                $threadId = $existingThread?->id;
            }

            if (! $threadId) {
                $threadId = (string) Str::uuid();
                DB::table('message_threads')->insert([
                    'id' => $threadId,
                    'tenant_id' => $tenant->id,
                    'category' => 'CUSTOMER',
                    'customer_id' => $customerId,
                    'subject' => "WhatsApp Masuk • {$customerLabel}",
                    'last_message_at' => now(),
                    'created_at' => now(),
                ]);
            } else {
                DB::table('message_threads')->where('id', $threadId)->update(['last_message_at' => now()]);
            }

            DB::table('messages')->insert([
                'id' => $messageId,
                'tenant_id' => $tenant->id,
                'thread_id' => $threadId,
                'folder' => 'INBOX',
                'direction' => 'INBOUND',
                'channel' => 'WHATSAPP',
                'recipient_addr' => $rawSender,
                'body_text' => $messageText,
                'delivery_status' => 'DELIVERED',
                'external_message_id' => $externalId ? (string) $externalId : null,
                'is_read' => false,
                'sent_at' => now(),
                'created_at' => now(),
            ]);

            // Auto-Confirmation / Cancellation keyword processing
            if ($customerId) {
                $kw = strtoupper(preg_replace('/[^A-Z0-9]/i', '', $messageText));
                if (in_array($kw, ['YA', 'YES', 'OK', 'KONFIRMASI', 'HADIR'], true)) {
                    $pendingAppt = DB::table('appointments')
                        ->where('tenant_id', $tenant->id)
                        ->where('customer_id', $customerId)
                        ->whereNull('deleted_at')
                        ->whereNotIn('status', ['CANCELLED', 'REJECTED'])
                        ->where('is_confirmed', false)
                        ->where('start_at', '>=', now()->subHours(4))
                        ->orderBy('start_at')
                        ->first();

                    if ($pendingAppt) {
                        $nextStage = $pendingAppt->queue_stage === 'ONLINE' ? 'SCHEDULED' : $pendingAppt->queue_stage;
                        DB::table('appointments')->where('id', $pendingAppt->id)->update([
                            'is_confirmed' => true,
                            'queue_stage' => $nextStage,
                            'updated_at' => now(),
                        ]);
                        $autoAction = 'APPOINTMENT_CONFIRMED';
                        $affectedAppointmentId = $pendingAppt->id;
                    }
                } elseif (in_array($kw, ['BATAL', 'CANCEL'], true)) {
                    $upcomingAppt = DB::table('appointments')
                        ->where('tenant_id', $tenant->id)
                        ->where('customer_id', $customerId)
                        ->whereNull('deleted_at')
                        ->whereIn('queue_stage', ['ONLINE', 'SCHEDULED'])
                        ->whereNotIn('status', ['CANCELLED', 'REJECTED'])
                        ->where('start_at', '>=', now())
                        ->orderBy('start_at')
                        ->first();

                    if ($upcomingAppt) {
                        DB::table('appointments')->where('id', $upcomingAppt->id)->update([
                            'status' => 'CANCELLED',
                            'updated_at' => now(),
                        ]);
                        $autoAction = 'APPOINTMENT_CANCELLED';
                        $affectedAppointmentId = $upcomingAppt->id;
                    }
                }
            }

            $recipientUserIds = DB::table('users')
                ->where('tenant_id', $tenant->id)
                ->where('is_active', true)
                ->whereNull('deleted_at')
                ->limit(5)
                ->pluck('id');

            $notifSuffix = $autoAction === 'APPOINTMENT_CONFIRMED'
                ? ' [Booking Dikonfirmasi Otomatis]'
                : ($autoAction === 'APPOINTMENT_CANCELLED' ? ' [Booking Dibatalkan Klien]' : '');

            foreach ($recipientUserIds as $uid) {
                DB::table('notifications')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $tenant->id,
                    'recipient_user_id' => $uid,
                    'title' => "WhatsApp dari {$customerLabel}{$notifSuffix}",
                    'body' => mb_substr($messageText, 0, 180),
                    'link_path' => '#/MessageHub',
                    'is_read' => false,
                    'created_at' => now(),
                ]);
            }
        });

        return response()->json([
            'success' => true,
            'data' => [
                'threadId' => $threadId,
                'messageId' => $messageId,
                'matchedCustomerId' => $customerId,
                'autoAction' => $autoAction,
                'appointmentId' => $affectedAppointmentId,
            ],
        ], 201);
    }

    // --- KRELOSES-PARITY 8-STAGE PATIENT QUEUE + INPATIENT ---
    public function patientQueue(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $activeTab = strtoupper((string) $request->query('tab', 'SCHEDULED'));
        $locationId = $request->query('locationId');
        $dateFilter = strtoupper((string) $request->query('dateFilter', 'TODAY'));
        $offsiteFilter = strtoupper((string) $request->query('offsiteFilter', 'ALL'));
        $staffId = $request->query('staffId');
        $leadDoctorId = $request->query('leadDoctorId');
        $facilityId = $request->query('facilityId');
        $search = trim((string) $request->query('search', ''));

        $baseQuery = DB::table('appointments as a')
            ->join('customers as c', 'c.id', '=', 'a.customer_id')
            ->join('services as s', 's.id', '=', 'a.service_id')
            ->leftJoin('customer_sub_accounts as sa', 'sa.id', '=', 'a.sub_account_id')
            ->leftJoin('staff_profiles as st', 'st.id', '=', 'a.staff_id')
            ->leftJoin('staff_profiles as ld', 'ld.id', '=', 'a.lead_doctor_id')
            ->leftJoin('facilities as f', 'f.id', '=', 'a.facility_id')
            ->where('a.tenant_id', $ctx['tenantId'])
            ->whereNull('a.deleted_at')
            ->whereNotIn('a.status', ['CANCELLED', 'REJECTED'])
            ->when($locationId, fn ($q) => $q->where('a.location_id', $locationId))
            ->when($ctx['restrictToOwnBookings'] && $ctx['staffId'], fn ($q) => $q->where('a.staff_id', $ctx['staffId']))
            ->when($staffId, fn ($q) => $q->where('a.staff_id', $staffId))
            ->when($leadDoctorId, fn ($q) => $q->where('a.lead_doctor_id', $leadDoctorId))
            ->when($facilityId, fn ($q) => $q->where('a.facility_id', $facilityId))
            ->when($offsiteFilter === 'IN_CLINIC', fn ($q) => $q->where('a.is_offsite', false))
            ->when($offsiteFilter === 'OFFSITE', fn ($q) => $q->where('a.is_offsite', true));

        if ($search !== '') {
            $like = '%' . strtolower($search) . '%';
            $baseQuery->where(function ($q) use ($like) {
                $q->whereRaw('LOWER(c.first_name) LIKE ?', [$like])
                    ->orWhereRaw('LOWER(COALESCE(c.last_name, \'\')) LIKE ?', [$like])
                    ->orWhereRaw('LOWER(COALESCE(sa.name, \'\')) LIKE ?', [$like])
                    ->orWhereRaw('LOWER(s.name) LIKE ?', [$like]);
            });
        }

        // Date window applies to outpatient lanes except ONLINE & INPATIENT
        $applyDateWindow = static function ($q) use ($dateFilter) {
            $todayStart = now()->startOfDay();
            return match ($dateFilter) {
                'TODAY' => $q->where('a.start_at', '>=', $todayStart)->where('a.start_at', '<=', now()->endOfDay()),
                'YESTERDAY' => $q->where('a.start_at', '>=', now()->subDay()->startOfDay()),
                'LAST_7_DAYS' => $q->where('a.start_at', '>=', now()->subDays(7)->startOfDay()),
                'LAST_30_DAYS' => $q->where('a.start_at', '>=', now()->subDays(30)->startOfDay()),
                default => $q,
            };
        };

        $lanes = ['ONLINE', 'SCHEDULED', 'ARRIVED', 'STARTED', 'DISPENSE', 'PAYMENT', 'DONE', 'INPATIENT'];
        $totals = [];
        foreach ($lanes as $lane) {
            $tq = (clone $baseQuery)->where('a.queue_stage', $lane);
            if (! in_array($lane, ['ONLINE', 'INPATIENT'], true)) {
                $tq = $applyDateWindow($tq);
            }
            $totals[$lane] = $tq->count();
        }

        $itemsQuery = (clone $baseQuery)->where('a.queue_stage', $activeTab);
        if (! in_array($activeTab, ['ONLINE', 'INPATIENT'], true)) {
            $itemsQuery = $applyDateWindow($itemsQuery);
        }

        $rowsRaw = $itemsQuery
            ->select(
                'a.*',
                'c.first_name as cust_first',
                'c.last_name as cust_last',
                'sa.name as patient_name',
                'sa.species',
                'sa.breed',
                's.name as service_name',
                's.color_hex as service_color',
                'st.first_name as staff_first',
                'st.last_name as staff_last',
                'ld.first_name as ld_first',
                'ld.last_name as ld_last',
                'f.name as facility_name'
            )
            ->orderBy('a.start_at')
            ->get();

        $apptIds = $rowsRaw->pluck('id')->all();
        $custIds = $rowsRaw->pluck('customer_id')->unique()->values()->all();
        $custApptCounts = empty($custIds) ? collect() : DB::table('appointments')->whereIn('customer_id', $custIds)->whereNull('deleted_at')->select('customer_id', DB::raw('COUNT(*) as cnt'))->groupBy('customer_id')->pluck('cnt', 'customer_id');
        $svcCounts = empty($apptIds) ? collect() : DB::table('appointment_services')->whereIn('appointment_id', $apptIds)->select('appointment_id', DB::raw('COUNT(*) as cnt'))->groupBy('appointment_id')->pluck('cnt', 'appointment_id');
        $cartAgg = empty($apptIds) ? collect() : DB::table('appointment_cart_items')->whereIn('appointment_id', $apptIds)->get()->groupBy('appointment_id');
        $linkedInvs = empty($apptIds) ? collect() : DB::table('sales_invoices')->whereIn('appointment_id', $apptIds)->whereNull('deleted_at')->get()->keyBy('appointment_id');

        $rows = $rowsRaw->map(function ($r) use ($svcCounts, $cartAgg, $linkedInvs, $custApptCounts) {
                $admitAt = $r->inpatient_admitted_at ? Carbon::parse($r->inpatient_admitted_at) : Carbon::parse($r->start_at);
                $durationDays = max(1, (int) $admitAt->copy()->startOfDay()->diffInDays(now()->startOfDay()) + 1);
                $cartRows = $cartAgg->get($r->id, collect());
                $pendingRx = $cartRows->filter(fn ($ci) => (bool) $ci->is_prescribed && ! (bool) $ci->is_dispensed)->count();
                $hasRx = $cartRows->contains(fn ($ci) => (bool) $ci->is_prescribed);
                $inv = $linkedInvs->get($r->id);
                $visitReasonLower = strtolower((string) ($r->visit_reason ?? '') . ' ' . (string) ($r->notes ?? ''));
                $isNewCustomer = ((int) ($custApptCounts->get($r->customer_id) ?? 1)) <= 1;
                $isFollowUp = ! empty($r->follow_up_date) || str_contains($visitReasonLower, 'kontrol') || str_contains($visitReasonLower, 'follow');
                return [
                    'id' => $r->id,
                    'locationId' => $r->location_id,
                    'startAt' => Carbon::parse($r->start_at)->toIso8601String(),
                    'status' => $r->status,
                    'queueStage' => $r->queue_stage,
                    'isConfirmed' => (bool) $r->is_confirmed,
                    'isRunningLate' => (bool) $r->is_running_late,
                    'isWalkIn' => (bool) $r->is_walk_in,
                    'isNoSaleRequired' => (bool) ($r->is_no_sale_required ?? false),
                    'isNewCustomer' => $isNewCustomer,
                    'isFollowUp' => $isFollowUp,
                    'isEmergency' => (bool) ($r->is_emergency ?? false),
                    'isOffsite' => (bool) $r->is_offsite,
                    'arrivedAt' => $r->arrived_at,
                    'startedAt' => $r->started_at,
                    'customerId' => $r->customer_id,
                    'customerName' => trim("{$r->cust_first} {$r->cust_last}"),
                    'subAccountId' => $r->sub_account_id,
                    'patientName' => $r->patient_name,
                    'species' => $r->species,
                    'breed' => $r->breed,
                    'serviceId' => $r->service_id,
                    'serviceName' => $r->service_name,
                    'serviceColor' => $r->service_color,
                    'servicesCount' => max(1, (int) ($svcCounts->get($r->id) ?? 1)),
                    'hasPrescriptionItem' => $hasRx,
                    'pendingDispenseCount' => $pendingRx,
                    'cartTotal' => (float) $cartRows->sum(fn ($ci) => (float) $ci->unit_price * (float) $ci->quantity),
                    'linkedInvoiceId' => $inv?->id,
                    'linkedInvoiceNo' => $inv?->invoice_no,
                    'linkedInvoiceStatus' => $inv?->payment_status,
                    'staffId' => $r->staff_id,
                    'staffName' => $r->staff_first ? trim("{$r->staff_first} {$r->staff_last}") : '-',
                    'facilityId' => $r->facility_id,
                    'facilityName' => $r->facility_name ?? 'Belum Diatur',
                    'leadDoctorId' => $r->lead_doctor_id,
                    'leadDoctorName' => $r->ld_first ? trim("{$r->ld_first} {$r->ld_last}") : '-',
                    'inpatientAdmittedAt' => $r->inpatient_admitted_at,
                    'inpatientDischargedAt' => $r->inpatient_discharged_at ?? null,
                    'durationInDays' => $durationDays,
                    'inpatientDiagnosis' => $r->inpatient_diagnosis,
                    'inpatientTreatment' => $r->inpatient_treatment,
                    'diagnosisText' => $r->diagnosis_text ?? null,
                    'visitReason' => $r->visit_reason ?? null,
                    'repeatGroupId' => $r->repeat_group_id ?? null,
                    'repeatRule' => $r->repeat_rule_json ? json_decode($r->repeat_rule_json, true) : null,
                    'isPendingDoctorDecision' => (bool) ($r->is_pending_doctor_decision ?? false),
                    'notes' => $r->notes,
                ];
            });

        return response()->json([
            'success' => true,
            'data' => [
                'activeTab' => $activeTab,
                'totals' => $totals,
                'items' => $rows,
            ],
        ]);
    }

    public function transitionPatientQueue(Request $request, string $appointmentId, InpatientBillingService $inpatientBilling): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'action' => ['required', 'in:CONFIRM,SET_TENTATIVE,MARK_ARRIVED,TOGGLE_LATE,START_CONSULT,COMPLETE_CONSULT,DISPENSE_ALL,SEND_DISPENSE,SEND_PAYMENT,COMPLETE_VISIT,CONVERT_INPATIENT_CASE,RETURN_TO_RECEPTIONIST,ASSIGN_TO_ME,ADMIT_INPATIENT,UPDATE_INPATIENT,RETURN_SCHEDULED,RETURN_ARRIVED,RETURN_STARTED,RETURN_DISPENSE,DISCHARGE_INPATIENT,CANCEL_DISCHARGE,CANCEL'],
            'facilityId' => ['nullable', 'uuid'],
            'leadDoctorId' => ['nullable', 'uuid'],
            'inpatientDiagnosis' => ['nullable', 'string'],
            'inpatientTreatment' => ['nullable', 'string'],
            'inpatientAlertFlags' => ['nullable', 'string', 'max:160'],
            'estimatedCostCeiling' => ['nullable', 'numeric', 'min:0'],
            'sendToPayment' => ['nullable', 'boolean'],
        ]);

        $appt = DB::table('appointments')->where('id', $appointmentId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();
        $act = $validated['action'];

        if ($act === 'RETURN_DISPENSE') {
            $hasInvoice = DB::table('sales_invoices')
                ->where('appointment_id', $appt->id)
                ->where('tenant_id', $ctx['tenantId'])
                ->whereNull('deleted_at')
                ->exists();
            if ($hasInvoice) {
                return response()->json([
                    'success' => false,
                    'error' => ['code' => 'INVOICE_ALREADY_EXISTS', 'message' => 'Booking yang sudah dibuatkan Invoice tidak dapat dikembalikan ke Apotek.'],
                ], 409);
            }
        }

        if (in_array($act, ['ADMIT_INPATIENT', 'CANCEL_DISCHARGE'], true)) {
            $targetCageId = $act === 'ADMIT_INPATIENT' ? ($validated['facilityId'] ?? null) : ($appt->facility_id ?? null);
            if (! empty($targetCageId)) {
                $cage = DB::table('facilities')
                    ->where('id', $targetCageId)
                    ->where('tenant_id', $ctx['tenantId'])
                    ->whereNull('deleted_at')
                    ->first();

                if ($cage) {
                    if ($cage->status === 'MAINTENANCE' || ($cage->cage_status ?? 'AVAILABLE') === 'MAINTENANCE') {
                        return response()->json([
                            'success' => false,
                            'error' => ['code' => 'CAGE_IN_MAINTENANCE', 'message' => "Kandang {$cage->name} sedang dalam perawatan (Maintenance)."],
                        ], 409);
                    }
                    if ($act === 'ADMIT_INPATIENT' && ($cage->cage_status ?? 'AVAILABLE') === 'STERILIZATION') {
                        return response()->json([
                            'success' => false,
                            'error' => ['code' => 'CAGE_NEEDS_STERILIZATION', 'message' => "Kandang {$cage->name} wajib disterilisasi/disinfeksi terlebih dahulu sebelum menerima pasien baru."],
                        ], 409);
                    }

                    $activeOccupancy = DB::table('appointments')
                        ->where('tenant_id', $ctx['tenantId'])
                        ->whereNull('deleted_at')
                        ->where('queue_stage', 'INPATIENT')
                        ->where('facility_id', $cage->id)
                        ->where('id', '!=', $appt->id)
                        ->count();

                    if ($activeOccupancy >= max(1, (int) ($cage->capacity ?? 1))) {
                        return response()->json([
                            'success' => false,
                            'error' => ['code' => 'CAGE_FULL', 'message' => "Kandang {$cage->name} sudah terisi penuh ({$activeOccupancy}/{$cage->capacity}). Pilih kandang lain yang tersedia."],
                        ], 409);
                    }
                }
            }
        }

        DB::transaction(function () use ($ctx, $appt, $validated, $act, $request) {
            $update = ['updated_at' => now()];

            if ($act === 'CONFIRM') {
                $update['is_confirmed'] = true;
                $update['status'] = 'CONFIRMED';
                if ($appt->queue_stage === 'ONLINE') {
                    $update['queue_stage'] = 'SCHEDULED';
                }
            } elseif ($act === 'SET_TENTATIVE') {
                $update['queue_stage'] = 'SCHEDULED';
                $update['is_confirmed'] = false;
                $update['status'] = 'PENDING';
            } elseif ($act === 'MARK_ARRIVED') {
                $update['queue_stage'] = 'ARRIVED';
                $update['is_confirmed'] = true;
                $update['is_running_late'] = false;
                $update['arrived_at'] = $appt->arrived_at ?? now();
                $update['status'] = 'CHECKED_IN';

                $today = now()->toDateString();
                $existsToken = DB::table('queue_tokens')->where('appointment_id', $appt->id)->where('queue_date', $today)->exists();
                if (! $existsToken) {
                    $cfgPrefix = DB::table('queue_configs')->where('tenant_id', $ctx['tenantId'])->where('location_id', $appt->location_id)->value('queue_prefix') ?: 'A';
                    $lastSeq = (int) DB::table('queue_tokens')->where('tenant_id', $ctx['tenantId'])->where('location_id', $appt->location_id)->where('queue_date', $today)->where('token_prefix', $cfgPrefix)->max('sequence_no');
                    $nextSeq = $lastSeq + 1;
                    DB::table('queue_tokens')->insert([
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $ctx['tenantId'],
                        'location_id' => $appt->location_id,
                        'appointment_id' => $appt->id,
                        'customer_id' => $appt->customer_id,
                        'sub_account_id' => $appt->sub_account_id,
                        'queue_date' => $today,
                        'lane_name' => 'CONSULTATION',
                        'token_prefix' => $cfgPrefix,
                        'sequence_no' => $nextSeq,
                        'display_code' => sprintf('%s-%03d', $cfgPrefix, $nextSeq),
                        'status' => 'WAITING',
                        'checked_in_at' => now(),
                    ]);
                }
            } elseif ($act === 'TOGGLE_LATE') {
                $update['is_running_late'] = ! (bool) $appt->is_running_late;
            } elseif ($act === 'START_CONSULT') {
                $update['queue_stage'] = 'STARTED';
                $update['is_confirmed'] = true;
                $update['started_at'] = $appt->started_at ?? now();
                $update['status'] = 'IN_PROGRESS';
            } elseif ($act === 'COMPLETE_CONSULT') {
                $pendingRx = DB::table('appointment_cart_items')
                    ->where('appointment_id', $appt->id)
                    ->where('is_prescribed', true)
                    ->where('is_dispensed', false)
                    ->exists();
                if ($pendingRx) {
                    $update['queue_stage'] = 'DISPENSE';
                    $update['status'] = 'IN_PROGRESS';
                } elseif ((bool) ($appt->is_no_sale_required ?? false)) {
                    $update['queue_stage'] = 'DONE';
                    $update['completed_at'] = now();
                    $update['status'] = 'COMPLETED';
                } else {
                    $update['queue_stage'] = 'PAYMENT';
                    $update['status'] = 'IN_PROGRESS';
                }
            } elseif ($act === 'DISPENSE_ALL') {
                DB::table('appointment_cart_items')
                    ->where('appointment_id', $appt->id)
                    ->where('is_prescribed', true)
                    ->update(['is_dispensed' => true]);
                if ((bool) ($appt->is_no_sale_required ?? false)) {
                    $update['queue_stage'] = 'DONE';
                    $update['completed_at'] = now();
                    $update['status'] = 'COMPLETED';
                } else {
                    $update['queue_stage'] = 'PAYMENT';
                    $update['status'] = 'IN_PROGRESS';
                }
            } elseif ($act === 'SEND_DISPENSE') {
                $update['queue_stage'] = 'DISPENSE';
                $update['status'] = 'IN_PROGRESS';
            } elseif ($act === 'SEND_PAYMENT') {
                $update['queue_stage'] = 'PAYMENT';
                $update['status'] = 'IN_PROGRESS';
            } elseif ($act === 'COMPLETE_VISIT') {
                $update['queue_stage'] = 'DONE';
                $update['completed_at'] = now();
                $update['status'] = 'COMPLETED';
            } elseif ($act === 'CONVERT_INPATIENT_CASE') {
                $update['is_pending_doctor_decision'] = true;
                $update['lead_doctor_id'] = $validated['leadDoctorId'] ?? $appt->lead_doctor_id ?? $ctx['staffId'];
                if (array_key_exists('inpatientDiagnosis', $validated)) {
                    $update['inpatient_diagnosis'] = $validated['inpatientDiagnosis'];
                }
                if (array_key_exists('inpatientTreatment', $validated)) {
                    $update['inpatient_treatment'] = $validated['inpatientTreatment'];
                }
            } elseif ($act === 'RETURN_TO_RECEPTIONIST') {
                $update['is_pending_doctor_decision'] = false;
            } elseif ($act === 'ASSIGN_TO_ME') {
                $staffId = $ctx['staffId'] ?? DB::table('staff_profiles')->where('tenant_id', $ctx['tenantId'])->value('id');
                $update['staff_id'] = $staffId;
                $update['lead_doctor_id'] = $staffId;
            } elseif ($act === 'ADMIT_INPATIENT') {
                $update['queue_stage'] = 'INPATIENT';
                $update['is_pending_doctor_decision'] = false;
                $update['is_confirmed'] = true;
                $update['inpatient_admitted_at'] = $appt->inpatient_admitted_at ?? now();
                $update['status'] = 'IN_PROGRESS';
                if (array_key_exists('facilityId', $validated)) {
                    $update['facility_id'] = $validated['facilityId'];
                    if (! empty($validated['facilityId'])) {
                        DB::table('facilities')->where('id', $validated['facilityId'])->where('tenant_id', $ctx['tenantId'])->update([
                            'cage_status' => 'OCCUPIED',
                            'updated_at' => now(),
                        ]);
                        DB::table('inpatient_cage_transfers')->insert([
                            'id' => (string) Str::uuid(),
                            'tenant_id' => $ctx['tenantId'],
                            'appointment_id' => $appt->id,
                            'from_facility_id' => $appt->facility_id,
                            'to_facility_id' => $validated['facilityId'],
                            'reason' => 'Admisi awal rawat inap',
                            'marked_sterilization' => false,
                            'transferred_by' => $ctx['userId'],
                            'transferred_at' => now(),
                        ]);
                    }
                }
                $update['lead_doctor_id'] = $validated['leadDoctorId'] ?? $appt->staff_id;
                if (array_key_exists('inpatientDiagnosis', $validated)) {
                    $update['inpatient_diagnosis'] = $validated['inpatientDiagnosis'];
                }
                if (array_key_exists('inpatientTreatment', $validated)) {
                    $update['inpatient_treatment'] = $validated['inpatientTreatment'];
                }
                if (array_key_exists('inpatientAlertFlags', $validated)) {
                    $update['inpatient_alert_flags'] = $validated['inpatientAlertFlags'];
                }
                if (array_key_exists('estimatedCostCeiling', $validated)) {
                    $update['estimated_cost_ceiling'] = $validated['estimatedCostCeiling'];
                }
            } elseif ($act === 'UPDATE_INPATIENT') {
                if (array_key_exists('facilityId', $validated)) {
                    $update['facility_id'] = $validated['facilityId'];
                }
                if (array_key_exists('leadDoctorId', $validated)) {
                    $update['lead_doctor_id'] = $validated['leadDoctorId'];
                }
                if (array_key_exists('inpatientDiagnosis', $validated)) {
                    $update['inpatient_diagnosis'] = $validated['inpatientDiagnosis'];
                }
                if (array_key_exists('inpatientTreatment', $validated)) {
                    $update['inpatient_treatment'] = $validated['inpatientTreatment'];
                }
                if (array_key_exists('inpatientAlertFlags', $validated)) {
                    $update['inpatient_alert_flags'] = $validated['inpatientAlertFlags'];
                }
                if (array_key_exists('estimatedCostCeiling', $validated)) {
                    $update['estimated_cost_ceiling'] = $validated['estimatedCostCeiling'];
                }
            } elseif ($act === 'RETURN_SCHEDULED') {
                $update['queue_stage'] = 'SCHEDULED';
                $update['is_confirmed'] = true;
                $update['status'] = 'CONFIRMED';
            } elseif ($act === 'RETURN_ARRIVED') {
                $update['queue_stage'] = 'ARRIVED';
                $update['arrived_at'] = $appt->arrived_at ?? now();
                $update['status'] = 'CHECKED_IN';
            } elseif ($act === 'RETURN_STARTED') {
                $update['queue_stage'] = 'STARTED';
                $update['started_at'] = $appt->started_at ?? now();
                $update['status'] = 'IN_PROGRESS';
            } elseif ($act === 'RETURN_DISPENSE') {
                $update['queue_stage'] = 'DISPENSE';
                $update['status'] = 'IN_PROGRESS';
            } elseif ($act === 'DISCHARGE_INPATIENT') {
                $goPayment = (bool) ($validated['sendToPayment'] ?? false) && ! (bool) ($appt->is_no_sale_required ?? false);
                $update['queue_stage'] = $goPayment ? 'PAYMENT' : 'DONE';
                $update['inpatient_discharged_at'] = now();
                if (! $goPayment) {
                    $update['completed_at'] = now();
                    $update['status'] = 'COMPLETED';
                }
                if (! empty($appt->facility_id)) {
                    $otherOcc = DB::table('appointments')
                        ->where('tenant_id', $ctx['tenantId'])
                        ->whereNull('deleted_at')
                        ->where('queue_stage', 'INPATIENT')
                        ->where('facility_id', $appt->facility_id)
                        ->where('id', '!=', $appt->id)
                        ->count();
                    if ($otherOcc === 0) {
                        DB::table('facilities')
                            ->where('id', $appt->facility_id)
                            ->where('tenant_id', $ctx['tenantId'])
                            ->where('facility_type', 'INPATIENT_CAGE')
                            ->update([
                                'cage_status' => 'STERILIZATION',
                                'updated_at' => now(),
                            ]);
                    }
                }
            } elseif ($act === 'CANCEL_DISCHARGE') {
                $update['queue_stage'] = 'INPATIENT';
                $update['status'] = 'IN_PROGRESS';
                $update['inpatient_admitted_at'] = $appt->inpatient_admitted_at ?? now();
                $update['inpatient_discharged_at'] = null;
                $update['completed_at'] = null;
                if (! empty($appt->facility_id)) {
                    DB::table('facilities')
                        ->where('id', $appt->facility_id)
                        ->where('tenant_id', $ctx['tenantId'])
                        ->update([
                            'cage_status' => 'OCCUPIED',
                            'updated_at' => now(),
                        ]);
                }
            } elseif ($act === 'CANCEL') {
                $update['status'] = 'CANCELLED';
            }

            DB::table('appointments')->where('id', $appt->id)->update($update);
            AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'CAL', 'patient_queue', $appt->id, $act, ['stage' => $appt->queue_stage], $update, $request);
        });

        if (in_array($act, ['ADMIT_INPATIENT', 'DISCHARGE_INPATIENT'], true)) {
            $inpatientBilling->accrueDailyCageCharges($ctx['tenantId'], $appt->id);
        }

        $fresh = DB::table('appointments')->where('id', $appt->id)->first();
        return response()->json([
            'success' => true,
            'data' => [
                'id' => $fresh->id,
                'queueStage' => $fresh->queue_stage,
                'status' => $fresh->status,
                'isConfirmed' => (bool) $fresh->is_confirmed,
                'isRunningLate' => (bool) $fresh->is_running_late,
            ],
        ]);
    }

    // --- KRELOSES BOOKING OVERVIEW WORKSPACE ---
    public function bookingOverview(Request $request, string $appointmentId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $appt = DB::table('appointments as a')
            ->join('customers as c', 'c.id', '=', 'a.customer_id')
            ->join('locations as l', 'l.id', '=', 'a.location_id')
            ->leftJoin('customer_sub_accounts as sa', 'sa.id', '=', 'a.sub_account_id')
            ->leftJoin('facilities as f', 'f.id', '=', 'a.facility_id')
            ->leftJoin('staff_profiles as ld', 'ld.id', '=', 'a.lead_doctor_id')
            ->leftJoin('customer_credit_balances as cb', 'cb.customer_id', '=', 'c.id')
            ->where('a.id', $appointmentId)
            ->where('a.tenant_id', $ctx['tenantId'])
            ->whereNull('a.deleted_at')
            ->select(
                'a.*',
                'c.first_name as cust_first',
                'c.last_name as cust_last',
                'l.name as location_name',
                'sa.name as patient_name',
                'sa.species',
                'sa.breed',
                'f.name as facility_name',
                'ld.first_name as ld_first',
                'ld.last_name as ld_last',
                'cb.balance_amount as deposit_balance'
            )
            ->firstOrFail();

        $services = DB::table('appointment_services as aps')
            ->join('services as s', 's.id', '=', 'aps.service_id')
            ->leftJoin('staff_profiles as st', 'st.id', '=', 'aps.staff_id')
            ->where('aps.appointment_id', $appt->id)
            ->select('aps.*', 's.name as service_name', 's.color_hex', 'st.first_name as st_first', 'st.last_name as st_last')
            ->orderBy('aps.created_at')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'serviceId' => $r->service_id,
                'serviceName' => $r->service_name,
                'colorHex' => $r->color_hex,
                'staffId' => $r->staff_id,
                'staffName' => $r->st_first ? trim("{$r->st_first} {$r->st_last}") : '-',
                'durationMinutes' => (int) $r->duration_minutes,
                'unitPrice' => (float) $r->unit_price,
                'createdAt' => (string) ($r->created_at ?? ''),
            ]);

        $cartItems = DB::table('appointment_cart_items as aci')
            ->leftJoin('products as p', 'p.id', '=', 'aci.product_id')
            ->leftJoin('product_location_stocks as pls', function ($j) use ($appt) {
                $j->on('pls.product_id', '=', 'aci.product_id')->where('pls.location_id', '=', $appt->location_id);
            })
            ->where('aci.appointment_id', $appt->id)
            ->select('aci.*', 'p.short_name', 'p.rx_default_note', 'pls.qty_on_hand')
            ->orderBy('aci.created_at')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'itemKind' => $r->item_kind,
                'serviceId' => $r->service_id,
                'productId' => $r->product_id,
                'description' => $r->description,
                'shortName' => $r->short_name ?: null,
                'rxDefaultNote' => $r->rx_default_note ?: null,
                'quantity' => (float) $r->quantity,
                'unitPrice' => (float) $r->unit_price,
                'lineTotal' => round((float) $r->unit_price * (float) $r->quantity, 2),
                'isPrescribed' => (bool) $r->is_prescribed,
                'isDispensed' => (bool) $r->is_dispensed,
                'stockQtyAtLocation' => $r->qty_on_hand !== null ? (float) $r->qty_on_hand : null,
                'createdAt' => (string) ($r->created_at ?? ''),
            ]);

        $historicalCart = DB::table('appointment_cart_items as aci')
            ->join('appointments as oa', 'oa.id', '=', 'aci.appointment_id')
            ->leftJoin('customer_sub_accounts as sa', 'sa.id', '=', 'oa.sub_account_id')
            ->where('oa.tenant_id', $ctx['tenantId'])
            ->where('oa.customer_id', $appt->customer_id)
            ->where('oa.id', '<>', $appt->id)
            ->select('aci.*', 'oa.start_at', 'sa.name as patient_name')
            ->orderByDesc('aci.created_at')
            ->limit(15)
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'itemKind' => $r->item_kind,
                'serviceId' => $r->service_id,
                'productId' => $r->product_id,
                'description' => $r->description,
                'quantity' => (float) $r->quantity,
                'unitPrice' => (float) $r->unit_price,
                'isPrescribed' => (bool) $r->is_prescribed,
                'patientName' => $r->patient_name,
                'date' => substr((string) $r->start_at, 0, 10),
            ]);

        $vitals = DB::table('patient_vital_records')
            ->where('appointment_id', $appt->id)
            ->orderByDesc('recorded_at')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'temperatureC' => $r->temperature_c !== null ? (float) $r->temperature_c : null,
                'weightKg' => $r->weight_kg !== null ? (float) $r->weight_kg : null,
                'behavior' => $r->behavior,
                'bcsScore' => $r->bcs_score !== null ? (float) $r->bcs_score : null,
                'bloodGlucose' => $r->blood_glucose !== null ? (float) $r->blood_glucose : null,
                'mapBp' => $r->map_bp !== null ? (int) $r->map_bp : null,
                'crtSec' => $r->crt_sec !== null ? (float) $r->crt_sec : null,
                'heartRateBpm' => $r->heart_rate_bpm !== null ? (int) $r->heart_rate_bpm : null,
                'mucousMembrane' => $r->mucous_membrane,
                'spo2Percent' => $r->spo2_percent !== null ? (int) $r->spo2_percent : null,
                'respiratoryRateBpm' => $r->respiratory_rate_bpm !== null ? (int) $r->respiratory_rate_bpm : null,
                'recordedAt' => (string) $r->recorded_at,
            ]);

        $clinicalNotes = DB::table('patient_clinical_notes as pcn')
            ->leftJoin('staff_profiles as sp', 'sp.id', '=', 'pcn.staff_id')
            ->where('pcn.tenant_id', $ctx['tenantId'])
            ->where(function ($q) use ($appt) {
                $q->where('pcn.appointment_id', $appt->id);
                if ($appt->sub_account_id) {
                    $q->orWhere('pcn.sub_account_id', $appt->sub_account_id);
                }
            })
            ->select('pcn.*', 'sp.first_name as doc_first', 'sp.last_name as doc_last')
            ->orderByDesc('pcn.created_at')
            ->limit(25)
            ->get()
            ->map(fn ($n) => [
                'id' => $n->id,
                'appointmentId' => $n->appointment_id,
                'subAccountId' => $n->sub_account_id,
                'diagnosisCode' => $n->diagnosis_code,
                'diagnosisLabel' => $n->diagnosis_label,
                'noteCategory' => $n->note_category ?? 'Umum',
                'subjectiveText' => $n->subjective_text,
                'objectiveText' => $n->objective_text,
                'assessmentText' => $n->assessment_text,
                'planText' => $n->plan_text,
                'anatomicalAnnotations' => $n->anatomical_annotations_json ? json_decode($n->anatomical_annotations_json, true) : [],
                'staffName' => $n->doc_first ? trim("{$n->doc_first} {$n->doc_last}") : '-',
                'createdAt' => (string) $n->created_at,
            ]);

        // 11-Metric Vital Comparison (Latest vs Previous + Delta) matching Kreloses Statistik
        $latestVital = $vitals->first();
        $prevVital = $vitals->skip(1)->first() ?? (
            $appt->sub_account_id
                ? DB::table('patient_vital_records')
                    ->where('tenant_id', $ctx['tenantId'])
                    ->where('sub_account_id', $appt->sub_account_id)
                    ->where('appointment_id', '<>', $appt->id)
                    ->orderByDesc('recorded_at')
                    ->get()
                    ->map(fn ($r) => [
                        'temperatureC' => $r->temperature_c !== null ? (float) $r->temperature_c : null,
                        'weightKg' => $r->weight_kg !== null ? (float) $r->weight_kg : null,
                        'behavior' => $r->behavior,
                        'bcsScore' => $r->bcs_score !== null ? (float) $r->bcs_score : null,
                        'bloodGlucose' => $r->blood_glucose !== null ? (float) $r->blood_glucose : null,
                        'mapBp' => $r->map_bp !== null ? (int) $r->map_bp : null,
                        'crtSec' => $r->crt_sec !== null ? (float) $r->crt_sec : null,
                        'heartRateBpm' => $r->heart_rate_bpm !== null ? (int) $r->heart_rate_bpm : null,
                        'mucousMembrane' => $r->mucous_membrane,
                        'spo2Percent' => $r->spo2_percent !== null ? (int) $r->spo2_percent : null,
                        'respiratoryRateBpm' => $r->respiratory_rate_bpm !== null ? (int) $r->respiratory_rate_bpm : null,
                    ])
                    ->first()
                : null
        );
        $metricDefs = [
            ['key' => 'temperatureC', 'title' => 'Suhu', 'unit' => '°C', 'numeric' => true],
            ['key' => 'weightKg', 'title' => 'Berat', 'unit' => 'kg', 'numeric' => true],
            ['key' => 'behavior', 'title' => 'Perilaku', 'unit' => '', 'numeric' => false],
            ['key' => 'bcsScore', 'title' => 'BCS', 'unit' => '/9', 'numeric' => true],
            ['key' => 'bloodGlucose', 'title' => 'Gula Darah', 'unit' => 'mmol/L', 'numeric' => true],
            ['key' => 'mapBp', 'title' => 'Tekanan Darah (MAP)', 'unit' => 'mmHg', 'numeric' => true],
            ['key' => 'crtSec', 'title' => 'CRT', 'unit' => 'dtk', 'numeric' => true],
            ['key' => 'heartRateBpm', 'title' => 'Detak Jantung', 'unit' => 'bpm', 'numeric' => true],
            ['key' => 'mucousMembrane', 'title' => 'MM', 'unit' => '', 'numeric' => false],
            ['key' => 'spo2Percent', 'title' => 'Saturasi Oksigen', 'unit' => '%', 'numeric' => true],
            ['key' => 'respiratoryRateBpm', 'title' => 'Tingkat Pernapasan', 'unit' => 'bpm', 'numeric' => true],
        ];
        $vitalComparison = collect($metricDefs)->map(function ($def) use ($latestVital, $prevVital) {
            $k = $def['key'];
            $cur = $latestVital[$k] ?? null;
            $prv = $prevVital[$k] ?? null;
            $delta = ($def['numeric'] && $cur !== null && $prv !== null) ? round((float) $cur - (float) $prv, 2) : null;
            return [
                'key' => $k,
                'title' => $def['title'],
                'unit' => $def['unit'],
                'latest' => $cur,
                'previous' => $prv,
                'change' => $delta,
                'recordedAt' => $latestVital['recordedAt'] ?? null,
            ];
        })->values();

        $overdueInvoices = DB::table('sales_invoices')
            ->where('tenant_id', $ctx['tenantId'])
            ->where('customer_id', $appt->customer_id)
            ->whereNull('deleted_at')
            ->where('balance_due', '>', 0)
            ->select('id', 'invoice_no', 'balance_due', 'due_date', 'issue_date')
            ->orderBy('issue_date')
            ->get();
        $overdueCount = $overdueInvoices->count();

        $linkedInvoice = DB::table('sales_invoices')
            ->where('appointment_id', $appt->id)
            ->whereNull('deleted_at')
            ->first();

        $activeSub = $appt->sub_account_id ? DB::table('customer_sub_accounts')->where('id', $appt->sub_account_id)->first() : null;
        $subAccounts = DB::table('customer_sub_accounts')
            ->where('tenant_id', $ctx['tenantId'])
            ->where('customer_id', $appt->customer_id)
            ->whereNull('deleted_at')
            ->orderBy('name')
            ->select('id', 'sub_account_code', 'name', 'species', 'breed', 'gender', 'color_markings', 'microchip_number', 'allergies', 'photo_url')
            ->get();
        $contacts = DB::table('customer_contacts')
            ->where('tenant_id', $ctx['tenantId'])
            ->where('customer_id', $appt->customer_id)
            ->get();
        $letters = DB::table('booking_letters as bl')
            ->leftJoin('users as u', 'u.id', '=', 'bl.created_by')
            ->where('bl.tenant_id', $ctx['tenantId'])
            ->where('bl.appointment_id', $appt->id)
            ->select('bl.*', 'u.username as author_name')
            ->orderByDesc('bl.created_at')
            ->get();
        $history = DB::table('audit_logs as al')
            ->leftJoin('users as u', 'u.id', '=', 'al.actor_user_id')
            ->where('al.tenant_id', $ctx['tenantId'])
            ->where('al.entity_id', $appt->id)
            ->select('al.id', 'al.action', 'al.before_state', 'al.after_state', 'al.created_at', 'u.username as actor_name')
            ->orderByDesc('al.created_at')
            ->limit(40)
            ->get()
            ->map(fn ($h) => [
                'id' => $h->id,
                'action' => $h->action,
                'beforeState' => $h->before_state ? json_decode($h->before_state, true) : null,
                'afterState' => $h->after_state ? json_decode($h->after_state, true) : null,
                'actorName' => $h->actor_name ?? 'Sistem',
                'createdAt' => (string) $h->created_at,
            ]);
        $notifications = DB::table('message_threads as mt')
            ->join('messages as m', 'm.thread_id', '=', 'mt.id')
            ->where('mt.tenant_id', $ctx['tenantId'])
            ->where('mt.customer_id', $appt->customer_id)
            ->select('m.id', 'mt.subject', 'm.channel', 'm.body_text as body', 'm.sent_at', 'm.delivery_status as status')
            ->orderByDesc('m.sent_at')
            ->limit(20)
            ->get();
        $pastBookings = DB::table('appointments as pa')
            ->join('services as ps', 'ps.id', '=', 'pa.service_id')
            ->leftJoin('customer_sub_accounts as psa', 'psa.id', '=', 'pa.sub_account_id')
            ->where('pa.tenant_id', $ctx['tenantId'])
            ->where('pa.customer_id', $appt->customer_id)
            ->whereNull('pa.deleted_at')
            ->select('pa.id', 'pa.start_at', 'pa.queue_stage', 'pa.status', 'ps.name as service_name', 'psa.name as patient_name')
            ->orderByDesc('pa.start_at')
            ->limit(15)
            ->get()
            ->map(fn ($pb) => [
                'id' => $pb->id,
                'startAt' => Carbon::parse($pb->start_at)->toIso8601String(),
                'serviceName' => $pb->service_name,
                'patientName' => $pb->patient_name,
                'queueStage' => $pb->queue_stage,
                'status' => $pb->status,
            ]);
        $productReminders = DB::table('appointment_cart_items as aci')
            ->join('products as p', 'p.id', '=', 'aci.product_id')
            ->where('aci.appointment_id', $appt->id)
            ->where('p.create_booking_reminder', true)
            ->select('p.id', 'p.name', 'p.reminder_days', 'p.reminder_message')
            ->get();

        $inpatientLogs = VetClinicalController::fetchInpatientLogs($ctx['tenantId'], $appt->id);
        $medicalAttachments = $appt->sub_account_id
            ? VetClinicalController::fetchPatientAttachments($ctx['tenantId'], $appt->sub_account_id)
            : collect();
        $vaccinations = $appt->sub_account_id
            ? DB::table('patient_vaccinations')
                ->where('tenant_id', $ctx['tenantId'])
                ->where('sub_account_id', $appt->sub_account_id)
                ->orderByDesc('administered_date')
                ->limit(15)
                ->get()
            : collect();

        $cageTransfers = DB::table('inpatient_cage_transfers as ict')
            ->leftJoin('facilities as ff', 'ff.id', '=', 'ict.from_facility_id')
            ->join('facilities as tf', 'tf.id', '=', 'ict.to_facility_id')
            ->where('ict.tenant_id', $ctx['tenantId'])
            ->where('ict.appointment_id', $appt->id)
            ->select('ict.*', 'ff.name as from_cage_name', 'tf.name as to_cage_name', 'tf.ward_zone as to_ward_zone')
            ->orderByDesc('ict.transferred_at')
            ->get()
            ->map(fn ($ct) => [
                'id' => $ct->id,
                'fromCageName' => $ct->from_cage_name,
                'toCageName' => $ct->to_cage_name,
                'toWardZone' => $ct->to_ward_zone,
                'reason' => $ct->reason,
                'transferredAt' => (string) $ct->transferred_at,
            ]);

        $servicesTotal = (float) $services->sum('unitPrice');
        $cartTotal = (float) $cartItems->sum('lineTotal');
        $grandTotal = ($appt->is_no_sale_required ?? false) ? 0.0 : round($servicesTotal + $cartTotal, 2);
        $deposit = (float) ($appt->deposit_balance ?? 0);
        $ceiling = ($appt->estimated_cost_ceiling ?? null) !== null ? (float) $appt->estimated_cost_ceiling : null;
        $depositStatus = app(InpatientBillingService::class)->evaluateDepositStatus($grandTotal, $deposit, $ceiling);

        return response()->json([
            'success' => true,
            'data' => [
                'booking' => [
                    'id' => $appt->id,
                    'locationId' => $appt->location_id,
                    'locationName' => $appt->location_name,
                    'customerId' => $appt->customer_id,
                    'customerName' => trim("{$appt->cust_first} {$appt->cust_last}"),
                    'subAccountId' => $appt->sub_account_id,
                    'patientName' => $appt->patient_name,
                    'species' => $appt->species,
                    'breed' => $appt->breed,
                    'staffId' => $appt->staff_id,
                    'facilityId' => $appt->facility_id,
                    'facilityName' => $appt->facility_name ?? 'Belum Diatur',
                    'leadDoctorId' => $appt->lead_doctor_id,
                    'leadDoctorName' => $appt->ld_first ? trim("{$appt->ld_first} {$appt->ld_last}") : '-',
                    'startAt' => Carbon::parse($appt->start_at)->toIso8601String(),
                    'createdAt' => (string) ($appt->created_at ?? ''),
                    'updatedAt' => (string) ($appt->updated_at ?? ''),
                    'status' => $appt->status,
                    'queueStage' => $appt->queue_stage,
                    'isConfirmed' => (bool) $appt->is_confirmed,
                    'isRunningLate' => (bool) $appt->is_running_late,
                    'isWalkIn' => (bool) $appt->is_walk_in,
                    'isNoSaleRequired' => (bool) ($appt->is_no_sale_required ?? false),
                    'isEmergency' => (bool) ($appt->is_emergency ?? false),
                    'isOffsite' => (bool) $appt->is_offsite,
                    'notes' => $appt->notes,
                    'frontDeskInstructions' => $appt->front_desk_instructions ?? null,
                    'followUpDate' => $appt->follow_up_date ?? null,
                    'inpatientDiagnosis' => $appt->inpatient_diagnosis,
                    'inpatientTreatment' => $appt->inpatient_treatment,
                    'inpatientAlertFlags' => $appt->inpatient_alert_flags ?? null,
                    'inpatientAdmittedAt' => $appt->inpatient_admitted_at ?? null,
                    'inpatientDischargedAt' => $appt->inpatient_discharged_at ?? null,
                    'estimatedCostCeiling' => ($appt->estimated_cost_ceiling ?? null) !== null ? (float) $appt->estimated_cost_ceiling : null,
                    'cageBilledThroughDate' => $appt->cage_billed_through_date ?? null,
                    'diagnosisText' => $appt->diagnosis_text ?? null,
                    'visitReason' => $appt->visit_reason ?? null,
                    'repeatGroupId' => $appt->repeat_group_id ?? null,
                    'repeatRule' => $appt->repeat_rule_json ? json_decode($appt->repeat_rule_json, true) : null,
                    'isPendingDoctorDecision' => (bool) ($appt->is_pending_doctor_decision ?? false),
                    'overdueInvoicesCount' => $overdueCount,
                    'linkedInvoiceId' => $linkedInvoice?->id,
                    'linkedInvoiceNo' => $linkedInvoice?->invoice_no,
                    'linkedInvoiceStatus' => $linkedInvoice?->payment_status,
                ],
                'services' => $services,
                'cartItems' => $cartItems,
                'historicalCart' => $historicalCart,
                'vitals' => $vitals,
                'vitalComparison' => $vitalComparison,
                'clinicalNotes' => $clinicalNotes,
                'letters' => $letters,
                'history' => $history,
                'notifications' => $notifications,
                'pastBookings' => $pastBookings,
                'productReminders' => $productReminders,
                'inpatientLogs' => $inpatientLogs,
                'standingOrders' => InpatientCareController::fetchStandingOrders($ctx['tenantId'], $appt->id),
                'shiftHandovers' => InpatientCareController::fetchShiftHandovers($ctx['tenantId'], $appt->id),
                'dailyReports' => InpatientCareController::fetchDailyReports($ctx['tenantId'], $appt->id),
                'dischargeSummary' => InpatientCareController::fetchDischargeSummary($ctx['tenantId'], $appt->id),
                'cageTransfers' => $cageTransfers,
                'depositAlert' => $depositStatus,
                'medicalAttachments' => $medicalAttachments,
                'vaccinations' => $vaccinations,
                'clientContext' => [
                    'customerId' => $appt->customer_id,
                    'customerName' => trim("{$appt->cust_first} {$appt->cust_last}"),
                    'phone' => $contacts->firstWhere('channel_type', 'PHONE')?->contact_value ?? '-',
                    'email' => $contacts->firstWhere('channel_type', 'EMAIL')?->contact_value ?? '-',
                    'activePet' => $activeSub ? [
                        'id' => $activeSub->id,
                        'code' => $activeSub->sub_account_code,
                        'name' => $activeSub->name,
                        'species' => $activeSub->species,
                        'breed' => $activeSub->breed,
                        'gender' => $activeSub->gender,
                        'colorMarkings' => $activeSub->color_markings,
                        'microchipNumber' => $activeSub->microchip_number,
                        'allergies' => $activeSub->allergies,
                        'photoUrl' => $activeSub->photo_url,
                    ] : null,
                    'subAccounts' => $subAccounts,
                    'overdueInvoices' => $overdueInvoices,
                ],
                'summary' => [
                    'servicesTotal' => $servicesTotal,
                    'cartTotal' => $cartTotal,
                    'grandTotal' => $grandTotal,
                    'customerDeposit' => $deposit,
                    'estimatedBalance' => max(0, $grandTotal - $deposit),
                ],
            ],
        ]);
    }

    public function updateBookingOverview(Request $request, string $appointmentId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $appt = DB::table('appointments')->where('id', $appointmentId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();
        $validated = $request->validate([
            'isNoSaleRequired' => ['nullable', 'boolean'],
            'isEmergency' => ['nullable', 'boolean'],
            'isOffsite' => ['nullable', 'boolean'],
            'notes' => ['nullable', 'string'],
            'frontDeskInstructions' => ['nullable', 'string'],
            'followUpDate' => ['nullable', 'date'],
            'diagnosisText' => ['nullable', 'string', 'max:255'],
            'visitReason' => ['nullable', 'string', 'max:180'],
            'staffId' => ['nullable', 'uuid'],
            'leadDoctorId' => ['nullable', 'uuid'],
            'inpatientAlertFlags' => ['nullable', 'string', 'max:160'],
            'estimatedCostCeiling' => ['nullable', 'numeric', 'min:0'],
        ]);

        $update = ['updated_at' => now()];
        if (array_key_exists('inpatientAlertFlags', $validated)) {
            $update['inpatient_alert_flags'] = $validated['inpatientAlertFlags'];
        }
        if (array_key_exists('estimatedCostCeiling', $validated)) {
            $update['estimated_cost_ceiling'] = $validated['estimatedCostCeiling'];
        }
        if (array_key_exists('diagnosisText', $validated)) {
            $update['diagnosis_text'] = $validated['diagnosisText'];
        }
        if (array_key_exists('visitReason', $validated)) {
            $update['visit_reason'] = $validated['visitReason'];
        }
        if (array_key_exists('staffId', $validated)) {
            $update['staff_id'] = $validated['staffId'];
        }
        if (array_key_exists('leadDoctorId', $validated)) {
            $update['lead_doctor_id'] = $validated['leadDoctorId'];
        }
        if (array_key_exists('isNoSaleRequired', $validated)) {
            $update['is_no_sale_required'] = $validated['isNoSaleRequired'];
            if ($validated['isNoSaleRequired'] && in_array($appt->queue_stage, ['PAYMENT', 'DISPENSE'], true)) {
                $update['queue_stage'] = 'DONE';
                $update['completed_at'] = now();
                $update['status'] = 'COMPLETED';
            }
        }
        if (array_key_exists('isEmergency', $validated)) {
            $update['is_emergency'] = $validated['isEmergency'];
        }
        if (array_key_exists('isOffsite', $validated)) {
            $update['is_offsite'] = $validated['isOffsite'];
        }
        if (array_key_exists('notes', $validated)) {
            $update['notes'] = $validated['notes'];
        }
        if (array_key_exists('frontDeskInstructions', $validated)) {
            $update['front_desk_instructions'] = $validated['frontDeskInstructions'];
        }
        if (array_key_exists('followUpDate', $validated)) {
            $update['follow_up_date'] = $validated['followUpDate'];
        }

        DB::table('appointments')->where('id', $appt->id)->update($update);
        $fresh = DB::table('appointments')->where('id', $appt->id)->first();
        return response()->json(['success' => true, 'data' => ['id' => $fresh->id, 'queueStage' => $fresh->queue_stage, 'isNoSaleRequired' => (bool) $fresh->is_no_sale_required]]);
    }

    public function addBookingService(Request $request, string $appointmentId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $appt = DB::table('appointments')->where('id', $appointmentId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();
        $validated = $request->validate([
            'serviceId' => ['required', 'uuid'],
            'staffId' => ['nullable', 'uuid'],
            'unitPrice' => ['nullable', 'numeric', 'min:0'],
        ]);
        $svc = DB::table('services')->where('id', $validated['serviceId'])->where('tenant_id', $ctx['tenantId'])->firstOrFail();
        $locOverride = DB::table('service_locations')->where('tenant_id', $ctx['tenantId'])->where('service_id', $svc->id)->where('location_id', $appt->location_id)->value('price_override');
        $price = $validated['unitPrice'] ?? ($locOverride !== null ? (float) $locOverride : (float) $svc->base_price);

        $id = (string) Str::uuid();
        DB::table('appointment_services')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'appointment_id' => $appt->id,
            'service_id' => $svc->id,
            'staff_id' => $validated['staffId'] ?? $appt->staff_id,
            'duration_minutes' => $svc->duration_minutes ?? 30,
            'unit_price' => $price,
            'created_at' => now(),
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function removeBookingService(Request $request, string $appointmentId, string $rowId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('appointment_services')->where('id', $rowId)->where('appointment_id', $appointmentId)->where('tenant_id', $ctx['tenantId'])->delete();
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    public function addBookingCartItem(Request $request, string $appointmentId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $appt = DB::table('appointments')->where('id', $appointmentId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();
        $validated = $request->validate([
            'itemKind' => ['required', 'in:SERVICE,PRODUCT'],
            'itemRefId' => ['required', 'uuid'],
            'quantity' => ['required', 'numeric', 'gt:0'],
            'usageUnit' => ['nullable', 'string', 'max:20'],
            'isPrescribed' => ['nullable', 'boolean'],
        ]);

        if ($validated['itemKind'] === 'SERVICE') {
            $svc = DB::table('services')->where('id', $validated['itemRefId'])->where('tenant_id', $ctx['tenantId'])->firstOrFail();
            $desc = $svc->name;
            $price = (float) $svc->base_price;
            $isRx = false;
            $effectiveQty = (float) $validated['quantity'];
        } else {
            $prd = DB::table('products')->where('id', $validated['itemRefId'])->where('tenant_id', $ctx['tenantId'])->firstOrFail();
            $effectiveQty = StockGuardService::resolveQuantityInBaseUnit((float) $validated['quantity'], $validated['usageUnit'] ?? null, $prd->unit_name);
            if ((bool) ($prd->check_stock_on_cart ?? true)) {
                $pendingCartQty = (float) DB::table('appointment_cart_items')
                    ->where('appointment_id', $appt->id)
                    ->where('product_id', $prd->id)
                    ->where('stock_deducted', false)
                    ->sum('quantity');
                StockGuardService::assertAvailable($ctx['tenantId'], $appt->location_id, $prd->id, $pendingCartQty + $effectiveQty, $prd);
            }
            $desc = $prd->name;
            if (! empty($validated['usageUnit']) && strtolower(trim((string) $validated['usageUnit'])) !== strtolower(trim((string) $prd->unit_name))) {
                $desc .= " [{$validated['quantity']} {$validated['usageUnit']}]";
            }
            $price = (float) $prd->sell_price;
            $isRx = (bool) ($validated['isPrescribed'] ?? ($prd->is_prescription_required || $prd->is_psychotropic));
        }

        $id = (string) Str::uuid();
        DB::table('appointment_cart_items')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'appointment_id' => $appt->id,
            'item_kind' => $validated['itemKind'],
            'service_id' => $validated['itemKind'] === 'SERVICE' ? $validated['itemRefId'] : null,
            'product_id' => $validated['itemKind'] === 'PRODUCT' ? $validated['itemRefId'] : null,
            'description' => $desc,
            'quantity' => $effectiveQty,
            'unit_price' => $price,
            'is_prescribed' => $isRx,
            'is_dispensed' => false,
            'created_at' => now(),
        ]);

        return response()->json(['success' => true, 'data' => ['id' => $id, 'isPrescribed' => $isRx]], 201);
    }

    public function removeBookingCartItem(Request $request, string $appointmentId, string $itemId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('appointment_cart_items')->where('id', $itemId)->where('appointment_id', $appointmentId)->where('tenant_id', $ctx['tenantId'])->delete();
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    public function storeBookingVital(Request $request, string $appointmentId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $appt = DB::table('appointments')->where('id', $appointmentId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();
        $validated = $request->validate([
            'temperatureC' => ['nullable', 'numeric'],
            'weightKg' => ['nullable', 'numeric', 'min:0'],
            'behavior' => ['nullable', 'string', 'max:80'],
            'bcsScore' => ['nullable', 'numeric', 'min:1', 'max:9'],
            'bloodGlucose' => ['nullable', 'numeric', 'min:0'],
            'mapBp' => ['nullable', 'integer', 'min:0'],
            'crtSec' => ['nullable', 'numeric', 'min:0'],
            'heartRateBpm' => ['nullable', 'integer', 'min:0'],
            'mucousMembrane' => ['nullable', 'string', 'max:60'],
            'spo2Percent' => ['nullable', 'integer', 'min:0', 'max:100'],
            'respiratoryRateBpm' => ['nullable', 'integer', 'min:0'],
        ]);

        $id = (string) Str::uuid();
        DB::table('patient_vital_records')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'appointment_id' => $appt->id,
            'customer_id' => $appt->customer_id,
            'sub_account_id' => $appt->sub_account_id,
            'temperature_c' => $validated['temperatureC'] ?? null,
            'weight_kg' => $validated['weightKg'] ?? null,
            'behavior' => $validated['behavior'] ?? null,
            'bcs_score' => $validated['bcsScore'] ?? null,
            'blood_glucose' => $validated['bloodGlucose'] ?? null,
            'map_bp' => $validated['mapBp'] ?? null,
            'crt_sec' => $validated['crtSec'] ?? null,
            'heart_rate_bpm' => $validated['heartRateBpm'] ?? null,
            'mucous_membrane' => $validated['mucousMembrane'] ?? null,
            'spo2_percent' => $validated['spo2Percent'] ?? null,
            'respiratory_rate_bpm' => $validated['respiratoryRateBpm'] ?? null,
            'recorded_by' => $ctx['userId'],
            'recorded_at' => now(),
        ]);

        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function storeBookingVitalsBulk(Request $request, string $appointmentId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $appt = DB::table('appointments')->where('id', $appointmentId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();

        $validated = $request->validate([
            'entries' => ['required', 'array', 'min:1', 'max:50'],
            'entries.*.recordedAt' => ['nullable', 'date'],
            'entries.*.temperatureC' => ['nullable', 'numeric'],
            'entries.*.weightKg' => ['nullable', 'numeric', 'min:0'],
            'entries.*.behavior' => ['nullable', 'string', 'max:80'],
            'entries.*.bcsScore' => ['nullable', 'numeric', 'min:1', 'max:9'],
            'entries.*.bloodGlucose' => ['nullable', 'numeric', 'min:0'],
            'entries.*.mapBp' => ['nullable', 'integer', 'min:0'],
            'entries.*.crtSec' => ['nullable', 'numeric', 'min:0'],
            'entries.*.heartRateBpm' => ['nullable', 'integer', 'min:0'],
            'entries.*.mucousMembrane' => ['nullable', 'string', 'max:60'],
            'entries.*.spo2Percent' => ['nullable', 'integer', 'min:0', 'max:100'],
            'entries.*.respiratoryRateBpm' => ['nullable', 'integer', 'min:0'],
        ]);

        $savedIds = [];
        DB::transaction(function () use ($ctx, $appt, $validated, &$savedIds) {
            foreach ($validated['entries'] as $row) {
                $id = (string) Str::uuid();
                $savedIds[] = $id;
                DB::table('patient_vital_records')->insert([
                    'id' => $id,
                    'tenant_id' => $ctx['tenantId'],
                    'appointment_id' => $appt->id,
                    'customer_id' => $appt->customer_id,
                    'sub_account_id' => $appt->sub_account_id,
                    'temperature_c' => $row['temperatureC'] ?? null,
                    'weight_kg' => $row['weightKg'] ?? null,
                    'behavior' => $row['behavior'] ?? null,
                    'bcs_score' => $row['bcsScore'] ?? null,
                    'blood_glucose' => $row['bloodGlucose'] ?? null,
                    'map_bp' => $row['mapBp'] ?? null,
                    'crt_sec' => $row['crtSec'] ?? null,
                    'heart_rate_bpm' => $row['heartRateBpm'] ?? null,
                    'mucous_membrane' => $row['mucousMembrane'] ?? null,
                    'spo2_percent' => $row['spo2Percent'] ?? null,
                    'respiratory_rate_bpm' => $row['respiratoryRateBpm'] ?? null,
                    'recorded_by' => $ctx['userId'],
                    'recorded_at' => ! empty($row['recordedAt']) ? Carbon::parse($row['recordedAt']) : now(),
                ]);
            }
        });

        return response()->json(['success' => true, 'data' => ['savedCount' => count($savedIds), 'ids' => $savedIds]], 201);
    }

    public function storeBookingLetter(Request $request, string $appointmentId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $appt = DB::table('appointments')->where('id', $appointmentId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();
        $validated = $request->validate([
            'letterType' => ['required', 'in:CONSENT,REFERRAL,CERTIFICATE,OTHER'],
            'title' => ['required', 'string', 'max:180'],
            'body' => ['required', 'string'],
        ]);
        $id = (string) Str::uuid();
        DB::table('booking_letters')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'appointment_id' => $appt->id,
            'customer_id' => $appt->customer_id,
            'sub_account_id' => $appt->sub_account_id,
            'letter_type' => $validated['letterType'],
            'title' => $validated['title'],
            'body' => $validated['body'],
            'is_signed' => false,
            'created_by' => $ctx['userId'],
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'CAL', 'appointments', $appt->id, 'LETTER_CREATED', null, ['title' => $validated['title']], $request);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function signBookingLetter(Request $request, string $appointmentId, string $letterId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'signedByName' => ['required', 'string', 'max:120'],
            'signatureDataUrl' => ['nullable', 'string', 'max:600000'],
        ]);

        if (! empty($validated['signatureDataUrl']) && ! str_starts_with($validated['signatureDataUrl'], 'data:image/')) {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'INVALID_SIGNATURE_FORMAT', 'message' => 'Format gambar tanda tangan digital tidak valid.'],
            ], 422);
        }

        $updated = DB::table('booking_letters')
            ->where('id', $letterId)
            ->where('appointment_id', $appointmentId)
            ->where('tenant_id', $ctx['tenantId'])
            ->update([
                'is_signed' => true,
                'signed_by_name' => $validated['signedByName'],
                'signature_data_url' => $validated['signatureDataUrl'] ?? null,
                'signer_ip' => $request->ip(),
                'signed_at' => now(),
                'updated_at' => now(),
            ]);
        if (! $updated) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Surat tidak ditemukan']], 404);
        }
        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'CAL', 'appointments', $appointmentId, 'LETTER_SIGNED', null, [
            'signedByName' => $validated['signedByName'],
            'hasDigitalCanvasSignature' => ! empty($validated['signatureDataUrl']),
        ], $request);
        return response()->json(['success' => true, 'data' => ['isSigned' => true]]);
    }

    public function switchBookingPatient(Request $request, string $appointmentId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $appt = DB::table('appointments')->where('id', $appointmentId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();
        $validated = $request->validate(['subAccountId' => ['nullable', 'uuid']]);
        if (! empty($validated['subAccountId'])) {
            DB::table('customer_sub_accounts')->where('id', $validated['subAccountId'])->where('customer_id', $appt->customer_id)->firstOrFail();
        }
        $nextSubId = $validated['subAccountId'] ?? null;
        DB::transaction(function () use ($appt, $nextSubId) {
            DB::table('appointments')->where('id', $appt->id)->update(['sub_account_id' => $nextSubId, 'updated_at' => now()]);
            DB::table('patient_clinical_notes')->where('appointment_id', $appt->id)->update(['sub_account_id' => $nextSubId]);
            DB::table('patient_vital_records')->where('appointment_id', $appt->id)->update(['sub_account_id' => $nextSubId]);
        });
        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'CAL', 'appointments', $appt->id, 'SUB_ACCOUNT_SWITCHED', ['subAccountId' => $appt->sub_account_id], ['subAccountId' => $nextSubId], $request);
        return response()->json(['success' => true, 'data' => ['subAccountId' => $nextSubId]]);
    }

    // --- PUBLIC ONLINE BOOKING PORTAL ---
    public function publicBookingShow(string $slug): JsonResponse
    {
        $resolved = $this->resolvePublicBookingTenant($slug);
        if (! $resolved) {
            return response()->json(['success' => false, 'error' => ['code' => 'PORTAL_DISABLED', 'message' => 'Portal booking online tidak ditemukan atau nonaktif']], 404);
        }

        $tenant = $resolved['tenant'];
        $locations = DB::table('locations')
            ->where('tenant_id', $tenant->id)
            ->whereNull('deleted_at')
            ->where('status', 'ACTIVE')
            ->orderBy('name')
            ->get(['id', 'name', 'address_line', 'city', 'phone']);

        $services = DB::table('services')
            ->where('tenant_id', $tenant->id)
            ->whereNull('deleted_at')
            ->where('status', 'ACTIVE')
            ->where('allow_online_booking', true)
            ->orderBy('name')
            ->get(['id', 'name', 'description', 'service_type', 'duration_minutes', 'base_price', 'color_hex']);

        if ($services->isEmpty()) {
            $services = DB::table('services')
                ->where('tenant_id', $tenant->id)
                ->whereNull('deleted_at')
                ->where('status', 'ACTIVE')
                ->orderBy('name')
                ->get(['id', 'name', 'description', 'service_type', 'duration_minutes', 'base_price', 'color_hex']);
        }

        $staff = DB::table('staff_profiles')
            ->where('tenant_id', $tenant->id)
            ->whereNull('deleted_at')
            ->where('status', 'ACTIVE')
            ->orderBy('first_name')
            ->get(['id', 'first_name', 'last_name', 'job_title', 'default_location_id'])
            ->map(fn ($s) => [
                'id' => $s->id,
                'fullName' => trim("{$s->first_name} {$s->last_name}"),
                'jobTitle' => $s->job_title ?? 'Dokter Hewan',
                'defaultLocationId' => $s->default_location_id,
            ]);

        return response()->json([
            'success' => true,
            'data' => [
                'slug' => strtolower($slug),
                'clinic' => [
                    'name' => $tenant->name,
                    'logoUrl' => $tenant->logo_url ?? null,
                    'tagline' => $tenant->tagline ?? null,
                    'phone' => $tenant->phone ?? null,
                    'addressLine' => $tenant->address_line ?? null,
                ],
                'defaultLocationId' => $resolved['defaultLocationId'] ?? $locations->first()?->id,
                'locations' => $locations->map(fn ($l) => [
                    'id' => $l->id,
                    'name' => $l->name,
                    'addressLine' => $l->address_line,
                    'city' => $l->city,
                    'phone' => $l->phone,
                ]),
                'services' => $services->map(fn ($s) => [
                    'id' => $s->id,
                    'name' => $s->name,
                    'description' => $s->description,
                    'serviceType' => $s->service_type,
                    'durationMinutes' => (int) $s->duration_minutes,
                    'basePrice' => (float) $s->base_price,
                    'colorHex' => $s->color_hex,
                ]),
                'staff' => $staff,
                'registerPath' => '#/Daftar/' . strtolower($tenant->code),
                'portalPath' => '#/Portal/' . strtolower($tenant->code),
            ],
        ]);
    }

    public function publicBookingVerifyOwner(Request $request, string $slug): JsonResponse
    {
        $resolved = $this->resolvePublicBookingTenant($slug);
        if (! $resolved) {
            return response()->json(['success' => false, 'error' => ['code' => 'PORTAL_DISABLED', 'message' => 'Portal booking online tidak ditemukan atau nonaktif']], 404);
        }

        $validated = $request->validate([
            'contact' => ['required', 'string', 'max:150'],
            'secret' => ['required', 'string', 'max:60'],
        ]);

        $tenant = $resolved['tenant'];
        $customer = CustomerLookupService::verifyCustomerByContactAndSecret($tenant->id, $validated['contact'], $validated['secret']);
        if (! $customer) {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'INVALID_OWNER_CREDENTIALS', 'message' => 'Nomor WA/Email atau PIN Portal / Nomor Rekam Klien (ASSYA-...) tidak cocok.'],
            ], 401);
        }

        $contacts = DB::table('customer_contacts')->where('customer_id', $customer->id)->get();
        $pets = DB::table('customer_sub_accounts')
            ->where('tenant_id', $tenant->id)
            ->where('customer_id', $customer->id)
            ->whereNull('deleted_at')
            ->where('status', 'ACTIVE')
            ->orderBy('name')
            ->get(['id', 'name', 'species', 'breed'])
            ->map(fn ($p) => [
                'id' => $p->id,
                'name' => $p->name,
                'species' => $p->species ?? 'Kucing',
                'breed' => $p->breed,
            ])
            ->values();

        return response()->json([
            'success' => true,
            'data' => [
                'customerId' => $customer->id,
                'fullName' => trim("{$customer->first_name} {$customer->last_name}"),
                'recordNumber' => $customer->record_number,
                'phone' => $contacts->firstWhere('contact_type', 'PHONE')?->contact_value ?? '',
                'email' => $contacts->firstWhere('contact_type', 'EMAIL')?->contact_value ?? '',
                'pets' => $pets,
            ],
        ]);
    }

    public function publicBookingSubmit(Request $request, string $slug): JsonResponse
    {
        $resolved = $this->resolvePublicBookingTenant($slug);
        if (! $resolved) {
            return response()->json(['success' => false, 'error' => ['code' => 'PORTAL_DISABLED', 'message' => 'Portal booking online tidak ditemukan atau nonaktif']], 404);
        }

        $tenant = $resolved['tenant'];
        $validated = $request->validate([
            'locationId' => ['required', 'uuid'],
            'serviceId' => ['required', 'uuid'],
            'staffId' => ['nullable', 'uuid'],
            'startAt' => ['required', 'date'],
            'existingCustomerId' => ['nullable', 'uuid'],
            'verificationSecret' => ['nullable', 'string', 'max:60'],
            'selectedSubAccountIds' => ['nullable', 'array', 'max:10'],
            'selectedSubAccountIds.*' => ['uuid'],
            'firstName' => ['required_without:existingCustomerId', 'nullable', 'string', 'max:100'],
            'lastName' => ['nullable', 'string', 'max:100'],
            'phone' => ['required_without:existingCustomerId', 'nullable', 'string', 'max:40'],
            'email' => ['nullable', 'email', 'max:255'],
            'petName' => ['nullable', 'string', 'max:120'],
            'species' => ['nullable', 'string', 'max:60'],
            'newPets' => ['nullable', 'array', 'max:10'],
            'newPets.*.name' => ['required_with:newPets', 'string', 'max:120'],
            'newPets.*.species' => ['nullable', 'string', 'max:60'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $verifiedExistingCustomer = null;
        if (! empty($validated['existingCustomerId'])) {
            $cand = DB::table('customers')
                ->where('id', $validated['existingCustomerId'])
                ->where('tenant_id', $tenant->id)
                ->whereNull('deleted_at')
                ->first();

            if (! $cand || empty($validated['verificationSecret']) || ! CustomerLookupService::verifyCustomerSecret($cand, (string) $validated['verificationSecret'])) {
                return response()->json([
                    'success' => false,
                    'error' => ['code' => 'UNAUTHORIZED_OWNER', 'message' => 'Verifikasi PIN / Nomor Rekam Klien tidak valid.'],
                ], 401);
            }
            $verifiedExistingCustomer = $cand;
        }

        $selectedIdsInput = array_values(array_unique($validated['selectedSubAccountIds'] ?? []));
        $newPetsInput = array_values(array_filter($validated['newPets'] ?? [], fn ($p) => ! empty(trim((string) ($p['name'] ?? '')))));
        if (empty($selectedIdsInput) && empty($newPetsInput) && ! empty(trim((string) ($validated['petName'] ?? '')))) {
            $newPetsInput = [['name' => trim((string) $validated['petName']), 'species' => $validated['species'] ?: 'Kucing']];
        }
        if (empty($selectedIdsInput) && empty($newPetsInput)) {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'PET_REQUIRED', 'message' => 'Pilih minimal 1 hewan terdaftar atau isi nama hewan baru.'],
            ], 422);
        }

        $location = DB::table('locations')
            ->where('id', $validated['locationId'])
            ->where('tenant_id', $tenant->id)
            ->whereNull('deleted_at')
            ->firstOrFail();

        $service = DB::table('services')
            ->where('id', $validated['serviceId'])
            ->where('tenant_id', $tenant->id)
            ->whereNull('deleted_at')
            ->firstOrFail();

        $durationMin = max(15, (int) ($service->duration_minutes ?: 30));
        $totalBookingsCount = max(1, count($selectedIdsInput) + count($newPetsInput));
        $startAt = Carbon::parse($validated['startAt']);
        $batchEndAt = ! empty($validated['staffId'])
            ? $startAt->copy()->addMinutes($durationMin * $totalBookingsCount)
            : $startAt->copy()->addMinutes($durationMin);

        if (! empty($validated['staffId'])) {
            DB::table('staff_profiles')
                ->where('id', $validated['staffId'])
                ->where('tenant_id', $tenant->id)
                ->whereNull('deleted_at')
                ->firstOrFail();

            $conflict = DB::table('appointments')
                ->where('tenant_id', $tenant->id)
                ->whereNull('deleted_at')
                ->whereNotIn('status', ['CANCELLED', 'REJECTED'])
                ->where('staff_id', $validated['staffId'])
                ->where('start_at', '<', $batchEndAt)
                ->where('end_at', '>', $startAt)
                ->exists();

            if ($conflict) {
                return response()->json([
                    'success' => false,
                    'error' => ['code' => 'STAFF_SLOT_TAKEN', 'message' => 'Dokter/staf sudah memiliki jadwal pada jam tersebut. Silakan pilih jam atau dokter lain.'],
                ], 409);
            }
        }

        $customerId = null;
        $ownerDisplayName = '';
        $createdApptIds = [];
        $bookedPatients = [];

        DB::transaction(function () use (
            $tenant,
            $location,
            $service,
            $validated,
            $verifiedExistingCustomer,
            $selectedIdsInput,
            $newPetsInput,
            $startAt,
            $durationMin,
            &$customerId,
            &$ownerDisplayName,
            &$createdApptIds,
            &$bookedPatients
        ) {
            if ($verifiedExistingCustomer) {
                $customerId = $verifiedExistingCustomer->id;
                $ownerDisplayName = trim("{$verifiedExistingCustomer->first_name} {$verifiedExistingCustomer->last_name}");
            } else {
                $normalizedPhone = CustomerLookupService::normalizePhone((string) ($validated['phone'] ?? ''));
                $existingByPhone = CustomerLookupService::findActiveCustomerByPhone($tenant->id, (string) ($validated['phone'] ?? ''));
                if ($existingByPhone) {
                    $customerId = $existingByPhone->id;
                    $ownerDisplayName = trim("{$existingByPhone->first_name} {$existingByPhone->last_name}");
                } else {
                    $customerId = (string) Str::uuid();
                    $firstName = trim((string) ($validated['firstName'] ?? 'Klien'));
                    $lastName = trim((string) ($validated['lastName'] ?? ''));
                    $ownerDisplayName = trim("{$firstName} {$lastName}");

                    DB::table('customers')->insert([
                        'id' => $customerId,
                        'tenant_id' => $tenant->id,
                        'branch_location_id' => $location->id,
                        'record_number' => 'OL-' . strtoupper(Str::random(6)),
                        'customer_type' => 'INDIVIDUAL',
                        'first_name' => $firstName,
                        'last_name' => $lastName,
                        'joined_at' => now()->toDateString(),
                        'status' => 'ACTIVE',
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);

                    DB::table('customer_contacts')->insert([
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $tenant->id,
                        'customer_id' => $customerId,
                        'contact_type' => 'PHONE',
                        'label' => 'PRIMARY',
                        'contact_value' => $normalizedPhone,
                        'is_primary' => true,
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);

                    if (! empty($validated['email'])) {
                        DB::table('customer_contacts')->insert([
                            'id' => (string) Str::uuid(),
                            'tenant_id' => $tenant->id,
                            'customer_id' => $customerId,
                            'contact_type' => 'EMAIL',
                            'label' => 'PRIMARY',
                            'contact_value' => strtolower(trim((string) $validated['email'])),
                            'is_primary' => true,
                            'created_at' => now(),
                            'updated_at' => now(),
                        ]);
                    }

                    DB::table('customer_credit_balances')->insert([
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $tenant->id,
                        'customer_id' => $customerId,
                        'balance_amount' => 0,
                        'updated_at' => now(),
                    ]);
                }
            }

            $targetSubIds = [];
            if (! empty($selectedIdsInput)) {
                $validOwned = DB::table('customer_sub_accounts')
                    ->where('tenant_id', $tenant->id)
                    ->where('customer_id', $customerId)
                    ->whereNull('deleted_at')
                    ->whereIn('id', $selectedIdsInput)
                    ->get(['id', 'name', 'species']);
                foreach ($validOwned as $vp) {
                    $targetSubIds[] = ['id' => $vp->id, 'name' => $vp->name, 'species' => $vp->species ?? 'Kucing'];
                }
            }

            foreach ($newPetsInput as $np) {
                $pName = trim((string) ($np['name'] ?? ''));
                if ($pName === '') {
                    continue;
                }
                $existingPet = DB::table('customer_sub_accounts')
                    ->where('tenant_id', $tenant->id)
                    ->where('customer_id', $customerId)
                    ->whereNull('deleted_at')
                    ->whereRaw('LOWER(name) = ?', [strtolower($pName)])
                    ->first();
                if ($existingPet) {
                    $targetSubIds[] = ['id' => $existingPet->id, 'name' => $existingPet->name, 'species' => $existingPet->species ?? 'Kucing'];
                } else {
                    $newSubId = (string) Str::uuid();
                    $sp = $np['species'] ?: 'Kucing';
                    DB::table('customer_sub_accounts')->insert([
                        'id' => $newSubId,
                        'tenant_id' => $tenant->id,
                        'customer_id' => $customerId,
                        'sub_account_code' => 'PET-' . strtoupper(Str::random(5)),
                        'name' => $pName,
                        'subject_kind' => 'PET',
                        'species' => $sp,
                        'gender' => 'UNKNOWN',
                        'status' => 'ACTIVE',
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                    $targetSubIds[] = ['id' => $newSubId, 'name' => $pName, 'species' => $sp];
                }
            }

            foreach ($targetSubIds as $idx => $petInfo) {
                $apptId = (string) Str::uuid();
                $slotStart = ! empty($validated['staffId'])
                    ? $startAt->copy()->addMinutes($idx * $durationMin)
                    : $startAt->copy();
                $slotEnd = $slotStart->copy()->addMinutes($durationMin);

                DB::table('appointments')->insert([
                    'id' => $apptId,
                    'tenant_id' => $tenant->id,
                    'location_id' => $location->id,
                    'customer_id' => $customerId,
                    'sub_account_id' => $petInfo['id'],
                    'service_id' => $service->id,
                    'staff_id' => $validated['staffId'] ?? null,
                    'event_type' => 'APPOINTMENT',
                    'status' => 'CONFIRMED',
                    'queue_stage' => 'ONLINE',
                    'is_confirmed' => false,
                    'is_walk_in' => false,
                    'start_at' => $slotStart,
                    'end_at' => $slotEnd,
                    'buffer_before_min' => $service->buffer_before_minutes ?? 0,
                    'buffer_after_min' => $service->buffer_after_minutes ?? 0,
                    'external_source' => 'ONLINE_PORTAL',
                    'notes' => $validated['notes'] ?? null,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);

                DB::table('appointment_services')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $tenant->id,
                    'appointment_id' => $apptId,
                    'service_id' => $service->id,
                    'staff_id' => $validated['staffId'] ?? null,
                    'duration_minutes' => $service->duration_minutes ?? 30,
                    'unit_price' => $service->base_price ?? 0,
                    'created_at' => now(),
                ]);

                $createdApptIds[] = $apptId;
                $bookedPatients[] = $petInfo['name'];
            }

            $recipientUserIds = DB::table('users')
                ->where('tenant_id', $tenant->id)
                ->where('is_active', true)
                ->whereNull('deleted_at')
                ->limit(5)
                ->pluck('id');
            $firstApptId = $createdApptIds[0] ?? '';
            $patientSummary = implode(', ', $bookedPatients);
            foreach ($recipientUserIds as $uid) {
                DB::table('notifications')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $tenant->id,
                    'recipient_user_id' => $uid,
                    'title' => 'Booking Online Baru',
                    'body' => "{$ownerDisplayName} ({$patientSummary}) memesan {$service->name} pada {$startAt->format('d M Y H:i')}.",
                    'link_path' => "#/Calendar/BookingOverview/{$firstApptId}",
                    'is_read' => false,
                    'created_at' => now(),
                ]);
            }
        });

        return response()->json([
            'success' => true,
            'data' => [
                'appointmentId' => $createdApptIds[0] ?? null,
                'appointmentIds' => $createdApptIds,
                'customerId' => $customerId,
                'queueStage' => 'ONLINE',
                'isConfirmed' => false,
                'locationName' => $location->name,
                'serviceName' => $service->name,
                'patientName' => implode(', ', $bookedPatients),
                'patientNames' => $bookedPatients,
                'startAt' => $startAt->toIso8601String(),
            ],
        ], 201);
    }

    public function exportBookingEmail(Request $request, string $appointmentId, OutboundMessagingService $messaging): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'toEmail' => ['required', 'email', 'max:255'],
            'subject' => ['nullable', 'string', 'max:180'],
            'textSummary' => ['required', 'string', 'max:50000'],
        ]);

        $appt = DB::table('appointments')
            ->where('id', $appointmentId)
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->firstOrFail();

        $subject = trim((string) ($validated['subject'] ?? '')) ?: 'Ringkasan Booking & Rawat Inap';
        $dispatch = $messaging->dispatch(
            $ctx['tenantId'],
            'EMAIL',
            $appt->customer_id,
            $subject,
            $validated['textSummary'],
            strtolower(trim($validated['toEmail']))
        );

        AuditLogger::record(
            $ctx['tenantId'],
            $ctx['userId'],
            'CAL',
            'appointments',
            $appt->id,
            'BOOKING_EXPORT_EMAILED',
            null,
            ['toEmail' => strtolower(trim($validated['toEmail'])), 'status' => $dispatch['status']],
            $request
        );

        if (($dispatch['status'] ?? '') !== 'SENT') {
            return response()->json([
                'success' => false,
                'error' => [
                    'code' => 'EMAIL_EXPORT_FAILED',
                    'message' => $dispatch['error'] ?: 'Channel EMAIL belum dikonfigurasi pada Pusat Pesan → Konfigurasi Channel.',
                ],
            ], 422);
        }

        return response()->json([
            'success' => true,
            'data' => [
                'sent' => true,
                'recipient' => $dispatch['recipientAddr'],
                'externalId' => $dispatch['externalId'],
            ],
        ]);
    }

    /**
     * Resolve an active tenant and default location from either self_registration_configs.public_slug or tenants.code.
     *
     * @return array{tenant: object, defaultLocationId: ?string}|null
     */
    private function resolvePublicBookingTenant(string $slug): ?array
    {
        $cleanSlug = strtolower(trim($slug));
        $reg = DB::table('self_registration_configs')
            ->where('public_slug', $cleanSlug)
            ->where('is_enabled', true)
            ->first();

        if ($reg) {
            $tenant = DB::table('tenants')->where('id', $reg->tenant_id)->where('status', 'ACTIVE')->first();
            return $tenant ? ['tenant' => $tenant, 'defaultLocationId' => $reg->location_id] : null;
        }

        $tenant = DB::table('tenants')
            ->whereRaw('LOWER(code) = ?', [$cleanSlug])
            ->where('status', 'ACTIVE')
            ->first();

        return $tenant ? ['tenant' => $tenant, 'defaultLocationId' => null] : null;
    }
}

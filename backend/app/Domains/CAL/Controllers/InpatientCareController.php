<?php

namespace App\Domains\CAL\Controllers;

use App\Domains\CAL\Services\InpatientBillingService;
use App\Domains\CAL\Services\OutboundMessagingService;
use App\Domains\IAM\Services\AuditLogger;
use App\Domains\INT\Services\MediaStorageService;
use App\Http\Controllers\Controller;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Inpatient Core Suite (Poin 3-6):
 * - Standing Orders (Recurring MAR Schedules) & Ward Nurse Station
 * - SBAR Shift Handovers
 * - Owner Daily Progress Reports + 1-Click WhatsApp Dispatch
 * - Discharge Summary Package + Take-Home Prescriptions + Follow-Up Reminders
 */
class InpatientCareController extends Controller
{
    // --- 3A. STANDING ORDERS (RECURRING MEDICATION / CARE SCHEDULES) ---

    public function standingOrders(Request $request, string $appointmentId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('appointments')
            ->where('id', $appointmentId)
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->firstOrFail();

        return response()->json([
            'success' => true,
            'data' => self::fetchStandingOrders($ctx['tenantId'], $appointmentId),
        ]);
    }

    public static function fetchStandingOrders(string $tenantId, string $appointmentId)
    {
        $orders = DB::table('inpatient_standing_orders as iso')
            ->leftJoin('products as p', 'p.id', '=', 'iso.product_id')
            ->leftJoin('services as s', 's.id', '=', 'iso.service_id')
            ->where('iso.tenant_id', $tenantId)
            ->where('iso.appointment_id', $appointmentId)
            ->select('iso.*', 'p.name as product_name', 's.name as service_name')
            ->orderByDesc('iso.created_at')
            ->get();

        $orderIds = $orders->pluck('id')->all();
        $slotCounts = empty($orderIds)
            ? collect()
            : DB::table('inpatient_observation_logs')
                ->whereIn('standing_order_id', $orderIds)
                ->select(
                    'standing_order_id',
                    DB::raw("SUM(CASE WHEN task_status = 'DONE' THEN 1 ELSE 0 END) as done_cnt"),
                    DB::raw("SUM(CASE WHEN task_status = 'PENDING' THEN 1 ELSE 0 END) as pending_cnt")
                )
                ->groupBy('standing_order_id')
                ->get()
                ->keyBy('standing_order_id');

        return $orders->map(function ($o) use ($slotCounts) {
            $cnt = $slotCounts->get($o->id);
            return [
                'id' => $o->id,
                'category' => $o->category,
                'instruction' => $o->instruction,
                'dosageNotes' => $o->dosage_notes,
                'billableKind' => $o->billable_kind,
                'productName' => $o->product_name,
                'serviceName' => $o->service_name,
                'billableQty' => (float) $o->billable_qty,
                'intervalHours' => (int) $o->interval_hours,
                'totalDoses' => (int) $o->total_doses,
                'startAt' => Carbon::parse($o->start_at)->toIso8601String(),
                'status' => $o->status,
                'doneCount' => (int) ($cnt->done_cnt ?? 0),
                'pendingCount' => (int) ($cnt->pending_cnt ?? 0),
            ];
        })->values();
    }

    public function storeStandingOrder(Request $request, string $appointmentId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $appt = DB::table('appointments')
            ->where('id', $appointmentId)
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->firstOrFail();

        $validated = $request->validate([
            'category' => ['required', 'in:MEDICATION,FLUID_THERAPY,FEEDING,VITALS,NURSING'],
            'instruction' => ['required', 'string', 'max:255'],
            'dosageNotes' => ['nullable', 'string', 'max:160'],
            'billableKind' => ['nullable', 'in:PRODUCT,SERVICE'],
            'productId' => ['nullable', 'uuid'],
            'serviceId' => ['nullable', 'uuid'],
            'billableQty' => ['nullable', 'numeric', 'gt:0'],
            'intervalHours' => ['required', 'integer', 'min:1', 'max:48'],
            'totalDoses' => ['required', 'integer', 'min:1', 'max:30'],
            'startAt' => ['nullable', 'date'],
        ]);

        $orderId = (string) Str::uuid();
        $startAt = ! empty($validated['startAt']) ? Carbon::parse($validated['startAt']) : now();
        $interval = (int) $validated['intervalHours'];
        $totalDoses = (int) $validated['totalDoses'];

        DB::transaction(function () use ($ctx, $appt, $validated, $orderId, $startAt, $interval, $totalDoses) {
            DB::table('inpatient_standing_orders')->insert([
                'id' => $orderId,
                'tenant_id' => $ctx['tenantId'],
                'appointment_id' => $appt->id,
                'sub_account_id' => $appt->sub_account_id,
                'category' => $validated['category'],
                'instruction' => $validated['instruction'],
                'dosage_notes' => $validated['dosageNotes'] ?? null,
                'billable_kind' => $validated['billableKind'] ?? null,
                'product_id' => ($validated['billableKind'] ?? null) === 'PRODUCT' ? ($validated['productId'] ?? null) : null,
                'service_id' => ($validated['billableKind'] ?? null) === 'SERVICE' ? ($validated['serviceId'] ?? null) : null,
                'billable_qty' => $validated['billableQty'] ?? 1,
                'interval_hours' => $interval,
                'total_doses' => $totalDoses,
                'start_at' => $startAt,
                'status' => 'ACTIVE',
                'created_by' => $ctx['userId'],
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            for ($i = 0; $i < $totalDoses; $i++) {
                $slotTime = $startAt->copy()->addHours($i * $interval);
                DB::table('inpatient_observation_logs')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'appointment_id' => $appt->id,
                    'standing_order_id' => $orderId,
                    'sub_account_id' => $appt->sub_account_id,
                    'scheduled_at' => $slotTime,
                    'category' => $validated['category'],
                    'instruction' => "{$validated['instruction']} (Dosis " . ($i + 1) . "/{$totalDoses})",
                    'dosage_notes' => $validated['dosageNotes'] ?? null,
                    'billable_kind' => $validated['billableKind'] ?? null,
                    'product_id' => ($validated['billableKind'] ?? null) === 'PRODUCT' ? ($validated['productId'] ?? null) : null,
                    'service_id' => ($validated['billableKind'] ?? null) === 'SERVICE' ? ($validated['serviceId'] ?? null) : null,
                    'billable_qty' => $validated['billableQty'] ?? 1,
                    'auto_bill_on_done' => true,
                    'task_status' => 'PENDING',
                    'created_by' => $ctx['userId'],
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }
        });

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'CAL', 'inpatient_standing_orders', $orderId, 'STANDING_ORDER_CREATED', null, [
            'instruction' => $validated['instruction'],
            'intervalHours' => $interval,
            'totalDoses' => $totalDoses,
        ], $request);

        return response()->json([
            'success' => true,
            'data' => ['id' => $orderId, 'generatedSlots' => $totalDoses],
        ], 201);
    }

    public function stopStandingOrder(Request $request, string $appointmentId, string $orderId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $order = DB::table('inpatient_standing_orders')
            ->where('id', $orderId)
            ->where('appointment_id', $appointmentId)
            ->where('tenant_id', $ctx['tenantId'])
            ->firstOrFail();

        $cancelledSlots = 0;
        DB::transaction(function () use ($order, &$cancelledSlots) {
            DB::table('inpatient_standing_orders')->where('id', $order->id)->update([
                'status' => 'STOPPED',
                'stopped_at' => now(),
                'updated_at' => now(),
            ]);

            $cancelledSlots = DB::table('inpatient_observation_logs')
                ->where('standing_order_id', $order->id)
                ->where('task_status', 'PENDING')
                ->delete();
        });

        return response()->json([
            'success' => true,
            'data' => ['status' => 'STOPPED', 'removedPendingSlots' => $cancelledSlots],
        ]);
    }

    // --- 3B. CENTRALIZED WARD NURSE STATION (CROSS-PATIENT MAR TIMELINE) ---

    public function nurseStation(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $locationId = $request->query('locationId');
        $wardZone = $request->query('wardZone');
        $statusFilter = strtoupper((string) $request->query('status', 'ALL'));

        $rows = DB::table('inpatient_observation_logs as iol')
            ->join('appointments as a', 'a.id', '=', 'iol.appointment_id')
            ->join('customers as c', 'c.id', '=', 'a.customer_id')
            ->leftJoin('customer_sub_accounts as sa', 'sa.id', '=', 'a.sub_account_id')
            ->leftJoin('facilities as f', 'f.id', '=', 'a.facility_id')
            ->leftJoin('products as p', 'p.id', '=', 'iol.product_id')
            ->leftJoin('services as s', 's.id', '=', 'iol.service_id')
            ->leftJoin('staff_profiles as sp', 'sp.id', '=', 'iol.completed_by_staff_id')
            ->where('iol.tenant_id', $ctx['tenantId'])
            ->whereNull('a.deleted_at')
            ->where('a.queue_stage', 'INPATIENT')
            ->when($locationId, fn ($q) => $q->where('a.location_id', $locationId))
            ->when($wardZone, fn ($q) => $q->where('f.ward_zone', $wardZone))
            ->select(
                'iol.*',
                'a.id as appointment_id',
                'a.inpatient_alert_flags',
                'c.first_name as cust_first',
                'c.last_name as cust_last',
                'sa.name as patient_name',
                'sa.species',
                'f.name as cage_name',
                'f.ward_zone',
                'p.name as product_name',
                's.name as service_name',
                'sp.first_name as done_first',
                'sp.last_name as done_last',
            )
            ->orderByRaw("CASE WHEN iol.task_status = 'PENDING' THEN 0 ELSE 1 END")
            ->orderBy('iol.scheduled_at')
            ->limit(150)
            ->get();

        $now = now();
        $dueSoonHorizon = now()->addMinutes(90);

        $tasks = $rows->map(function ($r) use ($now, $dueSoonHorizon) {
            $sched = Carbon::parse($r->scheduled_at);
            $urgency = match (true) {
                $r->task_status === 'DONE' => 'DONE',
                $r->task_status === 'SKIPPED' => 'SKIPPED',
                $sched->lt($now) => 'OVERDUE',
                $sched->lte($dueSoonHorizon) => 'DUE_SOON',
                default => 'UPCOMING',
            };

            return [
                'id' => $r->id,
                'appointmentId' => $r->appointment_id,
                'standingOrderId' => $r->standing_order_id,
                'scheduledAt' => $sched->toIso8601String(),
                'urgency' => $urgency,
                'taskStatus' => $r->task_status,
                'category' => $r->category,
                'instruction' => $r->instruction,
                'dosageNotes' => $r->dosage_notes,
                'patientName' => $r->patient_name ?? 'Pasien',
                'species' => $r->species,
                'customerName' => trim("{$r->cust_first} {$r->cust_last}"),
                'cageName' => $r->cage_name ?? 'Belum Ada Kandang',
                'wardZone' => $r->ward_zone ?? 'GENERAL',
                'billableKind' => $r->billable_kind,
                'productName' => $r->product_name,
                'serviceName' => $r->service_name,
                'billableQty' => $r->billable_qty !== null ? (float) $r->billable_qty : 1.0,
                'billedCartItemId' => $r->billed_cart_item_id,
                'completedByName' => $r->done_first ? trim("{$r->done_first} {$r->done_last}") : null,
            ];
        })->values();

        $filteredTasks = match ($statusFilter) {
            'OVERDUE' => $tasks->where('urgency', 'OVERDUE')->values(),
            'ACTIONABLE', 'PENDING' => $tasks->where('taskStatus', 'PENDING')->values(),
            'DONE' => $tasks->where('taskStatus', 'DONE')->values(),
            'SKIPPED' => $tasks->where('taskStatus', 'SKIPPED')->values(),
            default => $tasks,
        };

        return response()->json([
            'success' => true,
            'data' => [
                'kpis' => [
                    'overdueCount' => $tasks->where('urgency', 'OVERDUE')->count(),
                    'dueSoonCount' => $tasks->where('urgency', 'DUE_SOON')->count(),
                    'pendingCount' => $tasks->where('taskStatus', 'PENDING')->count(),
                    'doneCount' => $tasks->where('taskStatus', 'DONE')->count(),
                ],
                'tasks' => $filteredTasks,
            ],
        ]);
    }

    // --- 5A. SHIFT HANDOVER SBAR (PAGI -> SIANG -> MALAM) ---

    public function shiftHandovers(Request $request, string $appointmentId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('appointments')->where('id', $appointmentId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();

        return response()->json([
            'success' => true,
            'data' => self::fetchShiftHandovers($ctx['tenantId'], $appointmentId),
        ]);
    }

    public static function fetchShiftHandovers(string $tenantId, string $appointmentId)
    {
        return DB::table('inpatient_shift_handovers as sh')
            ->leftJoin('staff_profiles as hb', 'hb.id', '=', 'sh.handover_by_staff_id')
            ->leftJoin('staff_profiles as ab', 'ab.id', '=', 'sh.acknowledged_by_staff_id')
            ->where('sh.tenant_id', $tenantId)
            ->where('sh.appointment_id', $appointmentId)
            ->select('sh.*', 'hb.first_name as hb_first', 'hb.last_name as hb_last', 'ab.first_name as ab_first', 'ab.last_name as ab_last')
            ->orderByDesc('sh.created_at')
            ->limit(25)
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'shiftName' => $r->shift_name,
                'situation' => $r->situation,
                'background' => $r->background,
                'assessment' => $r->assessment,
                'recommendation' => $r->recommendation,
                'handoverByName' => $r->hb_first ? trim("{$r->hb_first} {$r->hb_last}") : 'Staf Jaga',
                'acknowledgedByName' => $r->ab_first ? trim("{$r->ab_first} {$r->ab_last}") : null,
                'acknowledgedAt' => $r->acknowledged_at ? Carbon::parse($r->acknowledged_at)->toIso8601String() : null,
                'createdAt' => Carbon::parse($r->created_at)->toIso8601String(),
            ]);
    }

    public function storeShiftHandover(Request $request, string $appointmentId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $appt = DB::table('appointments')->where('id', $appointmentId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();

        $validated = $request->validate([
            'shiftName' => ['required', 'in:PAGI,SIANG,MALAM'],
            'situation' => ['required', 'string', 'max:2000'],
            'background' => ['nullable', 'string', 'max:2000'],
            'assessment' => ['nullable', 'string', 'max:2000'],
            'recommendation' => ['required', 'string', 'max:2000'],
        ]);

        $id = (string) Str::uuid();
        DB::table('inpatient_shift_handovers')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'appointment_id' => $appt->id,
            'shift_name' => $validated['shiftName'],
            'situation' => $validated['situation'],
            'background' => $validated['background'] ?? null,
            'assessment' => $validated['assessment'] ?? null,
            'recommendation' => $validated['recommendation'],
            'handover_by_staff_id' => $ctx['staffId'],
            'created_at' => now(),
        ]);

        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function acknowledgeShiftHandover(Request $request, string $appointmentId, string $handoverId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $updated = DB::table('inpatient_shift_handovers')
            ->where('id', $handoverId)
            ->where('appointment_id', $appointmentId)
            ->where('tenant_id', $ctx['tenantId'])
            ->update([
                'acknowledged_by_staff_id' => $ctx['staffId'],
                'acknowledged_at' => now(),
            ]);

        if (! $updated) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Operan shift tidak ditemukan']], 404);
        }

        return response()->json(['success' => true, 'data' => ['acknowledged' => true]]);
    }

    // --- 5B. DAILY OWNER PROGRESS REPORT + 1-CLICK WHATSAPP DISPATCH ---

    public function dailyReports(Request $request, string $appointmentId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('appointments')->where('id', $appointmentId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();

        return response()->json([
            'success' => true,
            'data' => self::fetchDailyReports($ctx['tenantId'], $appointmentId),
        ]);
    }

    public static function fetchDailyReports(string $tenantId, string $appointmentId)
    {
        return DB::table('inpatient_daily_reports as idr')
            ->leftJoin('staff_profiles as sp', 'sp.id', '=', 'idr.created_by_staff_id')
            ->where('idr.tenant_id', $tenantId)
            ->where('idr.appointment_id', $appointmentId)
            ->select('idr.*', 'sp.first_name as st_first', 'sp.last_name as st_last')
            ->orderByDesc('idr.report_date')
            ->orderByDesc('idr.created_at')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'reportDate' => $r->report_date,
                'reportPeriod' => $r->report_period,
                'moodStatus' => $r->mood_status,
                'appetiteStatus' => $r->appetite_status,
                'temperatureC' => $r->temperature_c !== null ? (float) $r->temperature_c : null,
                'weightKg' => $r->weight_kg !== null ? (float) $r->weight_kg : null,
                'summaryText' => $r->summary_text,
                'photoUrl' => $r->photo_url,
                'sentViaWhatsapp' => (bool) $r->sent_via_whatsapp,
                'authorName' => $r->st_first ? trim("{$r->st_first} {$r->st_last}") : 'Tim Medis',
                'createdAt' => Carbon::parse($r->created_at)->toIso8601String(),
            ]);
    }

    public function storeDailyReport(
        Request $request,
        string $appointmentId,
        OutboundMessagingService $dispatcher,
        MediaStorageService $storage,
        InpatientBillingService $billing,
    ): JsonResponse {
        $ctx = $request->attributes->get('authContext');
        $appt = DB::table('appointments as a')
            ->join('customers as c', 'c.id', '=', 'a.customer_id')
            ->leftJoin('customer_sub_accounts as sa', 'sa.id', '=', 'a.sub_account_id')
            ->where('a.id', $appointmentId)
            ->where('a.tenant_id', $ctx['tenantId'])
            ->whereNull('a.deleted_at')
            ->select('a.*', 'c.first_name as cust_first', 'c.last_name as cust_last', 'sa.name as pet_name')
            ->firstOrFail();

        $validated = $request->validate([
            'reportDate' => ['nullable', 'date'],
            'reportPeriod' => ['required', 'in:PAGI,SORE,MALAM'],
            'moodStatus' => ['nullable', 'string', 'max:60'],
            'appetiteStatus' => ['nullable', 'in:NORMAL,LOW,NONE,ASSISTED'],
            'temperatureC' => ['nullable', 'numeric', 'min:25', 'max:46'],
            'weightKg' => ['nullable', 'numeric', 'min:0', 'max:999'],
            'summaryText' => ['required', 'string', 'max:2000'],
            'photoUrl' => ['nullable', 'string', 'max:500'],
            'photo' => ['nullable', 'file', 'max:10240'],
            'sendWhatsApp' => ['nullable'],
            'includeRunningBill' => ['nullable'],
        ]);

        $photoUrl = $validated['photoUrl'] ?? null;
        if ($request->hasFile('photo')) {
            try {
                $stored = $storage->storeUploadedFile($request->file('photo'), $ctx['tenantId'], 'inpatient-daily');
                $photoUrl = $stored['url'];
            } catch (\Throwable $e) {
                return response()->json([
                    'success' => false,
                    'error' => ['code' => 'PHOTO_UPLOAD_FAILED', 'message' => $e->getMessage()],
                ], 502);
            }
        }

        $reportDate = ! empty($validated['reportDate']) ? Carbon::parse($validated['reportDate'])->toDateString() : now()->toDateString();
        $sendWa = filter_var($validated['sendWhatsApp'] ?? false, FILTER_VALIDATE_BOOLEAN);
        $includeBill = filter_var($validated['includeRunningBill'] ?? true, FILTER_VALIDATE_BOOLEAN);

        $dispatchStatus = null;
        $messageId = null;

        if ($sendWa) {
            $ownerName = trim("{$appt->cust_first} {$appt->cust_last}");
            $petName = $appt->pet_name ?: 'Anabul';
            $lines = [
                "Halo {$ownerName}, berikut *Laporan Kondisi Rawat Inap {$validated['reportPeriod']}* untuk *{$petName}* ({$reportDate}):",
                "- Mood/Aktivitas: " . ($validated['moodStatus'] ?? 'Stabil'),
                "- Nafsu Makan: " . ($validated['appetiteStatus'] ?? '-'),
            ];
            if (! empty($validated['temperatureC']) || ! empty($validated['weightKg'])) {
                $lines[] = '- Vital: ' . trim(
                    (! empty($validated['temperatureC']) ? "Suhu {$validated['temperatureC']}°C " : '')
                    . (! empty($validated['weightKg']) ? "Berat {$validated['weightKg']} kg" : '')
                );
            }
            $lines[] = "- Catatan Dokter: {$validated['summaryText']}";
            if ($photoUrl) {
                $lines[] = "- Foto kondisi: {$photoUrl}";
            }
            if ($includeBill) {
                $svcSum = (float) DB::table('appointment_services')->where('appointment_id', $appt->id)->sum('unit_price');
                $cartSum = (float) DB::table('appointment_cart_items')->where('appointment_id', $appt->id)->sum(DB::raw('quantity * unit_price'));
                $deposit = (float) (DB::table('customer_credit_balances')->where('customer_id', $appt->customer_id)->value('balance_amount') ?? 0);
                $fin = $billing->evaluateDepositStatus($svcSum + $cartSum, $deposit, $appt->estimated_cost_ceiling !== null ? (float) $appt->estimated_cost_ceiling : null);
                $lines[] = '- Estimasi Biaya Sementara: Rp ' . number_format($fin['runningBill'], 0, ',', '.') . ' (Deposit: Rp ' . number_format($fin['depositBalance'], 0, ',', '.') . ')';
            }

            $waBody = implode("\n", $lines);
            $subject = "Laporan Rawat Inap {$validated['reportPeriod']} • {$petName}";
            $dispatch = $dispatcher->dispatch($ctx['tenantId'], 'WHATSAPP', $appt->customer_id, $subject, $waBody);
            $dispatchStatus = $dispatch['status'];

            $threadId = (string) Str::uuid();
            $messageId = (string) Str::uuid();
            DB::table('message_threads')->insert([
                'id' => $threadId,
                'tenant_id' => $ctx['tenantId'],
                'category' => 'CUSTOMER',
                'customer_id' => $appt->customer_id,
                'subject' => $subject,
                'last_message_at' => now(),
                'created_at' => now(),
            ]);
            DB::table('messages')->insert([
                'id' => $messageId,
                'tenant_id' => $ctx['tenantId'],
                'thread_id' => $threadId,
                'folder' => 'SENT',
                'direction' => 'OUTBOUND',
                'channel' => 'WHATSAPP',
                'sender_user_id' => $ctx['userId'],
                'recipient_addr' => $dispatch['recipientAddr'],
                'body_text' => $waBody,
                'delivery_status' => $dispatch['status'],
                'external_message_id' => $dispatch['externalId'],
                'error_message' => $dispatch['error'],
                'is_read' => true,
                'sent_at' => $dispatch['status'] === 'SENT' ? now() : null,
                'created_at' => now(),
            ]);
        }

        $reportId = (string) Str::uuid();
        DB::table('inpatient_daily_reports')->insert([
            'id' => $reportId,
            'tenant_id' => $ctx['tenantId'],
            'appointment_id' => $appt->id,
            'sub_account_id' => $appt->sub_account_id,
            'report_date' => $reportDate,
            'report_period' => $validated['reportPeriod'],
            'mood_status' => $validated['moodStatus'] ?? null,
            'appetite_status' => $validated['appetiteStatus'] ?? null,
            'temperature_c' => $validated['temperatureC'] ?? null,
            'weight_kg' => $validated['weightKg'] ?? null,
            'summary_text' => $validated['summaryText'],
            'photo_url' => $photoUrl,
            'sent_via_whatsapp' => $sendWa && $dispatchStatus === 'SENT',
            'message_id' => $messageId,
            'created_by_staff_id' => $ctx['staffId'],
            'created_at' => now(),
        ]);

        return response()->json([
            'success' => true,
            'data' => [
                'id' => $reportId,
                'photoUrl' => $photoUrl,
                'sentViaWhatsapp' => $sendWa && $dispatchStatus === 'SENT',
                'whatsappStatus' => $dispatchStatus,
            ],
        ], 201);
    }

    // --- 6. PAKET PEMULANGAN PASIEN (DISCHARGE SUMMARY + TAKE-HOME MEDS + CONTROL REMINDER) ---

    public function dischargePackage(Request $request, string $appointmentId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('appointments')->where('id', $appointmentId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();

        return response()->json([
            'success' => true,
            'data' => self::fetchDischargeSummary($ctx['tenantId'], $appointmentId),
        ]);
    }

    public static function fetchDischargeSummary(string $tenantId, string $appointmentId): ?array
    {
        $row = DB::table('inpatient_discharge_summaries as ids')
            ->leftJoin('staff_profiles as sp', 'sp.id', '=', 'ids.discharged_by_staff_id')
            ->where('ids.tenant_id', $tenantId)
            ->where('ids.appointment_id', $appointmentId)
            ->select('ids.*', 'sp.first_name as dr_first', 'sp.last_name as dr_last', 'sp.registration_number as dr_str')
            ->first();

        if (! $row) {
            return null;
        }

        return [
            'id' => $row->id,
            'summaryNumber' => $row->summary_number,
            'dischargeCondition' => $row->discharge_condition,
            'finalDiagnosis' => $row->final_diagnosis,
            'hospitalCourse' => $row->hospital_course,
            'homeCareInstructions' => $row->home_care_instructions,
            'dietRestrictions' => $row->diet_restrictions,
            'followUpDate' => $row->follow_up_date,
            'takeHomeMeds' => $row->take_home_meds_json ? json_decode($row->take_home_meds_json, true) : [],
            'dischargedByName' => $row->dr_first ? trim("{$row->dr_first} {$row->dr_last}") : 'Dokter Klinik',
            'dischargedByStr' => $row->dr_str,
            'dischargedAt' => Carbon::parse($row->discharged_at)->toIso8601String(),
        ];
    }

    public function executeDischargePackage(Request $request, string $appointmentId, InpatientBillingService $billing): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $appt = DB::table('appointments')
            ->where('id', $appointmentId)
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->firstOrFail();

        $validated = $request->validate([
            'dischargeCondition' => ['required', 'in:RECOVERED,IMPROVED,STABLE_HOME_CARE,REFERRED'],
            'finalDiagnosis' => ['required', 'string', 'max:255'],
            'hospitalCourse' => ['nullable', 'string', 'max:4000'],
            'homeCareInstructions' => ['required', 'string', 'max:4000'],
            'dietRestrictions' => ['nullable', 'string', 'max:1000'],
            'followUpDate' => ['nullable', 'date'],
            'reminderChannel' => ['nullable', 'in:WHATSAPP,EMAIL,SMS,IN_APP'],
            'sendToPayment' => ['nullable', 'boolean'],
            'takeHomeMeds' => ['nullable', 'array'],
            'takeHomeMeds.*.productId' => ['required_with:takeHomeMeds', 'uuid'],
            'takeHomeMeds.*.quantity' => ['required_with:takeHomeMeds', 'numeric', 'gt:0'],
            'takeHomeMeds.*.dosageInstruction' => ['required_with:takeHomeMeds', 'string', 'max:255'],
        ]);

        // Accrue final daily cage fees through discharge day before transitioning out
        $billing->accrueDailyCageCharges($ctx['tenantId'], $appt->id);

        $existingSummary = DB::table('inpatient_discharge_summaries')
            ->where('appointment_id', $appt->id)
            ->where('tenant_id', $ctx['tenantId'])
            ->first();

        $summaryId = $existingSummary->id ?? (string) Str::uuid();
        $summaryNo = $existingSummary->summary_number ?? ('DSCH-' . now()->format('Ymd') . '-' . strtoupper(Str::random(4)));
        $medSnapshots = [];
        $nextStage = 'DONE';
        $rxId = null;

        DB::transaction(function () use (
            $ctx,
            $appt,
            $validated,
            $summaryId,
            $summaryNo,
            &$medSnapshots,
            &$nextStage,
            &$rxId
        ) {
            $takeHomeMeds = $validated['takeHomeMeds'] ?? [];
            if (! empty($takeHomeMeds)) {
                $rxId = (string) Str::uuid();
                $rxNumber = 'RX-PLG-' . strtoupper(Str::random(5));
                DB::table('prescription_records')->insert([
                    'id' => $rxId,
                    'tenant_id' => $ctx['tenantId'],
                    'location_id' => $appt->location_id,
                    'customer_id' => $appt->customer_id,
                    'sub_account_id' => $appt->sub_account_id,
                    'appointment_id' => $appt->id,
                    'prescriber_staff_id' => $ctx['staffId'] ?? $appt->lead_doctor_id ?? $appt->staff_id,
                    'rx_number' => $rxNumber,
                    'status' => 'SIGNED',
                    'signed_at' => now(),
                    'notes' => 'Obat Pulang Rawat Inap (' . $summaryNo . ')',
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);

                foreach ($takeHomeMeds as $med) {
                    $prd = DB::table('products')
                        ->where('id', $med['productId'])
                        ->where('tenant_id', $ctx['tenantId'])
                        ->whereNull('deleted_at')
                        ->firstOrFail();
                    $qty = (float) $med['quantity'];

                    DB::table('prescription_items')->insert([
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $ctx['tenantId'],
                        'prescription_id' => $rxId,
                        'product_id' => $prd->id,
                        'quantity' => $qty,
                        'dosage_instruction' => $med['dosageInstruction'],
                        'is_psychotropic' => (bool) ($prd->is_psychotropic ?? false),
                    ]);

                    DB::table('appointment_cart_items')->insert([
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $ctx['tenantId'],
                        'appointment_id' => $appt->id,
                        'item_kind' => 'PRODUCT',
                        'service_id' => null,
                        'product_id' => $prd->id,
                        'description' => "{$prd->name} [Obat Pulang: {$med['dosageInstruction']}]",
                        'quantity' => $qty,
                        'unit_price' => (float) $prd->sell_price,
                        'is_prescribed' => true,
                        'is_dispensed' => false,
                        'stock_deducted' => false,
                        'source_ref_type' => 'DISCHARGE_MED',
                        'source_ref_id' => $summaryId,
                        'created_at' => now(),
                    ]);

                    $medSnapshots[] = [
                        'productId' => $prd->id,
                        'productName' => $prd->name,
                        'unitName' => $prd->unit_name,
                        'quantity' => $qty,
                        'dosageInstruction' => $med['dosageInstruction'],
                    ];
                }
            }

            DB::table('inpatient_discharge_summaries')->updateOrInsert(
                ['appointment_id' => $appt->id],
                [
                    'id' => $summaryId,
                    'tenant_id' => $ctx['tenantId'],
                    'customer_id' => $appt->customer_id,
                    'sub_account_id' => $appt->sub_account_id,
                    'summary_number' => $summaryNo,
                    'discharge_condition' => $validated['dischargeCondition'],
                    'final_diagnosis' => $validated['finalDiagnosis'],
                    'hospital_course' => $validated['hospitalCourse'] ?? null,
                    'home_care_instructions' => $validated['homeCareInstructions'],
                    'diet_restrictions' => $validated['dietRestrictions'] ?? null,
                    'follow_up_date' => $validated['followUpDate'] ?? null,
                    'take_home_meds_json' => ! empty($medSnapshots) ? json_encode($medSnapshots) : null,
                    'discharged_by_staff_id' => $ctx['staffId'] ?? $appt->lead_doctor_id,
                    'discharged_at' => now(),
                    'created_at' => now(),
                ]
            );

            if (! empty($validated['followUpDate'])) {
                $petName = $appt->sub_account_id
                    ? (DB::table('customer_sub_accounts')->where('id', $appt->sub_account_id)->value('name') ?: 'Pasien')
                    : 'Pasien';

                DB::table('customer_reminders')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'customer_id' => $appt->customer_id,
                    'sub_account_id' => $appt->sub_account_id,
                    'title' => "Kontrol Pasca Rawat Inap ({$petName})",
                    'due_date' => $validated['followUpDate'],
                    'channel' => $validated['reminderChannel'] ?? 'WHATSAPP',
                    'status' => 'SCHEDULED',
                    'notes' => $validated['homeCareInstructions'],
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }

            $hasUndispensedRx = DB::table('appointment_cart_items')
                ->where('appointment_id', $appt->id)
                ->where('is_prescribed', true)
                ->where('is_dispensed', false)
                ->exists();

            $goPayment = (bool) ($validated['sendToPayment'] ?? true) && ! (bool) ($appt->is_no_sale_required ?? false);
            $nextStage = $hasUndispensedRx ? 'DISPENSE' : ($goPayment ? 'PAYMENT' : 'DONE');

            $apptUpdate = [
                'queue_stage' => $nextStage,
                'inpatient_discharged_at' => $appt->inpatient_discharged_at ?? now(),
                'inpatient_diagnosis' => $validated['finalDiagnosis'],
                'diagnosis_text' => $validated['finalDiagnosis'],
                'follow_up_date' => $validated['followUpDate'] ?? $appt->follow_up_date,
                'updated_at' => now(),
            ];

            if ($nextStage === 'DONE') {
                $apptUpdate['completed_at'] = now();
                $apptUpdate['status'] = 'COMPLETED';
            }

            DB::table('appointments')->where('id', $appt->id)->update($apptUpdate);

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
        });

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'CAL', 'appointments', $appt->id, 'INPATIENT_DISCHARGE_PACKAGE', null, [
            'summaryNumber' => $summaryNo,
            'nextStage' => $nextStage,
            'takeHomeMedsCount' => count($medSnapshots),
        ], $request);

        return response()->json([
            'success' => true,
            'data' => [
                'id' => $summaryId,
                'summaryNumber' => $summaryNo,
                'nextQueueStage' => $nextStage,
                'prescriptionId' => $rxId,
                'summary' => self::fetchDischargeSummary($ctx['tenantId'], $appt->id),
            ],
        ], 201);
    }
}

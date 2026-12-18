<?php

namespace App\Domains\LOC\Controllers;

use App\Domains\IAM\Services\AuditLogger;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class LocationQueueController extends Controller
{
    public function locations(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('locations')
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->orderBy('name')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'code' => $r->code,
                'name' => $r->name,
                'locationType' => $r->location_type,
                'addressLine' => $r->address_line,
                'city' => $r->city,
                'phone' => $r->phone,
                'email' => $r->email,
                'status' => $r->status,
            ]);

        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeLocation(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'code' => ['required', 'string', 'max:30'],
            'name' => ['required', 'string', 'max:150'],
            'locationType' => ['required', 'in:CLINIC,BRANCH,MOBILE_OFFSITE,WAREHOUSE'],
            'addressLine' => ['nullable', 'string'],
            'city' => ['nullable', 'string', 'max:100'],
            'phone' => ['nullable', 'string', 'max:40'],
            'email' => ['nullable', 'email', 'max:255'],
        ]);

        $id = (string) Str::uuid();
        DB::table('locations')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'code' => $validated['code'],
            'name' => $validated['name'],
            'location_type' => $validated['locationType'],
            'address_line' => $validated['addressLine'] ?? null,
            'city' => $validated['city'] ?? null,
            'phone' => $validated['phone'] ?? null,
            'email' => $validated['email'] ?? null,
            'status' => 'ACTIVE',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function updateLocation(Request $request, string $locationId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'code' => ['required', 'string', 'max:30'],
            'name' => ['required', 'string', 'max:150'],
            'locationType' => ['required', 'in:CLINIC,BRANCH,MOBILE_OFFSITE,WAREHOUSE'],
            'addressLine' => ['nullable', 'string'],
            'city' => ['nullable', 'string', 'max:100'],
            'phone' => ['nullable', 'string', 'max:40'],
            'email' => ['nullable', 'email', 'max:255'],
            'status' => ['required', 'in:ACTIVE,INACTIVE'],
        ]);

        $updated = DB::table('locations')
            ->where('id', $locationId)
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->update([
                'code' => $validated['code'],
                'name' => $validated['name'],
                'location_type' => $validated['locationType'],
                'address_line' => $validated['addressLine'] ?? null,
                'city' => $validated['city'] ?? null,
                'phone' => $validated['phone'] ?? null,
                'email' => $validated['email'] ?? null,
                'status' => $validated['status'],
                'updated_at' => now(),
            ]);

        if (! $updated) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Lokasi tidak ditemukan']], 404);
        }

        return response()->json(['success' => true, 'data' => ['id' => $locationId]]);
    }

    public function destroyLocation(Request $request, string $locationId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $deleted = DB::table('locations')
            ->where('id', $locationId)
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->update(['deleted_at' => now(), 'updated_at' => now()]);

        if (! $deleted) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Lokasi tidak ditemukan']], 404);
        }

        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    // --- FACILITIES CRUD ---
    public function facilities(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $locationId = $request->query('locationId');
        $rows = DB::table('facilities as f')
            ->join('locations as l', 'l.id', '=', 'f.location_id')
            ->where('f.tenant_id', $ctx['tenantId'])
            ->whereNull('f.deleted_at')
            ->when($locationId, fn ($q) => $q->where('f.location_id', $locationId))
            ->select('f.*', 'l.name as location_name')
            ->orderBy('f.name')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'locationId' => $r->location_id,
                'locationName' => $r->location_name,
                'name' => $r->name,
                'facilityType' => $r->facility_type,
                'wardZone' => $r->ward_zone ?? 'GENERAL',
                'cageStatus' => $r->cage_status ?? 'AVAILABLE',
                'dailyRate' => (float) ($r->daily_rate ?? 0),
                'billingServiceId' => $r->billing_service_id ?? null,
                'lastSterilizedAt' => $r->last_sterilized_at ?? null,
                'capacity' => (int) $r->capacity,
                'unitLabel' => $r->unit_label,
                'status' => $r->status,
            ]);

        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeFacility(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'locationId' => ['required', 'uuid'],
            'name' => ['required', 'string', 'max:120'],
            'facilityType' => ['required', 'in:ROOM,INPATIENT_CAGE,OPERATING_THEATER,EQUIPMENT,GROOMING_STATION'],
            'wardZone' => ['nullable', 'in:GENERAL,ICU,ISOLATION,BOARDING'],
            'dailyRate' => ['nullable', 'numeric', 'min:0'],
            'billingServiceId' => ['nullable', 'uuid'],
            'capacity' => ['required', 'integer', 'min:1'],
            'unitLabel' => ['nullable', 'string', 'max:40'],
        ]);

        $id = (string) Str::uuid();
        DB::table('facilities')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'location_id' => $validated['locationId'],
            'name' => $validated['name'],
            'facility_type' => $validated['facilityType'],
            'ward_zone' => $validated['wardZone'] ?? 'GENERAL',
            'cage_status' => 'AVAILABLE',
            'daily_rate' => $validated['dailyRate'] ?? 0,
            'billing_service_id' => $validated['billingServiceId'] ?? null,
            'capacity' => $validated['capacity'],
            'unit_label' => $validated['unitLabel'] ?? 'Slot',
            'status' => 'ACTIVE',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function updateFacility(Request $request, string $facilityId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'locationId' => ['required', 'uuid'],
            'name' => ['required', 'string', 'max:120'],
            'facilityType' => ['required', 'in:ROOM,INPATIENT_CAGE,OPERATING_THEATER,EQUIPMENT,GROOMING_STATION'],
            'wardZone' => ['nullable', 'in:GENERAL,ICU,ISOLATION,BOARDING'],
            'cageStatus' => ['nullable', 'in:AVAILABLE,OCCUPIED,STERILIZATION,MAINTENANCE'],
            'dailyRate' => ['nullable', 'numeric', 'min:0'],
            'billingServiceId' => ['nullable', 'uuid'],
            'capacity' => ['required', 'integer', 'min:1'],
            'unitLabel' => ['nullable', 'string', 'max:40'],
            'status' => ['required', 'in:ACTIVE,MAINTENANCE,INACTIVE'],
        ]);

        $existing = DB::table('facilities')->where('id', $facilityId)->where('tenant_id', $ctx['tenantId'])->firstOrFail();

        DB::table('facilities')
            ->where('id', $facilityId)
            ->where('tenant_id', $ctx['tenantId'])
            ->update([
                'location_id' => $validated['locationId'],
                'name' => $validated['name'],
                'facility_type' => $validated['facilityType'],
                'ward_zone' => $validated['wardZone'] ?? ($existing->ward_zone ?? 'GENERAL'),
                'cage_status' => $validated['cageStatus'] ?? ($validated['status'] === 'MAINTENANCE' ? 'MAINTENANCE' : ($existing->cage_status ?? 'AVAILABLE')),
                'daily_rate' => array_key_exists('dailyRate', $validated) ? ($validated['dailyRate'] ?? 0) : ($existing->daily_rate ?? 0),
                'billing_service_id' => array_key_exists('billingServiceId', $validated) ? $validated['billingServiceId'] : ($existing->billing_service_id ?? null),
                'capacity' => $validated['capacity'],
                'unit_label' => $validated['unitLabel'] ?? 'Slot',
                'status' => $validated['status'],
                'updated_at' => now(),
            ]);

        return response()->json(['success' => true, 'data' => ['id' => $facilityId]]);
    }

    public function destroyFacility(Request $request, string $facilityId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('facilities')
            ->where('id', $facilityId)
            ->where('tenant_id', $ctx['tenantId'])
            ->update(['deleted_at' => now(), 'updated_at' => now()]);

        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    // --- CLOSED DATES CRUD ---
    public function closedDates(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('closed_dates as cd')
            ->leftJoin('locations as l', 'l.id', '=', 'cd.location_id')
            ->leftJoin('facilities as f', 'f.id', '=', 'cd.facility_id')
            ->where('cd.tenant_id', $ctx['tenantId'])
            ->whereNull('cd.deleted_at')
            ->select('cd.*', 'l.name as location_name', 'f.name as facility_name')
            ->orderByDesc('cd.start_at')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'locationId' => $r->location_id,
                'locationName' => $r->location_name ?? 'Semua Lokasi',
                'facilityId' => $r->facility_id,
                'facilityName' => $r->facility_name,
                'title' => $r->title,
                'startAt' => $r->start_at,
                'endAt' => $r->end_at,
                'isAllDay' => (bool) $r->is_all_day,
                'reason' => $r->reason,
            ]);

        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeClosedDate(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'locationId' => ['nullable', 'uuid'],
            'facilityId' => ['nullable', 'uuid'],
            'title' => ['required', 'string', 'max:150'],
            'startAt' => ['required', 'date'],
            'endAt' => ['required', 'date', 'after:startAt'],
            'isAllDay' => ['nullable', 'boolean'],
            'reason' => ['nullable', 'string'],
        ]);

        $id = (string) Str::uuid();
        DB::table('closed_dates')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'location_id' => $validated['locationId'] ?? null,
            'facility_id' => $validated['facilityId'] ?? null,
            'title' => $validated['title'],
            'start_at' => $validated['startAt'],
            'end_at' => $validated['endAt'],
            'is_all_day' => $validated['isAllDay'] ?? true,
            'reason' => $validated['reason'] ?? null,
            'created_by' => $ctx['userId'],
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroyClosedDate(Request $request, string $closedDateId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('closed_dates')
            ->where('id', $closedDateId)
            ->where('tenant_id', $ctx['tenantId'])
            ->update(['deleted_at' => now(), 'updated_at' => now()]);

        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    // --- STATIC DATA CRUD ---
    public function staticData(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $moduleKey = $request->query('moduleKey');

        $rows = DB::table('static_data_items')
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->when($moduleKey, fn ($q) => $q->where('module_key', $moduleKey))
            ->orderBy('module_key')
            ->orderBy('item_type')
            ->orderBy('sort_order')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'moduleKey' => $r->module_key,
                'itemType' => $r->item_type,
                'name' => $r->name,
                'description' => $r->description,
                'isActive' => (bool) $r->is_active,
            ]);

        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeStaticData(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'moduleKey' => ['required', 'in:PROMOTION,SERVICE,PRODUCT,LOCATION,CLIENT,STAFF,FINANCE'],
            'itemType' => ['required', 'string', 'max:60'],
            'name' => ['required', 'string', 'max:150'],
            'description' => ['nullable', 'string'],
        ]);

        $id = (string) Str::uuid();
        DB::table('static_data_items')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'module_key' => $validated['moduleKey'],
            'item_type' => strtoupper($validated['itemType']),
            'name' => $validated['name'],
            'description' => $validated['description'] ?? null,
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroyStaticData(Request $request, string $staticId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('static_data_items')
            ->where('id', $staticId)
            ->where('tenant_id', $ctx['tenantId'])
            ->update(['deleted_at' => now(), 'is_active' => false, 'updated_at' => now()]);

        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    // --- QUEUE BOARD ---
    public function queueBoard(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $locationId = $request->query('locationId');
        $queueDate = $request->query('queueDate', now()->toDateString());

        $query = DB::table('queue_tokens as qt')
            ->join('customers as c', 'c.id', '=', 'qt.customer_id')
            ->leftJoin('customer_sub_accounts as sa', 'sa.id', '=', 'qt.sub_account_id')
            ->where('qt.tenant_id', $ctx['tenantId'])
            ->where('qt.queue_date', $queueDate);

        if ($locationId) {
            $query->where('qt.location_id', $locationId);
        }

        $rows = $query
            ->select('qt.*', 'c.first_name', 'c.last_name', 'sa.name as patient_name', 'sa.species')
            ->orderBy('qt.sequence_no')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'displayCode' => $r->display_code,
                'laneName' => $r->lane_name,
                'customerName' => trim("{$r->first_name} {$r->last_name}"),
                'patientName' => $r->patient_name,
                'species' => $r->species,
                'counterLabel' => $r->counter_label,
                'status' => $r->status,
                'checkedInAt' => $r->checked_in_at,
                'calledAt' => $r->called_at,
            ]);

        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function issueToken(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'locationId' => ['required', 'uuid'],
            'customerId' => ['required', 'uuid'],
            'subAccountId' => ['nullable', 'uuid'],
            'appointmentId' => ['nullable', 'uuid'],
            'laneName' => ['required', 'in:CONSULTATION,GROOMING,PAYMENT'],
        ]);

        $token = DB::transaction(function () use ($ctx, $validated) {
            $today = now()->toDateString();
            $cfg = DB::table('queue_configs')->where('tenant_id', $ctx['tenantId'])->where('location_id', $validated['locationId'])->first();
            $prefix = match ($validated['laneName']) {
                'GROOMING' => 'G',
                'PAYMENT' => 'P',
                default => ($cfg?->queue_prefix ?: 'A'),
            };
            $lastSeq = (int) DB::table('queue_tokens')
                ->where('tenant_id', $ctx['tenantId'])
                ->where('location_id', $validated['locationId'])
                ->where('queue_date', $today)
                ->where('token_prefix', $prefix)
                ->max('sequence_no');

            $nextSeq = $lastSeq + 1;
            $displayCode = sprintf('%s-%03d', $prefix, $nextSeq);
            $id = (string) Str::uuid();

            DB::table('queue_tokens')->insert([
                'id' => $id,
                'tenant_id' => $ctx['tenantId'],
                'location_id' => $validated['locationId'],
                'appointment_id' => $validated['appointmentId'] ?? null,
                'customer_id' => $validated['customerId'],
                'sub_account_id' => $validated['subAccountId'] ?? null,
                'queue_date' => $today,
                'lane_name' => $validated['laneName'],
                'token_prefix' => $prefix,
                'sequence_no' => $nextSeq,
                'display_code' => $displayCode,
                'status' => 'WAITING',
                'checked_in_at' => now(),
            ]);

            return ['id' => $id, 'displayCode' => $displayCode, 'status' => 'WAITING'];
        });

        return response()->json(['success' => true, 'data' => $token], 201);
    }

    public function transitionToken(Request $request, string $tokenId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'action' => ['required', 'in:CALL,START_SERVICE,READY_PAYMENT,COMPLETE,SKIP,CANCEL'],
            'counterLabel' => ['nullable', 'string', 'max:40'],
        ]);

        $row = DB::table('queue_tokens')
            ->where('id', $tokenId)
            ->where('tenant_id', $ctx['tenantId'])
            ->first();

        if (! $row) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Token antrean tidak ditemukan']], 404);
        }

        $nextStatus = match ($validated['action']) {
            'CALL' => 'CALLED',
            'START_SERVICE' => 'IN_SERVICE',
            'READY_PAYMENT' => 'READY_FOR_PAYMENT',
            'COMPLETE' => 'COMPLETED',
            'SKIP' => 'SKIPPED',
            'CANCEL' => 'CANCELLED',
        };

        $update = ['status' => $nextStatus];
        if ($nextStatus === 'CALLED') {
            $update['called_at'] = now();
            $update['called_by_staff_id'] = $ctx['staffId'];
            $update['counter_label'] = $validated['counterLabel'] ?? $row->counter_label ?? 'Poli 1';
        }
        if ($nextStatus === 'COMPLETED') {
            $update['completed_at'] = now();
        }

        DB::table('queue_tokens')->where('id', $tokenId)->update($update);

        $fresh = DB::table('queue_tokens as qt')
            ->join('customers as c', 'c.id', '=', 'qt.customer_id')
            ->leftJoin('customer_sub_accounts as sa', 'sa.id', '=', 'qt.sub_account_id')
            ->where('qt.id', $tokenId)
            ->select('qt.*', 'c.first_name', 'c.last_name', 'sa.name as patient_name', 'sa.species')
            ->first();

        return response()->json([
            'success' => true,
            'data' => [
                'id' => $fresh->id,
                'displayCode' => $fresh->display_code,
                'laneName' => $fresh->lane_name,
                'customerName' => trim("{$fresh->first_name} {$fresh->last_name}"),
                'patientName' => $fresh->patient_name,
                'species' => $fresh->species,
                'counterLabel' => $fresh->counter_label,
                'status' => $fresh->status,
                'checkedInAt' => $fresh->checked_in_at,
                'calledAt' => $fresh->called_at,
            ],
        ]);
    }

    // --- QUEUE CONFIGS PER LOCATION ---
    public function queueConfigs(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('locations as l')
            ->leftJoin('queue_configs as qc', function ($j) use ($ctx) {
                $j->on('qc.location_id', '=', 'l.id')->where('qc.tenant_id', '=', $ctx['tenantId']);
            })
            ->where('l.tenant_id', $ctx['tenantId'])
            ->whereNull('l.deleted_at')
            ->select('l.id as location_id', 'l.name as location_name', 'qc.id as config_id', 'qc.queue_prefix', 'qc.service_lanes', 'qc.sound_enabled', 'qc.display_welcome_text', 'qc.auto_call_next')
            ->orderBy('l.name')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->config_id,
                'locationId' => $r->location_id,
                'locationName' => $r->location_name,
                'queuePrefix' => $r->queue_prefix ?? 'A',
                'serviceLanes' => json_decode($r->service_lanes ?? '["CONSULTATION","GROOMING","PAYMENT"]', true),
                'soundEnabled' => $r->sound_enabled !== null ? (bool) $r->sound_enabled : true,
                'displayWelcomeText' => $r->display_welcome_text ?? 'Selamat Datang di Klinik Assya',
                'autoCallNext' => $r->auto_call_next !== null ? (bool) $r->auto_call_next : false,
            ]);

        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function upsertQueueConfig(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'locationId' => ['required', 'uuid'],
            'queuePrefix' => ['required', 'string', 'max:10'],
            'serviceLanes' => ['nullable', 'array'],
            'soundEnabled' => ['required', 'boolean'],
            'displayWelcomeText' => ['nullable', 'string', 'max:255'],
            'autoCallNext' => ['required', 'boolean'],
        ]);

        DB::table('locations')->where('id', $validated['locationId'])->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();

        $existing = DB::table('queue_configs')->where('tenant_id', $ctx['tenantId'])->where('location_id', $validated['locationId'])->first();
        $payload = [
            'queue_prefix' => strtoupper($validated['queuePrefix']),
            'service_lanes' => json_encode($validated['serviceLanes'] ?? ['CONSULTATION', 'GROOMING', 'PAYMENT']),
            'sound_enabled' => $validated['soundEnabled'],
            'display_welcome_text' => $validated['displayWelcomeText'] ?? null,
            'auto_call_next' => $validated['autoCallNext'],
            'updated_by' => $ctx['userId'],
            'updated_at' => now(),
        ];

        if ($existing) {
            DB::table('queue_configs')->where('id', $existing->id)->update($payload);
            $id = $existing->id;
        } else {
            $id = (string) Str::uuid();
            DB::table('queue_configs')->insert(array_merge($payload, [
                'id' => $id,
                'tenant_id' => $ctx['tenantId'],
                'location_id' => $validated['locationId'],
                'created_at' => now(),
            ]));
        }

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'LOC', 'queue_configs', $id, 'CONFIGURE', null, $validated, $request);
        return response()->json(['success' => true, 'data' => ['id' => $id, 'queuePrefix' => strtoupper($validated['queuePrefix'])]]);
    }
}

<?php

namespace App\Domains\CAL\Controllers;

use App\Domains\CAL\Services\InpatientBillingService;
use App\Domains\IAM\Services\AuditLogger;
use App\Domains\INT\Services\MediaStorageService;
use App\Domains\INV\Services\StockGuardService;
use App\Http\Controllers\Controller;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Veterinary clinical features (Jalur 2):
 * - Vaccination & Digital Pet Health Book + Vaccine Certificate
 * - Inpatient Observation & Hourly Treatment Sheet
 * - Medical Lab / Radiology / Ultrasound Attachments
 */
class VetClinicalController extends Controller
{
    // --- 1. KARTU VAKSINASI & BUKU KESEHATAN DIGITAL HEWAN ---

    public function vaccinations(Request $request, string $subAccountId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $pet = DB::table('customer_sub_accounts as sa')
            ->join('customers as c', 'c.id', '=', 'sa.customer_id')
            ->where('sa.id', $subAccountId)
            ->where('sa.tenant_id', $ctx['tenantId'])
            ->whereNull('sa.deleted_at')
            ->select('sa.*', 'c.first_name as owner_first', 'c.last_name as owner_last')
            ->firstOrFail();

        $rows = DB::table('patient_vaccinations as pv')
            ->leftJoin('staff_profiles as sp', 'sp.id', '=', 'pv.administered_by_staff_id')
            ->leftJoin('products as p', 'p.id', '=', 'pv.product_id')
            ->where('pv.tenant_id', $ctx['tenantId'])
            ->where('pv.sub_account_id', $pet->id)
            ->select(
                'pv.*',
                'sp.first_name as vet_first',
                'sp.last_name as vet_last',
                'sp.registration_number as vet_str',
                'p.name as product_name',
            )
            ->orderByDesc('pv.administered_date')
            ->orderByDesc('pv.created_at')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'recordKind' => $r->record_kind,
                'vaccineName' => $r->vaccine_name,
                'productId' => $r->product_id,
                'productName' => $r->product_name,
                'batchNumber' => $r->batch_number,
                'doseText' => $r->dose_text,
                'weightKg' => $r->weight_kg !== null ? (float) $r->weight_kg : null,
                'temperatureC' => $r->temperature_c !== null ? (float) $r->temperature_c : null,
                'administeredDate' => $r->administered_date,
                'nextDueDate' => $r->next_due_date,
                'certificateNo' => $r->certificate_no,
                'notes' => $r->notes,
                'vetName' => $r->vet_first ? trim("{$r->vet_first} {$r->vet_last}") : '-',
                'vetRegistrationNo' => $r->vet_str,
                'isDueSoon' => $r->next_due_date ? Carbon::parse($r->next_due_date)->lte(now()->addDays(7)) : false,
            ]);

        return response()->json([
            'success' => true,
            'data' => [
                'patient' => [
                    'id' => $pet->id,
                    'code' => $pet->sub_account_code,
                    'name' => $pet->name,
                    'species' => $pet->species,
                    'breed' => $pet->breed,
                    'gender' => $pet->gender,
                    'ownerName' => trim("{$pet->owner_first} {$pet->owner_last}"),
                ],
                'records' => $rows,
            ],
        ]);
    }

    public function storeVaccination(Request $request, string $subAccountId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $pet = DB::table('customer_sub_accounts')
            ->where('id', $subAccountId)
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->firstOrFail();

        $validated = $request->validate([
            'recordKind' => ['required', 'in:VACCINE,DEWORMING,ECTOPARASITE,HEALTH_CHECK'],
            'vaccineName' => ['required', 'string', 'max:160'],
            'productId' => ['nullable', 'uuid'],
            'appointmentId' => ['nullable', 'uuid'],
            'administeredByStaffId' => ['nullable', 'uuid'],
            'batchNumber' => ['nullable', 'string', 'max:80'],
            'doseText' => ['nullable', 'string', 'max:80'],
            'weightKg' => ['nullable', 'numeric', 'min:0', 'max:999'],
            'temperatureC' => ['nullable', 'numeric', 'min:25', 'max:46'],
            'administeredDate' => ['required', 'date'],
            'nextDueDate' => ['nullable', 'date'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'reminderChannel' => ['nullable', 'in:WHATSAPP,EMAIL,SMS,IN_APP'],
        ]);

        $id = (string) Str::uuid();
        $certNo = 'VCERT-' . Carbon::parse($validated['administeredDate'])->format('Ymd') . '-' . strtoupper(Str::random(4));
        $reminderId = null;

        DB::transaction(function () use ($ctx, $pet, $validated, $id, $certNo, &$reminderId) {
            if (! empty($validated['nextDueDate'])) {
                $reminderId = (string) Str::uuid();
                DB::table('customer_reminders')->insert([
                    'id' => $reminderId,
                    'tenant_id' => $ctx['tenantId'],
                    'customer_id' => $pet->customer_id,
                    'sub_account_id' => $pet->id,
                    'title' => "Booster {$validated['vaccineName']} ({$pet->name})",
                    'due_date' => $validated['nextDueDate'],
                    'channel' => $validated['reminderChannel'] ?? 'WHATSAPP',
                    'status' => 'SCHEDULED',
                    'notes' => $validated['notes'] ?? null,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }

            DB::table('patient_vaccinations')->insert([
                'id' => $id,
                'tenant_id' => $ctx['tenantId'],
                'customer_id' => $pet->customer_id,
                'sub_account_id' => $pet->id,
                'appointment_id' => $validated['appointmentId'] ?? null,
                'product_id' => $validated['productId'] ?? null,
                'administered_by_staff_id' => $validated['administeredByStaffId'] ?? $ctx['staffId'],
                'record_kind' => $validated['recordKind'],
                'vaccine_name' => $validated['vaccineName'],
                'batch_number' => $validated['batchNumber'] ?? null,
                'dose_text' => $validated['doseText'] ?? null,
                'weight_kg' => $validated['weightKg'] ?? null,
                'temperature_c' => $validated['temperatureC'] ?? null,
                'administered_date' => $validated['administeredDate'],
                'next_due_date' => $validated['nextDueDate'] ?? null,
                'certificate_no' => $certNo,
                'notes' => $validated['notes'] ?? null,
                'reminder_id' => $reminderId,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        });

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'CAL', 'patient_vaccinations', $id, 'VACCINATION_RECORDED', null, [
            'subAccountId' => $pet->id,
            'vaccineName' => $validated['vaccineName'],
            'certificateNo' => $certNo,
        ], $request);

        return response()->json([
            'success' => true,
            'data' => ['id' => $id, 'certificateNo' => $certNo, 'reminderId' => $reminderId],
        ], 201);
    }

    public function destroyVaccination(Request $request, string $subAccountId, string $vaccinationId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $row = DB::table('patient_vaccinations')
            ->where('id', $vaccinationId)
            ->where('sub_account_id', $subAccountId)
            ->where('tenant_id', $ctx['tenantId'])
            ->firstOrFail();

        DB::transaction(function () use ($ctx, $row) {
            if ($row->reminder_id) {
                DB::table('customer_reminders')
                    ->where('id', $row->reminder_id)
                    ->where('tenant_id', $ctx['tenantId'])
                    ->where('status', 'SCHEDULED')
                    ->delete();
            }
            DB::table('patient_vaccinations')->where('id', $row->id)->delete();
        });

        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    // --- 2. LEMBAR OBSERVASI & TREATMENT SHEET RAWAT INAP ---

    public function inpatientLogs(Request $request, string $appointmentId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('appointments')
            ->where('id', $appointmentId)
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->firstOrFail();

        $rows = self::fetchInpatientLogs($ctx['tenantId'], $appointmentId);
        $trend = $rows
            ->filter(fn ($r) => $r['temperatureC'] !== null || $r['weightKg'] !== null)
            ->map(fn ($r) => [
                'time' => $r['scheduledAt'],
                'temperatureC' => $r['temperatureC'],
                'weightKg' => $r['weightKg'],
            ])
            ->values();

        return response()->json([
            'success' => true,
            'data' => [
                'summary' => [
                    'totalTasks' => $rows->count(),
                    'doneTasks' => $rows->where('taskStatus', 'DONE')->count(),
                    'pendingTasks' => $rows->where('taskStatus', 'PENDING')->count(),
                ],
                'vitalsTrend' => $trend,
                'logs' => $rows,
            ],
        ]);
    }

    public static function fetchInpatientLogs(string $tenantId, string $appointmentId)
    {
        return DB::table('inpatient_observation_logs as iol')
            ->leftJoin('staff_profiles as sp', 'sp.id', '=', 'iol.completed_by_staff_id')
            ->leftJoin('products as p', 'p.id', '=', 'iol.product_id')
            ->leftJoin('services as s', 's.id', '=', 'iol.service_id')
            ->where('iol.tenant_id', $tenantId)
            ->where('iol.appointment_id', $appointmentId)
            ->select('iol.*', 'sp.first_name as staff_first', 'sp.last_name as staff_last', 'p.name as product_name', 's.name as service_name')
            ->orderBy('iol.scheduled_at')
            ->orderBy('iol.created_at')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'scheduledAt' => Carbon::parse($r->scheduled_at)->toIso8601String(),
                'category' => $r->category,
                'instruction' => $r->instruction,
                'dosageNotes' => $r->dosage_notes,
                'temperatureC' => $r->temperature_c !== null ? (float) $r->temperature_c : null,
                'weightKg' => $r->weight_kg !== null ? (float) $r->weight_kg : null,
                'heartRateBpm' => $r->heart_rate_bpm !== null ? (int) $r->heart_rate_bpm : null,
                'respRateBpm' => $r->resp_rate_bpm !== null ? (int) $r->resp_rate_bpm : null,
                'appetiteStatus' => $r->appetite_status,
                'eliminationNotes' => $r->elimination_notes,
                'clinicalNotes' => $r->clinical_notes,
                'billableKind' => $r->billable_kind ?? null,
                'productId' => $r->product_id ?? null,
                'productName' => $r->product_name ?? null,
                'serviceId' => $r->service_id ?? null,
                'serviceName' => $r->service_name ?? null,
                'billableQty' => isset($r->billable_qty) ? (float) $r->billable_qty : 1.0,
                'autoBillOnDone' => isset($r->auto_bill_on_done) ? (bool) $r->auto_bill_on_done : true,
                'billedCartItemId' => $r->billed_cart_item_id ?? null,
                'taskStatus' => $r->task_status,
                'completedByName' => $r->staff_first ? trim("{$r->staff_first} {$r->staff_last}") : null,
                'completedAt' => $r->completed_at ? Carbon::parse($r->completed_at)->toIso8601String() : null,
            ]);
    }

    public function storeInpatientLog(Request $request, string $appointmentId, InpatientBillingService $billing): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $appt = DB::table('appointments')
            ->where('id', $appointmentId)
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->firstOrFail();

        $validated = $request->validate([
            'scheduledAt' => ['nullable', 'date'],
            'category' => ['required', 'in:MEDICATION,FLUID_THERAPY,FEEDING,VITALS,NURSING'],
            'instruction' => ['required', 'string', 'max:255'],
            'dosageNotes' => ['nullable', 'string', 'max:160'],
            'temperatureC' => ['nullable', 'numeric', 'min:10', 'max:50'],
            'weightKg' => ['nullable', 'numeric', 'min:0', 'max:999'],
            'heartRateBpm' => ['nullable', 'integer', 'min:1', 'max:500'],
            'respRateBpm' => ['nullable', 'integer', 'min:1', 'max:300'],
            'appetiteStatus' => ['nullable', 'in:NORMAL,LOW,NONE,ASSISTED'],
            'eliminationNotes' => ['nullable', 'string', 'max:160'],
            'clinicalNotes' => ['nullable', 'string', 'max:1000'],
            'billableKind' => ['nullable', 'in:PRODUCT,SERVICE'],
            'productId' => ['nullable', 'uuid'],
            'serviceId' => ['nullable', 'uuid'],
            'billableQty' => ['nullable', 'numeric', 'gt:0'],
            'usageUnit' => ['nullable', 'string', 'max:20'],
            'autoBillOnDone' => ['nullable', 'boolean'],
            'taskStatus' => ['nullable', 'in:PENDING,DONE,SKIPPED'],
        ], [
            'temperatureC.min' => 'Suhu tubuh (°C) minimal 10°C (atau kosongkan jika tidak diukur).',
            'temperatureC.max' => 'Suhu tubuh (°C) maksimal 50°C.',
        ]);

        $effectiveQty = (float) ($validated['billableQty'] ?? 1);
        $status = $validated['taskStatus'] ?? 'PENDING';
        if (($validated['billableKind'] ?? null) === 'PRODUCT' && ! empty($validated['productId'])) {
            $prd = DB::table('products')->where('id', $validated['productId'])->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();
            $effectiveQty = StockGuardService::resolveQuantityInBaseUnit($effectiveQty, $validated['usageUnit'] ?? null, $prd->unit_name);
            if ($status === 'DONE' || ($status === 'PENDING' && (bool) ($prd->check_stock_on_cart ?? true))) {
                StockGuardService::assertAvailable($ctx['tenantId'], $appt->location_id, $prd->id, $effectiveQty, $prd);
            }
        }

        $id = (string) Str::uuid();
        DB::table('inpatient_observation_logs')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'appointment_id' => $appt->id,
            'sub_account_id' => $appt->sub_account_id,
            'scheduled_at' => ! empty($validated['scheduledAt']) ? Carbon::parse($validated['scheduledAt']) : now(),
            'category' => $validated['category'],
            'instruction' => $validated['instruction'],
            'dosage_notes' => $validated['dosageNotes'] ?? null,
            'temperature_c' => $validated['temperatureC'] ?? null,
            'weight_kg' => $validated['weightKg'] ?? null,
            'heart_rate_bpm' => $validated['heartRateBpm'] ?? null,
            'resp_rate_bpm' => $validated['respRateBpm'] ?? null,
            'appetite_status' => $validated['appetiteStatus'] ?? null,
            'elimination_notes' => $validated['eliminationNotes'] ?? null,
            'clinical_notes' => $validated['clinicalNotes'] ?? null,
            'billable_kind' => $validated['billableKind'] ?? null,
            'product_id' => ($validated['billableKind'] ?? null) === 'PRODUCT' ? ($validated['productId'] ?? null) : null,
            'service_id' => ($validated['billableKind'] ?? null) === 'SERVICE' ? ($validated['serviceId'] ?? null) : null,
            'billable_qty' => $effectiveQty,
            'auto_bill_on_done' => array_key_exists('autoBillOnDone', $validated) ? (bool) $validated['autoBillOnDone'] : true,
            'task_status' => $status,
            'completed_by_staff_id' => $status === 'DONE' ? $ctx['staffId'] : null,
            'completed_at' => $status === 'DONE' ? now() : null,
            'created_by' => $ctx['userId'],
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $cartItemId = null;
        if ($status === 'DONE') {
            $insertedLog = DB::table('inpatient_observation_logs')->where('id', $id)->first();
            if ($insertedLog) {
                $cartItemId = $billing->billCompletedObservationLog($ctx['tenantId'], $appt, $insertedLog, $ctx['userId']);
            }
        }

        return response()->json(['success' => true, 'data' => ['id' => $id, 'taskStatus' => $status, 'billedCartItemId' => $cartItemId]], 201);
    }

    public function updateInpatientLog(Request $request, string $appointmentId, string $logId, InpatientBillingService $billing): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $appt = DB::table('appointments')
            ->where('id', $appointmentId)
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->firstOrFail();

        $row = DB::table('inpatient_observation_logs')
            ->where('id', $logId)
            ->where('appointment_id', $appointmentId)
            ->where('tenant_id', $ctx['tenantId'])
            ->firstOrFail();

        $validated = $request->validate([
            'taskStatus' => ['sometimes', 'in:PENDING,DONE,SKIPPED'],
            'temperatureC' => ['nullable', 'numeric', 'min:10', 'max:50'],
            'weightKg' => ['nullable', 'numeric', 'min:0', 'max:999'],
            'heartRateBpm' => ['nullable', 'integer', 'min:1', 'max:500'],
            'respRateBpm' => ['nullable', 'integer', 'min:1', 'max:300'],
            'appetiteStatus' => ['nullable', 'in:NORMAL,LOW,NONE,ASSISTED'],
            'eliminationNotes' => ['nullable', 'string', 'max:160'],
            'clinicalNotes' => ['nullable', 'string', 'max:1000'],
        ], [
            'temperatureC.min' => 'Suhu tubuh (°C) minimal 10°C (atau kosongkan jika tidak diukur).',
            'temperatureC.max' => 'Suhu tubuh (°C) maksimal 50°C.',
        ]);

        $nextStatus = $validated['taskStatus'] ?? $row->task_status;
        DB::table('inpatient_observation_logs')->where('id', $row->id)->update([
            'task_status' => $nextStatus,
            'temperature_c' => array_key_exists('temperatureC', $validated) ? $validated['temperatureC'] : $row->temperature_c,
            'weight_kg' => array_key_exists('weightKg', $validated) ? $validated['weightKg'] : $row->weight_kg,
            'heart_rate_bpm' => array_key_exists('heartRateBpm', $validated) ? $validated['heartRateBpm'] : $row->heart_rate_bpm,
            'resp_rate_bpm' => array_key_exists('respRateBpm', $validated) ? $validated['respRateBpm'] : $row->resp_rate_bpm,
            'appetite_status' => array_key_exists('appetiteStatus', $validated) ? $validated['appetiteStatus'] : $row->appetite_status,
            'elimination_notes' => array_key_exists('eliminationNotes', $validated) ? $validated['eliminationNotes'] : $row->elimination_notes,
            'clinical_notes' => array_key_exists('clinicalNotes', $validated) ? $validated['clinicalNotes'] : $row->clinical_notes,
            'completed_by_staff_id' => $nextStatus === 'DONE' ? ($ctx['staffId'] ?? $row->completed_by_staff_id) : null,
            'completed_at' => $nextStatus === 'DONE' ? ($row->completed_at ?? now()) : null,
            'updated_at' => now(),
        ]);

        $cartItemId = $row->billed_cart_item_id ?? null;
        if ($nextStatus === 'DONE' && empty($cartItemId)) {
            $freshLog = DB::table('inpatient_observation_logs')->where('id', $row->id)->first();
            if ($freshLog) {
                $cartItemId = $billing->billCompletedObservationLog($ctx['tenantId'], $appt, $freshLog, $ctx['userId']);
            }
        }

        return response()->json(['success' => true, 'data' => ['id' => $row->id, 'taskStatus' => $nextStatus, 'billedCartItemId' => $cartItemId]]);
    }

    public function destroyInpatientLog(Request $request, string $appointmentId, string $logId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('inpatient_observation_logs')
            ->where('id', $logId)
            ->where('appointment_id', $appointmentId)
            ->where('tenant_id', $ctx['tenantId'])
            ->delete();

        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    // --- 3. LAMPIRAN HASIL LAB, RADIOLOGI, USG & DOKUMEN MEDIS ---

    public function attachments(Request $request, string $subAccountId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('customer_sub_accounts')
            ->where('id', $subAccountId)
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->firstOrFail();

        return response()->json([
            'success' => true,
            'data' => self::fetchPatientAttachments($ctx['tenantId'], $subAccountId),
        ]);
    }

    public static function fetchPatientAttachments(string $tenantId, string $subAccountId)
    {
        return DB::table('patient_medical_attachments as pma')
            ->leftJoin('users as u', 'u.id', '=', 'pma.uploaded_by')
            ->where('pma.tenant_id', $tenantId)
            ->where('pma.sub_account_id', $subAccountId)
            ->select('pma.*', 'u.username as uploader_name')
            ->orderByDesc('pma.created_at')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'category' => $r->category,
                'title' => $r->title,
                'fileUrl' => MediaStorageService::signStorageUrl($r->file_url),
                'storageDriver' => $r->storage_driver,
                'mimeType' => $r->mime_type,
                'fileSizeBytes' => $r->file_size_bytes !== null ? (int) $r->file_size_bytes : null,
                'resultSummary' => $r->result_summary,
                'isVisibleInPortal' => (bool) $r->is_visible_in_portal,
                'uploaderName' => $r->uploader_name ?? 'Staf',
                'createdAt' => (string) $r->created_at,
            ]);
    }

    public function storeAttachment(Request $request, string $subAccountId, MediaStorageService $storage): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $pet = DB::table('customer_sub_accounts')
            ->where('id', $subAccountId)
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->firstOrFail();

        $validated = $request->validate([
            'category' => ['required', 'in:LAB_RESULT,RADIOLOGY,ULTRASOUND,PHOTO,DOCUMENT'],
            'title' => ['required', 'string', 'max:180'],
            'file' => ['nullable', 'file', 'max:10240'],
            'fileUrl' => ['nullable', 'string', 'max:500'],
            'appointmentId' => ['nullable', 'uuid'],
            'resultSummary' => ['nullable', 'string', 'max:2000'],
            'isVisibleInPortal' => ['nullable', 'boolean'],
        ]);

        if (! $request->hasFile('file') && empty($validated['fileUrl'])) {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'FILE_REQUIRED', 'message' => 'Unggah file hasil pemeriksaan atau isi URL dokumen.'],
            ], 422);
        }

        $stored = [
            'url' => $validated['fileUrl'] ?? '',
            'path' => null,
            'driver' => 'EXTERNAL_URL',
            'mimeType' => null,
            'sizeBytes' => null,
        ];

        if ($request->hasFile('file')) {
            try {
                $stored = $storage->storeUploadedFile($request->file('file'), $ctx['tenantId'], 'medical-attachments');
            } catch (\Throwable $e) {
                return response()->json([
                    'success' => false,
                    'error' => ['code' => 'ATTACHMENT_UPLOAD_FAILED', 'message' => $e->getMessage()],
                ], 502);
            }
        }

        $id = (string) Str::uuid();
        DB::table('patient_medical_attachments')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'customer_id' => $pet->customer_id,
            'sub_account_id' => $pet->id,
            'appointment_id' => $validated['appointmentId'] ?? null,
            'category' => $validated['category'],
            'title' => $validated['title'],
            'file_url' => $stored['url'],
            'storage_driver' => $stored['driver'],
            'storage_key' => $stored['path'],
            'mime_type' => $stored['mimeType'],
            'file_size_bytes' => $stored['sizeBytes'],
            'result_summary' => $validated['resultSummary'] ?? null,
            'is_visible_in_portal' => array_key_exists('isVisibleInPortal', $validated) ? (bool) $validated['isVisibleInPortal'] : true,
            'uploaded_by' => $ctx['userId'],
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'CAL', 'patient_medical_attachments', $id, 'ATTACHMENT_ADDED', null, [
            'category' => $validated['category'],
            'title' => $validated['title'],
            'driver' => $stored['driver'],
        ], $request);

        return response()->json([
            'success' => true,
            'data' => [
                'id' => $id,
                'fileUrl' => MediaStorageService::signStorageUrl($stored['url']),
                'storageDriver' => $stored['driver'],
            ],
        ], 201);
    }

    public function destroyAttachment(Request $request, string $subAccountId, string $attachmentId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('patient_medical_attachments')
            ->where('id', $attachmentId)
            ->where('sub_account_id', $subAccountId)
            ->where('tenant_id', $ctx['tenantId'])
            ->delete();

        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    // --- 4. INPATIENT CORE SUITE: VISUAL WARD & CAGE BOARD, STERILIZATION, TRANSFER & AUTO-BILLING ---

    public function wardBoard(Request $request, InpatientBillingService $billing): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $locationId = $request->query('locationId');

        $cages = DB::table('facilities as f')
            ->join('locations as l', 'l.id', '=', 'f.location_id')
            ->where('f.tenant_id', $ctx['tenantId'])
            ->whereNull('f.deleted_at')
            ->where('f.facility_type', 'INPATIENT_CAGE')
            ->when($locationId, fn ($q) => $q->where('f.location_id', $locationId))
            ->select('f.*', 'l.name as location_name')
            ->orderBy('f.ward_zone')
            ->orderBy('f.name')
            ->get();

        $inpatients = DB::table('appointments as a')
            ->join('customers as c', 'c.id', '=', 'a.customer_id')
            ->leftJoin('customer_sub_accounts as sa', 'sa.id', '=', 'a.sub_account_id')
            ->leftJoin('staff_profiles as ld', 'ld.id', '=', 'a.lead_doctor_id')
            ->leftJoin('customer_credit_balances as ccb', 'ccb.customer_id', '=', 'a.customer_id')
            ->where('a.tenant_id', $ctx['tenantId'])
            ->whereNull('a.deleted_at')
            ->where('a.queue_stage', 'INPATIENT')
            ->when($locationId, fn ($q) => $q->where('a.location_id', $locationId))
            ->select(
                'a.*',
                'c.first_name as cust_first',
                'c.last_name as cust_last',
                'sa.name as patient_name',
                'sa.species',
                'sa.breed',
                'sa.photo_url',
                'ld.first_name as doc_first',
                'ld.last_name as doc_last',
                'ccb.balance_amount as deposit_balance',
            )
            ->orderBy('a.inpatient_admitted_at')
            ->get();

        $apptIds = $inpatients->pluck('id')->all();
        $svcTotals = empty($apptIds)
            ? collect()
            : DB::table('appointment_services')
                ->whereIn('appointment_id', $apptIds)
                ->select('appointment_id', DB::raw('COALESCE(SUM(unit_price), 0) as total'))
                ->groupBy('appointment_id')
                ->pluck('total', 'appointment_id');

        $cartTotals = empty($apptIds)
            ? collect()
            : DB::table('appointment_cart_items')
                ->whereIn('appointment_id', $apptIds)
                ->select('appointment_id', DB::raw('COALESCE(SUM(quantity * unit_price), 0) as total'))
                ->groupBy('appointment_id')
                ->pluck('total', 'appointment_id');

        $pendingTasksByAppt = empty($apptIds)
            ? collect()
            : DB::table('inpatient_observation_logs')
                ->whereIn('appointment_id', $apptIds)
                ->where('task_status', 'PENDING')
                ->select('appointment_id', DB::raw('COUNT(*) as cnt'))
                ->groupBy('appointment_id')
                ->pluck('cnt', 'appointment_id');

        $formatOccupant = function ($ap) use ($svcTotals, $cartTotals, $pendingTasksByAppt, $billing) {
            $admittedAt = Carbon::parse($ap->inpatient_admitted_at ?: $ap->start_at);
            $dayNumber = max(1, (int) $admittedAt->copy()->startOfDay()->diffInDays(now()->startOfDay()) + 1);
            $runningBill = ($ap->is_no_sale_required ?? false)
                ? 0.0
                : round((float) ($svcTotals[$ap->id] ?? 0) + (float) ($cartTotals[$ap->id] ?? 0), 2);
            $deposit = (float) ($ap->deposit_balance ?? 0);
            $ceiling = $ap->estimated_cost_ceiling !== null ? (float) $ap->estimated_cost_ceiling : null;
            $finStatus = $billing->evaluateDepositStatus($runningBill, $deposit, $ceiling);
            $flags = array_values(array_filter(array_map('trim', explode(',', (string) ($ap->inpatient_alert_flags ?? '')))));

            return [
                'appointmentId' => $ap->id,
                'customerId' => $ap->customer_id,
                'customerName' => trim("{$ap->cust_first} {$ap->cust_last}"),
                'subAccountId' => $ap->sub_account_id,
                'patientName' => $ap->patient_name ?? 'Pasien',
                'species' => $ap->species,
                'breed' => $ap->breed,
                'photoUrl' => $ap->photo_url,
                'leadDoctorName' => $ap->doc_first ? trim("{$ap->doc_first} {$ap->doc_last}") : '-',
                'admittedAt' => $admittedAt->toIso8601String(),
                'dayNumber' => $dayNumber,
                'diagnosis' => $ap->inpatient_diagnosis,
                'alertFlags' => $flags,
                'pendingTasksCount' => (int) ($pendingTasksByAppt[$ap->id] ?? 0),
                'financial' => $finStatus,
            ];
        };

        $occupantsByCage = $inpatients->whereNotNull('facility_id')->groupBy('facility_id');
        $unassignedPatients = $inpatients->whereNull('facility_id')->map($formatOccupant)->values();

        $cageCards = $cages->map(function ($cg) use ($occupantsByCage, $formatOccupant) {
            $occupants = $occupantsByCage->get($cg->id, collect())->map($formatOccupant)->values();
            $occCount = $occupants->count();
            $rawStatus = $cg->status === 'MAINTENANCE' ? 'MAINTENANCE' : ($cg->cage_status ?? 'AVAILABLE');

            if ($rawStatus === 'MAINTENANCE') {
                $effectiveStatus = 'MAINTENANCE';
            } elseif ($occCount > 0) {
                $effectiveStatus = 'OCCUPIED';
            } elseif ($rawStatus === 'STERILIZATION') {
                $effectiveStatus = 'STERILIZATION';
            } else {
                $effectiveStatus = 'AVAILABLE';
            }

            return [
                'id' => $cg->id,
                'locationId' => $cg->location_id,
                'locationName' => $cg->location_name,
                'name' => $cg->name,
                'wardZone' => $cg->ward_zone ?? 'GENERAL',
                'capacity' => (int) $cg->capacity,
                'unitLabel' => $cg->unit_label,
                'dailyRate' => (float) ($cg->daily_rate ?? 0),
                'cageStatus' => $effectiveStatus,
                'lastSterilizedAt' => $cg->last_sterilized_at,
                'occupantsCount' => $occCount,
                'occupants' => $occupants,
            ];
        })->values();

        $allOccupants = $cageCards->flatMap(fn ($c) => $c['occupants'])->concat($unassignedPatients);

        return response()->json([
            'success' => true,
            'data' => [
                'kpis' => [
                    'totalCages' => $cageCards->count(),
                    'availableCages' => $cageCards->where('cageStatus', 'AVAILABLE')->count(),
                    'occupiedCages' => $cageCards->where('cageStatus', 'OCCUPIED')->count(),
                    'sterilizationCages' => $cageCards->where('cageStatus', 'STERILIZATION')->count(),
                    'isolationOccupied' => $cageCards->where('wardZone', 'ISOLATION')->where('cageStatus', 'OCCUPIED')->count(),
                    'billingAlertsCount' => $allOccupants->filter(fn ($o) => $o['financial']['alertLevel'] !== 'SAFE')->count(),
                ],
                'cages' => $cageCards,
                'unassignedPatients' => $unassignedPatients,
            ],
        ]);
    }

    public function sterilizeCage(Request $request, string $facilityId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $cage = DB::table('facilities')
            ->where('id', $facilityId)
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->firstOrFail();

        $activeOcc = DB::table('appointments')
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->where('queue_stage', 'INPATIENT')
            ->where('facility_id', $cage->id)
            ->exists();

        if ($activeOcc) {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'CAGE_STILL_OCCUPIED', 'message' => 'Kandang masih ditempati pasien aktif. Pindahkan atau pulangkan pasien terlebih dahulu.'],
            ], 422);
        }

        DB::table('facilities')->where('id', $cage->id)->update([
            'cage_status' => 'AVAILABLE',
            'status' => 'ACTIVE',
            'last_sterilized_at' => now(),
            'sterilized_by_staff_id' => $ctx['staffId'],
            'updated_at' => now(),
        ]);

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'LOC', 'facilities', $cage->id, 'CAGE_STERILIZED', ['cageStatus' => $cage->cage_status], ['cageStatus' => 'AVAILABLE'], $request);

        return response()->json([
            'success' => true,
            'data' => ['id' => $cage->id, 'cageStatus' => 'AVAILABLE', 'lastSterilizedAt' => now()->toIso8601String()],
        ]);
    }

    public function transferCage(Request $request, string $appointmentId, InpatientBillingService $billing): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $appt = DB::table('appointments')
            ->where('id', $appointmentId)
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->firstOrFail();

        $validated = $request->validate([
            'toFacilityId' => ['required', 'uuid'],
            'reason' => ['nullable', 'string', 'max:255'],
            'markPreviousSterilization' => ['nullable', 'boolean'],
        ]);

        $targetCage = DB::table('facilities')
            ->where('id', $validated['toFacilityId'])
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->firstOrFail();

        if (($targetCage->cage_status ?? 'AVAILABLE') === 'STERILIZATION') {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'CAGE_NEEDS_STERILIZATION', 'message' => "Kandang {$targetCage->name} sedang menunggu sterilisasi/disinfeksi dan belum dapat ditempati."],
            ], 409);
        }
        if ($targetCage->status === 'MAINTENANCE' || ($targetCage->cage_status ?? 'AVAILABLE') === 'MAINTENANCE') {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'CAGE_IN_MAINTENANCE', 'message' => "Kandang {$targetCage->name} sedang dalam perbaikan (Maintenance)."],
            ], 409);
        }

        $targetOccupancy = DB::table('appointments')
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->where('queue_stage', 'INPATIENT')
            ->where('facility_id', $targetCage->id)
            ->where('id', '!=', $appt->id)
            ->count();

        if ($targetOccupancy >= (int) $targetCage->capacity) {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'CAGE_AT_CAPACITY', 'message' => "Kandang {$targetCage->name} sudah penuh ({$targetOccupancy}/{$targetCage->capacity})."],
            ], 409);
        }

        $fromFacilityId = $appt->facility_id;
        $markPrevSteril = array_key_exists('markPreviousSterilization', $validated)
            ? (bool) $validated['markPreviousSterilization']
            : true;

        DB::transaction(function () use ($ctx, $appt, $fromFacilityId, $targetCage, $validated, $markPrevSteril) {
            DB::table('appointments')->where('id', $appt->id)->update([
                'facility_id' => $targetCage->id,
                'updated_at' => now(),
            ]);

            DB::table('facilities')->where('id', $targetCage->id)->update([
                'cage_status' => 'OCCUPIED',
                'updated_at' => now(),
            ]);

            if ($fromFacilityId && $fromFacilityId !== $targetCage->id) {
                $remainingInOld = DB::table('appointments')
                    ->where('tenant_id', $ctx['tenantId'])
                    ->whereNull('deleted_at')
                    ->where('queue_stage', 'INPATIENT')
                    ->where('facility_id', $fromFacilityId)
                    ->count();

                if ($remainingInOld === 0) {
                    DB::table('facilities')->where('id', $fromFacilityId)->update([
                        'cage_status' => $markPrevSteril ? 'STERILIZATION' : 'AVAILABLE',
                        'updated_at' => now(),
                    ]);
                }
            }

            DB::table('inpatient_cage_transfers')->insert([
                'id' => (string) Str::uuid(),
                'tenant_id' => $ctx['tenantId'],
                'appointment_id' => $appt->id,
                'from_facility_id' => $fromFacilityId,
                'to_facility_id' => $targetCage->id,
                'reason' => $validated['reason'] ?? 'Pemindahan bangsal/kandang rawat inap',
                'marked_sterilization' => $markPrevSteril,
                'transferred_by' => $ctx['userId'],
                'transferred_at' => now(),
            ]);
        });

        $accrual = $billing->accrueDailyCageCharges($ctx['tenantId'], $appt->id, true);
        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'CAL', 'appointments', $appt->id, 'CAGE_TRANSFERRED', ['facilityId' => $fromFacilityId], ['facilityId' => $targetCage->id], $request);

        return response()->json([
            'success' => true,
            'data' => [
                'appointmentId' => $appt->id,
                'fromFacilityId' => $fromFacilityId,
                'toFacilityId' => $targetCage->id,
                'toFacilityName' => $targetCage->name,
                'accrual' => $accrual,
            ],
        ]);
    }

    public function accrueCageCharges(Request $request, string $appointmentId, InpatientBillingService $billing): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('appointments')->where('id', $appointmentId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();
        $res = $billing->accrueDailyCageCharges($ctx['tenantId'], $appointmentId);

        return response()->json(['success' => true, 'data' => $res]);
    }

    public function accrueAllDailyCageCharges(Request $request, InpatientBillingService $billing): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $res = $billing->accrueAllActiveInpatients($ctx['tenantId']);

        return response()->json(['success' => true, 'data' => $res]);
    }
}

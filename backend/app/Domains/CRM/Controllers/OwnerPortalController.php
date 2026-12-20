<?php

namespace App\Domains\CRM\Controllers;

use App\Domains\CAL\Controllers\InpatientCareController;
use App\Domains\CAL\Controllers\VetClinicalController;
use App\Domains\CRM\Services\CustomerLookupService;
use App\Domains\IAM\Services\AuditLogger;
use App\Domains\IAM\Services\JwtService;
use App\Http\Controllers\Controller;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

/**
 * Jalur 3: Self-Service Pet Owner Portal (PIN / Magic Link auth + read-only health book, inpatient status, invoices & deposits).
 */
class OwnerPortalController extends Controller
{
    public function __construct(private readonly JwtService $jwt)
    {
    }

    /**
     * Staff endpoint: generate or reset a customer's 6-digit portal PIN and magic access token.
     */
    public function issueCustomerPortalAccess(Request $request, string $customerId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $customer = DB::table('customers')
            ->where('id', $customerId)
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->firstOrFail();

        $validated = $request->validate([
            'pin' => ['nullable', 'string', 'min:4', 'max:12'],
        ]);

        $plainPin = ! empty($validated['pin'])
            ? trim($validated['pin'])
            : (string) random_int(100000, 999999);
        $accessToken = Str::random(40);

        DB::table('customers')->where('id', $customer->id)->update([
            'portal_pin_hash' => Hash::make($plainPin),
            'portal_access_token' => $accessToken,
            'updated_at' => now(),
        ]);

        $tenantCode = DB::table('tenants')->where('id', $ctx['tenantId'])->value('code') ?: 'assya-clinic';
        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'CRM', 'customers', $customer->id, 'PORTAL_ACCESS_ISSUED', null, ['recordNumber' => $customer->record_number], $request);

        return response()->json([
            'success' => true,
            'data' => [
                'customerId' => $customer->id,
                'recordNumber' => $customer->record_number,
                'pin' => $plainPin,
                'accessToken' => $accessToken,
                'portalPath' => "#/Portal/{$tenantCode}?token={$accessToken}",
            ],
        ]);
    }

    /**
     * Public endpoint: fetch clinic portal metadata before owner login.
     */
    public function portalInfo(string $slug): JsonResponse
    {
        $tenant = $this->resolveTenantBySlug($slug);
        if (! $tenant) {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'PORTAL_NOT_FOUND', 'message' => 'Portal pemilik hewan tidak ditemukan.'],
            ], 404);
        }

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
                'bookingPath' => '#/Booking/' . strtolower($tenant->code),
                'registerPath' => '#/Daftar/' . strtolower($tenant->code),
            ],
        ]);
    }

    /**
     * Public endpoint: authenticate pet owner via Magic Token OR (Phone/Email + PIN/RecordNumber).
     */
    public function authenticateOwner(Request $request, string $slug): JsonResponse
    {
        $tenant = $this->resolveTenantBySlug($slug);
        if (! $tenant) {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'PORTAL_NOT_FOUND', 'message' => 'Portal klinik tidak ditemukan.'],
            ], 404);
        }

        $validated = $request->validate([
            'accessToken' => ['nullable', 'string', 'min:20', 'max:120'],
            'contact' => ['nullable', 'string', 'max:150'],
            'secret' => ['nullable', 'string', 'max:60'],
        ]);

        $customer = null;
        if (! empty($validated['accessToken'])) {
            $customer = DB::table('customers')
                ->where('tenant_id', $tenant->id)
                ->whereNull('deleted_at')
                ->where('portal_access_token', trim($validated['accessToken']))
                ->first();
        } elseif (! empty($validated['contact']) && ! empty($validated['secret'])) {
            $customer = CustomerLookupService::verifyCustomerByContactAndSecret(
                $tenant->id,
                (string) $validated['contact'],
                (string) $validated['secret'],
            );
        }

        if (! $customer) {
            return response()->json([
                'success' => false,
                'error' => [
                    'code' => 'INVALID_PORTAL_CREDENTIALS',
                    'message' => 'Data login tidak cocok. Gunakan Nomor HP/Email terdaftar beserta PIN Portal atau Nomor Rekam Klien (ASSYA-...).',
                ],
            ], 401);
        }

        $portalJwt = $this->jwt->issueAccessToken([
            'purpose' => 'OWNER_PORTAL',
            'cid' => $customer->id,
            'tid' => $tenant->id,
        ], 7200);

        return response()->json([
            'success' => true,
            'data' => [
                'portalToken' => $portalJwt,
                'expiresInSeconds' => 7200,
                'customerName' => trim("{$customer->first_name} {$customer->last_name}"),
                'recordNumber' => $customer->record_number,
            ],
        ]);
    }

    /**
     * Public endpoint: load full Pet Owner Portal dashboard using signed portalToken or magic token.
     */
    public function ownerDashboard(Request $request, string $slug): JsonResponse
    {
        $tenant = $this->resolveTenantBySlug($slug);
        if (! $tenant) {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'PORTAL_NOT_FOUND', 'message' => 'Portal klinik tidak ditemukan.'],
            ], 404);
        }

        $customerId = $this->resolvePortalCustomerId($request, $tenant->id);
        if (! $customerId) {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'PORTAL_UNAUTHORIZED', 'message' => 'Sesi portal pemilik hewan berakhir. Silakan masuk kembali.'],
            ], 401);
        }

        $customer = DB::table('customers')
            ->where('id', $customerId)
            ->where('tenant_id', $tenant->id)
            ->whereNull('deleted_at')
            ->first();

        if (! $customer) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Data pemilik tidak ditemukan.']], 404);
        }

        $creditBalance = (float) (DB::table('customer_credit_balances')
            ->where('tenant_id', $tenant->id)
            ->where('customer_id', $customer->id)
            ->value('balance_amount') ?? 0);

        $packages = DB::table('customer_packages as cp')
            ->join('promo_packages as pp', 'pp.id', '=', 'cp.promo_package_id')
            ->where('cp.tenant_id', $tenant->id)
            ->where('cp.customer_id', $customer->id)
            ->select('cp.id', 'pp.name as package_name', 'cp.total_units', 'cp.remaining_units', 'cp.expires_at', 'cp.status')
            ->orderByDesc('cp.purchased_at')
            ->get()
            ->map(fn ($p) => [
                'id' => $p->id,
                'packageName' => $p->package_name,
                'totalUnits' => (float) $p->total_units,
                'remainingUnits' => (float) $p->remaining_units,
                'expiresAt' => $p->expires_at,
                'status' => $p->status,
            ]);

        $subAccounts = DB::table('customer_sub_accounts')
            ->where('tenant_id', $tenant->id)
            ->where('customer_id', $customer->id)
            ->whereNull('deleted_at')
            ->orderBy('name')
            ->get();

        $pets = $subAccounts->map(function ($pet) use ($tenant) {
            $vaccinations = DB::table('patient_vaccinations as pv')
                ->leftJoin('staff_profiles as sp', 'sp.id', '=', 'pv.administered_by_staff_id')
                ->where('pv.tenant_id', $tenant->id)
                ->where('pv.sub_account_id', $pet->id)
                ->select('pv.*', 'sp.first_name as vet_first', 'sp.last_name as vet_last')
                ->orderByDesc('pv.administered_date')
                ->get()
                ->map(fn ($v) => [
                    'id' => $v->id,
                    'recordKind' => $v->record_kind,
                    'vaccineName' => $v->vaccine_name,
                    'batchNumber' => $v->batch_number,
                    'doseText' => $v->dose_text,
                    'weightKg' => $v->weight_kg !== null ? (float) $v->weight_kg : null,
                    'administeredDate' => $v->administered_date,
                    'nextDueDate' => $v->next_due_date,
                    'certificateNo' => $v->certificate_no,
                    'vetName' => $v->vet_first ? trim("{$v->vet_first} {$v->vet_last}") : '-',
                ]);

            $attachments = DB::table('patient_medical_attachments')
                ->where('tenant_id', $tenant->id)
                ->where('sub_account_id', $pet->id)
                ->where('is_visible_in_portal', true)
                ->orderByDesc('created_at')
                ->get()
                ->map(fn ($a) => [
                    'id' => $a->id,
                    'category' => $a->category,
                    'title' => $a->title,
                    'fileUrl' => $a->file_url,
                    'resultSummary' => $a->result_summary,
                    'createdAt' => (string) $a->created_at,
                ]);

            $inpatientAppt = DB::table('appointments as a')
                ->leftJoin('facilities as f', 'f.id', '=', 'a.facility_id')
                ->where('a.tenant_id', $tenant->id)
                ->where('a.sub_account_id', $pet->id)
                ->whereNull('a.deleted_at')
                ->where('a.queue_stage', 'INPATIENT')
                ->select('a.*', 'f.name as facility_name')
                ->orderByDesc('a.start_at')
                ->first();

            $dailyReportsHistory = DB::table('inpatient_daily_reports as idr')
                ->leftJoin('staff_profiles as sp', 'sp.id', '=', 'idr.created_by_staff_id')
                ->where('idr.tenant_id', $tenant->id)
                ->where('idr.sub_account_id', $pet->id)
                ->select('idr.*', 'sp.first_name as st_first', 'sp.last_name as st_last')
                ->orderByDesc('idr.report_date')
                ->orderByDesc('idr.created_at')
                ->limit(15)
                ->get()
                ->map(function ($r) {
                    $formatted = InpatientCareController::normalizeDailyFormattedPayload($r);
                    return [
                        'id' => $r->id,
                        'reportDate' => $r->report_date,
                        'reportPeriod' => $r->report_period,
                        'moodStatus' => $r->mood_status,
                        'appetiteStatus' => $r->appetite_status,
                        'temperatureC' => $r->temperature_c !== null ? (float) $r->temperature_c : null,
                        'weightKg' => $r->weight_kg !== null ? (float) $r->weight_kg : null,
                        'summaryText' => $r->summary_text,
                        'formattedGreeting' => $formatted['formattedGreeting'],
                        'formattedIntro' => $formatted['formattedIntro'],
                        'formattedSections' => $formatted['formattedSections'],
                        'formattedClosing' => $formatted['formattedClosing'],
                        'formattedText' => $formatted['formattedText'],
                        'aiModelUsed' => $formatted['aiModelUsed'],
                        'photoUrl' => $r->photo_url,
                        'mediaItems' => InpatientCareController::normalizeDailyMediaItems($r),
                        'sentViaWhatsapp' => (bool) $r->sent_via_whatsapp,
                        'authorName' => $r->st_first ? trim("{$r->st_first} {$r->st_last}") : 'Tim Medis',
                        'createdAt' => (string) $r->created_at,
                    ];
                })
                ->values();

            $activeInpatient = null;
            if ($inpatientAppt) {
                $logs = VetClinicalController::fetchInpatientLogs($tenant->id, $inpatientAppt->id)->take(12)->values();
                $dailyReports = InpatientCareController::fetchDailyReports($tenant->id, $inpatientAppt->id)->take(10)->values();
                $activeInpatient = [
                    'appointmentId' => $inpatientAppt->id,
                    'admittedAt' => $inpatientAppt->inpatient_admitted_at ?: $inpatientAppt->start_at,
                    'facilityName' => $inpatientAppt->facility_name ?? 'Ruang Rawat Inap',
                    'diagnosis' => $inpatientAppt->inpatient_diagnosis,
                    'treatmentPlan' => $inpatientAppt->inpatient_treatment,
                    'recentLogs' => $logs,
                    'dailyReports' => $dailyReports,
                ];
            }

            $dischargeSummaries = DB::table('inpatient_discharge_summaries')
                ->where('tenant_id', $tenant->id)
                ->where('sub_account_id', $pet->id)
                ->orderByDesc('discharged_at')
                ->limit(10)
                ->get()
                ->map(fn ($ds) => [
                    'id' => $ds->id,
                    'summaryNumber' => $ds->summary_number,
                    'dischargeCondition' => $ds->discharge_condition,
                    'finalDiagnosis' => $ds->final_diagnosis,
                    'homeCareInstructions' => $ds->home_care_instructions,
                    'dietRestrictions' => $ds->diet_restrictions,
                    'followUpDate' => $ds->follow_up_date,
                    'dischargedAt' => (string) $ds->discharged_at,
                ]);

            return [
                'id' => $pet->id,
                'code' => $pet->sub_account_code,
                'name' => $pet->name,
                'species' => $pet->species,
                'breed' => $pet->breed,
                'gender' => $pet->gender,
                'photoUrl' => $pet->photo_url ?? null,
                'vaccinations' => $vaccinations,
                'attachments' => $attachments,
                'activeInpatient' => $activeInpatient,
                'dailyReports' => $dailyReportsHistory,
                'dischargeSummaries' => $dischargeSummaries,
            ];
        });

        $appointments = DB::table('appointments as a')
            ->join('services as s', 's.id', '=', 'a.service_id')
            ->join('locations as l', 'l.id', '=', 'a.location_id')
            ->leftJoin('customer_sub_accounts as sa', 'sa.id', '=', 'a.sub_account_id')
            ->where('a.tenant_id', $tenant->id)
            ->where('a.customer_id', $customer->id)
            ->whereNull('a.deleted_at')
            ->select('a.id', 'a.start_at', 'a.queue_stage', 'a.status', 'a.is_confirmed', 's.name as service_name', 'l.name as location_name', 'sa.name as patient_name')
            ->orderByDesc('a.start_at')
            ->limit(20)
            ->get()
            ->map(fn ($ap) => [
                'id' => $ap->id,
                'startAt' => Carbon::parse($ap->start_at)->toIso8601String(),
                'serviceName' => $ap->service_name,
                'locationName' => $ap->location_name,
                'patientName' => $ap->patient_name,
                'queueStage' => $ap->queue_stage,
                'status' => $ap->status,
                'isConfirmed' => (bool) $ap->is_confirmed,
            ]);

        $invoiceRows = DB::table('sales_invoices')
            ->where('tenant_id', $tenant->id)
            ->where('customer_id', $customer->id)
            ->whereNull('deleted_at')
            ->orderByDesc('issue_date')
            ->limit(20)
            ->get();

        $invIds = $invoiceRows->pluck('id')->all();
        $invItems = empty($invIds)
            ? collect()
            : DB::table('sales_invoice_items')->whereIn('invoice_id', $invIds)->get()->groupBy('invoice_id');

        $invoices = $invoiceRows->map(fn ($inv) => [
            'id' => $inv->id,
            'invoiceNo' => $inv->invoice_no,
            'issueDate' => (string) $inv->issue_date,
            'totalAmount' => (float) $inv->total_amount,
            'paidAmount' => (float) $inv->paid_amount,
            'balanceDue' => (float) $inv->balance_due,
            'paymentStatus' => $inv->payment_status,
            'items' => $invItems->get($inv->id, collect())->map(fn ($it) => [
                'description' => $it->description,
                'quantity' => (float) $it->quantity,
                'lineTotal' => (float) $it->line_total,
            ])->values(),
        ]);

        return response()->json([
            'success' => true,
            'data' => [
                'clinic' => [
                    'name' => $tenant->name,
                    'logoUrl' => $tenant->logo_url ?? null,
                    'tagline' => $tenant->tagline ?? null,
                    'phone' => $tenant->phone ?? null,
                    'addressLine' => $tenant->address_line ?? null,
                    'receiptFooter' => $tenant->receipt_footer ?? null,
                    'bookingPath' => '#/Booking/' . strtolower($tenant->code),
                ],
                'owner' => [
                    'id' => $customer->id,
                    'fullName' => trim("{$customer->first_name} {$customer->last_name}"),
                    'recordNumber' => $customer->record_number,
                    'joinedAt' => $customer->joined_at,
                    'creditBalance' => $creditBalance,
                    'packages' => $packages,
                ],
                'pets' => $pets,
                'appointments' => $appointments,
                'invoices' => $invoices,
            ],
        ]);
    }

    private function resolvePortalCustomerId(Request $request, string $tenantId): ?string
    {
        $bearer = $request->bearerToken();
        if ($bearer) {
            try {
                $claims = $this->jwt->verify($bearer);
                if (($claims['purpose'] ?? '') === 'OWNER_PORTAL' && ($claims['tid'] ?? '') === $tenantId && ! empty($claims['cid'])) {
                    return (string) $claims['cid'];
                }
            } catch (\Throwable) {
                return null;
            }
        }

        $magic = trim((string) $request->query('token', ''));
        if ($magic !== '') {
            return DB::table('customers')
                ->where('tenant_id', $tenantId)
                ->whereNull('deleted_at')
                ->where('portal_access_token', $magic)
                ->value('id');
        }

        return null;
    }

    private function resolveTenantBySlug(string $slug): ?object
    {
        $clean = strtolower(trim($slug));
        $reg = DB::table('self_registration_configs')
            ->where('public_slug', $clean)
            ->where('is_enabled', true)
            ->first();

        if ($reg) {
            return DB::table('tenants')->where('id', $reg->tenant_id)->where('status', 'ACTIVE')->first();
        }

        return DB::table('tenants')
            ->whereRaw('LOWER(code) = ?', [$clean])
            ->where('status', 'ACTIVE')
            ->first();
    }
}

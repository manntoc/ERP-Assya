<?php

namespace App\Domains\CRM\Controllers;

use App\Domains\CAL\Services\OutboundMessagingService;
use App\Domains\CRM\Services\CustomerCardOcrService;
use App\Domains\CRM\Services\CustomerLookupService;
use App\Domains\IAM\Services\AuditLogger;
use App\Domains\INT\Services\MediaStorageService;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

class CustomerController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $search = $request->query('q');

        $query = DB::table('customers as c')
            ->leftJoin('customer_groups as cg', 'cg.id', '=', 'c.customer_group_id')
            ->leftJoin('locations as l', 'l.id', '=', 'c.branch_location_id')
            ->leftJoin('customer_credit_balances as ccb', 'ccb.customer_id', '=', 'c.id')
            ->where('c.tenant_id', $ctx['tenantId'])
            ->whereNull('c.deleted_at')
            ->where('c.status', '!=', 'MERGED');

        if ($search) {
            $query->where(function ($q) use ($search) {
                $q->where('c.first_name', 'like', "%{$search}%")
                  ->orWhere('c.last_name', 'like', "%{$search}%")
                  ->orWhere('c.record_number', 'like', "%{$search}%");
            });
        }

        $customers = $query
            ->select(
                'c.*',
                'cg.name as group_name',
                'cg.reporting_segment',
                'l.name as branch_name',
                DB::raw('COALESCE(ccb.balance_amount, 0) as credit_balance')
            )
            ->orderBy('c.first_name')
            ->get();

        $custIds = $customers->pluck('id')->all();
        $contacts = DB::table('customer_contacts')->whereIn('customer_id', $custIds)->get()->groupBy('customer_id');
        $addresses = DB::table('customer_addresses')->whereIn('customer_id', $custIds)->get()->groupBy('customer_id');
        $reminders = DB::table('customer_reminders')->whereIn('customer_id', $custIds)->get()->groupBy('customer_id');
        $subs = DB::table('customer_sub_accounts')->whereIn('customer_id', $custIds)->whereNull('deleted_at')->get()->groupBy('customer_id');

        $data = $customers->map(function ($c) use ($contacts, $addresses, $reminders, $subs) {
            $cContacts = $contacts->get($c->id, collect());
            $phone = $cContacts->firstWhere('contact_type', 'PHONE')?->contact_value ?? '-';
            $email = $cContacts->firstWhere('contact_type', 'EMAIL')?->contact_value ?? '-';
            $cAddr = $addresses->get($c->id, collect())->first();

            return [
                'id' => $c->id,
                'recordNumber' => $c->record_number,
                'customerType' => $c->customer_type,
                'title' => $c->title,
                'firstName' => $c->first_name,
                'middleName' => $c->middle_name,
                'lastName' => $c->last_name,
                'nickname' => $c->nickname,
                'fullName' => trim("{$c->first_name} {$c->last_name}"),
                'gender' => $c->gender,
                'dateOfBirth' => $c->date_of_birth,
                'idType' => $c->id_type,
                'idNumber' => $c->id_number,
                'occupation' => $c->occupation,
                'ethnicity' => $c->ethnicity,
                'religion' => $c->religion,
                'maritalStatus' => $c->marital_status,
                'customerGroupId' => $c->customer_group_id,
                'groupName' => $c->group_name ?? 'Standard',
                'reportingSegment' => $c->reporting_segment ?? 'STANDARD',
                'branchLocationId' => $c->branch_location_id,
                'branchName' => $c->branch_name ?? '-',
                'notes' => $c->notes,
                'emergencyContactName' => $c->emergency_contact_name ?? null,
                'emergencyContactPhone' => $c->emergency_contact_phone ?? null,
                'phone' => $phone,
                'email' => $email,
                'address' => $cAddr ? [
                    'streetLine' => $cAddr->street_line,
                    'city' => $cAddr->city,
                    'province' => $cAddr->province,
                    'postalCode' => $cAddr->postal_code,
                    'country' => $cAddr->country,
                ] : null,
                'creditBalance' => (float) $c->credit_balance,
                'status' => $c->status,
                'reminders' => $reminders->get($c->id, collect())->map(fn ($r) => [
                    'id' => $r->id,
                    'title' => $r->title,
                    'dueDate' => $r->due_date,
                    'channel' => $r->channel,
                    'status' => $r->status,
                ])->values(),
                'subAccounts' => $subs->get($c->id, collect())->map(fn ($s) => [
                    'id' => $s->id,
                    'subAccountCode' => $s->sub_account_code,
                    'name' => $s->name,
                    'subjectKind' => $s->subject_kind,
                    'species' => $s->species,
                    'breed' => $s->breed,
                    'gender' => $s->gender,
                    'allergies' => $s->allergies ?? null,
                    'vaccineStatus' => $s->vaccine_status ?? null,
                    'dewormedStatus' => $s->dewormed_status ?? null,
                    'dietHabit' => $s->diet_habit ?? null,
                    'temperament' => $s->temperament ?? null,
                    'satusehatIhsId' => $s->satusehat_ihs_id,
                    'photoUrl' => $s->photo_url,
                ])->values(),
            ];
        });

        return response()->json(['success' => true, 'data' => $data]);
    }

    public function groups(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('customer_groups')->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->orderBy('name')->get();
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeGroup(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:100'],
            'reportingSegment' => ['required', 'in:UNIDENTIFIED,STANDARD,VIP,VVIP,CUSTOM'],
        ]);
        $id = (string) Str::uuid();
        DB::table('customer_groups')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'name' => $validated['name'],
            'reporting_segment' => $validated['reportingSegment'],
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function store(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'customerType' => ['required', 'in:INDIVIDUAL,BUSINESS'],
            'title' => ['nullable', 'string', 'max:30'],
            'firstName' => ['required', 'string', 'max:120'],
            'middleName' => ['nullable', 'string', 'max:100'],
            'lastName' => ['required', 'string', 'max:120'],
            'nickname' => ['nullable', 'string', 'max:80'],
            'gender' => ['nullable', 'in:MALE,FEMALE,OTHER,UNSPECIFIED'],
            'dateOfBirth' => ['nullable', 'date'],
            'idType' => ['nullable', 'string', 'max:40'],
            'idNumber' => ['nullable', 'string', 'max:80'],
            'occupation' => ['nullable', 'string', 'max:100'],
            'ethnicity' => ['nullable', 'string', 'max:60'],
            'religion' => ['nullable', 'string', 'max:60'],
            'maritalStatus' => ['nullable', 'string', 'max:40'],
            'customerGroupId' => ['nullable', 'uuid'],
            'branchLocationId' => ['nullable', 'uuid'],
            'referredByCustomerId' => ['nullable', 'uuid'],
            'notes' => ['nullable', 'string'],
            'phone' => ['nullable', 'string', 'max:40'],
            'email' => ['nullable', 'email', 'max:255'],
            'streetLine' => ['nullable', 'string'],
            'city' => ['nullable', 'string', 'max:100'],
            'province' => ['nullable', 'string', 'max:100'],
            'postalCode' => ['nullable', 'string', 'max:20'],
        ]);

        $id = (string) Str::uuid();
        $recNo = 'ASSYA-' . strtoupper(Str::random(6));

        DB::transaction(function () use ($ctx, $validated, $id, $recNo) {
            DB::table('customers')->insert([
                'id' => $id,
                'tenant_id' => $ctx['tenantId'],
                'customer_group_id' => $validated['customerGroupId'] ?? null,
                'branch_location_id' => $validated['branchLocationId'] ?? null,
                'record_number' => $recNo,
                'customer_type' => $validated['customerType'],
                'title' => $validated['title'] ?? null,
                'first_name' => $validated['firstName'],
                'middle_name' => $validated['middleName'] ?? null,
                'last_name' => $validated['lastName'],
                'nickname' => $validated['nickname'] ?? null,
                'gender' => $validated['gender'] ?? 'UNSPECIFIED',
                'date_of_birth' => $validated['dateOfBirth'] ?? null,
                'id_type' => $validated['idType'] ?? null,
                'id_number' => $validated['idNumber'] ?? null,
                'occupation' => $validated['occupation'] ?? null,
                'ethnicity' => $validated['ethnicity'] ?? null,
                'religion' => $validated['religion'] ?? null,
                'marital_status' => $validated['maritalStatus'] ?? null,
                'referred_by_customer_id' => $validated['referredByCustomerId'] ?? null,
                'joined_at' => now()->toDateString(),
                'notes' => $validated['notes'] ?? null,
                'status' => 'ACTIVE',
                'created_by' => $ctx['userId'],
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            if (! empty($validated['phone'])) {
                DB::table('customer_contacts')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'customer_id' => $id,
                    'contact_type' => 'PHONE',
                    'label' => 'PRIMARY',
                    'contact_value' => $validated['phone'],
                    'is_primary' => true,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }

            if (! empty($validated['email'])) {
                DB::table('customer_contacts')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'customer_id' => $id,
                    'contact_type' => 'EMAIL',
                    'label' => 'PRIMARY',
                    'contact_value' => $validated['email'],
                    'is_primary' => true,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }

            if (! empty($validated['streetLine'])) {
                DB::table('customer_addresses')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'customer_id' => $id,
                    'label' => 'HOME',
                    'street_line' => $validated['streetLine'],
                    'city' => $validated['city'] ?? null,
                    'province' => $validated['province'] ?? null,
                    'postal_code' => $validated['postalCode'] ?? null,
                    'is_primary' => true,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }

            DB::table('customer_credit_balances')->insert([
                'id' => (string) Str::uuid(),
                'tenant_id' => $ctx['tenantId'],
                'customer_id' => $id,
                'balance_amount' => 0,
                'updated_at' => now(),
            ]);
        });

        return response()->json(['success' => true, 'data' => ['id' => $id, 'recordNumber' => $recNo]], 201);
    }

    public function update(Request $request, string $customerId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'customerType' => ['required', 'in:INDIVIDUAL,BUSINESS'],
            'title' => ['nullable', 'string', 'max:30'],
            'firstName' => ['required', 'string', 'max:120'],
            'middleName' => ['nullable', 'string', 'max:100'],
            'lastName' => ['required', 'string', 'max:120'],
            'nickname' => ['nullable', 'string', 'max:80'],
            'gender' => ['nullable', 'in:MALE,FEMALE,OTHER,UNSPECIFIED'],
            'dateOfBirth' => ['nullable', 'date'],
            'idType' => ['nullable', 'string', 'max:40'],
            'idNumber' => ['nullable', 'string', 'max:80'],
            'occupation' => ['nullable', 'string', 'max:100'],
            'ethnicity' => ['nullable', 'string', 'max:60'],
            'religion' => ['nullable', 'string', 'max:60'],
            'maritalStatus' => ['nullable', 'string', 'max:40'],
            'customerGroupId' => ['nullable', 'uuid'],
            'branchLocationId' => ['nullable', 'uuid'],
            'notes' => ['nullable', 'string'],
            'phone' => ['nullable', 'string', 'max:40'],
            'email' => ['nullable', 'email', 'max:255'],
            'streetLine' => ['nullable', 'string'],
            'city' => ['nullable', 'string', 'max:100'],
            'province' => ['nullable', 'string', 'max:100'],
            'postalCode' => ['nullable', 'string', 'max:20'],
            'status' => ['sometimes', 'in:ACTIVE,INACTIVE'],
        ]);

        $exists = DB::table('customers')->where('id', $customerId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->exists();
        if (! $exists) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Klien tidak ditemukan']], 404);
        }

        DB::transaction(function () use ($ctx, $customerId, $validated) {
            DB::table('customers')->where('id', $customerId)->update([
                'customer_type' => $validated['customerType'],
                'title' => $validated['title'] ?? null,
                'first_name' => $validated['firstName'],
                'middle_name' => $validated['middleName'] ?? null,
                'last_name' => $validated['lastName'],
                'nickname' => $validated['nickname'] ?? null,
                'gender' => $validated['gender'] ?? 'UNSPECIFIED',
                'date_of_birth' => $validated['dateOfBirth'] ?? null,
                'id_type' => $validated['idType'] ?? null,
                'id_number' => $validated['idNumber'] ?? null,
                'occupation' => $validated['occupation'] ?? null,
                'ethnicity' => $validated['ethnicity'] ?? null,
                'religion' => $validated['religion'] ?? null,
                'marital_status' => $validated['maritalStatus'] ?? null,
                'customer_group_id' => $validated['customerGroupId'] ?? null,
                'branch_location_id' => $validated['branchLocationId'] ?? null,
                'notes' => $validated['notes'] ?? null,
                'status' => $validated['status'] ?? 'ACTIVE',
                'updated_at' => now(),
            ]);

            if (! empty($validated['phone'])) {
                DB::table('customer_contacts')->updateOrInsert(
                    ['customer_id' => $customerId, 'contact_type' => 'PHONE', 'is_primary' => true],
                    ['id' => (string) Str::uuid(), 'tenant_id' => $ctx['tenantId'], 'label' => 'PRIMARY', 'contact_value' => $validated['phone'], 'updated_at' => now(), 'created_at' => now()]
                );
            }
            if (! empty($validated['email'])) {
                DB::table('customer_contacts')->updateOrInsert(
                    ['customer_id' => $customerId, 'contact_type' => 'EMAIL', 'is_primary' => true],
                    ['id' => (string) Str::uuid(), 'tenant_id' => $ctx['tenantId'], 'label' => 'PRIMARY', 'contact_value' => $validated['email'], 'updated_at' => now(), 'created_at' => now()]
                );
            }
            if (! empty($validated['streetLine'])) {
                DB::table('customer_addresses')->updateOrInsert(
                    ['customer_id' => $customerId, 'is_primary' => true],
                    ['id' => (string) Str::uuid(), 'tenant_id' => $ctx['tenantId'], 'label' => 'HOME', 'street_line' => $validated['streetLine'], 'city' => $validated['city'] ?? null, 'province' => $validated['province'] ?? null, 'postal_code' => $validated['postalCode'] ?? null, 'updated_at' => now(), 'created_at' => now()]
                );
            }
        });

        return response()->json(['success' => true, 'data' => ['id' => $customerId]]);
    }

    public function destroy(Request $request, string $customerId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $deleted = DB::table('customers')->where('id', $customerId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->update(['deleted_at' => now(), 'status' => 'INACTIVE', 'updated_at' => now()]);
        if (! $deleted) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Klien tidak ditemukan']], 404);
        }
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    public function bulkDelete(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate(['ids' => ['required', 'array', 'min:1'], 'ids.*' => ['uuid']]);
        DB::table('customers')->where('tenant_id', $ctx['tenantId'])->whereIn('id', $validated['ids'])->update(['deleted_at' => now(), 'status' => 'INACTIVE', 'updated_at' => now()]);
        return response()->json(['success' => true, 'data' => ['deletedCount' => count($validated['ids'])]]);
    }

    public function storeSubAccount(Request $request, string $customerId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'subjectKind' => ['required', 'in:PET,HUMAN_DEPENDENT,OTHER'],
            'species' => ['nullable', 'string', 'max:60'],
            'breed' => ['nullable', 'string', 'max:80'],
            'gender' => ['nullable', 'in:MALE,FEMALE,NEUTERED_MALE,SPAYED_FEMALE,UNKNOWN'],
        ]);

        $customer = DB::table('customers')->where('id', $customerId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->first();
        if (! $customer) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Klien induk tidak ditemukan']], 404);
        }

        $subId = (string) Str::uuid();
        $code = 'PET-' . strtoupper(Str::random(5));
        DB::table('customer_sub_accounts')->insert([
            'id' => $subId,
            'tenant_id' => $ctx['tenantId'],
            'customer_id' => $customerId,
            'sub_account_code' => $code,
            'name' => $validated['name'],
            'subject_kind' => $validated['subjectKind'],
            'species' => $validated['species'] ?? null,
            'breed' => $validated['breed'] ?? null,
            'gender' => $validated['gender'] ?? 'UNKNOWN',
            'status' => 'ACTIVE',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return response()->json(['success' => true, 'data' => ['id' => $subId, 'subAccountCode' => $code]], 201);
    }

    public function destroySubAccount(Request $request, string $customerId, string $subAccountId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('customer_sub_accounts')->where('id', $subAccountId)->where('customer_id', $customerId)->where('tenant_id', $ctx['tenantId'])->update(['deleted_at' => now(), 'updated_at' => now()]);
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    public function storeReminder(Request $request, string $customerId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'title' => ['required', 'string', 'max:150'],
            'dueDate' => ['required', 'date'],
            'channel' => ['required', 'in:IN_APP,EMAIL,SMS,WHATSAPP'],
        ]);
        $id = (string) Str::uuid();
        DB::table('customer_reminders')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'customer_id' => $customerId,
            'title' => $validated['title'],
            'due_date' => $validated['dueDate'],
            'channel' => $validated['channel'],
            'status' => 'SCHEDULED',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function creditLedger(Request $request, string $customerId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('customers')->where('id', $customerId)->where('tenant_id', $ctx['tenantId'])->firstOrFail();

        $rows = DB::table('customer_credit_ledger')
            ->where('tenant_id', $ctx['tenantId'])
            ->where('customer_id', $customerId)
            ->orderByDesc('created_at')
            ->limit(50)
            ->get();

        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function topUpCredit(Request $request, string $customerId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'amount' => ['required', 'numeric', 'gt:0'],
            'notes' => ['nullable', 'string', 'max:255'],
        ]);

        $customer = DB::table('customers')->where('id', $customerId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();

        $newBal = DB::transaction(function () use ($ctx, $customer, $validated) {
            $balRow = DB::table('customer_credit_balances')->where('customer_id', $customer->id)->lockForUpdate()->first();
            $current = (float) ($balRow->balance_amount ?? 0);
            $next = $current + (float) $validated['amount'];

            DB::table('customer_credit_balances')->updateOrInsert(
                ['customer_id' => $customer->id],
                ['id' => $balRow?->id ?? (string) Str::uuid(), 'tenant_id' => $ctx['tenantId'], 'balance_amount' => $next, 'updated_at' => now()]
            );

            DB::table('customer_credit_ledger')->insert([
                'id' => (string) Str::uuid(),
                'tenant_id' => $ctx['tenantId'],
                'customer_id' => $customer->id,
                'entry_type' => 'TOP_UP',
                'amount_delta' => (float) $validated['amount'],
                'balance_after' => $next,
                'reference_type' => 'MANUAL_TOPUP',
                'notes' => $validated['notes'] ?? 'Deposit Uang Muka Klien',
                'created_by' => $ctx['userId'],
                'created_at' => now(),
            ]);

            return $next;
        });

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'CRM', 'customer_credit_balances', $customer->id, 'CREDIT_TOPUP', null, ['amount' => $validated['amount'], 'balanceAfter' => $newBal], $request);
        return response()->json(['success' => true, 'data' => ['balanceAmount' => $newBal]], 201);
    }

    public function scanCard(Request $request, CustomerCardOcrService $ocr, MediaStorageService $storage): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'rawText' => ['nullable', 'string', 'max:15000'],
            'image' => ['nullable', 'file', 'max:10240'],
        ]);

        $rawText = (string) ($validated['rawText'] ?? '');
        $cardPhotoUrl = null;
        if ($request->hasFile('image')) {
            try {
                $stored = $storage->storeUploadedFile($request->file('image'), $ctx['tenantId'], 'customer-cards');
                $cardPhotoUrl = MediaStorageService::signStorageUrl($stored['url']);
            } catch (\Throwable $e) {
                return response()->json([
                    'success' => false,
                    'error' => ['code' => 'CARD_UPLOAD_FAILED', 'message' => $e->getMessage()],
                ], 502);
            }
        }

        $parsed = $ocr->parseCardText($rawText);
        $duplicates = $ocr->findDuplicateCandidates(
            $ctx['tenantId'],
            $parsed['idNumber'],
            $parsed['phone'],
            $parsed['email'],
            $parsed['firstName'],
        );

        return response()->json([
            'success' => true,
            'data' => [
                'parsed' => $parsed,
                'cardPhotoUrl' => $cardPhotoUrl,
                'duplicateCandidates' => $duplicates,
            ],
        ]);
    }

    public function mergePreview(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'sourceId' => ['required', 'uuid'],
            'targetId' => ['required', 'uuid', 'different:sourceId'],
        ]);

        $buildSummary = function (string $id) use ($ctx) {
            $c = DB::table('customers')->where('id', $id)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();
            $phone = DB::table('customer_contacts')->where('customer_id', $id)->where('contact_type', 'PHONE')->value('contact_value') ?? '-';
            $email = DB::table('customer_contacts')->where('customer_id', $id)->where('contact_type', 'EMAIL')->value('contact_value') ?? '-';
            $addr = DB::table('customer_addresses')->where('customer_id', $id)->first();
            $balance = (float) (DB::table('customer_credit_balances')->where('customer_id', $id)->value('balance_amount') ?? 0);

            return [
                'id' => $c->id,
                'recordNumber' => $c->record_number,
                'fullName' => trim("{$c->first_name} {$c->last_name}"),
                'firstName' => $c->first_name,
                'lastName' => $c->last_name,
                'idType' => $c->id_type,
                'idNumber' => $c->id_number,
                'phone' => $phone,
                'email' => $email,
                'addressText' => $addr ? trim(implode(', ', array_filter([$addr->street_line, $addr->city, $addr->province]))) : '-',
                'creditBalance' => $balance,
                'subAccountsCount' => DB::table('customer_sub_accounts')->where('customer_id', $id)->whereNull('deleted_at')->count(),
                'appointmentsCount' => DB::table('appointments')->where('customer_id', $id)->whereNull('deleted_at')->count(),
                'invoicesCount' => DB::table('sales_invoices')->where('customer_id', $id)->whereNull('deleted_at')->count(),
                'packagesCount' => Schema::hasTable('customer_packages') ? DB::table('customer_packages')->where('customer_id', $id)->count() : 0,
            ];
        };

        return response()->json([
            'success' => true,
            'data' => [
                'source' => $buildSummary($validated['sourceId']),
                'target' => $buildSummary($validated['targetId']),
            ],
        ]);
    }

    public function merge(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'sourceCustomerId' => ['required', 'uuid'],
            'targetCustomerId' => ['required', 'uuid', 'different:sourceCustomerId'],
            'resolutionStrategy' => ['required', 'array'],
        ]);

        $summary = [];
        DB::transaction(function () use ($ctx, $validated, $request, &$summary) {
            $source = DB::table('customers')->where('id', $validated['sourceCustomerId'])->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();
            $target = DB::table('customers')->where('id', $validated['targetCustomerId'])->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();

            $strategy = $validated['resolutionStrategy'];
            $profileUpdate = ['updated_at' => now()];

            $useSourceProfile = ($strategy['profile'] ?? null) === 'USE_SOURCE';
            foreach ([
                'first_name' => 'firstName',
                'last_name' => 'lastName',
                'id_type' => 'idType',
                'id_number' => 'idNumber',
                'occupation' => 'occupation',
                'religion' => 'religion',
                'marital_status' => 'maritalStatus',
            ] as $col => $key) {
                $pref = $strategy[$key] ?? ($useSourceProfile ? 'USE_SOURCE' : 'FILL_MISSING');
                if ($pref === 'USE_SOURCE' && ! empty($source->{$col})) {
                    $profileUpdate[$col] = $source->{$col};
                } elseif (empty($target->{$col}) && ! empty($source->{$col}) && $pref !== 'KEEP_TARGET') {
                    $profileUpdate[$col] = $source->{$col};
                }
            }
            if (($target->gender === 'UNSPECIFIED' || empty($target->gender)) && ! empty($source->gender) && $source->gender !== 'UNSPECIFIED') {
                $profileUpdate['gender'] = $source->gender;
            }
            if (! empty($source->notes) && empty($target->notes)) {
                $profileUpdate['notes'] = $source->notes;
            } elseif (! empty($source->notes) && ! empty($target->notes) && $source->notes !== $target->notes) {
                $profileUpdate['notes'] = trim($target->notes . "\n[Dari Gabung {$source->record_number}]: " . $source->notes);
            }
            DB::table('customers')->where('id', $target->id)->update($profileUpdate);

            $movedSubAccounts = DB::table('customer_sub_accounts')->where('tenant_id', $ctx['tenantId'])->where('customer_id', $source->id)->update(['customer_id' => $target->id, 'updated_at' => now()]);
            $movedAppointments = DB::table('appointments')->where('tenant_id', $ctx['tenantId'])->where('customer_id', $source->id)->update(['customer_id' => $target->id, 'updated_at' => now()]);
            $movedInvoices = DB::table('sales_invoices')->where('tenant_id', $ctx['tenantId'])->where('customer_id', $source->id)->update(['customer_id' => $target->id, 'updated_at' => now()]);

            // Reassign all other customer-linked domain tables safely
            foreach ([
                'appointment_waitlist',
                'queue_tokens',
                'patient_clinical_notes',
                'prescription_records',
                'message_threads',
                'sales_payments',
                'sales_credit_notes',
                'sales_refunds',
                'customer_reminders',
                'customer_field_values',
                'customer_service_subscriptions',
                'customer_packages',
                'booking_letters',
                'patient_vaccinations',
                'patient_medical_attachments',
                'inpatient_discharge_summaries',
                'reminder_dispatch_logs',
            ] as $tbl) {
                if (Schema::hasTable($tbl) && Schema::hasColumn($tbl, 'customer_id')) {
                    DB::table($tbl)->where('customer_id', $source->id)->update(['customer_id' => $target->id]);
                }
            }

            // Copy non-duplicate contacts & fallback address to target
            $existingValues = DB::table('customer_contacts')
                ->where('customer_id', $target->id)
                ->pluck('contact_value')
                ->map(fn ($v) => strtolower((string) $v))
                ->all();
            $srcContacts = DB::table('customer_contacts')->where('customer_id', $source->id)->get();
            foreach ($srcContacts as $sc) {
                if (! in_array(strtolower((string) $sc->contact_value), $existingValues, true)) {
                    $hasSameType = DB::table('customer_contacts')
                        ->where('customer_id', $target->id)
                        ->where('contact_type', $sc->contact_type)
                        ->exists();
                    DB::table('customer_contacts')->where('id', $sc->id)->update([
                        'customer_id' => $target->id,
                        'is_primary' => ! $hasSameType,
                        'updated_at' => now(),
                    ]);
                }
            }

            $targetHasAddr = DB::table('customer_addresses')->where('customer_id', $target->id)->exists();
            if (! $targetHasAddr) {
                DB::table('customer_addresses')->where('customer_id', $source->id)->update(['customer_id' => $target->id, 'updated_at' => now()]);
            }

            $srcBal = (float) (DB::table('customer_credit_balances')->where('customer_id', $source->id)->value('balance_amount') ?? 0);
            if ($srcBal > 0) {
                $tgtBal = (float) (DB::table('customer_credit_balances')->where('customer_id', $target->id)->value('balance_amount') ?? 0);
                $newBal = $tgtBal + $srcBal;
                DB::table('customer_credit_balances')->updateOrInsert(
                    ['customer_id' => $target->id],
                    ['id' => (string) Str::uuid(), 'tenant_id' => $ctx['tenantId'], 'balance_amount' => $newBal, 'updated_at' => now()]
                );
                DB::table('customer_credit_balances')->where('customer_id', $source->id)->update(['balance_amount' => 0, 'updated_at' => now()]);
                DB::table('customer_credit_ledger')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'customer_id' => $target->id,
                    'entry_type' => 'MERGE_TRANSFER',
                    'amount_delta' => $srcBal,
                    'balance_after' => $newBal,
                    'reference_type' => 'CUSTOMER_MERGE',
                    'reference_id' => $source->id,
                    'created_by' => $ctx['userId'],
                    'created_at' => now(),
                ]);
            }

            DB::table('customers')->where('id', $source->id)->update([
                'status' => 'MERGED',
                'merged_into_customer_id' => $target->id,
                'deleted_at' => now(),
                'updated_at' => now(),
            ]);
            $mergeLogId = (string) Str::uuid();
            DB::table('customer_merge_logs')->insert([
                'id' => $mergeLogId,
                'tenant_id' => $ctx['tenantId'],
                'source_customer_id' => $source->id,
                'target_customer_id' => $target->id,
                'resolution_strategy' => json_encode($validated['resolutionStrategy']),
                'source_snapshot' => json_encode((array) $source),
                'merged_by' => $ctx['userId'],
                'merged_at' => now(),
            ]);

            AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'CRM', 'customer_merge_logs', $mergeLogId, 'MERGE', (array) $source, ['mergedInto' => $target->id], $request);

            $summary = [
                'movedSubAccounts' => $movedSubAccounts,
                'movedAppointments' => $movedAppointments,
                'movedInvoices' => $movedInvoices,
                'transferredCredit' => $srcBal,
            ];
        });

        return response()->json(['success' => true, 'data' => ['merged' => true, 'summary' => $summary]]);
    }

    // --- SELF-REGISTRATION CONFIG & PUBLIC PORTAL ---
    public function selfRegistrations(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $tenant = DB::table('tenants')->where('id', $ctx['tenantId'])->first();
        $config = DB::table('self_registration_configs')->where('tenant_id', $ctx['tenantId'])->first();
        $submissions = DB::table('self_registration_submissions')
            ->where('tenant_id', $ctx['tenantId'])
            ->orderByDesc('created_at')
            ->limit(50)
            ->get()
            ->map(fn ($s) => [
                'id' => $s->id,
                'status' => $s->status,
                'matchedCustomerId' => $s->matched_customer_id,
                'payload' => json_decode((string) $s->submitted_payload, true),
                'createdAt' => $s->created_at,
                'reviewedAt' => $s->reviewed_at,
            ]);

        return response()->json([
            'success' => true,
            'data' => [
                'defaultSlug' => strtolower($config?->public_slug ?: ($tenant?->code ?: 'assya-clinic')),
                'config' => $config ? [
                    'id' => $config->id,
                    'locationId' => $config->location_id,
                    'publicSlug' => $config->public_slug,
                    'requireApproval' => (bool) $config->require_approval,
                    'isEnabled' => (bool) $config->is_enabled,
                ] : null,
                'submissions' => $submissions,
            ],
        ]);
    }

    public function updateSelfRegistrationConfig(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'locationId' => ['nullable', 'uuid'],
            'publicSlug' => ['required', 'alpha_dash', 'max:80'],
            'requireApproval' => ['required', 'boolean'],
            'isEnabled' => ['required', 'boolean'],
        ]);

        $existing = DB::table('self_registration_configs')->where('tenant_id', $ctx['tenantId'])->first();
        $id = $existing?->id ?? (string) Str::uuid();

        DB::table('self_registration_configs')->updateOrInsert(
            ['tenant_id' => $ctx['tenantId']],
            [
                'id' => $id,
                'location_id' => $validated['locationId'] ?? null,
                'public_slug' => strtolower($validated['publicSlug']),
                'require_approval' => $validated['requireApproval'],
                'visible_fields' => json_encode(['firstName', 'lastName', 'phone', 'email', 'petName', 'species']),
                'is_enabled' => $validated['isEnabled'],
                'updated_at' => now(),
            ]
        );

        return response()->json(['success' => true, 'data' => ['id' => $id, 'publicSlug' => strtolower($validated['publicSlug'])]]);
    }

    private function resolveSelfRegistrationConfig(string $slug): ?array
    {
        $cleanSlug = strtolower(trim($slug));
        $reg = DB::table('self_registration_configs')
            ->where('public_slug', $cleanSlug)
            ->first();

        if ($reg) {
            if (! $reg->is_enabled) {
                return null;
            }
            $tenant = DB::table('tenants')->where('id', $reg->tenant_id)->where('status', 'ACTIVE')->first();

            return $tenant ? ['config' => $reg, 'tenant' => $tenant] : null;
        }

        $tenant = DB::table('tenants')
            ->whereRaw('LOWER(code) = ?', [$cleanSlug])
            ->where('status', 'ACTIVE')
            ->first();
        if (! $tenant) {
            return null;
        }

        $existingDisabled = DB::table('self_registration_configs')
            ->where('tenant_id', $tenant->id)
            ->where('is_enabled', false)
            ->exists();
        if ($existingDisabled) {
            return null;
        }

        $defaultLoc = DB::table('locations')
            ->where('tenant_id', $tenant->id)
            ->whereNull('deleted_at')
            ->where('status', 'ACTIVE')
            ->orderBy('created_at')
            ->first();

        $syntheticConfig = (object) [
            'id' => null,
            'tenant_id' => $tenant->id,
            'location_id' => $defaultLoc?->id,
            'public_slug' => strtolower($tenant->code),
            'require_approval' => false,
            'is_enabled' => true,
        ];

        return ['config' => $syntheticConfig, 'tenant' => $tenant];
    }

    public function publicSelfRegisterShow(string $slug): JsonResponse
    {
        $resolved = $this->resolveSelfRegistrationConfig($slug);
        if (! $resolved) {
            return response()->json(['success' => false, 'error' => ['code' => 'PORTAL_DISABLED', 'message' => 'Portal registrasi tidak ditemukan atau nonaktif']], 404);
        }

        $config = $resolved['config'];
        $tenant = $resolved['tenant'];
        $locations = DB::table('locations')
            ->where('tenant_id', $tenant->id)
            ->whereNull('deleted_at')
            ->where('status', 'ACTIVE')
            ->orderBy('name')
            ->get(['id', 'name', 'address_line', 'city', 'phone']);

        $defaultLoc = $locations->firstWhere('id', $config->location_id) ?: $locations->first();
        $tenantSlug = strtolower((string) $tenant->code);

        return response()->json([
            'success' => true,
            'data' => [
                'publicSlug' => $config->public_slug,
                'public_slug' => $config->public_slug,
                'requireApproval' => (bool) $config->require_approval,
                'require_approval' => (bool) $config->require_approval,
                'tenantName' => $tenant->name,
                'tenant_name' => $tenant->name,
                'locationName' => $defaultLoc?->name,
                'location_name' => $defaultLoc?->name,
                'defaultLocationId' => $defaultLoc?->id,
                'clinic' => [
                    'name' => $tenant->name,
                    'logoUrl' => $tenant->logo_url ?? null,
                    'tagline' => $tenant->tagline ?? null,
                    'phone' => $tenant->phone ?? ($defaultLoc?->phone ?? null),
                    'addressLine' => $tenant->address_line ?? ($defaultLoc?->address_line ?? null),
                ],
                'locations' => $locations->map(fn ($l) => [
                    'id' => $l->id,
                    'name' => $l->name,
                    'addressLine' => $l->address_line,
                    'city' => $l->city,
                ])->values(),
                'portalPath' => "#/Portal/{$tenantSlug}",
                'bookingPath' => "#/Booking/{$tenantSlug}",
            ],
        ]);
    }

    public function publicSelfRegisterCheckPhone(Request $request, string $slug): JsonResponse
    {
        $resolved = $this->resolveSelfRegistrationConfig($slug);
        if (! $resolved) {
            return response()->json(['success' => false, 'error' => ['code' => 'PORTAL_DISABLED', 'message' => 'Portal registrasi tidak ditemukan atau nonaktif']], 404);
        }

        $validated = $request->validate([
            'phone' => ['required', 'string', 'max:40'],
        ]);

        $existing = CustomerLookupService::findActiveCustomerByPhone($resolved['tenant']->id, $validated['phone']);
        if (! $existing) {
            return response()->json(['success' => true, 'data' => ['exists' => false]]);
        }

        $petCount = DB::table('customer_sub_accounts')
            ->where('customer_id', $existing->id)
            ->whereNull('deleted_at')
            ->count();

        return response()->json([
            'success' => true,
            'data' => [
                'exists' => true,
                'recordNumber' => $existing->record_number,
                'maskedName' => CustomerLookupService::maskName((string) $existing->first_name, $existing->last_name),
                'petCount' => $petCount,
            ],
        ]);
    }

    public function publicSelfRegisterSubmit(Request $request, string $slug, OutboundMessagingService $messaging): JsonResponse
    {
        $resolved = $this->resolveSelfRegistrationConfig($slug);
        if (! $resolved) {
            return response()->json(['success' => false, 'error' => ['code' => 'PORTAL_DISABLED', 'message' => 'Portal registrasi tidak ditemukan atau nonaktif']], 404);
        }

        $config = $resolved['config'];
        $tenant = $resolved['tenant'];

        $validated = $request->validate([
            'locationId' => ['nullable', 'uuid'],
            'firstName' => ['required', 'string', 'max:100'],
            'lastName' => ['nullable', 'string', 'max:100'],
            'phone' => ['required', 'string', 'max:40'],
            'email' => ['nullable', 'email', 'max:255'],
            'streetLine' => ['nullable', 'string', 'max:300'],
            'city' => ['nullable', 'string', 'max:100'],
            'portalPin' => ['nullable', 'string', 'min:4', 'max:12'],
            'isPetHotelIntake' => ['nullable', 'boolean'],
            'emergencyContactName' => ['nullable', 'string', 'max:120'],
            'emergencyContactPhone' => ['nullable', 'string', 'max:40'],
            'petName' => ['nullable', 'string', 'max:120'],
            'species' => ['nullable', 'string', 'max:60'],
            'pets' => ['nullable', 'array', 'max:15'],
            'pets.*.name' => ['required_with:pets', 'string', 'max:120'],
            'pets.*.species' => ['nullable', 'string', 'max:60'],
            'pets.*.breed' => ['nullable', 'string', 'max:80'],
            'pets.*.gender' => ['nullable', 'in:MALE,FEMALE,UNKNOWN'],
            'pets.*.dateOfBirth' => ['nullable', 'date'],
            'pets.*.colorMarkings' => ['nullable', 'string', 'max:120'],
            'pets.*.microchipNumber' => ['nullable', 'string', 'max:80'],
            'pets.*.allergies' => ['nullable', 'string', 'max:400'],
            'pets.*.vaccineStatus' => ['nullable', 'string', 'max:120'],
            'pets.*.dewormedStatus' => ['nullable', 'string', 'max:120'],
            'pets.*.dietHabit' => ['nullable', 'string', 'max:500'],
            'pets.*.temperament' => ['nullable', 'string', 'max:120'],
            'duplicateAction' => ['nullable', 'in:CHECK,LINK_EXISTING,SUBMIT_FOR_REVIEW'],
            'verificationSecret' => ['nullable', 'string', 'max:60'],
        ]);

        $petsList = array_values(array_filter($validated['pets'] ?? [], fn ($p) => ! empty(trim((string) ($p['name'] ?? '')))));
        if (empty($petsList) && ! empty(trim((string) ($validated['petName'] ?? '')))) {
            $petsList = [[
                'name' => trim((string) $validated['petName']),
                'species' => $validated['species'] ?: 'Kucing',
            ]];
        }
        $validated['pets'] = $petsList;
        $validated['petName'] = $petsList[0]['name'] ?? ($validated['petName'] ?? null);
        $validated['species'] = $petsList[0]['species'] ?? ($validated['species'] ?? null);
        $validated['lastName'] = trim((string) ($validated['lastName'] ?? ''));

        $existingCustomer = CustomerLookupService::findActiveCustomerByPhone($tenant->id, $validated['phone']);
        $dupAction = $validated['duplicateAction'] ?? 'CHECK';

        if ($existingCustomer && $dupAction === 'CHECK') {
            $petCount = DB::table('customer_sub_accounts')
                ->where('customer_id', $existingCustomer->id)
                ->whereNull('deleted_at')
                ->count();

            return response()->json([
                'success' => false,
                'error' => [
                    'code' => 'DUPLICATE_PHONE_FOUND',
                    'message' => 'Nomor WhatsApp sudah terdaftar di klinik. Pilih hubungkan hewan baru ke profil Anda atau ajukan ke resepsionis.',
                ],
                'data' => [
                    'existingCustomer' => [
                        'recordNumber' => $existingCustomer->record_number,
                        'maskedName' => CustomerLookupService::maskName((string) $existingCustomer->first_name, $existingCustomer->last_name),
                        'petCount' => $petCount,
                    ],
                ],
            ], 409);
        }

        if ($existingCustomer && $dupAction === 'LINK_EXISTING' && ! empty($validated['verificationSecret'])) {
            if (! CustomerLookupService::verifyCustomerSecret($existingCustomer, (string) $validated['verificationSecret'])) {
                return response()->json([
                    'success' => false,
                    'error' => [
                        'code' => 'INVALID_PIN',
                        'message' => 'PIN Portal atau Nomor Rekam Klien (ASSYA-...) tidak cocok dengan pemilik nomor HP tersebut.',
                    ],
                ], 422);
            }
        }

        $targetLocationId = $validated['locationId'] ?? $config->location_id;
        $configId = $config->id;
        if (! $configId) {
            $configId = (string) Str::uuid();
            DB::table('self_registration_configs')->insert([
                'id' => $configId,
                'tenant_id' => $tenant->id,
                'location_id' => $targetLocationId,
                'public_slug' => strtolower($tenant->code),
                'require_approval' => false,
                'visible_fields' => json_encode(['firstName', 'lastName', 'phone', 'email', 'streetLine', 'pets']),
                'is_enabled' => true,
                'updated_at' => now(),
            ]);
        }

        $subId = (string) Str::uuid();
        $matchedCustId = null;
        $linkedToExisting = false;
        $issuedPin = null;
        $accessToken = null;
        $recordNumber = null;
        $petsCreated = [];

        $canAutoLinkExisting = $existingCustomer
            && $dupAction === 'LINK_EXISTING'
            && ! empty($validated['verificationSecret'])
            && ! $config->require_approval;

        $status = $config->require_approval
            ? 'PENDING'
            : (($existingCustomer && ! $canAutoLinkExisting) ? 'PENDING' : 'APPROVED');

        if ($existingCustomer && $dupAction === 'SUBMIT_FOR_REVIEW') {
            $status = 'PENDING';
            $validated['linkToCustomerId'] = $existingCustomer->id;
        } elseif ($existingCustomer && $dupAction === 'LINK_EXISTING' && ! $canAutoLinkExisting) {
            $status = 'PENDING';
            $validated['linkToCustomerId'] = $existingCustomer->id;
        }

        $plainPinForPending = ! empty($validated['portalPin']) ? trim((string) $validated['portalPin']) : null;
        if ($plainPinForPending && $status === 'PENDING') {
            $validated['portalPinHash'] = Hash::make($plainPinForPending);
        }
        unset($validated['portalPin'], $validated['verificationSecret']);

        DB::transaction(function () use (
            $tenant,
            $configId,
            $targetLocationId,
            $validated,
            $subId,
            $status,
            $existingCustomer,
            $canAutoLinkExisting,
            $plainPinForPending,
            &$matchedCustId,
            &$linkedToExisting,
            &$issuedPin,
            &$accessToken,
            &$recordNumber,
            &$petsCreated
        ) {
            if ($status === 'APPROVED') {
                if ($canAutoLinkExisting && $existingCustomer) {
                    $matchedCustId = $existingCustomer->id;
                    $linkedToExisting = true;
                    $recordNumber = $existingCustomer->record_number;
                    $accessToken = null;
                    $petsCreated = $this->attachPetsAndHotelFieldsToCustomer($tenant->id, $matchedCustId, $validated);
                } else {
                    $provisioned = $this->provisionCustomerFromPayload(
                        $tenant->id,
                        $targetLocationId,
                        array_merge($validated, ['plainPin' => $plainPinForPending]),
                        null
                    );
                    $matchedCustId = $provisioned['customerId'];
                    $recordNumber = $provisioned['recordNumber'];
                    $issuedPin = $provisioned['pin'];
                    $accessToken = $provisioned['accessToken'];
                    $petsCreated = $provisioned['pets'];
                }
            }

            DB::table('self_registration_submissions')->insert([
                'id' => $subId,
                'tenant_id' => $tenant->id,
                'config_id' => $configId,
                'submitted_payload' => json_encode($validated),
                'status' => $status,
                'matched_customer_id' => $matchedCustId,
                'created_at' => now(),
                'reviewed_at' => $status === 'APPROVED' ? now() : null,
            ]);
        });

        $tenantSlug = strtolower((string) $tenant->code);
        $whatsappDispatched = false;

        if ($status === 'APPROVED' && $matchedCustId && ! empty($validated['phone'])) {
            $petSummary = count($petsCreated) > 0
                ? implode(', ', array_map(fn ($p) => "{$p['name']} ({$p['species']})", $petsCreated))
                : '-';
            $pinLine = $issuedPin ? "PIN Portal: {$issuedPin}\n" : '';
            $waBody = "Halo {$validated['firstName']}, pendaftaran Anda di {$tenant->name} berhasil!\n"
                . "No. Rekam Klien: {$recordNumber}\n"
                . $pinLine
                . "Pasien/Hewan: {$petSummary}\n"
                . "Gunakan No. WA & PIN/No. Rekam di atas untuk masuk Buku Kesehatan Digital (#/Portal/{$tenantSlug}) atau Booking Online (#/Booking/{$tenantSlug}).";

            try {
                $waRes = $messaging->dispatch(
                    $tenant->id,
                    'WHATSAPP',
                    $matchedCustId,
                    "Selamat Datang di {$tenant->name}",
                    $waBody,
                    CustomerLookupService::normalizePhone($validated['phone'])
                );
                $whatsappDispatched = ($waRes['status'] ?? '') === 'SENT';
            } catch (\Throwable) {
                $whatsappDispatched = false;
            }
        }

        return response()->json([
            'success' => true,
            'data' => [
                'id' => $subId,
                'status' => $status,
                'customerId' => $matchedCustId,
                'linkedToExisting' => $linkedToExisting,
                'recordNumber' => $recordNumber,
                'portalPin' => $issuedPin,
                'accessToken' => $accessToken,
                'pets' => $petsCreated,
                'whatsappDispatched' => $whatsappDispatched,
                'portalPath' => $accessToken ? "#/Portal/{$tenantSlug}?token={$accessToken}" : "#/Portal/{$tenantSlug}",
                'bookingPath' => "#/Booking/{$tenantSlug}",
            ],
        ], 201);
    }

    public function decideSelfRegistration(Request $request, string $submissionId, OutboundMessagingService $messaging): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate(['decision' => ['required', 'in:APPROVE,REJECT']]);

        $sub = DB::table('self_registration_submissions')
            ->where('id', $submissionId)
            ->where('tenant_id', $ctx['tenantId'])
            ->firstOrFail();

        if ($sub->status !== 'PENDING') {
            return response()->json(['success' => false, 'error' => ['code' => 'ALREADY_REVIEWED', 'message' => 'Pengajuan sudah diproses']], 422);
        }

        $matchedCustId = null;
        $recordNumber = null;
        $issuedPin = null;
        $nextStatus = $validated['decision'] === 'APPROVE' ? 'APPROVED' : 'REJECTED';
        $payload = json_decode((string) $sub->submitted_payload, true) ?: [];

        DB::transaction(function () use ($ctx, $sub, $nextStatus, $payload, &$matchedCustId, &$recordNumber, &$issuedPin) {
            if ($nextStatus === 'APPROVED') {
                if (! empty($payload['linkToCustomerId'])) {
                    $targetCust = DB::table('customers')
                        ->where('id', $payload['linkToCustomerId'])
                        ->where('tenant_id', $ctx['tenantId'])
                        ->whereNull('deleted_at')
                        ->first();
                    if ($targetCust) {
                        $matchedCustId = $targetCust->id;
                        $recordNumber = $targetCust->record_number;
                        $this->attachPetsAndHotelFieldsToCustomer($ctx['tenantId'], $matchedCustId, $payload);
                    }
                }

                if (! $matchedCustId) {
                    $config = DB::table('self_registration_configs')->where('id', $sub->config_id)->first();
                    $provisioned = $this->provisionCustomerFromPayload($ctx['tenantId'], $payload['locationId'] ?? $config?->location_id, $payload, $ctx['userId']);
                    $matchedCustId = $provisioned['customerId'];
                    $recordNumber = $provisioned['recordNumber'];
                    $issuedPin = $provisioned['pin'];
                }
            }

            DB::table('self_registration_submissions')->where('id', $sub->id)->update([
                'status' => $nextStatus,
                'matched_customer_id' => $matchedCustId,
                'reviewed_by' => $ctx['userId'],
                'reviewed_at' => now(),
            ]);
        });

        if ($nextStatus === 'APPROVED' && $matchedCustId && ! empty($payload['phone'])) {
            $tenant = DB::table('tenants')->where('id', $ctx['tenantId'])->first();
            $tenantSlug = strtolower((string) ($tenant->code ?? 'assya-clinic'));
            $pinLine = $issuedPin ? "PIN Portal: {$issuedPin}\n" : '';
            try {
                $messaging->dispatch(
                    $ctx['tenantId'],
                    'WHATSAPP',
                    $matchedCustId,
                    'Registrasi Disetujui',
                    "Halo {$payload['firstName']}, pendaftaran akun Anda di {$tenant?->name} telah disetujui.\nNo. Rekam: {$recordNumber}\n{$pinLine}Portal: #/Portal/{$tenantSlug}",
                    CustomerLookupService::normalizePhone((string) $payload['phone'])
                );
            } catch (\Throwable) {
                // Non-blocking WA dispatch
            }
        }

        return response()->json([
            'success' => true,
            'data' => [
                'status' => $nextStatus,
                'customerId' => $matchedCustId,
                'recordNumber' => $recordNumber,
                'portalPin' => $issuedPin,
            ],
        ]);
    }

    /**
     * @return array{customerId: string, recordNumber: string, pin: ?string, accessToken: string, pets: array<int, array<string, string>>}
     */
    private function provisionCustomerFromPayload(string $tenantId, ?string $locationId, array $payload, ?string $actorUserId): array
    {
        $custId = (string) Str::uuid();
        $recordNumber = 'ASSYA-' . strtoupper(Str::random(6));
        $plainPin = ! empty($payload['plainPin']) ? trim((string) $payload['plainPin']) : null;
        $pinHash = $payload['portalPinHash'] ?? null;
        if (! $pinHash) {
            $plainPin = $plainPin ?: (string) random_int(100000, 999999);
            $pinHash = Hash::make($plainPin);
        }
        $accessToken = Str::random(40);

        $insertCustomer = [
            'id' => $custId,
            'tenant_id' => $tenantId,
            'branch_location_id' => $locationId,
            'record_number' => $recordNumber,
            'customer_type' => 'INDIVIDUAL',
            'first_name' => $payload['firstName'] ?? 'Klien',
            'last_name' => $payload['lastName'] ?? '',
            'joined_at' => now()->toDateString(),
            'notes' => ! empty($payload['isPetHotelIntake']) ? 'Registrasi Mandiri (+ Intake Pet Hotel)' : 'Registrasi Mandiri',
            'status' => 'ACTIVE',
            'created_by' => $actorUserId,
            'created_at' => now(),
            'updated_at' => now(),
        ];

        if (Schema::hasColumn('customers', 'portal_pin_hash')) {
            $insertCustomer['portal_pin_hash'] = $pinHash;
            $insertCustomer['portal_access_token'] = hash('sha256', $accessToken);
        }
        if (Schema::hasColumn('customers', 'emergency_contact_name')) {
            $insertCustomer['emergency_contact_name'] = $payload['emergencyContactName'] ?? null;
            $insertCustomer['emergency_contact_phone'] = $payload['emergencyContactPhone'] ?? null;
        }

        DB::table('customers')->insert($insertCustomer);

        if (! empty($payload['phone'])) {
            DB::table('customer_contacts')->insert([
                'id' => (string) Str::uuid(),
                'tenant_id' => $tenantId,
                'customer_id' => $custId,
                'contact_type' => 'PHONE',
                'label' => 'PRIMARY',
                'contact_value' => CustomerLookupService::normalizePhone((string) $payload['phone']),
                'is_primary' => true,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        if (! empty($payload['email'])) {
            DB::table('customer_contacts')->insert([
                'id' => (string) Str::uuid(),
                'tenant_id' => $tenantId,
                'customer_id' => $custId,
                'contact_type' => 'EMAIL',
                'label' => 'PRIMARY',
                'contact_value' => strtolower(trim((string) $payload['email'])),
                'is_primary' => true,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        if (! empty($payload['streetLine']) || ! empty($payload['city'])) {
            DB::table('customer_addresses')->insert([
                'id' => (string) Str::uuid(),
                'tenant_id' => $tenantId,
                'customer_id' => $custId,
                'label' => 'HOME',
                'street_line' => trim((string) ($payload['streetLine'] ?? '-')),
                'city' => $payload['city'] ?? null,
                'country' => 'Indonesia',
                'is_primary' => true,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        DB::table('customer_credit_balances')->insert([
            'id' => (string) Str::uuid(),
            'tenant_id' => $tenantId,
            'customer_id' => $custId,
            'balance_amount' => 0,
            'updated_at' => now(),
        ]);

        $petsCreated = $this->attachPetsAndHotelFieldsToCustomer($tenantId, $custId, $payload);

        return [
            'customerId' => $custId,
            'recordNumber' => $recordNumber,
            'pin' => $plainPin,
            'accessToken' => $accessToken,
            'pets' => $petsCreated,
        ];
    }

    /**
     * @return array<int, array<string, string>>
     */
    private function attachPetsAndHotelFieldsToCustomer(string $tenantId, string $customerId, array $payload): array
    {
        $pets = $payload['pets'] ?? [];
        if (empty($pets) && ! empty($payload['petName'])) {
            $pets = [[
                'name' => $payload['petName'],
                'species' => $payload['species'] ?? 'Kucing',
            ]];
        }

        $hasHotelCols = Schema::hasColumn('customer_sub_accounts', 'vaccine_status');
        if (Schema::hasColumn('customers', 'emergency_contact_name') && ! empty($payload['emergencyContactName'])) {
            DB::table('customers')->where('id', $customerId)->update([
                'emergency_contact_name' => $payload['emergencyContactName'],
                'emergency_contact_phone' => $payload['emergencyContactPhone'] ?? null,
                'updated_at' => now(),
            ]);
        }

        $created = [];
        foreach ($pets as $pet) {
            $petName = trim((string) ($pet['name'] ?? ''));
            if ($petName === '') {
                continue;
            }
            $existing = DB::table('customer_sub_accounts')
                ->where('tenant_id', $tenantId)
                ->where('customer_id', $customerId)
                ->whereNull('deleted_at')
                ->whereRaw('LOWER(name) = ?', [strtolower($petName)])
                ->first();
            if ($existing) {
                $created[] = ['id' => $existing->id, 'name' => $existing->name, 'species' => $existing->species ?? 'Kucing'];
                continue;
            }

            $subId = (string) Str::uuid();
            $species = $pet['species'] ?: 'Kucing';
            $allergyNotes = $pet['allergies'] ?? null;
            if (! $hasHotelCols) {
                $hotelParts = array_filter([
                    $allergyNotes,
                    ! empty($pet['vaccineStatus']) ? "Vaksin: {$pet['vaccineStatus']}" : null,
                    ! empty($pet['dewormedStatus']) ? "Obat Cacing: {$pet['dewormedStatus']}" : null,
                    ! empty($pet['dietHabit']) ? "Pakan: {$pet['dietHabit']}" : null,
                    ! empty($pet['temperament']) ? "Sifat: {$pet['temperament']}" : null,
                ]);
                $allergyNotes = ! empty($hotelParts) ? implode(' | ', $hotelParts) : null;
            }

            $row = [
                'id' => $subId,
                'tenant_id' => $tenantId,
                'customer_id' => $customerId,
                'sub_account_code' => 'PET-' . strtoupper(Str::random(5)),
                'name' => $petName,
                'subject_kind' => 'PET',
                'species' => $species,
                'breed' => $pet['breed'] ?? null,
                'gender' => $pet['gender'] ?? 'UNKNOWN',
                'date_of_birth' => $pet['dateOfBirth'] ?? null,
                'color_markings' => $pet['colorMarkings'] ?? null,
                'microchip_number' => $pet['microchipNumber'] ?? null,
                'allergies' => $allergyNotes,
                'status' => 'ACTIVE',
                'created_at' => now(),
                'updated_at' => now(),
            ];
            if ($hasHotelCols) {
                $row['vaccine_status'] = $pet['vaccineStatus'] ?? null;
                $row['dewormed_status'] = $pet['dewormedStatus'] ?? null;
                $row['diet_habit'] = $pet['dietHabit'] ?? null;
                $row['temperament'] = $pet['temperament'] ?? null;
            }

            DB::table('customer_sub_accounts')->insert($row);
            $created[] = ['id' => $subId, 'name' => $petName, 'species' => $species];
        }

        return $created;
    }

    // --- CUSTOMER CUSTOM TEMPLATES & DYNAMIC FIELD VALUES ---
    public function templates(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('customer_templates')
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('deleted_at')
            ->orderBy('name')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'name' => $r->name,
                'targetScope' => $r->target_scope,
                'fieldsSchema' => json_decode($r->fields_schema ?? '[]', true),
                'isActive' => (bool) $r->is_active,
            ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeTemplate(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'targetScope' => ['required', 'in:CUSTOMER,SUB_ACCOUNT'],
            'fieldsSchema' => ['required', 'array', 'min:1'],
            'fieldsSchema.*.key' => ['required', 'string', 'max:60'],
            'fieldsSchema.*.label' => ['required', 'string', 'max:120'],
            'fieldsSchema.*.fieldType' => ['required', 'in:TEXT,NUMBER,DATE'],
        ]);
        $id = (string) Str::uuid();
        DB::table('customer_templates')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'name' => $validated['name'],
            'target_scope' => $validated['targetScope'],
            'fields_schema' => json_encode($validated['fieldsSchema']),
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroyTemplate(Request $request, string $templateId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('customer_templates')->where('id', $templateId)->where('tenant_id', $ctx['tenantId'])->update(['deleted_at' => now(), 'updated_at' => now()]);
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    public function fieldValues(Request $request, string $customerId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('customer_field_values as cfv')
            ->join('customer_templates as ct', 'ct.id', '=', 'cfv.template_id')
            ->where('cfv.tenant_id', $ctx['tenantId'])
            ->where('cfv.customer_id', $customerId)
            ->whereNull('ct.deleted_at')
            ->select('cfv.*', 'ct.name as template_name')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'templateId' => $r->template_id,
                'templateName' => $r->template_name,
                'values' => json_decode($r->values_json ?? '{}', true),
                'updatedAt' => (string) $r->updated_at,
            ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function saveFieldValues(Request $request, string $customerId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'templateId' => ['required', 'uuid'],
            'values' => ['required', 'array'],
        ]);
        DB::table('customers')->where('id', $customerId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();
        DB::table('customer_templates')->where('id', $validated['templateId'])->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();

        $existing = DB::table('customer_field_values')
            ->where('customer_id', $customerId)
            ->where('template_id', $validated['templateId'])
            ->first();

        if ($existing) {
            DB::table('customer_field_values')->where('id', $existing->id)->update([
                'values_json' => json_encode($validated['values']),
                'updated_at' => now(),
            ]);
            $id = $existing->id;
        } else {
            $id = (string) Str::uuid();
            DB::table('customer_field_values')->insert([
                'id' => $id,
                'tenant_id' => $ctx['tenantId'],
                'template_id' => $validated['templateId'],
                'customer_id' => $customerId,
                'values_json' => json_encode($validated['values']),
                'updated_at' => now(),
            ]);
        }

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'CRM', 'customer_field_values', $id, 'UPDATE', null, $validated, $request);
        return response()->json(['success' => true, 'data' => ['id' => $id]]);
    }
}

<?php

namespace App\Domains\IAM\Controllers;

use App\Domains\IAM\Services\AuditLogger;
use App\Domains\IAM\Services\JwtService;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class AuthIamController extends Controller
{
    public function __construct(private readonly JwtService $jwt) {}

    private function issueSessionPair(string $userId, string $tenantId, ?string $staffId, bool $isOwner): array
    {
        $accessToken = $this->jwt->issueAccessToken([
            'sub' => $userId,
            'tid' => $tenantId,
            'sid' => $staffId,
            'owner' => $isOwner,
        ], 900);

        $refreshToken = bin2hex(random_bytes(32));
        DB::table('user_refresh_tokens')->insert([
            'id' => (string) Str::uuid(),
            'tenant_id' => $tenantId,
            'user_id' => $userId,
            'token_hash' => hash('sha256', $refreshToken),
            'expires_at' => now()->addDays(30),
            'created_at' => now(),
        ]);

        return [
            'accessToken' => $accessToken,
            'refreshToken' => $refreshToken,
            'expiresInSeconds' => 900,
            'tokenType' => 'Bearer',
        ];
    }

    public function login(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'tenantCode' => ['required', 'string'],
            'identifier' => ['required', 'string'],
            'password' => ['required', 'string'],
        ]);

        $tenant = DB::table('tenants')->where('code', $validated['tenantCode'])->where('status', 'ACTIVE')->first();
        if (! $tenant) {
            return response()->json(['success' => false, 'error' => ['code' => 'INVALID_CREDENTIALS', 'message' => 'Tenant atau kredensial tidak valid']], 401);
        }

        $user = DB::table('users')
            ->where('tenant_id', $tenant->id)
            ->whereNull('deleted_at')
            ->where(fn ($q) => $q->where('email', $validated['identifier'])->orWhere('username', $validated['identifier']))
            ->first();

        if (! $user || ! $user->is_active) {
            return response()->json(['success' => false, 'error' => ['code' => 'INVALID_CREDENTIALS', 'message' => 'Kredensial tidak valid']], 401);
        }

        if ($user->locked_until && now()->lt($user->locked_until)) {
            return response()->json(['success' => false, 'error' => ['code' => 'ACCOUNT_LOCKED', 'message' => 'Akun terkunci sementara']], 423);
        }

        if (! Hash::check($validated['password'], $user->password_hash)) {
            $attempts = $user->failed_attempts + 1;
            DB::table('users')->where('id', $user->id)->update([
                'failed_attempts' => $attempts,
                'locked_until' => $attempts >= 5 ? now()->addMinutes(15) : null,
            ]);
            return response()->json(['success' => false, 'error' => ['code' => 'INVALID_CREDENTIALS', 'message' => 'Kredensial tidak valid']], 401);
        }

        DB::table('users')->where('id', $user->id)->update(['failed_attempts' => 0, 'locked_until' => null, 'last_login_at' => now()]);
        $staff = DB::table('staff_profiles')->where('user_id', $user->id)->first();

        return response()->json([
            'success' => true,
            'data' => $this->issueSessionPair($user->id, $tenant->id, $staff?->id, (bool) $user->is_tenant_owner),
        ]);
    }

    public function refresh(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'refreshToken' => ['required', 'string', 'min:32'],
        ]);

        $hash = hash('sha256', $validated['refreshToken']);
        $tokenRow = DB::table('user_refresh_tokens')
            ->where('token_hash', $hash)
            ->whereNull('revoked_at')
            ->where('expires_at', '>', now())
            ->first();

        if (! $tokenRow) {
            return response()->json(['success' => false, 'error' => ['code' => 'INVALID_REFRESH_TOKEN', 'message' => 'Sesi refresh tidak valid atau telah berakhir']], 401);
        }

        $user = DB::table('users')->where('id', $tokenRow->user_id)->where('tenant_id', $tokenRow->tenant_id)->whereNull('deleted_at')->first();
        $tenant = DB::table('tenants')->where('id', $tokenRow->tenant_id)->first();
        if (! $user || ! $user->is_active || ! $tenant || $tenant->status !== 'ACTIVE') {
            return response()->json(['success' => false, 'error' => ['code' => 'UNAUTHORIZED', 'message' => 'Akun atau tenant tidak aktif']], 401);
        }

        $staff = DB::table('staff_profiles')->where('user_id', $user->id)->first();
        $pair = DB::transaction(function () use ($tokenRow, $user, $tenant, $staff) {
            DB::table('user_refresh_tokens')->where('id', $tokenRow->id)->update(['revoked_at' => now()]);
            return $this->issueSessionPair($user->id, $tenant->id, $staff?->id, (bool) $user->is_tenant_owner);
        });

        return response()->json(['success' => true, 'data' => $pair]);
    }

    public function logout(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $refreshToken = $request->input('refreshToken');
        $query = DB::table('user_refresh_tokens')
            ->where('user_id', $ctx['userId'])
            ->where('tenant_id', $ctx['tenantId'])
            ->whereNull('revoked_at');
        if (is_string($refreshToken) && $refreshToken !== '') {
            $query->where('token_hash', hash('sha256', $refreshToken));
        }
        $query->update(['revoked_at' => now()]);

        return response()->json(['success' => true, 'data' => ['loggedOut' => true]]);
    }

    public function changePassword(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $minLen = max(8, (int) (DB::table('access_control_policies')->where('tenant_id', $ctx['tenantId'])->value('password_min_length') ?? 8));
        $validated = $request->validate([
            'currentPassword' => ['required', 'string'],
            'newPassword' => ['required', 'string', "min:{$minLen}", 'confirmed'],
        ]);

        $user = DB::table('users')->where('id', $ctx['userId'])->where('tenant_id', $ctx['tenantId'])->firstOrFail();
        if (! Hash::check($validated['currentPassword'], $user->password_hash)) {
            return response()->json(['success' => false, 'error' => ['code' => 'INVALID_CURRENT_PASSWORD', 'message' => 'Password saat ini tidak cocok']], 422);
        }

        DB::transaction(function () use ($ctx, $user, $validated) {
            DB::table('users')->where('id', $user->id)->update([
                'password_hash' => Hash::make($validated['newPassword']),
                'updated_at' => now(),
            ]);
            DB::table('user_refresh_tokens')->where('user_id', $user->id)->whereNull('revoked_at')->update(['revoked_at' => now()]);
        });

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'IAM', 'users', $user->id, 'PASSWORD_CHANGED', null, ['selfService' => true], $request);
        return response()->json(['success' => true, 'data' => ['changed' => true]]);
    }

    public function clinicBranding(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $tenant = DB::table('tenants')->where('id', $ctx['tenantId'])->firstOrFail();
        $primaryLoc = DB::table('locations')->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->orderBy('created_at')->first();

        return response()->json([
            'success' => true,
            'data' => [
                'clinicName' => $tenant->name,
                'logoUrl' => $tenant->logo_url,
                'tagline' => $tenant->tagline ?? 'Klinik Hewan & Layanan Kesehatan Terpadu',
                'phone' => $tenant->phone ?: ($primaryLoc->phone ?? ''),
                'email' => $tenant->email ?? '',
                'addressLine' => $tenant->address_line ?: ($primaryLoc?->address_line ? "{$primaryLoc->address_line}, {$primaryLoc->city}" : ''),
                'receiptFooter' => $tenant->receipt_footer ?? 'Terima kasih atas kepercayaan Anda merawat hewan kesayangan bersama kami.',
            ],
        ]);
    }

    public function updateClinicBranding(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'clinicName' => ['required', 'string', 'max:150'],
            'logoUrl' => ['nullable', 'string', 'max:255'],
            'tagline' => ['nullable', 'string', 'max:180'],
            'phone' => ['nullable', 'string', 'max:60'],
            'email' => ['nullable', 'email', 'max:150'],
            'addressLine' => ['nullable', 'string', 'max:255'],
            'receiptFooter' => ['nullable', 'string', 'max:255'],
        ]);

        DB::table('tenants')->where('id', $ctx['tenantId'])->update([
            'name' => $validated['clinicName'],
            'logo_url' => $validated['logoUrl'] ?? null,
            'tagline' => $validated['tagline'] ?? null,
            'phone' => $validated['phone'] ?? null,
            'email' => $validated['email'] ?? null,
            'address_line' => $validated['addressLine'] ?? null,
            'receipt_footer' => $validated['receiptFooter'] ?? null,
            'updated_at' => now(),
        ]);

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'LOC', 'tenants', $ctx['tenantId'], 'CLINIC_BRANDING_UPDATED', null, ['clinicName' => $validated['clinicName']], $request);
        return $this->clinicBranding($request);
    }

    public function me(Request $request): JsonResponse
    {
        return response()->json(['success' => true, 'data' => $request->attributes->get('authContext')]);
    }

    public function getAccessControl(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $policy = DB::table('access_control_policies')->where('tenant_id', $ctx['tenantId'])->first();
        $groups = DB::table('security_groups')->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->get()->map(function ($g) {
            $perms = DB::table('security_group_permissions')->where('security_group_id', $g->id)->get();
            $userCount = DB::table('user_security_groups')->where('security_group_id', $g->id)->count();
            return [
                'id' => $g->id,
                'name' => $g->name,
                'description' => $g->description,
                'isSystemGroup' => (bool) $g->is_system_group,
                'status' => $g->status,
                'userCount' => $userCount,
                'permissions' => $perms->map(fn ($p) => [
                    'moduleKey' => $p->module_key,
                    'resourceKey' => $p->resource_key,
                    'action' => $p->action,
                    'scope' => $p->scope,
                ]),
            ];
        });

        return response()->json(['success' => true, 'data' => ['policy' => $policy, 'securityGroups' => $groups]]);
    }

    public function updateAccessControl(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'restrictToOwnBookings' => ['required', 'boolean'],
            'enforceLocationScope' => ['required', 'boolean'],
            'sessionTimeoutMinutes' => ['sometimes', 'integer', 'min:15'],
        ]);

        $before = (array) DB::table('access_control_policies')->where('tenant_id', $ctx['tenantId'])->first();

        DB::table('access_control_policies')->updateOrInsert(
            ['tenant_id' => $ctx['tenantId']],
            [
                'id' => $before['id'] ?? (string) Str::uuid(),
                'restrict_to_own_bookings' => $validated['restrictToOwnBookings'],
                'enforce_location_scope' => $validated['enforceLocationScope'],
                'session_timeout_minutes' => $validated['sessionTimeoutMinutes'] ?? ($before['session_timeout_minutes'] ?? 480),
                'updated_by' => $ctx['userId'],
                'updated_at' => now(),
                'created_at' => $before['created_at'] ?? now(),
            ]
        );

        $after = (array) DB::table('access_control_policies')->where('tenant_id', $ctx['tenantId'])->first();
        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'IAM', 'access_control_policies', $after['id'], 'CONFIGURE', $before, $after, $request);

        return response()->json(['success' => true, 'data' => $after]);
    }

    public function storeSecurityGroup(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'description' => ['nullable', 'string'],
            'permissions' => ['required', 'array'],
        ]);

        $groupId = (string) Str::uuid();
        DB::transaction(function () use ($ctx, $validated, $groupId) {
            DB::table('security_groups')->insert([
                'id' => $groupId,
                'tenant_id' => $ctx['tenantId'],
                'name' => $validated['name'],
                'description' => $validated['description'] ?? null,
                'status' => 'ACTIVE',
                'created_by' => $ctx['userId'],
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            foreach ($validated['permissions'] as $p) {
                DB::table('security_group_permissions')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'security_group_id' => $groupId,
                    'module_key' => $p['moduleKey'],
                    'resource_key' => $p['resourceKey'],
                    'action' => $p['action'],
                    'scope' => $p['scope'] ?? 'ALL',
                    'created_at' => now(),
                ]);
            }
        });

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'IAM', 'security_groups', $groupId, 'CREATE', null, $validated, $request);
        return response()->json(['success' => true, 'data' => ['id' => $groupId]], 201);
    }

    public function updateSecurityGroupPermissions(Request $request, string $groupId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'permissions' => ['required', 'array'],
            'permissions.*.moduleKey' => ['required', 'string'],
            'permissions.*.resourceKey' => ['required', 'string'],
            'permissions.*.action' => ['required', 'in:READ,CREATE,UPDATE,DELETE,EXPORT,APPROVE,CONFIGURE'],
            'permissions.*.scope' => ['required', 'in:ALL,LOCATION,OWN'],
        ]);

        $group = DB::table('security_groups')->where('id', $groupId)->where('tenant_id', $ctx['tenantId'])->firstOrFail();

        DB::transaction(function () use ($ctx, $group, $validated) {
            DB::table('security_group_permissions')->where('security_group_id', $group->id)->delete();
            foreach ($validated['permissions'] as $p) {
                DB::table('security_group_permissions')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'security_group_id' => $group->id,
                    'module_key' => $p['moduleKey'],
                    'resource_key' => $p['resourceKey'],
                    'action' => $p['action'],
                    'scope' => $p['scope'],
                    'created_at' => now(),
                ]);
            }
        });

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'IAM', 'security_group_permissions', $group->id, 'CONFIGURE', null, ['count' => count($validated['permissions'])], $request);
        return response()->json(['success' => true, 'data' => ['updated' => true]]);
    }

    public function destroySecurityGroup(Request $request, string $groupId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('security_groups')->where('id', $groupId)->where('tenant_id', $ctx['tenantId'])->where('is_system_group', false)->update(['deleted_at' => now(), 'updated_at' => now()]);
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    // --- LEAVES & TIMESHEETS ---
    public function leaveRequests(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('staff_leave_requests as lr')
            ->join('staff_profiles as sp', 'sp.id', '=', 'lr.staff_id')
            ->where('lr.tenant_id', $ctx['tenantId'])
            ->select('lr.*', 'sp.first_name', 'sp.last_name')
            ->orderByDesc('lr.created_at')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'staffId' => $r->staff_id,
                'staffName' => trim("{$r->first_name} {$r->last_name}"),
                'leaveType' => $r->leave_type,
                'startDate' => $r->start_date,
                'endDate' => $r->end_date,
                'totalDays' => (float) $r->total_days,
                'reason' => $r->reason,
                'status' => $r->status,
            ]);

        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeLeaveRequest(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'staffId' => ['required', 'uuid'],
            'leaveType' => ['required', 'in:ANNUAL,SICK,UNPAID,SPECIAL'],
            'startDate' => ['required', 'date'],
            'endDate' => ['required', 'date', 'after_or_equal:startDate'],
            'reason' => ['nullable', 'string'],
        ]);

        $days = max(1, (strtotime($validated['endDate']) - strtotime($validated['startDate'])) / 86400 + 1);
        $id = (string) Str::uuid();
        DB::table('staff_leave_requests')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'staff_id' => $validated['staffId'],
            'leave_type' => $validated['leaveType'],
            'start_date' => $validated['startDate'],
            'end_date' => $validated['endDate'],
            'total_days' => $days,
            'reason' => $validated['reason'] ?? null,
            'status' => 'PENDING',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function decideLeaveRequest(Request $request, string $leaveId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'decision' => ['required', 'in:APPROVED,REJECTED'],
            'reviewNote' => ['nullable', 'string'],
        ]);

        $leave = DB::table('staff_leave_requests')->where('id', $leaveId)->where('tenant_id', $ctx['tenantId'])->firstOrFail();

        $errorMsg = DB::transaction(function () use ($ctx, $leave, $validated) {
            if ($validated['decision'] === 'APPROVED' && $leave->status !== 'APPROVED' && in_array($leave->leave_type, ['ANNUAL', 'SICK'], true)) {
                $year = (int) substr((string) $leave->start_date, 0, 4);
                $bal = DB::table('staff_leave_balances')
                    ->where('staff_id', $leave->staff_id)
                    ->where('year', $year)
                    ->where('leave_type', $leave->leave_type)
                    ->first();

                if (! $bal) {
                    $staff = DB::table('staff_profiles')->where('id', $leave->staff_id)->first();
                    $quota = $leave->leave_type === 'SICK'
                        ? (float) ($staff->sick_leave_quota_days ?? 12)
                        : (float) ($staff->annual_leave_quota_days ?? 12);
                    $balId = (string) Str::uuid();
                    DB::table('staff_leave_balances')->insert([
                        'id' => $balId,
                        'tenant_id' => $ctx['tenantId'],
                        'staff_id' => $leave->staff_id,
                        'year' => $year,
                        'leave_type' => $leave->leave_type,
                        'entitled_days' => $quota,
                        'used_days' => 0,
                        'updated_at' => now(),
                    ]);
                    $bal = (object) ['id' => $balId, 'entitled_days' => $quota, 'used_days' => 0];
                }

                $nextUsed = (float) $bal->used_days + (float) $leave->total_days;
                if ((float) $bal->entitled_days > 0 && $nextUsed > (float) $bal->entitled_days) {
                    return 'Saldo kuota cuti staf tidak mencukupi';
                }

                DB::table('staff_leave_balances')->where('id', $bal->id)->update([
                    'used_days' => $nextUsed,
                    'updated_at' => now(),
                ]);
            }

            DB::table('staff_leave_requests')->where('id', $leave->id)->update([
                'status' => $validated['decision'],
                'reviewed_by_id' => $ctx['staffId'],
                'reviewed_at' => now(),
                'review_note' => $validated['reviewNote'] ?? null,
                'updated_at' => now(),
            ]);

            return null;
        });

        if ($errorMsg !== null) {
            return response()->json(['success' => false, 'error' => ['code' => 'INSUFFICIENT_LEAVE_BALANCE', 'message' => $errorMsg]], 422);
        }

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'IAM', 'staff_leave_requests', $leave->id, $validated['decision'], ['status' => $leave->status], ['status' => $validated['decision']], $request);
        return response()->json(['success' => true, 'data' => ['status' => $validated['decision']]]);
    }

    public function leaveBalances(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('staff_leave_balances as slb')
            ->join('staff_profiles as sp', 'sp.id', '=', 'slb.staff_id')
            ->where('slb.tenant_id', $ctx['tenantId'])
            ->select('slb.*', 'sp.first_name', 'sp.last_name')
            ->orderByDesc('slb.year')
            ->orderBy('sp.first_name')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'staffId' => $r->staff_id,
                'staffName' => trim("{$r->first_name} {$r->last_name}"),
                'year' => (int) $r->year,
                'leaveType' => $r->leave_type,
                'entitledDays' => (float) $r->entitled_days,
                'usedDays' => (float) $r->used_days,
                'remainingDays' => max(0, (float) $r->entitled_days - (float) $r->used_days),
            ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function upsertLeaveBalance(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'staffId' => ['required', 'uuid'],
            'year' => ['required', 'integer', 'min:2020', 'max:2100'],
            'leaveType' => ['required', 'in:ANNUAL,SICK,SPECIAL,UNPAID'],
            'entitledDays' => ['required', 'numeric', 'min:0', 'max:365'],
        ]);

        DB::table('staff_profiles')->where('id', $validated['staffId'])->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();

        $existing = DB::table('staff_leave_balances')
            ->where('staff_id', $validated['staffId'])
            ->where('year', $validated['year'])
            ->where('leave_type', $validated['leaveType'])
            ->first();

        if ($existing) {
            DB::table('staff_leave_balances')->where('id', $existing->id)->update([
                'entitled_days' => $validated['entitledDays'],
                'updated_at' => now(),
            ]);
            $id = $existing->id;
        } else {
            $id = (string) Str::uuid();
            DB::table('staff_leave_balances')->insert([
                'id' => $id,
                'tenant_id' => $ctx['tenantId'],
                'staff_id' => $validated['staffId'],
                'year' => $validated['year'],
                'leave_type' => $validated['leaveType'],
                'entitled_days' => $validated['entitledDays'],
                'used_days' => 0,
                'updated_at' => now(),
            ]);
        }

        return response()->json(['success' => true, 'data' => ['id' => $id, 'entitledDays' => (float) $validated['entitledDays']]]);
    }

    public function annualReviews(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('staff_annual_reviews as sar')
            ->join('staff_profiles as sp', 'sp.id', '=', 'sar.staff_id')
            ->leftJoin('staff_profiles as rv', 'rv.id', '=', 'sar.reviewer_id')
            ->where('sar.tenant_id', $ctx['tenantId'])
            ->select('sar.*', 'sp.first_name', 'sp.last_name', 'rv.first_name as rv_first', 'rv.last_name as rv_last')
            ->orderByDesc('sar.review_date')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'staffId' => $r->staff_id,
                'staffName' => trim("{$r->first_name} {$r->last_name}"),
                'reviewerName' => $r->rv_first ? trim("{$r->rv_first} {$r->rv_last}") : 'Manajemen',
                'reviewDate' => $r->review_date,
                'ratingScore' => $r->rating_score !== null ? (float) $r->rating_score : null,
                'summary' => $r->summary,
                'status' => $r->status,
            ]);
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function storeAnnualReview(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'staffId' => ['required', 'uuid'],
            'reviewDate' => ['required', 'date'],
            'ratingScore' => ['nullable', 'numeric', 'min:1', 'max:5'],
            'summary' => ['nullable', 'string'],
            'status' => ['nullable', 'in:SCHEDULED,COMPLETED'],
        ]);
        DB::table('staff_profiles')->where('id', $validated['staffId'])->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();

        $id = (string) Str::uuid();
        DB::table('staff_annual_reviews')->insert([
            'id' => $id,
            'tenant_id' => $ctx['tenantId'],
            'staff_id' => $validated['staffId'],
            'reviewer_id' => $ctx['staffId'],
            'review_date' => $validated['reviewDate'],
            'rating_score' => $validated['ratingScore'] ?? null,
            'summary' => $validated['summary'] ?? null,
            'status' => $validated['status'] ?? ($validated['ratingScore'] ? 'COMPLETED' : 'SCHEDULED'),
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'IAM', 'staff_annual_reviews', $id, 'CREATE', null, ['staffId' => $validated['staffId']], $request);
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroyAnnualReview(Request $request, string $reviewId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        DB::table('staff_annual_reviews')->where('id', $reviewId)->where('tenant_id', $ctx['tenantId'])->delete();
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    public function timesheets(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('staff_timesheets as st')
            ->join('staff_profiles as sp', 'sp.id', '=', 'st.staff_id')
            ->join('locations as l', 'l.id', '=', 'st.location_id')
            ->where('st.tenant_id', $ctx['tenantId'])
            ->select('st.*', 'sp.first_name', 'sp.last_name', 'l.name as location_name')
            ->orderByDesc('st.clock_in_at')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'staffName' => trim("{$r->first_name} {$r->last_name}"),
                'locationName' => $r->location_name,
                'workDate' => $r->work_date,
                'clockInAt' => $r->clock_in_at,
                'clockOutAt' => $r->clock_out_at,
                'source' => $r->source,
                'approvalStatus' => $r->approval_status,
            ]);

        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function decideTimesheet(Request $request, string $timesheetId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate(['decision' => ['required', 'in:APPROVED,REJECTED']]);
        DB::table('staff_timesheets')->where('id', $timesheetId)->where('tenant_id', $ctx['tenantId'])->update([
            'approval_status' => $validated['decision'],
            'approved_by_id' => $ctx['staffId'],
            'approved_at' => now(),
            'updated_at' => now(),
        ]);

        return response()->json(['success' => true, 'data' => ['approvalStatus' => $validated['decision']]]);
    }

    public function generateQrToken(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate(['locationId' => ['required', 'uuid']]);

        $rawNonce = Str::random(32);
        $expiresAt = now()->addMinutes(5);
        $sig = hash_hmac('sha256', "{$validated['locationId']}|{$rawNonce}|{$expiresAt->timestamp}", config('app.key') ?: 'assya-qr');
        $payloadToken = base64_encode(json_encode([
            'lid' => $validated['locationId'],
            'nonce' => $rawNonce,
            'exp' => $expiresAt->timestamp,
            'sig' => $sig,
        ]));

        DB::table('qr_attendance_tokens')->insert([
            'id' => (string) Str::uuid(),
            'tenant_id' => $ctx['tenantId'],
            'location_id' => $validated['locationId'],
            'token_hash' => hash('sha256', $payloadToken),
            'expires_at' => $expiresAt,
            'created_at' => now(),
        ]);

        return response()->json(['success' => true, 'data' => ['qrToken' => $payloadToken, 'expiresAt' => $expiresAt->toIso8601String()]]);
    }

    public function scanQrTimesheet(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'qrToken' => ['required', 'string'],
            'action' => ['required', 'in:CLOCK_IN,CLOCK_OUT'],
        ]);

        if (! $ctx['staffId']) {
            return response()->json(['success' => false, 'error' => ['code' => 'NO_STAFF', 'message' => 'User tidak terhubung ke profil staf']], 422);
        }

        $tokenHash = hash('sha256', $validated['qrToken']);
        $tokenRow = DB::table('qr_attendance_tokens')->where('tenant_id', $ctx['tenantId'])->where('token_hash', $tokenHash)->first();

        if (! $tokenRow || now()->gt($tokenRow->expires_at)) {
            return response()->json(['success' => false, 'error' => ['code' => 'QR_EXPIRED', 'message' => 'Token QR absensi tidak valid atau kedaluwarsa']], 422);
        }

        $assigned = DB::table('staff_locations')->where('staff_id', $ctx['staffId'])->where('location_id', $tokenRow->location_id)->exists();
        if (! $assigned) {
            return response()->json(['success' => false, 'error' => ['code' => 'LOCATION_MISMATCH', 'message' => 'Staf tidak ditugaskan di lokasi ini']], 403);
        }

        $today = now()->toDateString();
        if ($validated['action'] === 'CLOCK_IN') {
            $id = (string) Str::uuid();
            DB::table('staff_timesheets')->insert([
                'id' => $id,
                'tenant_id' => $ctx['tenantId'],
                'staff_id' => $ctx['staffId'],
                'location_id' => $tokenRow->location_id,
                'qr_token_id' => $tokenRow->id,
                'work_date' => $today,
                'clock_in_at' => now(),
                'source' => 'QR_SCAN',
                'approval_status' => 'PENDING',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            return response()->json(['success' => true, 'data' => ['timesheetId' => $id, 'action' => 'CLOCK_IN']]);
        }

        $open = DB::table('staff_timesheets')->where('tenant_id', $ctx['tenantId'])->where('staff_id', $ctx['staffId'])->whereNull('clock_out_at')->orderByDesc('clock_in_at')->first();
        if (! $open) {
            return response()->json(['success' => false, 'error' => ['code' => 'NO_OPEN_SHIFT', 'message' => 'Belum ada catatan clock-in aktif']], 422);
        }

        DB::table('staff_timesheets')->where('id', $open->id)->update(['clock_out_at' => now(), 'updated_at' => now()]);
        return response()->json(['success' => true, 'data' => ['timesheetId' => $open->id, 'action' => 'CLOCK_OUT']]);
    }

    public function auditLogs(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $limit = max(1, min(500, (int) $request->query('limit', 150)));
        $logs = $this->buildAuditLogQuery($request, $ctx['tenantId'])->limit($limit)->get();

        return response()->json(['success' => true, 'data' => $logs]);
    }

    public function exportAuditLogsCsv(Request $request)
    {
        $ctx = $request->attributes->get('authContext');
        $rows = $this->buildAuditLogQuery($request, $ctx['tenantId'])->limit(1000)->get();

        $lines = ["Waktu,Pelaku,Modul,Entitas,ID Entitas,Aksi,IP,Before,After"];
        $escape = static fn (?string $val) => '"' . str_replace('"', '""', (string) ($val ?? '')) . '"';
        foreach ($rows as $r) {
            $lines[] = implode(',', [
                $escape((string) $r->created_at),
                $escape($r->actor_username ?: 'System'),
                $escape($r->module_key),
                $escape($r->entity_type),
                $escape($r->entity_id),
                $escape($r->action),
                $escape($r->ip_address),
                $escape($r->before_state),
                $escape($r->after_state),
            ]);
        }

        $csv = "\xEF\xBB\xBF" . implode("\r\n", $lines);

        return response($csv, 200, [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Content-Disposition' => 'attachment; filename="assya-audit-logs-' . now()->format('Ymd-His') . '.csv"',
        ]);
    }

    /**
     * Build a shared filtered query for audit logs across JSON viewing and CSV export.
     */
    private function buildAuditLogQuery(Request $request, string $tenantId)
    {
        $moduleKey = trim((string) $request->query('moduleKey', ''));
        $action = trim((string) $request->query('action', ''));
        $search = trim((string) $request->query('search', ''));
        $dateFrom = $request->query('dateFrom');
        $dateTo = $request->query('dateTo');

        return DB::table('audit_logs as al')
            ->leftJoin('users as u', 'u.id', '=', 'al.actor_user_id')
            ->where('al.tenant_id', $tenantId)
            ->when($moduleKey !== '', fn ($q) => $q->where('al.module_key', strtoupper($moduleKey)))
            ->when($action !== '', fn ($q) => $q->where('al.action', 'like', '%' . strtoupper($action) . '%'))
            ->when($dateFrom, fn ($q) => $q->whereDate('al.created_at', '>=', $dateFrom))
            ->when($dateTo, fn ($q) => $q->whereDate('al.created_at', '<=', $dateTo))
            ->when($search !== '', function ($q) use ($search) {
                $like = '%' . strtolower($search) . '%';
                $q->where(function ($sub) use ($like) {
                    $sub->whereRaw('LOWER(al.entity_type) LIKE ?', [$like])
                        ->orWhereRaw('LOWER(al.action) LIKE ?', [$like])
                        ->orWhereRaw('LOWER(COALESCE(u.username, \'\')) LIKE ?', [$like])
                        ->orWhereRaw('LOWER(COALESCE(al.after_state, \'\')) LIKE ?', [$like]);
                });
            })
            ->select('al.*', 'u.username as actor_username')
            ->orderByDesc('al.created_at');
    }

    public function staffIndex(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $rows = DB::table('staff_profiles as sp')
            ->leftJoin('locations as l', 'l.id', '=', 'sp.default_location_id')
            ->where('sp.tenant_id', $ctx['tenantId'])
            ->whereNull('sp.deleted_at')
            ->select('sp.*', 'l.name as location_name')
            ->orderBy('sp.first_name')
            ->get();

        $staffIds = $rows->pluck('id')->all();
        $userIds = $rows->pluck('user_id')->filter()->all();
        $staffServices = DB::table('staff_services')->whereIn('staff_id', $staffIds)->get()->groupBy('staff_id');
        $staffLocs = DB::table('staff_locations')->whereIn('staff_id', $staffIds)->get()->groupBy('staff_id');
        $userGroups = DB::table('user_security_groups')->whereIn('user_id', $userIds)->get()->groupBy('user_id');

        $data = $rows->map(fn ($r) => [
            'id' => $r->id,
            'userId' => $r->user_id,
            'firstName' => $r->first_name,
            'lastName' => $r->last_name ?? '',
            'nickname' => $r->nickname,
            'fullName' => trim("{$r->first_name} {$r->last_name}"),
            'gender' => $r->gender,
            'jobTitle' => $r->job_title ?? '',
            'teamName' => $r->team_name,
            'registrationNumber' => $r->registration_number,
            'qualificationPtr' => $r->qualification_ptr,
            'payPeriod' => $r->pay_period,
            'payAmount' => $r->pay_amount !== null ? (float) $r->pay_amount : null,
            'sickLeaveQuotaDays' => (float) $r->sick_leave_quota_days,
            'annualLeaveQuotaDays' => (float) $r->annual_leave_quota_days,
            'phone' => $r->phone,
            'email' => $r->email,
            'messengerHandle' => $r->messenger_handle,
            'defaultLocationId' => $r->default_location_id,
            'locationName' => $r->location_name ?? '-',
            'dailyBookingLimit' => $r->daily_booking_limit,
            'workingHoursJson' => $r->working_hours_json ? json_decode($r->working_hours_json, true) : null,
            'bioDescription' => $r->bio_description,
            'serviceIds' => $staffServices->get($r->id, collect())->pluck('service_id')->values(),
            'locationIds' => $staffLocs->get($r->id, collect())->pluck('location_id')->values(),
            'securityGroupIds' => $r->user_id ? $userGroups->get($r->user_id, collect())->pluck('security_group_id')->values() : [],
            'status' => $r->status,
        ]);

        return response()->json(['success' => true, 'data' => $data]);
    }

    public function staffStore(Request $request): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'firstName' => ['required', 'string', 'max:100'],
            'lastName' => ['nullable', 'string', 'max:100'],
            'nickname' => ['nullable', 'string', 'max:60'],
            'gender' => ['nullable', 'in:MALE,FEMALE,OTHER,UNSPECIFIED'],
            'jobTitle' => ['nullable', 'string', 'max:120'],
            'teamName' => ['nullable', 'string', 'max:100'],
            'registrationNumber' => ['nullable', 'string', 'max:80'],
            'qualificationPtr' => ['nullable', 'string', 'max:120'],
            'payPeriod' => ['nullable', 'in:HOURLY,DAILY,WEEKLY,MONTHLY'],
            'payAmount' => ['nullable', 'numeric', 'min:0'],
            'sickLeaveQuotaDays' => ['nullable', 'numeric', 'min:0'],
            'annualLeaveQuotaDays' => ['nullable', 'numeric', 'min:0'],
            'phone' => ['nullable', 'string', 'max:40'],
            'email' => ['nullable', 'email', 'max:255'],
            'messengerHandle' => ['nullable', 'string', 'max:120'],
            'defaultLocationId' => ['nullable', 'uuid'],
            'dailyBookingLimit' => ['nullable', 'integer', 'min:0'],
            'workingHoursJson' => ['nullable', 'array'],
            'bioDescription' => ['nullable', 'string'],
            'serviceIds' => ['nullable', 'array'],
            'locationIds' => ['nullable', 'array'],
        ]);

        $id = (string) Str::uuid();
        DB::transaction(function () use ($ctx, $validated, $id) {
            DB::table('staff_profiles')->insert([
                'id' => $id,
                'tenant_id' => $ctx['tenantId'],
                'default_location_id' => $validated['defaultLocationId'] ?? null,
                'first_name' => $validated['firstName'],
                'last_name' => $validated['lastName'] ?? null,
                'nickname' => $validated['nickname'] ?? null,
                'gender' => $validated['gender'] ?? 'UNSPECIFIED',
                'job_title' => $validated['jobTitle'] ?? null,
                'team_name' => $validated['teamName'] ?? null,
                'registration_number' => $validated['registrationNumber'] ?? null,
                'qualification_ptr' => $validated['qualificationPtr'] ?? null,
                'pay_period' => $validated['payPeriod'] ?? null,
                'pay_amount' => $validated['payAmount'] ?? null,
                'sick_leave_quota_days' => $validated['sickLeaveQuotaDays'] ?? 12,
                'annual_leave_quota_days' => $validated['annualLeaveQuotaDays'] ?? 12,
                'phone' => $validated['phone'] ?? null,
                'email' => $validated['email'] ?? null,
                'messenger_handle' => $validated['messengerHandle'] ?? null,
                'daily_booking_limit' => $validated['dailyBookingLimit'] ?? null,
                'working_hours_json' => isset($validated['workingHoursJson']) ? json_encode($validated['workingHoursJson']) : null,
                'bio_description' => $validated['bioDescription'] ?? null,
                'status' => 'ACTIVE',
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            foreach ($validated['serviceIds'] ?? [] as $sid) {
                DB::table('staff_services')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $ctx['tenantId'], 'staff_id' => $id, 'service_id' => $sid]);
            }
            $locIds = $validated['locationIds'] ?? (isset($validated['defaultLocationId']) ? [$validated['defaultLocationId']] : []);
            foreach ($locIds as $lid) {
                DB::table('staff_locations')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $ctx['tenantId'], 'staff_id' => $id, 'location_id' => $lid, 'is_primary' => $lid === ($validated['defaultLocationId'] ?? null), 'created_at' => now()]);
            }
        });

        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function staffUpdate(Request $request, string $staffId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'firstName' => ['required', 'string', 'max:100'],
            'lastName' => ['nullable', 'string', 'max:100'],
            'nickname' => ['nullable', 'string', 'max:60'],
            'gender' => ['nullable', 'in:MALE,FEMALE,OTHER,UNSPECIFIED'],
            'jobTitle' => ['nullable', 'string', 'max:120'],
            'teamName' => ['nullable', 'string', 'max:100'],
            'registrationNumber' => ['nullable', 'string', 'max:80'],
            'qualificationPtr' => ['nullable', 'string', 'max:120'],
            'payPeriod' => ['nullable', 'in:HOURLY,DAILY,WEEKLY,MONTHLY'],
            'payAmount' => ['nullable', 'numeric', 'min:0'],
            'phone' => ['nullable', 'string', 'max:40'],
            'email' => ['nullable', 'email', 'max:255'],
            'defaultLocationId' => ['nullable', 'uuid'],
            'dailyBookingLimit' => ['nullable', 'integer', 'min:0'],
            'workingHoursJson' => ['nullable', 'array'],
            'bioDescription' => ['nullable', 'string'],
            'serviceIds' => ['nullable', 'array'],
            'status' => ['required', 'in:ACTIVE,ON_LEAVE,INACTIVE,TERMINATED'],
        ]);

        DB::transaction(function () use ($ctx, $staffId, $validated) {
            DB::table('staff_profiles')
                ->where('id', $staffId)
                ->where('tenant_id', $ctx['tenantId'])
                ->whereNull('deleted_at')
                ->update([
                    'first_name' => $validated['firstName'],
                    'last_name' => $validated['lastName'] ?? null,
                    'nickname' => $validated['nickname'] ?? null,
                    'gender' => $validated['gender'] ?? 'UNSPECIFIED',
                    'job_title' => $validated['jobTitle'] ?? null,
                    'team_name' => $validated['teamName'] ?? null,
                    'registration_number' => $validated['registrationNumber'] ?? null,
                    'qualification_ptr' => $validated['qualificationPtr'] ?? null,
                    'pay_period' => $validated['payPeriod'] ?? null,
                    'pay_amount' => $validated['payAmount'] ?? null,
                    'phone' => $validated['phone'] ?? null,
                    'email' => $validated['email'] ?? null,
                    'default_location_id' => $validated['defaultLocationId'] ?? null,
                    'daily_booking_limit' => $validated['dailyBookingLimit'] ?? null,
                    'working_hours_json' => isset($validated['workingHoursJson']) ? json_encode($validated['workingHoursJson']) : null,
                    'bio_description' => $validated['bioDescription'] ?? null,
                    'status' => $validated['status'],
                    'updated_at' => now(),
                ]);

            if (array_key_exists('serviceIds', $validated)) {
                DB::table('staff_services')->where('staff_id', $staffId)->delete();
                foreach ($validated['serviceIds'] ?? [] as $sid) {
                    DB::table('staff_services')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $ctx['tenantId'], 'staff_id' => $staffId, 'service_id' => $sid]);
                }
            }
        });

        return response()->json(['success' => true, 'data' => ['id' => $staffId]]);
    }

    public function staffDestroy(Request $request, string $staffId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $deleted = DB::table('staff_profiles')->where('id', $staffId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->update(['deleted_at' => now(), 'status' => 'INACTIVE', 'updated_at' => now()]);
        if (! $deleted) {
            return response()->json(['success' => false, 'error' => ['code' => 'NOT_FOUND', 'message' => 'Staf tidak ditemukan']], 404);
        }
        return response()->json(['success' => true, 'data' => ['deleted' => true]]);
    }

    public function updateStaffAccess(Request $request, string $staffId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'locationIds' => ['required', 'array'],
            'locationIds.*' => ['uuid'],
            'securityGroupIds' => ['required', 'array'],
            'securityGroupIds.*' => ['uuid'],
        ]);

        $staff = DB::table('staff_profiles')->where('id', $staffId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();

        DB::transaction(function () use ($ctx, $staff, $validated) {
            DB::table('staff_locations')->where('staff_id', $staff->id)->delete();
            foreach ($validated['locationIds'] as $idx => $lid) {
                DB::table('staff_locations')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'staff_id' => $staff->id,
                    'location_id' => $lid,
                    'is_primary' => $idx === 0,
                    'created_at' => now(),
                ]);
            }

            if ($staff->user_id) {
                DB::table('user_security_groups')->where('user_id', $staff->user_id)->delete();
                foreach ($validated['securityGroupIds'] as $gid) {
                    DB::table('user_security_groups')->insert([
                        'id' => (string) Str::uuid(),
                        'tenant_id' => $ctx['tenantId'],
                        'user_id' => $staff->user_id,
                        'security_group_id' => $gid,
                        'assigned_by' => $ctx['userId'],
                        'assigned_at' => now(),
                    ]);
                }
            }
        });

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'IAM', 'staff_access', $staff->id, 'CONFIGURE', null, $validated, $request);
        return response()->json(['success' => true, 'data' => ['updated' => true]]);
    }

    public function createStaffAccount(Request $request, string $staffId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $validated = $request->validate([
            'username' => ['required', 'regex:/^[a-zA-Z0-9._-]+$/', 'max:100'],
            'email' => ['required', 'email', 'max:255'],
            'password' => ['required', 'string', 'min:8'],
            'securityGroupId' => ['nullable', 'uuid'],
        ]);

        $staff = DB::table('staff_profiles')->where('id', $staffId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();
        if ($staff->user_id) {
            return response()->json(['success' => false, 'error' => ['code' => 'ACCOUNT_EXISTS', 'message' => 'Staf sudah memiliki akun login']], 422);
        }

        $userId = (string) Str::uuid();
        DB::transaction(function () use ($ctx, $staff, $validated, $userId) {
            DB::table('users')->insert([
                'id' => $userId,
                'tenant_id' => $ctx['tenantId'],
                'username' => strtolower($validated['username']),
                'email' => strtolower($validated['email']),
                'password_hash' => Hash::make($validated['password']),
                'is_active' => true,
                'is_tenant_owner' => false,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            DB::table('staff_profiles')->where('id', $staff->id)->update(['user_id' => $userId, 'email' => strtolower($validated['email']), 'updated_at' => now()]);

            if (! empty($validated['securityGroupId'])) {
                DB::table('user_security_groups')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $ctx['tenantId'],
                    'user_id' => $userId,
                    'security_group_id' => $validated['securityGroupId'],
                    'assigned_by' => $ctx['userId'],
                    'assigned_at' => now(),
                ]);
            }
        });

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'IAM', 'users', $userId, 'CREATE', null, ['staffId' => $staff->id, 'email' => $validated['email']], $request);
        return response()->json(['success' => true, 'data' => ['userId' => $userId]], 201);
    }

    public function resetStaffPassword(Request $request, string $staffId): JsonResponse
    {
        $ctx = $request->attributes->get('authContext');
        $minLen = max(8, (int) (DB::table('access_control_policies')->where('tenant_id', $ctx['tenantId'])->value('password_min_length') ?? 8));
        $validated = $request->validate([
            'newPassword' => ['required', 'string', "min:{$minLen}"],
        ]);

        $staff = DB::table('staff_profiles')->where('id', $staffId)->where('tenant_id', $ctx['tenantId'])->whereNull('deleted_at')->firstOrFail();
        if (! $staff->user_id) {
            return response()->json(['success' => false, 'error' => ['code' => 'NO_ACCOUNT', 'message' => 'Staf ini belum memiliki akun login']], 422);
        }

        DB::transaction(function () use ($ctx, $staff, $validated) {
            DB::table('users')->where('id', $staff->user_id)->where('tenant_id', $ctx['tenantId'])->update([
                'password_hash' => Hash::make($validated['newPassword']),
                'failed_attempts' => 0,
                'locked_until' => null,
                'updated_at' => now(),
            ]);
            DB::table('user_refresh_tokens')->where('user_id', $staff->user_id)->whereNull('revoked_at')->update(['revoked_at' => now()]);
        });

        AuditLogger::record($ctx['tenantId'], $ctx['userId'], 'IAM', 'users', $staff->user_id, 'PASSWORD_RESET', null, ['staffId' => $staff->id], $request);
        return response()->json(['success' => true, 'data' => ['reset' => true]]);
    }
}

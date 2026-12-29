<?php

namespace App\Http\Middleware;

use App\Domains\IAM\Services\JwtService;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

class JwtAuthenticate
{
    public function __construct(private readonly JwtService $jwt) {}

    public function handle(Request $request, Closure $next): Response
    {
        $header = $request->header('Authorization', '');
        if (! str_starts_with($header, 'Bearer ')) {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'UNAUTHORIZED', 'message' => 'Missing Bearer JWT token'],
            ], 401);
        }

        try {
            $claims = $this->jwt->verify(trim(substr($header, 7)));
        } catch (Throwable $e) {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'UNAUTHORIZED', 'message' => $e->getMessage()],
            ], 401);
        }

        $user = DB::table('users')
            ->where('id', $claims['sub'] ?? '')
            ->where('tenant_id', $claims['tid'] ?? '')
            ->whereNull('deleted_at')
            ->first();

        if (! $user || ! $user->is_active) {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'UNAUTHORIZED', 'message' => 'Inactive or unknown user'],
            ], 401);
        }

        $tenant = DB::table('tenants')->where('id', $user->tenant_id)->first();
        if (! $tenant || $tenant->status !== 'ACTIVE') {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'TENANT_INACTIVE', 'message' => 'Tenant is not active'],
            ], 403);
        }

        $staff = DB::table('staff_profiles')
            ->where('user_id', $user->id)
            ->whereNull('deleted_at')
            ->first();

        $assignedLocations = $staff
            ? DB::table('staff_locations')->where('staff_id', $staff->id)->pluck('location_id')->all()
            : [];

        $groupNames = DB::table('user_security_groups as usg')
            ->join('security_groups as sg', 'sg.id', '=', 'usg.security_group_id')
            ->where('usg.user_id', $user->id)
            ->where('sg.status', 'ACTIVE')
            ->whereNull('sg.deleted_at')
            ->pluck('sg.name')
            ->values()
            ->all();

        $permissions = DB::table('user_security_groups as usg')
            ->join('security_groups as sg', 'sg.id', '=', 'usg.security_group_id')
            ->join('security_group_permissions as sgp', 'sgp.security_group_id', '=', 'sg.id')
            ->where('usg.user_id', $user->id)
            ->where('sg.status', 'ACTIVE')
            ->whereNull('sg.deleted_at')
            ->select('sgp.module_key', 'sgp.resource_key', 'sgp.action', 'sgp.scope')
            ->get()
            ->map(fn ($p) => "{$p->module_key}.{$p->resource_key}:{$p->action}:{$p->scope}")
            ->unique()
            ->values()
            ->all();

        $isParamedic = ! $user->is_tenant_owner && (
            collect($groupNames)->contains(fn (string $n) => stripos($n, 'paramed') !== false || stripos($n, 'nurse') !== false || stripos($n, 'perawat') !== false)
            || ($staff && stripos((string) $staff->job_title, 'paramed') !== false)
        );

        $policy = DB::table('access_control_policies')->where('tenant_id', $user->tenant_id)->first();

        $request->attributes->set('authContext', [
            'userId' => $user->id,
            'tenantId' => $user->tenant_id,
            'isTenantOwner' => (bool) $user->is_tenant_owner,
            'isParamedic' => $isParamedic,
            'securityGroups' => $groupNames,
            'staffId' => $staff?->id,
            'staffName' => $staff ? trim("{$staff->first_name} {$staff->last_name}") : $user->username,
            'roleLabel' => $staff?->job_title ?? ($user->is_tenant_owner ? 'Owner' : 'Staff'),
            'restrictToOwnBookings' => ! $user->is_tenant_owner && (bool) ($policy?->restrict_to_own_bookings ?? false),
            'assignedLocationIds' => $assignedLocations,
            'permissions' => $permissions,
        ]);

        return $next($request);
    }
}

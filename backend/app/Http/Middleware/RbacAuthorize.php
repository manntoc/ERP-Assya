<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class RbacAuthorize
{
    public function handle(Request $request, Closure $next, string $moduleKey, string $resourceKey, string $action): Response
    {
        $ctx = $request->attributes->get('authContext');
        if (! $ctx) {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'UNAUTHORIZED', 'message' => 'Authentication required'],
            ], 401);
        }

        if ($ctx['isTenantOwner']) {
            return $next($request);
        }

        $prefix = "{$moduleKey}.{$resourceKey}:{$action}:";
        $matched = collect($ctx['permissions'])->first(fn (string $perm) => str_starts_with($perm, $prefix));

        if (! $matched) {
            return response()->json([
                'success' => false,
                'error' => [
                    'code' => 'FORBIDDEN',
                    'message' => "Missing required RBAC permission: {$moduleKey}.{$resourceKey}:{$action}",
                ],
            ], 403);
        }

        return $next($request);
    }
}

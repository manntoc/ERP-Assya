<?php

namespace App\Domains\IAM\Services;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class AuditLogger
{
    public static function record(
        string $tenantId,
        ?string $actorUserId,
        string $moduleKey,
        string $entityType,
        ?string $entityId,
        string $action,
        ?array $beforeState = null,
        ?array $afterState = null,
        ?Request $request = null
    ): void {
        DB::table('audit_logs')->insert([
            'id' => (string) Str::uuid(),
            'tenant_id' => $tenantId,
            'actor_user_id' => $actorUserId,
            'module_key' => $moduleKey,
            'entity_type' => $entityType,
            'entity_id' => $entityId,
            'action' => $action,
            'before_state' => $beforeState !== null ? json_encode($beforeState) : null,
            'after_state' => $afterState !== null ? json_encode($afterState) : null,
            'ip_address' => $request?->ip(),
            'user_agent' => $request?->userAgent(),
            'created_at' => now(),
        ]);
    }
}

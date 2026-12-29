<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

return new class extends Migration
{
    /**
     * Ensure every active tenant has a dedicated "Paramedis" RBAC Security Group
     * scoped strictly to clinical inpatient/MAR/vitals/SBAR/daily-report workflows
     * (excluding POS/finance, cost prices, reports, and system integrations).
     */
    public function up(): void
    {
        if (! DB::getSchemaBuilder()->hasTable('tenants') || ! DB::getSchemaBuilder()->hasTable('security_groups')) {
            return;
        }

        $now = now();
        $paramedisPerms = [
            ['CAL', 'appointment', 'READ', 'LOCATION'],
            ['CAL', 'appointment', 'UPDATE', 'LOCATION'],
            ['LOC', 'queue', 'READ', 'LOCATION'],
            ['CRM', 'customer', 'READ', 'ALL'],
            ['SVC', 'clinical_note', 'CREATE', 'ALL'],
        ];

        $tenants = DB::table('tenants')->pluck('id');
        foreach ($tenants as $tenantId) {
            $existingId = DB::table('security_groups')
                ->where('tenant_id', $tenantId)
                ->whereNull('deleted_at')
                ->whereRaw('LOWER(name) = ?', ['paramedis'])
                ->value('id');

            if ($existingId) {
                continue;
            }

            $groupId = (string) Str::uuid();
            DB::table('security_groups')->insert([
                'id' => $groupId,
                'tenant_id' => $tenantId,
                'name' => 'Paramedis',
                'description' => 'Paramedis / Perawat Rawat Inap (PWA Mobile: MAR, Kandang, Vital, SBAR, Laporan Pemilik)',
                'is_system_group' => true,
                'status' => 'ACTIVE',
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            foreach ($paramedisPerms as [$mod, $res, $act, $scope]) {
                DB::table('security_group_permissions')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $tenantId,
                    'security_group_id' => $groupId,
                    'module_key' => $mod,
                    'resource_key' => $res,
                    'action' => $act,
                    'scope' => $scope,
                    'created_at' => $now,
                ]);
            }
        }
    }

    public function down(): void
    {
        // Preserves user-assigned security groups on rollback
    }
};

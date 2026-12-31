<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * Hash any legacy plain-text portal_access_token values into SHA-256 hex digests
     * so magic links are never stored unhashed at rest.
     */
    public function up(): void
    {
        if (! DB::getSchemaBuilder()->hasTable('customers') || ! DB::getSchemaBuilder()->hasColumn('customers', 'portal_access_token')) {
            return;
        }

        DB::table('customers')
            ->whereNotNull('portal_access_token')
            ->select('id', 'portal_access_token')
            ->orderBy('id')
            ->chunk(200, function ($rows) {
                foreach ($rows as $row) {
                    $tok = trim((string) $row->portal_access_token);
                    if ($tok === '' || preg_match('/^[a-f0-9]{64}$/', $tok)) {
                        continue;
                    }
                    DB::table('customers')
                        ->where('id', $row->id)
                        ->update(['portal_access_token' => hash('sha256', $tok)]);
                }
            });
    }

    public function down(): void
    {
        // Irreversible hash migration
    }
};

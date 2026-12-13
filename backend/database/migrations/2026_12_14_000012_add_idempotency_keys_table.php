<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        if (! Schema::hasTable('idempotency_keys')) {
            Schema::create('idempotency_keys', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
                $table->foreignUuid('user_id')->nullable()->constrained('users')->nullOnDelete();
                $table->string('idempotency_key', 120);
                $table->string('method', 10);
                $table->string('path', 255);
                $table->string('request_hash', 64);
                $table->unsignedSmallInteger('status_code');
                $table->longText('response_body');
                $table->timestampTz('expires_at');
                $table->timestampTz('created_at')->useCurrent();

                $table->unique(['tenant_id', 'idempotency_key', 'method', 'path'], 'uniq_idem_scope');
                $table->index('expires_at', 'idx_idem_expires');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('idempotency_keys');
    }
};

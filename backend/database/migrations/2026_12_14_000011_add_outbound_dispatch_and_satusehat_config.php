<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('messages', function (Blueprint $table) {
            if (! Schema::hasColumn('messages', 'external_message_id')) {
                $table->string('external_message_id', 160)->nullable()->after('delivery_status');
            }
            if (! Schema::hasColumn('messages', 'error_message')) {
                $table->text('error_message')->nullable()->after('external_message_id');
            }
        });

        Schema::table('customer_reminders', function (Blueprint $table) {
            if (! Schema::hasColumn('customer_reminders', 'sent_at')) {
                $table->timestampTz('sent_at')->nullable()->after('status');
            }
            if (! Schema::hasColumn('customer_reminders', 'last_error')) {
                $table->text('last_error')->nullable()->after('sent_at');
            }
        });

        if (! Schema::hasTable('satusehat_configs')) {
            Schema::create('satusehat_configs', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->foreignUuid('tenant_id')->unique()->constrained('tenants')->cascadeOnDelete();
                $table->string('environment', 20)->default('SIMULATION');
                $table->string('organization_id', 120)->nullable();
                $table->string('auth_base_url', 255)->default('https://api-satusehat-stg.dto.kemkes.go.id/oauth2/v1');
                $table->string('fhir_base_url', 255)->default('https://api-satusehat-stg.dto.kemkes.go.id/fhir-r4/v1');
                $table->text('client_id_encrypted')->nullable();
                $table->text('client_secret_encrypted')->nullable();
                $table->text('access_token_encrypted')->nullable();
                $table->timestampTz('token_expires_at')->nullable();
                $table->boolean('is_active')->default(false);
                $table->timestampsTz();
            });
        }

        if (! Schema::hasTable('reminder_dispatch_logs')) {
            Schema::create('reminder_dispatch_logs', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
                $table->string('reminder_kind', 40);
                $table->uuid('source_id');
                $table->foreignUuid('customer_id')->constrained('customers')->cascadeOnDelete();
                $table->string('channel', 20);
                $table->date('dispatched_on');
                $table->uuid('message_id')->nullable();
                $table->string('status', 20)->default('SENT');
                $table->timestampTz('created_at')->useCurrent();

                $table->unique(['tenant_id', 'reminder_kind', 'source_id', 'dispatched_on'], 'uniq_rem_dispatch');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('reminder_dispatch_logs');
        Schema::dropIfExists('satusehat_configs');

        Schema::table('customer_reminders', function (Blueprint $table) {
            foreach (['sent_at', 'last_error'] as $col) {
                if (Schema::hasColumn('customer_reminders', $col)) {
                    $table->dropColumn($col);
                }
            }
        });

        Schema::table('messages', function (Blueprint $table) {
            foreach (['external_message_id', 'error_message'] as $col) {
                if (Schema::hasColumn('messages', $col)) {
                    $table->dropColumn($col);
                }
            }
        });
    }
};

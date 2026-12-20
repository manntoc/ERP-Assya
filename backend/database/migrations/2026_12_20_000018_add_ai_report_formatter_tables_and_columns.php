<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('ai_provider_configs')) {
            Schema::create('ai_provider_configs', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->foreignUuid('tenant_id')->unique()->constrained('tenants')->cascadeOnDelete();
                $table->string('provider', 40)->default('GERAIKITA');
                $table->string('base_url', 255)->default('https://ai.geraikita.com/v1');
                $table->text('api_key_encrypted')->nullable();
                $table->string('model_id', 100)->default('gemini-3.8-flash-token');
                $table->string('greeting_text', 255)->nullable();
                $table->string('closing_text', 255)->nullable();
                $table->boolean('is_active')->default(false);
                $table->timestampsTz();
            });
        }

        if (Schema::hasTable('inpatient_daily_reports')) {
            Schema::table('inpatient_daily_reports', function (Blueprint $table) {
                if (! Schema::hasColumn('inpatient_daily_reports', 'formatted_sections_json')) {
                    $table->json('formatted_sections_json')->nullable()->after('summary_text');
                }
                if (! Schema::hasColumn('inpatient_daily_reports', 'formatted_report_text')) {
                    $table->text('formatted_report_text')->nullable()->after('formatted_sections_json');
                }
                if (! Schema::hasColumn('inpatient_daily_reports', 'ai_model_used')) {
                    $table->string('ai_model_used', 100)->nullable()->after('formatted_report_text');
                }
                if (! Schema::hasColumn('inpatient_daily_reports', 'ai_tokens_used')) {
                    $table->integer('ai_tokens_used')->nullable()->after('ai_model_used');
                }
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('inpatient_daily_reports')) {
            Schema::table('inpatient_daily_reports', function (Blueprint $table) {
                foreach (['ai_tokens_used', 'ai_model_used', 'formatted_report_text', 'formatted_sections_json'] as $col) {
                    if (Schema::hasColumn('inpatient_daily_reports', $col)) {
                        $table->dropColumn($col);
                    }
                }
            });
        }
        Schema::dropIfExists('ai_provider_configs');
    }
};

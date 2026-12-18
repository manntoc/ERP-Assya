<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        if (! Schema::hasTable('inpatient_standing_orders')) {
            Schema::create('inpatient_standing_orders', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
                $table->foreignUuid('appointment_id')->constrained('appointments')->cascadeOnDelete();
                $table->foreignUuid('sub_account_id')->nullable()->constrained('customer_sub_accounts')->nullOnDelete();
                $table->string('category', 30)->default('MEDICATION');
                $table->string('instruction', 255);
                $table->string('dosage_notes', 160)->nullable();
                $table->string('billable_kind', 15)->nullable();
                $table->uuid('product_id')->nullable();
                $table->uuid('service_id')->nullable();
                $table->decimal('billable_qty', 10, 2)->default(1);
                $table->unsignedSmallInteger('interval_hours')->default(8);
                $table->unsignedSmallInteger('total_doses')->default(6);
                $table->timestampTz('start_at');
                $table->string('status', 20)->default('ACTIVE');
                $table->timestampTz('stopped_at')->nullable();
                $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestampsTz();

                $table->index(['tenant_id', 'appointment_id', 'status'], 'idx_standing_ord_appt');
            });
        }

        Schema::table('inpatient_observation_logs', function (Blueprint $table) {
            if (! Schema::hasColumn('inpatient_observation_logs', 'standing_order_id')) {
                $table->uuid('standing_order_id')->nullable()->after('appointment_id');
                $table->index('standing_order_id', 'idx_obs_standing_ord');
            }
        });

        if (! Schema::hasTable('inpatient_shift_handovers')) {
            Schema::create('inpatient_shift_handovers', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
                $table->foreignUuid('appointment_id')->constrained('appointments')->cascadeOnDelete();
                $table->string('shift_name', 20)->default('PAGI');
                $table->text('situation');
                $table->text('background')->nullable();
                $table->text('assessment')->nullable();
                $table->text('recommendation');
                $table->foreignUuid('handover_by_staff_id')->nullable()->constrained('staff_profiles')->nullOnDelete();
                $table->foreignUuid('acknowledged_by_staff_id')->nullable()->constrained('staff_profiles')->nullOnDelete();
                $table->timestampTz('acknowledged_at')->nullable();
                $table->timestampTz('created_at')->useCurrent();

                $table->index(['tenant_id', 'appointment_id', 'created_at'], 'idx_handover_appt');
            });
        }

        if (! Schema::hasTable('inpatient_daily_reports')) {
            Schema::create('inpatient_daily_reports', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
                $table->foreignUuid('appointment_id')->constrained('appointments')->cascadeOnDelete();
                $table->foreignUuid('sub_account_id')->nullable()->constrained('customer_sub_accounts')->nullOnDelete();
                $table->date('report_date');
                $table->string('report_period', 20)->default('PAGI');
                $table->string('mood_status', 60)->nullable();
                $table->string('appetite_status', 30)->nullable();
                $table->decimal('temperature_c', 5, 2)->nullable();
                $table->decimal('weight_kg', 8, 2)->nullable();
                $table->text('summary_text');
                $table->string('photo_url', 500)->nullable();
                $table->boolean('sent_via_whatsapp')->default(false);
                $table->uuid('message_id')->nullable();
                $table->foreignUuid('created_by_staff_id')->nullable()->constrained('staff_profiles')->nullOnDelete();
                $table->timestampTz('created_at')->useCurrent();

                $table->index(['tenant_id', 'appointment_id', 'report_date'], 'idx_daily_rep_appt');
            });
        }

        if (! Schema::hasTable('inpatient_discharge_summaries')) {
            Schema::create('inpatient_discharge_summaries', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
                $table->foreignUuid('appointment_id')->unique()->constrained('appointments')->cascadeOnDelete();
                $table->foreignUuid('customer_id')->constrained('customers')->cascadeOnDelete();
                $table->foreignUuid('sub_account_id')->nullable()->constrained('customer_sub_accounts')->nullOnDelete();
                $table->string('summary_number', 50);
                $table->string('discharge_condition', 30)->default('IMPROVED');
                $table->string('final_diagnosis', 255);
                $table->text('hospital_course')->nullable();
                $table->text('home_care_instructions');
                $table->text('diet_restrictions')->nullable();
                $table->date('follow_up_date')->nullable();
                $table->json('take_home_meds_json')->nullable();
                $table->foreignUuid('discharged_by_staff_id')->nullable()->constrained('staff_profiles')->nullOnDelete();
                $table->timestampTz('discharged_at')->useCurrent();
                $table->timestampTz('created_at')->useCurrent();
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('inpatient_discharge_summaries');
        Schema::dropIfExists('inpatient_daily_reports');
        Schema::dropIfExists('inpatient_shift_handovers');

        Schema::table('inpatient_observation_logs', function (Blueprint $table) {
            if (Schema::hasColumn('inpatient_observation_logs', 'standing_order_id')) {
                $table->dropIndex('idx_obs_standing_ord');
                $table->dropColumn('standing_order_id');
            }
        });

        Schema::dropIfExists('inpatient_standing_orders');
    }
};

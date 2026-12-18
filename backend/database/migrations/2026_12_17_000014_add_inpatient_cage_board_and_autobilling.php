<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        // 1. Visual Ward & Cage Occupancy Board + Sterilization + Daily Rate on facilities
        Schema::table('facilities', function (Blueprint $table) {
            if (! Schema::hasColumn('facilities', 'ward_zone')) {
                $table->string('ward_zone', 30)->default('GENERAL')->after('facility_type');
            }
            if (! Schema::hasColumn('facilities', 'cage_status')) {
                $table->string('cage_status', 25)->default('AVAILABLE')->after('ward_zone');
            }
            if (! Schema::hasColumn('facilities', 'daily_rate')) {
                $table->decimal('daily_rate', 18, 2)->default(0)->after('capacity');
            }
            if (! Schema::hasColumn('facilities', 'billing_service_id')) {
                $table->uuid('billing_service_id')->nullable()->after('daily_rate');
            }
            if (! Schema::hasColumn('facilities', 'last_sterilized_at')) {
                $table->timestampTz('last_sterilized_at')->nullable()->after('status');
            }
            if (! Schema::hasColumn('facilities', 'sterilized_by_staff_id')) {
                $table->uuid('sterilized_by_staff_id')->nullable()->after('last_sterilized_at');
            }
        });

        // 2. Inpatient Alert Flags, Cost Ceiling & Daily Billing Cursor on appointments
        Schema::table('appointments', function (Blueprint $table) {
            if (! Schema::hasColumn('appointments', 'inpatient_alert_flags')) {
                $table->string('inpatient_alert_flags', 160)->nullable()->after('inpatient_treatment');
            }
            if (! Schema::hasColumn('appointments', 'estimated_cost_ceiling')) {
                $table->decimal('estimated_cost_ceiling', 18, 2)->nullable()->after('inpatient_alert_flags');
            }
            if (! Schema::hasColumn('appointments', 'cage_billed_through_date')) {
                $table->date('cage_billed_through_date')->nullable()->after('estimated_cost_ceiling');
            }
        });

        // 3. Cage Transfer History
        if (! Schema::hasTable('inpatient_cage_transfers')) {
            Schema::create('inpatient_cage_transfers', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
                $table->foreignUuid('appointment_id')->constrained('appointments')->cascadeOnDelete();
                $table->foreignUuid('from_facility_id')->nullable()->constrained('facilities')->nullOnDelete();
                $table->foreignUuid('to_facility_id')->constrained('facilities')->restrictOnDelete();
                $table->string('reason', 255)->nullable();
                $table->boolean('marked_sterilization')->default(true);
                $table->foreignUuid('transferred_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestampTz('transferred_at')->useCurrent();

                $table->index(['tenant_id', 'appointment_id', 'transferred_at'], 'idx_cage_trf_appt');
            });
        }

        // 4. Link Inpatient Treatment Sheet items to Billable Products / Services
        Schema::table('inpatient_observation_logs', function (Blueprint $table) {
            if (! Schema::hasColumn('inpatient_observation_logs', 'billable_kind')) {
                $table->string('billable_kind', 15)->nullable()->after('clinical_notes');
            }
            if (! Schema::hasColumn('inpatient_observation_logs', 'product_id')) {
                $table->uuid('product_id')->nullable()->after('billable_kind');
            }
            if (! Schema::hasColumn('inpatient_observation_logs', 'service_id')) {
                $table->uuid('service_id')->nullable()->after('product_id');
            }
            if (! Schema::hasColumn('inpatient_observation_logs', 'billable_qty')) {
                $table->decimal('billable_qty', 10, 2)->default(1)->after('service_id');
            }
            if (! Schema::hasColumn('inpatient_observation_logs', 'auto_bill_on_done')) {
                $table->boolean('auto_bill_on_done')->default(true)->after('billable_qty');
            }
            if (! Schema::hasColumn('inpatient_observation_logs', 'billed_cart_item_id')) {
                $table->uuid('billed_cart_item_id')->nullable()->after('auto_bill_on_done');
            }
        });

        // 5. Prevent Double Stock Deduction & Duplicate Daily Cage Charges in appointment_cart_items
        Schema::table('appointment_cart_items', function (Blueprint $table) {
            if (! Schema::hasColumn('appointment_cart_items', 'stock_deducted')) {
                $table->boolean('stock_deducted')->default(false)->after('is_dispensed');
            }
            if (! Schema::hasColumn('appointment_cart_items', 'source_ref_type')) {
                $table->string('source_ref_type', 40)->nullable()->after('stock_deducted');
            }
            if (! Schema::hasColumn('appointment_cart_items', 'source_ref_id')) {
                $table->string('source_ref_id', 80)->nullable()->after('source_ref_type');
            }
        });
    }

    public function down(): void
    {
        Schema::table('appointment_cart_items', function (Blueprint $table) {
            foreach (['source_ref_id', 'source_ref_type', 'stock_deducted'] as $col) {
                if (Schema::hasColumn('appointment_cart_items', $col)) {
                    $table->dropColumn($col);
                }
            }
        });

        Schema::table('inpatient_observation_logs', function (Blueprint $table) {
            foreach (['billed_cart_item_id', 'auto_bill_on_done', 'billable_qty', 'service_id', 'product_id', 'billable_kind'] as $col) {
                if (Schema::hasColumn('inpatient_observation_logs', $col)) {
                    $table->dropColumn($col);
                }
            }
        });

        Schema::dropIfExists('inpatient_cage_transfers');

        Schema::table('appointments', function (Blueprint $table) {
            foreach (['cage_billed_through_date', 'estimated_cost_ceiling', 'inpatient_alert_flags'] as $col) {
                if (Schema::hasColumn('appointments', $col)) {
                    $table->dropColumn($col);
                }
            }
        });

        Schema::table('facilities', function (Blueprint $table) {
            foreach (['sterilized_by_staff_id', 'last_sterilized_at', 'billing_service_id', 'daily_rate', 'cage_status', 'ward_zone'] as $col) {
                if (Schema::hasColumn('facilities', $col)) {
                    $table->dropColumn($col);
                }
            }
        });
    }
};

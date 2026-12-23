<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Widen quantity / billable_qty columns to decimal(14, 4) so fractional metric conversions
     * such as 1 ml taken from a 1 Liter stock (0.0010 L) are stored without 2-decimal rounding loss.
     */
    public function up(): void
    {
        if (Schema::hasTable('inpatient_observation_logs') && Schema::hasColumn('inpatient_observation_logs', 'billable_qty')) {
            Schema::table('inpatient_observation_logs', function (Blueprint $table) {
                $table->decimal('billable_qty', 14, 4)->default(1)->change();
            });
        }
        if (Schema::hasTable('inpatient_standing_orders') && Schema::hasColumn('inpatient_standing_orders', 'billable_qty')) {
            Schema::table('inpatient_standing_orders', function (Blueprint $table) {
                $table->decimal('billable_qty', 14, 4)->default(1)->change();
            });
        }
        if (Schema::hasTable('appointment_cart_items') && Schema::hasColumn('appointment_cart_items', 'quantity')) {
            Schema::table('appointment_cart_items', function (Blueprint $table) {
                $table->decimal('quantity', 14, 4)->default(1)->change();
            });
        }
        if (Schema::hasTable('prescription_items') && Schema::hasColumn('prescription_items', 'quantity')) {
            Schema::table('prescription_items', function (Blueprint $table) {
                $table->decimal('quantity', 14, 4)->default(1)->change();
            });
        }
    }

    public function down(): void
    {
        // Non-destructive precision widening
    }
};

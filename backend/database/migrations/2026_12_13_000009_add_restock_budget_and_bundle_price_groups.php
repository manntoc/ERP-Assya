<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('restock_orders', function (Blueprint $table) {
            if (! Schema::hasColumn('restock_orders', 'budget_limit')) {
                $table->decimal('budget_limit', 18, 2)->nullable()->after('total_cost');
            }
            if (! Schema::hasColumn('restock_orders', 'rounding_unit')) {
                $table->unsignedInteger('rounding_unit')->default(1)->after('budget_limit');
            }
        });

        Schema::table('product_bundles', function (Blueprint $table) {
            if (! Schema::hasColumn('product_bundles', 'additional_price_groups_json')) {
                $table->json('additional_price_groups_json')->nullable()->after('bundle_price');
            }
        });
    }

    public function down(): void
    {
        Schema::table('product_bundles', function (Blueprint $table) {
            if (Schema::hasColumn('product_bundles', 'additional_price_groups_json')) {
                $table->dropColumn('additional_price_groups_json');
            }
        });

        Schema::table('restock_orders', function (Blueprint $table) {
            if (Schema::hasColumn('restock_orders', 'rounding_unit')) {
                $table->dropColumn('rounding_unit');
            }
            if (Schema::hasColumn('restock_orders', 'budget_limit')) {
                $table->dropColumn('budget_limit');
            }
        });
    }
};

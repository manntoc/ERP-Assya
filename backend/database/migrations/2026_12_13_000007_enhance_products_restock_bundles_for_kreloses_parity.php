<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('products', function (Blueprint $table) {
            $table->string('short_name', 100)->nullable()->after('name');
            $table->string('supplier_sku', 80)->nullable()->after('barcode');
            $table->decimal('market_price', 18, 2)->nullable()->after('cost_price');
            $table->string('prescription_mode', 20)->default('NONE')->after('is_prescription_required');
            $table->decimal('units_per_package', 12, 4)->default(1)->after('unit_name');
            $table->string('concentration', 80)->nullable()->after('units_per_package');
            $table->json('dosage_rules_json')->nullable()->after('concentration');
            $table->boolean('rx_auto_appear')->default(true)->after('is_psychotropic');
            $table->boolean('rx_round_whole')->default(false)->after('rx_auto_appear');
            $table->boolean('rx_exclude_from_book')->default(false)->after('rx_round_whole');
            $table->boolean('rx_notes_as_dosage')->default(false)->after('rx_exclude_from_book');
            $table->text('rx_default_note')->nullable()->after('rx_notes_as_dosage');
            $table->json('highlights_json')->nullable()->after('description');
            $table->text('intro_text')->nullable()->after('highlights_json');
            $table->boolean('is_shippable')->default(true)->after('track_inventory');
            $table->decimal('weight_kg', 10, 3)->nullable()->after('is_shippable');
            $table->decimal('length_cm', 10, 2)->nullable()->after('weight_kg');
            $table->decimal('width_cm', 10, 2)->nullable()->after('length_cm');
            $table->decimal('height_cm', 10, 2)->nullable()->after('width_cm');
            $table->boolean('allow_client_buy')->default(true)->after('height_cm');
            $table->boolean('allow_online_buy')->default(false)->after('allow_client_buy');
            $table->boolean('allow_backorder')->default(false)->after('allow_online_buy');
            $table->boolean('check_stock_on_cart')->default(true)->after('allow_backorder');
            $table->boolean('allow_reviews')->default(true)->after('check_stock_on_cart');
            $table->boolean('is_no_charge')->default(false)->after('allow_reviews');
            $table->boolean('create_booking_reminder')->default(false)->after('is_no_charge');
            $table->json('variant_options_json')->nullable()->after('product_group_name');
        });

        Schema::table('volume_pricing_rules', function (Blueprint $table) {
            $table->string('rounding_mode', 25)->default('NONE')->after('customer_group_id');
            $table->boolean('apply_to_all_products')->default(false)->after('rounding_mode');
        });

        Schema::table('volume_pricing_tiers', function (Blueprint $table) {
            $table->decimal('discount_percent', 6, 2)->nullable()->after('max_qty');
        });

        Schema::create('volume_pricing_rule_products', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('rule_id')->constrained('volume_pricing_rules')->cascadeOnDelete();
            $table->foreignUuid('product_id')->constrained('products')->cascadeOnDelete();

            $table->unique(['rule_id', 'product_id'], 'uq_vol_rule_prod');
        });

        Schema::table('restock_orders', function (Blueprint $table) {
            $table->foreignUuid('delivery_agent_id')->nullable()->after('supplier_id')->constrained('delivery_agents')->nullOnDelete();
            $table->string('tracking_number', 100)->nullable()->after('delivery_agent_id');
            $table->decimal('total_cost', 18, 2)->default(0)->after('estimated_arrival_at');
        });

        Schema::table('restock_order_items', function (Blueprint $table) {
            $table->decimal('rejected_qty', 14, 4)->default(0)->after('received_qty');
            $table->decimal('cancelled_qty', 14, 4)->default(0)->after('rejected_qty');
            $table->boolean('update_cost_price')->default(true)->after('unit_cost');
        });

        Schema::create('product_notes', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('entity_type', 20);
            $table->uuid('entity_id');
            $table->string('category', 60)->default('Umum');
            $table->text('content');
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('created_at')->useCurrent();

            $table->index(['tenant_id', 'entity_type', 'entity_id'], 'idx_product_notes_entity');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('product_notes');
        Schema::table('restock_order_items', function (Blueprint $table) {
            $table->dropColumn(['rejected_qty', 'cancelled_qty', 'update_cost_price']);
        });
        Schema::table('restock_orders', function (Blueprint $table) {
            $table->dropConstrainedForeignId('delivery_agent_id');
            $table->dropColumn(['tracking_number', 'total_cost']);
        });
        Schema::dropIfExists('volume_pricing_rule_products');
        Schema::table('volume_pricing_tiers', function (Blueprint $table) {
            $table->dropColumn(['discount_percent']);
        });
        Schema::table('volume_pricing_rules', function (Blueprint $table) {
            $table->dropColumn(['rounding_mode', 'apply_to_all_products']);
        });
        Schema::table('products', function (Blueprint $table) {
            $table->dropColumn([
                'short_name', 'supplier_sku', 'market_price', 'prescription_mode',
                'units_per_package', 'concentration', 'dosage_rules_json',
                'rx_auto_appear', 'rx_round_whole', 'rx_exclude_from_book', 'rx_notes_as_dosage', 'rx_default_note',
                'highlights_json', 'intro_text', 'is_shippable', 'weight_kg', 'length_cm', 'width_cm', 'height_cm',
                'allow_client_buy', 'allow_online_buy', 'allow_backorder', 'check_stock_on_cart',
                'allow_reviews', 'is_no_charge', 'create_booking_reminder', 'variant_options_json',
            ]);
        });
    }
};

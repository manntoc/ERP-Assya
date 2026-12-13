<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('product_categories', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->uuid('parent_id')->nullable();
            $table->string('name', 120);
            $table->integer('sort_order')->default(0);
            $table->boolean('is_active')->default(true);
            $table->timestampsTz();
            $table->softDeletesTz();
        });

        Schema::create('suppliers', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('name', 150);
            $table->string('contact_person', 120)->nullable();
            $table->string('phone', 40)->nullable();
            $table->string('email', 255)->nullable();
            $table->text('address')->nullable();
            $table->text('notes')->nullable();
            $table->string('status', 20)->default('ACTIVE');
            $table->foreignUuid('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();
            $table->softDeletesTz();
        });

        Schema::create('delivery_agents', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('name', 120);
            $table->string('contact_phone', 40)->nullable();
            $table->text('tracking_url_tpl')->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestampsTz();
            $table->softDeletesTz();
        });

        Schema::create('products', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('category_id')->nullable()->constrained('product_categories')->nullOnDelete();
            $table->foreignUuid('default_supplier_id')->nullable()->constrained('suppliers')->nullOnDelete();
            $table->foreignUuid('brand_static_id')->nullable()->constrained('static_data_items')->nullOnDelete();
            $table->foreignUuid('tax_rate_id')->nullable()->constrained('tax_rates')->nullOnDelete();
            $table->string('sku', 80);
            $table->string('barcode', 80)->nullable();
            $table->string('name', 180);
            $table->text('description')->nullable();
            $table->string('product_type', 20)->default('STANDARD');
            $table->string('product_group_name', 100)->nullable();
            $table->string('unit_name', 40)->default('Pcs');
            $table->string('pricing_mode', 20)->default('FIXED');
            $table->decimal('sell_price', 18, 2)->default(0);
            $table->decimal('cost_price', 18, 2)->default(0);
            $table->boolean('track_inventory')->default(true);
            $table->decimal('reorder_point', 14, 4)->default(0);
            $table->boolean('is_prescription_required')->default(false);
            $table->boolean('is_psychotropic')->default(false);
            $table->string('status', 20)->default('ACTIVE');
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->unique(['tenant_id', 'sku']);
            $table->index(['tenant_id', 'barcode']);
        });

        Schema::create('product_location_stocks', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('location_id')->constrained('locations')->cascadeOnDelete();
            $table->foreignUuid('product_id')->constrained('products')->cascadeOnDelete();
            $table->decimal('qty_on_hand', 14, 4)->default(0);
            $table->decimal('qty_reserved', 14, 4)->default(0);
            $table->unsignedInteger('version')->default(1);
            $table->timestampTz('updated_at')->useCurrent();

            $table->unique(['location_id', 'product_id'], 'uq_prod_loc_stock');
        });

        Schema::create('product_batches', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('location_id')->constrained('locations')->cascadeOnDelete();
            $table->foreignUuid('product_id')->constrained('products')->cascadeOnDelete();
            $table->string('batch_number', 80);
            $table->date('expiry_date')->nullable();
            $table->decimal('unit_cost', 18, 2)->default(0);
            $table->decimal('qty_received', 14, 4);
            $table->decimal('qty_remaining', 14, 4);
            $table->timestampTz('received_at')->useCurrent();

            $table->unique(['location_id', 'product_id', 'batch_number'], 'uq_prod_batch');
            $table->index(['tenant_id', 'location_id', 'product_id', 'expiry_date'], 'idx_batches_fefo');
        });

        Schema::create('product_bundles', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('category_id')->nullable()->constrained('product_categories')->nullOnDelete();
            $table->foreignUuid('location_id')->nullable()->constrained('locations')->nullOnDelete();
            $table->string('name', 150);
            $table->string('bundle_type', 25)->default('REGULAR');
            $table->string('pricing_mode', 20)->default('FIXED');
            $table->decimal('bundle_price', 18, 2)->default(0);
            $table->string('status', 20)->default('DRAFT');
            $table->timestampsTz();
            $table->softDeletesTz();
        });

        Schema::create('product_bundle_items', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('bundle_id')->constrained('product_bundles')->cascadeOnDelete();
            $table->string('item_kind', 15);
            $table->foreignUuid('product_id')->nullable()->constrained('products')->restrictOnDelete();
            $table->foreignUuid('service_id')->nullable()->constrained('services')->restrictOnDelete();
            $table->decimal('quantity', 14, 4)->default(1);
        });

        Schema::create('volume_pricing_rules', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('name', 150);
            $table->foreignUuid('product_id')->nullable()->constrained('products')->cascadeOnDelete();
            $table->string('product_group_name', 100)->nullable();
            $table->foreignUuid('customer_group_id')->nullable()->constrained('customer_groups')->nullOnDelete();
            $table->string('status', 20)->default('ACTIVE');
            $table->timestampsTz();
            $table->softDeletesTz();
        });

        Schema::create('volume_pricing_tiers', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('rule_id')->constrained('volume_pricing_rules')->cascadeOnDelete();
            $table->decimal('min_qty', 14, 4);
            $table->decimal('max_qty', 14, 4)->nullable();
            $table->decimal('unit_price', 18, 2);
        });

        Schema::create('restock_orders', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('restock_number', 50);
            $table->foreignUuid('location_id')->constrained('locations')->restrictOnDelete();
            $table->foreignUuid('supplier_id')->nullable()->constrained('suppliers')->nullOnDelete();
            $table->string('reason_type', 30)->default('SCHEDULED');
            $table->foreignUuid('reason_static_id')->nullable()->constrained('static_data_items')->nullOnDelete();
            $table->timestampTz('estimated_arrival_at')->nullable();
            $table->string('status', 25)->default('DRAFT');
            $table->text('notes')->nullable();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignUuid('received_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('received_at')->nullable();
            $table->timestampsTz();

            $table->unique(['tenant_id', 'restock_number']);
        });

        Schema::create('restock_order_items', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('restock_order_id')->constrained('restock_orders')->cascadeOnDelete();
            $table->foreignUuid('product_id')->constrained('products')->restrictOnDelete();
            $table->decimal('ordered_qty', 14, 4);
            $table->decimal('received_qty', 14, 4)->default(0);
            $table->decimal('unit_cost', 18, 2)->default(0);
            $table->string('batch_number', 80)->nullable();
            $table->date('expiry_date')->nullable();
        });

        Schema::create('stock_ledger_entries', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('location_id')->constrained('locations')->restrictOnDelete();
            $table->foreignUuid('product_id')->constrained('products')->restrictOnDelete();
            $table->foreignUuid('batch_id')->nullable()->constrained('product_batches')->nullOnDelete();
            $table->string('movement_type', 30);
            $table->decimal('qty_delta', 14, 4);
            $table->decimal('qty_after', 14, 4);
            $table->decimal('unit_cost', 18, 2)->nullable();
            $table->string('reference_type', 40)->nullable();
            $table->uuid('reference_id')->nullable();
            $table->text('notes')->nullable();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('created_at')->useCurrent();

            $table->index(['tenant_id', 'location_id', 'product_id', 'created_at'], 'idx_stock_ledger');
        });

        Schema::create('product_settings', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->unique()->constrained('tenants')->cascadeOnDelete();
            $table->boolean('require_click_to_view_cost')->default(true);
            $table->boolean('restrict_cost_to_security_groups')->default(true);
            $table->json('allowed_cost_group_ids')->nullable();
            $table->boolean('require_staff_signature_on_rx')->default(true);
            $table->boolean('allow_negative_stock')->default(false);
            $table->foreignUuid('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('updated_at')->useCurrent();
        });

        Schema::create('treatment_plans', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('location_id')->nullable()->constrained('locations')->nullOnDelete();
            $table->string('name', 150);
            $table->string('diagnosis', 255)->nullable();
            $table->unsignedInteger('duration_days')->default(30);
            $table->decimal('total_price', 18, 2)->default(0);
            $table->string('status', 20)->default('ACTIVE');
            $table->timestampsTz();
            $table->softDeletesTz();
        });

        Schema::create('treatment_plan_items', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('treatment_plan_id')->constrained('treatment_plans')->cascadeOnDelete();
            $table->string('item_kind', 15);
            $table->foreignUuid('service_id')->nullable()->constrained('services')->restrictOnDelete();
            $table->foreignUuid('product_id')->nullable()->constrained('products')->restrictOnDelete();
            $table->decimal('quantity_sessions', 10, 2)->default(1);
        });

        Schema::create('service_subscriptions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('service_id')->constrained('services')->restrictOnDelete();
            $table->foreignUuid('policy_id')->nullable()->constrained('service_policies')->nullOnDelete();
            $table->string('name', 150);
            $table->string('billing_cycle', 20);
            $table->decimal('cycle_price', 18, 2);
            $table->unsignedInteger('sessions_per_cycle')->nullable();
            $table->string('status', 20)->default('ACTIVE');
            $table->timestampsTz();
            $table->softDeletesTz();
        });

        Schema::create('customer_service_subscriptions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('subscription_plan_id')->constrained('service_subscriptions')->restrictOnDelete();
            $table->foreignUuid('customer_id')->constrained('customers')->cascadeOnDelete();
            $table->foreignUuid('sub_account_id')->nullable()->constrained('customer_sub_accounts')->nullOnDelete();
            $table->date('current_period_start');
            $table->date('current_period_end');
            $table->integer('remaining_sessions')->nullable();
            $table->boolean('auto_renew')->default(true);
            $table->string('status', 20)->default('ACTIVE');
            $table->timestampsTz();
        });

        Schema::create('package_policies', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('name', 150);
            $table->text('terms_text');
            $table->boolean('allow_transfer')->default(false);
            $table->boolean('allow_partial_refund')->default(false);
            $table->string('status', 20)->default('ACTIVE');
            $table->timestampsTz();
            $table->softDeletesTz();
        });

        Schema::create('discounts', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('code', 50)->nullable();
            $table->string('name', 150);
            $table->string('scope', 20);
            $table->string('discount_type', 20);
            $table->decimal('discount_value', 18, 2);
            $table->decimal('min_order_amount', 18, 2)->default(0);
            $table->unsignedInteger('max_uses')->nullable();
            $table->unsignedInteger('used_count')->default(0);
            $table->boolean('is_stackable')->default(false);
            $table->timestampTz('valid_from')->nullable();
            $table->timestampTz('valid_until')->nullable();
            $table->string('status', 20)->default('ACTIVE');
            $table->timestampsTz();
            $table->softDeletesTz();
        });

        Schema::create('discount_targets', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('discount_id')->constrained('discounts')->cascadeOnDelete();
            $table->string('target_kind', 30);
            $table->uuid('target_id');
        });

        Schema::create('promo_packages', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('location_id')->nullable()->constrained('locations')->nullOnDelete();
            $table->foreignUuid('policy_id')->nullable()->constrained('package_policies')->nullOnDelete();
            $table->foreignUuid('category_static_id')->nullable()->constrained('static_data_items')->nullOnDelete();
            $table->string('name', 150);
            $table->decimal('package_price', 18, 2);
            $table->unsignedInteger('validity_days')->nullable();
            $table->string('status', 20)->default('ACTIVE');
            $table->timestampsTz();
            $table->softDeletesTz();
        });

        Schema::create('promo_package_items', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('promo_package_id')->constrained('promo_packages')->cascadeOnDelete();
            $table->string('item_kind', 15);
            $table->foreignUuid('service_id')->nullable()->constrained('services')->restrictOnDelete();
            $table->foreignUuid('product_id')->nullable()->constrained('products')->restrictOnDelete();
            $table->decimal('quantity', 10, 2)->default(1);
        });

        Schema::create('customer_packages', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('customer_id')->constrained('customers')->cascadeOnDelete();
            $table->foreignUuid('promo_package_id')->constrained('promo_packages')->restrictOnDelete();
            $table->decimal('total_units', 10, 2);
            $table->decimal('remaining_units', 10, 2);
            $table->timestampTz('purchased_at')->useCurrent();
            $table->timestampTz('expires_at')->nullable();
            $table->string('status', 20)->default('ACTIVE');
        });

        Schema::create('partners', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('name', 150);
            $table->string('partner_type', 40)->default('CORPORATE');
            $table->string('contact_name', 120)->nullable();
            $table->string('phone', 40)->nullable();
            $table->string('email', 255)->nullable();
            $table->string('status', 20)->default('ACTIVE');
            $table->timestampsTz();
            $table->softDeletesTz();
        });

        Schema::create('news_articles', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('title', 200);
            $table->text('summary')->nullable();
            $table->text('body_markdown');
            $table->text('cover_image_url')->nullable();
            $table->string('status', 20)->default('DRAFT');
            $table->timestampTz('published_at')->nullable();
            $table->foreignUuid('author_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();
            $table->softDeletesTz();
        });

        Schema::create('promotion_settings', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->unique()->constrained('tenants')->cascadeOnDelete();
            $table->boolean('expiry_reminder_enabled')->default(true);
            $table->string('expiry_reminder_channel', 20)->default('WHATSAPP');
            $table->string('expiry_reminder_unit', 15)->default('DAYS');
            $table->unsignedInteger('expiry_reminder_timing')->default(7);
            $table->foreignUuid('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('updated_at')->useCurrent();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('promotion_settings');
        Schema::dropIfExists('news_articles');
        Schema::dropIfExists('partners');
        Schema::dropIfExists('customer_packages');
        Schema::dropIfExists('promo_package_items');
        Schema::dropIfExists('promo_packages');
        Schema::dropIfExists('discount_targets');
        Schema::dropIfExists('discounts');
        Schema::dropIfExists('package_policies');
        Schema::dropIfExists('customer_service_subscriptions');
        Schema::dropIfExists('service_subscriptions');
        Schema::dropIfExists('treatment_plan_items');
        Schema::dropIfExists('treatment_plans');
        Schema::dropIfExists('product_settings');
        Schema::dropIfExists('stock_ledger_entries');
        Schema::dropIfExists('restock_order_items');
        Schema::dropIfExists('restock_orders');
        Schema::dropIfExists('volume_pricing_tiers');
        Schema::dropIfExists('volume_pricing_rules');
        Schema::dropIfExists('product_bundle_items');
        Schema::dropIfExists('product_bundles');
        Schema::dropIfExists('product_batches');
        Schema::dropIfExists('product_location_stocks');
        Schema::dropIfExists('products');
        Schema::dropIfExists('delivery_agents');
        Schema::dropIfExists('suppliers');
        Schema::dropIfExists('product_categories');
    }
};

<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('customer_groups', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('name', 100);
            $table->string('reporting_segment', 40)->default('STANDARD');
            $table->text('description')->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->unique(['tenant_id', 'name']);
        });

        Schema::create('customers', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('customer_group_id')->nullable()->constrained('customer_groups')->nullOnDelete();
            $table->foreignUuid('branch_location_id')->nullable()->constrained('locations')->nullOnDelete();
            $table->string('record_number', 50);
            $table->string('customer_type', 20)->default('INDIVIDUAL');
            $table->string('title', 30)->nullable();
            $table->string('first_name', 120);
            $table->string('middle_name', 100)->nullable();
            $table->string('last_name', 120);
            $table->string('nickname', 80)->nullable();
            $table->string('gender', 20)->nullable();
            $table->date('date_of_birth')->nullable();
            $table->string('id_type', 40)->nullable();
            $table->string('id_number', 80)->nullable();
            $table->string('occupation', 100)->nullable();
            $table->string('ethnicity', 60)->nullable();
            $table->string('religion', 60)->nullable();
            $table->string('marital_status', 40)->nullable();
            $table->uuid('referred_by_customer_id')->nullable();
            $table->string('portal_username', 100)->nullable();
            $table->date('joined_at')->nullable();
            $table->text('notes')->nullable();
            $table->text('photo_url')->nullable();
            $table->string('status', 20)->default('ACTIVE');
            $table->uuid('merged_into_customer_id')->nullable();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->unique(['tenant_id', 'record_number']);
            $table->index(['tenant_id', 'first_name', 'last_name']);
        });

        Schema::create('customer_sub_accounts', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('customer_id')->constrained('customers')->cascadeOnDelete();
            $table->string('sub_account_code', 50);
            $table->string('name', 120);
            $table->string('subject_kind', 30)->default('PET');
            $table->string('species', 60)->nullable();
            $table->string('breed', 80)->nullable();
            $table->string('gender', 20)->nullable();
            $table->date('date_of_birth')->nullable();
            $table->string('color_markings', 120)->nullable();
            $table->string('microchip_number', 80)->nullable();
            $table->string('satusehat_ihs_id', 80)->nullable();
            $table->text('allergies')->nullable();
            $table->text('photo_url')->nullable();
            $table->string('status', 20)->default('ACTIVE');
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->unique(['tenant_id', 'sub_account_code']);
            $table->index(['tenant_id', 'customer_id']);
        });

        Schema::create('customer_contacts', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('customer_id')->constrained('customers')->cascadeOnDelete();
            $table->string('contact_type', 20);
            $table->string('label', 40)->default('PRIMARY');
            $table->string('contact_value', 255);
            $table->boolean('is_primary')->default(false);
            $table->boolean('is_opt_in')->default(true);
            $table->timestampsTz();

            $table->index(['tenant_id', 'contact_type', 'contact_value'], 'idx_cust_contacts');
        });

        Schema::create('customer_addresses', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('customer_id')->constrained('customers')->cascadeOnDelete();
            $table->string('label', 40)->default('HOME');
            $table->text('street_line');
            $table->string('city', 100)->nullable();
            $table->string('province', 100)->nullable();
            $table->string('postal_code', 20)->nullable();
            $table->string('country', 80)->default('Indonesia');
            $table->text('extra_info')->nullable();
            $table->boolean('is_primary')->default(true);
            $table->timestampsTz();
        });

        Schema::create('customer_reminders', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('customer_id')->constrained('customers')->cascadeOnDelete();
            $table->foreignUuid('sub_account_id')->nullable()->constrained('customer_sub_accounts')->cascadeOnDelete();
            $table->string('title', 150);
            $table->date('due_date');
            $table->string('channel', 20)->default('WHATSAPP');
            $table->string('status', 20)->default('SCHEDULED');
            $table->text('notes')->nullable();
            $table->timestampsTz();
        });

        Schema::create('customer_templates', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('name', 120);
            $table->string('target_scope', 20)->default('CUSTOMER');
            $table->json('fields_schema')->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestampsTz();
            $table->softDeletesTz();
        });

        Schema::create('customer_field_values', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('template_id')->constrained('customer_templates')->cascadeOnDelete();
            $table->foreignUuid('customer_id')->constrained('customers')->cascadeOnDelete();
            $table->foreignUuid('sub_account_id')->nullable()->constrained('customer_sub_accounts')->cascadeOnDelete();
            $table->json('values_json')->nullable();
            $table->timestampTz('updated_at')->useCurrent();
        });

        Schema::create('customer_merge_logs', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('source_customer_id')->constrained('customers')->restrictOnDelete();
            $table->foreignUuid('target_customer_id')->constrained('customers')->restrictOnDelete();
            $table->json('resolution_strategy');
            $table->json('source_snapshot');
            $table->foreignUuid('merged_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('merged_at')->useCurrent();
        });

        Schema::create('self_registration_configs', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('location_id')->nullable()->constrained('locations')->cascadeOnDelete();
            $table->string('public_slug', 80)->unique();
            $table->boolean('require_approval')->default(false);
            $table->json('visible_fields')->nullable();
            $table->boolean('is_enabled')->default(true);
            $table->timestampTz('updated_at')->useCurrent();
        });

        Schema::create('self_registration_submissions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('config_id')->constrained('self_registration_configs')->cascadeOnDelete();
            $table->json('submitted_payload');
            $table->string('status', 20)->default('PENDING');
            $table->foreignUuid('matched_customer_id')->nullable()->constrained('customers')->nullOnDelete();
            $table->foreignUuid('reviewed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('created_at')->useCurrent();
            $table->timestampTz('reviewed_at')->nullable();
        });

        Schema::create('customer_credit_balances', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('customer_id')->unique()->constrained('customers')->cascadeOnDelete();
            $table->decimal('balance_amount', 18, 2)->default(0);
            $table->timestampTz('updated_at')->useCurrent();
        });

        Schema::create('customer_credit_ledger', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('customer_id')->constrained('customers')->cascadeOnDelete();
            $table->string('entry_type', 30);
            $table->decimal('amount_delta', 18, 2);
            $table->decimal('balance_after', 18, 2);
            $table->string('reference_type', 40)->nullable();
            $table->uuid('reference_id')->nullable();
            $table->text('notes')->nullable();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('created_at')->useCurrent();

            $table->index(['tenant_id', 'customer_id', 'created_at'], 'idx_credit_ledger_cust');
        });

        Schema::create('tax_rates', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('code', 30);
            $table->string('name', 100);
            $table->decimal('rate_percent', 6, 3);
            $table->boolean('is_inclusive')->default(false);
            $table->boolean('is_active')->default(true);
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->unique(['tenant_id', 'code']);
        });

        Schema::create('service_categories', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->uuid('parent_id')->nullable();
            $table->string('name', 120);
            $table->char('color_hex', 7)->default('#3B82F6');
            $table->integer('sort_order')->default(0);
            $table->boolean('is_active')->default(true);
            $table->timestampsTz();
            $table->softDeletesTz();
        });

        Schema::create('service_policies', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('name', 150);
            $table->unsignedInteger('cancellation_window_hours')->default(24);
            $table->unsignedInteger('reschedule_window_hours')->default(12);
            $table->decimal('refund_percentage', 5, 2)->default(100.00);
            $table->boolean('consent_required')->default(false);
            $table->text('consent_text')->nullable();
            $table->string('status', 20)->default('ACTIVE');
            $table->timestampsTz();
            $table->softDeletesTz();
        });

        Schema::create('services', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('category_id')->nullable()->constrained('service_categories')->nullOnDelete();
            $table->foreignUuid('policy_id')->nullable()->constrained('service_policies')->nullOnDelete();
            $table->foreignUuid('tax_rate_id')->nullable()->constrained('tax_rates')->nullOnDelete();
            $table->string('code', 50)->nullable();
            $table->string('name', 150);
            $table->text('description')->nullable();
            $table->string('service_type', 20)->default('SERVICE');
            $table->char('color_hex', 7)->default('#10B981');
            $table->unsignedInteger('duration_minutes')->default(30);
            $table->unsignedInteger('buffer_before_minutes')->default(0);
            $table->unsignedInteger('buffer_after_minutes')->default(0);
            $table->unsignedInteger('max_capacity')->default(1);
            $table->decimal('base_price', 18, 2)->default(0);
            $table->boolean('allow_online_booking')->default(true);
            $table->string('status', 20)->default('ACTIVE');
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->index(['tenant_id', 'service_type', 'status']);
        });

        Schema::create('service_locations', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('service_id')->constrained('services')->cascadeOnDelete();
            $table->foreignUuid('location_id')->constrained('locations')->cascadeOnDelete();
            $table->decimal('price_override', 18, 2)->nullable();

            $table->unique(['service_id', 'location_id']);
        });

        Schema::create('staff_services', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('staff_id')->constrained('staff_profiles')->cascadeOnDelete();
            $table->foreignUuid('service_id')->constrained('services')->cascadeOnDelete();

            $table->unique(['staff_id', 'service_id']);
        });

        Schema::create('service_templates', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('name', 120);
            $table->foreignUuid('service_id')->nullable()->constrained('services')->cascadeOnDelete();
            $table->foreignUuid('category_id')->nullable()->constrained('service_categories')->cascadeOnDelete();
            $table->json('fields_schema')->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestampsTz();
            $table->softDeletesTz();
        });

        Schema::create('service_settings', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->unique()->constrained('tenants')->cascadeOnDelete();
            $table->unsignedInteger('default_buffer_before_min')->default(0);
            $table->unsignedInteger('default_buffer_after_min')->default(0);
            $table->boolean('enforce_gap_between_bookings')->default(true);
            $table->string('default_initial_status', 20)->default('CONFIRMED');
            $table->json('required_client_fields')->nullable();
            $table->json('client_reminder_config')->nullable();
            $table->json('staff_reminder_config')->nullable();
            $table->json('surcharge_rules_json')->nullable();
            $table->foreignUuid('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('updated_at')->useCurrent();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('service_settings');
        Schema::dropIfExists('service_templates');
        Schema::dropIfExists('staff_services');
        Schema::dropIfExists('service_locations');
        Schema::dropIfExists('services');
        Schema::dropIfExists('service_policies');
        Schema::dropIfExists('service_categories');
        Schema::dropIfExists('tax_rates');
        Schema::dropIfExists('customer_credit_ledger');
        Schema::dropIfExists('customer_credit_balances');
        Schema::dropIfExists('self_registration_submissions');
        Schema::dropIfExists('self_registration_configs');
        Schema::dropIfExists('customer_merge_logs');
        Schema::dropIfExists('customer_field_values');
        Schema::dropIfExists('customer_templates');
        Schema::dropIfExists('customer_reminders');
        Schema::dropIfExists('customer_addresses');
        Schema::dropIfExists('customer_contacts');
        Schema::dropIfExists('customer_sub_accounts');
        Schema::dropIfExists('customers');
        Schema::dropIfExists('customer_groups');
    }
};

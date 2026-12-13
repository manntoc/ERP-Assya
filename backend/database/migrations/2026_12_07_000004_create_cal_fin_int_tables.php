<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('appointments', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('location_id')->constrained('locations')->restrictOnDelete();
            $table->foreignUuid('facility_id')->nullable()->constrained('facilities')->nullOnDelete();
            $table->foreignUuid('customer_id')->constrained('customers')->restrictOnDelete();
            $table->foreignUuid('sub_account_id')->nullable()->constrained('customer_sub_accounts')->nullOnDelete();
            $table->foreignUuid('service_id')->constrained('services')->restrictOnDelete();
            $table->foreignUuid('staff_id')->nullable()->constrained('staff_profiles')->nullOnDelete();
            $table->string('event_type', 30)->default('APPOINTMENT');
            $table->string('status', 25)->default('CONFIRMED');
            $table->timestampTz('start_at');
            $table->timestampTz('end_at');
            $table->unsignedInteger('buffer_before_min')->default(0);
            $table->unsignedInteger('buffer_after_min')->default(0);
            $table->foreignUuid('visit_reason_static_id')->nullable()->constrained('static_data_items')->nullOnDelete();
            $table->foreignUuid('cancel_reason_static_id')->nullable()->constrained('static_data_items')->nullOnDelete();
            $table->foreignUuid('resched_reason_static_id')->nullable()->constrained('static_data_items')->nullOnDelete();
            $table->foreignUuid('reject_reason_static_id')->nullable()->constrained('static_data_items')->nullOnDelete();
            $table->string('external_source', 20)->default('INTERNAL');
            $table->string('external_booking_id', 120)->nullable();
            $table->boolean('is_offsite')->default(false);
            $table->string('offsite_postal_code', 20)->nullable();
            $table->text('notes')->nullable();
            $table->json('custom_field_values')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->index(['tenant_id', 'location_id', 'start_at', 'end_at'], 'idx_appt_cal');
            $table->index(['tenant_id', 'staff_id', 'start_at'], 'idx_appt_staff');
        });

        Schema::create('appointment_waitlist', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('location_id')->constrained('locations')->cascadeOnDelete();
            $table->foreignUuid('customer_id')->constrained('customers')->cascadeOnDelete();
            $table->foreignUuid('sub_account_id')->nullable()->constrained('customer_sub_accounts')->nullOnDelete();
            $table->foreignUuid('service_id')->constrained('services')->cascadeOnDelete();
            $table->foreignUuid('preferred_staff_id')->nullable()->constrained('staff_profiles')->nullOnDelete();
            $table->date('preferred_date');
            $table->text('notes')->nullable();
            $table->string('status', 20)->default('WAITING');
            $table->foreignUuid('converted_appointment_id')->nullable()->constrained('appointments')->nullOnDelete();
            $table->timestampsTz();
        });

        Schema::create('queue_tokens', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('location_id')->constrained('locations')->cascadeOnDelete();
            $table->foreignUuid('queue_config_id')->nullable()->constrained('queue_configs')->nullOnDelete();
            $table->foreignUuid('appointment_id')->nullable()->constrained('appointments')->nullOnDelete();
            $table->foreignUuid('customer_id')->constrained('customers')->cascadeOnDelete();
            $table->foreignUuid('sub_account_id')->nullable()->constrained('customer_sub_accounts')->nullOnDelete();
            $table->date('queue_date');
            $table->string('lane_name', 40)->default('CONSULTATION');
            $table->string('token_prefix', 10)->default('A');
            $table->unsignedInteger('sequence_no');
            $table->string('display_code', 20);
            $table->string('counter_label', 40)->nullable();
            $table->foreignUuid('called_by_staff_id')->nullable()->constrained('staff_profiles')->nullOnDelete();
            $table->string('status', 25)->default('WAITING');
            $table->timestampTz('checked_in_at')->useCurrent();
            $table->timestampTz('called_at')->nullable();
            $table->timestampTz('completed_at')->nullable();

            $table->unique(['tenant_id', 'location_id', 'queue_date', 'token_prefix', 'sequence_no'], 'uq_queue_seq');
            $table->index(['tenant_id', 'location_id', 'queue_date', 'status'], 'idx_queue_board');
        });

        Schema::create('patient_clinical_notes', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('customer_id')->constrained('customers')->restrictOnDelete();
            $table->foreignUuid('sub_account_id')->constrained('customer_sub_accounts')->restrictOnDelete();
            $table->foreignUuid('appointment_id')->nullable()->constrained('appointments')->nullOnDelete();
            $table->foreignUuid('staff_id')->constrained('staff_profiles')->restrictOnDelete();
            $table->string('diagnosis_code', 40)->nullable();
            $table->string('diagnosis_label', 255);
            $table->text('subjective_text')->nullable();
            $table->text('objective_text')->nullable();
            $table->text('assessment_text')->nullable();
            $table->text('plan_text')->nullable();
            $table->json('vitals_json')->nullable();
            $table->timestampsTz();

            $table->index(['tenant_id', 'sub_account_id', 'created_at'], 'idx_clin_notes_patient');
        });

        Schema::create('prescription_records', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('location_id')->constrained('locations')->restrictOnDelete();
            $table->string('rx_number', 50);
            $table->foreignUuid('customer_id')->constrained('customers')->restrictOnDelete();
            $table->foreignUuid('sub_account_id')->constrained('customer_sub_accounts')->restrictOnDelete();
            $table->foreignUuid('appointment_id')->nullable()->constrained('appointments')->nullOnDelete();
            $table->foreignUuid('clinical_note_id')->nullable()->constrained('patient_clinical_notes')->nullOnDelete();
            $table->foreignUuid('prescriber_staff_id')->constrained('staff_profiles')->restrictOnDelete();
            $table->foreignUuid('signed_by_staff_id')->nullable()->constrained('staff_profiles')->restrictOnDelete();
            $table->timestampTz('signed_at')->nullable();
            $table->string('status', 20)->default('DRAFT');
            $table->text('notes')->nullable();
            $table->timestampsTz();

            $table->unique(['tenant_id', 'rx_number']);
        });

        Schema::create('prescription_items', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('prescription_id')->constrained('prescription_records')->cascadeOnDelete();
            $table->foreignUuid('product_id')->constrained('products')->restrictOnDelete();
            $table->foreignUuid('batch_id')->nullable()->constrained('product_batches')->nullOnDelete();
            $table->decimal('quantity', 14, 4);
            $table->text('dosage_instruction');
            $table->boolean('is_psychotropic')->default(false);
        });

        Schema::create('message_threads', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('category', 20)->default('CUSTOMER');
            $table->foreignUuid('customer_id')->nullable()->constrained('customers')->nullOnDelete();
            $table->foreignUuid('partner_id')->nullable()->constrained('partners')->nullOnDelete();
            $table->string('subject', 255)->nullable();
            $table->boolean('is_starred')->default(false);
            $table->boolean('is_important')->default(false);
            $table->timestampTz('last_message_at')->useCurrent();
            $table->timestampTz('created_at')->useCurrent();
        });

        Schema::create('message_templates', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('name', 120);
            $table->string('trigger_event', 50);
            $table->string('channel', 20);
            $table->string('subject_tpl', 255)->nullable();
            $table->text('body_tpl');
            $table->boolean('is_active')->default(true);
            $table->timestampsTz();
            $table->softDeletesTz();
        });

        Schema::create('messaging_channel_configs', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('channel', 20);
            $table->string('provider_name', 60);
            $table->text('config_encrypted');
            $table->boolean('is_active')->default(true);
            $table->timestampTz('updated_at')->useCurrent();

            $table->unique(['tenant_id', 'channel']);
        });

        Schema::create('messages', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('thread_id')->constrained('message_threads')->cascadeOnDelete();
            $table->string('folder', 20)->default('INBOX');
            $table->string('direction', 15);
            $table->string('channel', 20);
            $table->foreignUuid('sender_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('recipient_addr', 255)->nullable();
            $table->text('body_text');
            $table->string('delivery_status', 20)->default('QUEUED');
            $table->integer('retry_count')->default(0);
            $table->boolean('is_read')->default(false);
            $table->timestampTz('sent_at')->nullable();
            $table->timestampTz('created_at')->useCurrent();

            $table->index(['tenant_id', 'thread_id', 'created_at'], 'idx_msg_thread');
        });

        Schema::create('tax_mappings', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('location_id')->nullable()->constrained('locations')->cascadeOnDelete();
            $table->string('target_kind', 30);
            $table->uuid('target_id')->nullable();
            $table->foreignUuid('tax_rate_id')->constrained('tax_rates')->restrictOnDelete();
            $table->integer('priority')->default(100);
            $table->timestampTz('created_at')->useCurrent();
        });

        Schema::create('quotations', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('location_id')->constrained('locations')->restrictOnDelete();
            $table->foreignUuid('customer_id')->constrained('customers')->restrictOnDelete();
            $table->string('quotation_no', 50);
            $table->date('issue_date');
            $table->date('valid_until')->nullable();
            $table->decimal('subtotal', 18, 2)->default(0);
            $table->decimal('discount_total', 18, 2)->default(0);
            $table->decimal('tax_total', 18, 2)->default(0);
            $table->decimal('total_amount', 18, 2)->default(0);
            $table->string('status', 20)->default('DRAFT');
            $table->text('notes')->nullable();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->unique(['tenant_id', 'quotation_no']);
        });

        Schema::create('quotation_items', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('quotation_id')->constrained('quotations')->cascadeOnDelete();
            $table->string('item_kind', 25);
            $table->uuid('item_ref_id');
            $table->string('description', 255);
            $table->decimal('quantity', 14, 4);
            $table->decimal('unit_price', 18, 2);
            $table->decimal('discount_amount', 18, 2)->default(0);
            $table->decimal('tax_rate_percent', 6, 3)->default(0);
            $table->decimal('line_total', 18, 2);
        });

        Schema::create('sales_invoices', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('location_id')->constrained('locations')->restrictOnDelete();
            $table->foreignUuid('customer_id')->constrained('customers')->restrictOnDelete();
            $table->foreignUuid('sub_account_id')->nullable()->constrained('customer_sub_accounts')->nullOnDelete();
            $table->foreignUuid('appointment_id')->nullable()->constrained('appointments')->nullOnDelete();
            $table->foreignUuid('quotation_id')->nullable()->constrained('quotations')->nullOnDelete();
            $table->string('invoice_no', 50);
            $table->timestampTz('issue_date')->useCurrent();
            $table->date('due_date')->nullable();
            $table->decimal('subtotal', 18, 2)->default(0);
            $table->decimal('discount_total', 18, 2)->default(0);
            $table->decimal('tax_total', 18, 2)->default(0);
            $table->decimal('total_amount', 18, 2)->default(0);
            $table->decimal('paid_amount', 18, 2)->default(0);
            $table->decimal('credit_applied', 18, 2)->default(0);
            $table->decimal('balance_due', 18, 2)->default(0);
            $table->string('payment_status', 20)->default('UNPAID');
            $table->foreignUuid('order_discount_id')->nullable()->constrained('discounts')->nullOnDelete();
            $table->text('notes')->nullable();
            $table->foreignUuid('cashier_staff_id')->nullable()->constrained('staff_profiles')->nullOnDelete();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->unique(['tenant_id', 'invoice_no']);
            $table->index(['tenant_id', 'location_id', 'issue_date'], 'idx_inv_date_loc');
            $table->index(['tenant_id', 'customer_id', 'payment_status'], 'idx_inv_cust_status');
        });

        Schema::create('sales_invoice_items', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('invoice_id')->constrained('sales_invoices')->cascadeOnDelete();
            $table->string('item_kind', 25);
            $table->uuid('item_ref_id');
            $table->string('description', 255);
            $table->foreignUuid('staff_id')->nullable()->constrained('staff_profiles')->nullOnDelete();
            $table->foreignUuid('batch_id')->nullable()->constrained('product_batches')->nullOnDelete();
            $table->foreignUuid('discount_id')->nullable()->constrained('discounts')->nullOnDelete();
            $table->decimal('quantity', 14, 4);
            $table->decimal('unit_price', 18, 2);
            $table->decimal('discount_amount', 18, 2)->default(0);
            $table->decimal('tax_rate_percent', 6, 3)->default(0);
            $table->decimal('tax_amount', 18, 2)->default(0);
            $table->decimal('line_total', 18, 2);
        });

        Schema::create('payments', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('location_id')->constrained('locations')->restrictOnDelete();
            $table->foreignUuid('invoice_id')->nullable()->constrained('sales_invoices')->restrictOnDelete();
            $table->foreignUuid('customer_id')->constrained('customers')->restrictOnDelete();
            $table->string('payment_no', 50);
            $table->string('payment_method', 30);
            $table->decimal('amount', 18, 2);
            $table->boolean('is_deposit_topup')->default(false);
            $table->string('reference_no', 100)->nullable();
            $table->foreignUuid('collected_by_staff_id')->nullable()->constrained('staff_profiles')->nullOnDelete();
            $table->timestampTz('paid_at')->useCurrent();
            $table->string('status', 20)->default('POSTED');
            $table->text('notes')->nullable();
            $table->timestampTz('created_at')->useCurrent();

            $table->unique(['tenant_id', 'payment_no']);
        });

        Schema::create('credit_notes', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('location_id')->constrained('locations')->restrictOnDelete();
            $table->foreignUuid('invoice_id')->constrained('sales_invoices')->restrictOnDelete();
            $table->foreignUuid('customer_id')->constrained('customers')->restrictOnDelete();
            $table->string('credit_note_no', 50);
            $table->timestampTz('issue_date')->useCurrent();
            $table->text('reason');
            $table->decimal('total_amount', 18, 2);
            $table->string('disposition', 25)->default('APPLY_TO_INVOICE');
            $table->string('status', 20)->default('DRAFT');
            $table->foreignUuid('approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->unique(['tenant_id', 'credit_note_no']);
        });

        Schema::create('credit_note_items', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('credit_note_id')->constrained('credit_notes')->cascadeOnDelete();
            $table->foreignUuid('invoice_item_id')->nullable()->constrained('sales_invoice_items')->nullOnDelete();
            $table->string('description', 255);
            $table->decimal('quantity', 14, 4);
            $table->decimal('amount', 18, 2);
            $table->boolean('restock_product')->default(false);
        });

        Schema::create('refunds', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('location_id')->constrained('locations')->restrictOnDelete();
            $table->foreignUuid('customer_id')->constrained('customers')->restrictOnDelete();
            $table->foreignUuid('credit_note_id')->nullable()->constrained('credit_notes')->nullOnDelete();
            $table->foreignUuid('payment_id')->nullable()->constrained('payments')->nullOnDelete();
            $table->string('refund_no', 50);
            $table->string('refund_type', 25);
            $table->string('refund_method', 30);
            $table->decimal('amount', 18, 2);
            $table->timestampTz('refunded_at')->useCurrent();
            $table->foreignUuid('processed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->text('notes')->nullable();

            $table->unique(['tenant_id', 'refund_no']);
        });

        Schema::create('clinic_expenses', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('location_id')->constrained('locations')->restrictOnDelete();
            $table->string('expense_no', 50);
            $table->foreignUuid('category_static_id')->nullable()->constrained('static_data_items')->nullOnDelete();
            $table->foreignUuid('supplier_id')->nullable()->constrained('suppliers')->nullOnDelete();
            $table->foreignUuid('submitter_staff_id')->nullable()->constrained('staff_profiles')->nullOnDelete();
            $table->date('reporting_date');
            $table->date('receipt_date')->nullable();
            $table->date('payment_due_date')->nullable();
            $table->decimal('amount', 18, 2);
            $table->decimal('tax_amount', 18, 2)->default(0);
            $table->string('status', 25)->default('CURRENT');
            $table->string('recurrence_rule', 120)->nullable();
            $table->date('next_run_date')->nullable();
            $table->text('description');
            $table->text('receipt_url')->nullable();
            $table->foreignUuid('approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('paid_at')->nullable();
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->unique(['tenant_id', 'expense_no']);
            $table->index(['tenant_id', 'status', 'reporting_date'], 'idx_expenses_status');
        });

        Schema::create('commission_rules', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('commission_type', 20);
            $table->foreignUuid('staff_id')->nullable()->constrained('staff_profiles')->cascadeOnDelete();
            $table->foreignUuid('service_id')->nullable()->constrained('services')->cascadeOnDelete();
            $table->foreignUuid('product_id')->nullable()->constrained('products')->cascadeOnDelete();
            $table->string('calc_mode', 20);
            $table->decimal('rate_value', 10, 4);
            $table->boolean('is_active')->default(true);
            $table->timestampTz('created_at')->useCurrent();
        });

        Schema::create('commission_ledger', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('commission_type', 20);
            $table->foreignUuid('staff_id')->nullable()->constrained('staff_profiles')->nullOnDelete();
            $table->foreignUuid('referrer_customer_id')->nullable()->constrained('customers')->nullOnDelete();
            $table->foreignUuid('invoice_id')->constrained('sales_invoices')->cascadeOnDelete();
            $table->foreignUuid('invoice_item_id')->nullable()->constrained('sales_invoice_items')->cascadeOnDelete();
            $table->decimal('amount', 18, 2);
            $table->string('status', 20)->default('ACCRUED');
            $table->timestampTz('created_at')->useCurrent();
        });

        Schema::create('accounting_companies', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('company_name', 150);
            $table->string('tax_id_npwp', 50)->nullable();
            $table->string('provider', 40)->default('CSV_EXPORT');
            $table->json('mapping_config')->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestampTz('created_at')->useCurrent();
        });

        Schema::create('accounting_exports', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('company_id')->constrained('accounting_companies')->cascadeOnDelete();
            $table->date('period_start');
            $table->date('period_end');
            $table->text('file_url')->nullable();
            $table->string('status', 20)->default('PENDING');
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('created_at')->useCurrent();
        });

        Schema::create('bulk_import_jobs', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('module_key', 30);
            $table->string('source_filename', 255);
            $table->string('file_format', 10);
            $table->integer('total_rows')->default(0);
            $table->integer('imported_count')->default(0);
            $table->integer('rejected_count')->default(0);
            $table->string('status', 30)->default('VALIDATING');
            $table->foreignUuid('submitted_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('submitted_at')->useCurrent();
            $table->timestampTz('completed_at')->nullable();
        });

        Schema::create('bulk_import_errors', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('job_id')->constrained('bulk_import_jobs')->cascadeOnDelete();
            $table->integer('row_number');
            $table->text('error_message');
            $table->json('raw_row_json')->nullable();
        });

        Schema::create('sweetpew_connections', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('location_id')->nullable()->constrained('locations')->nullOnDelete();
            $table->string('store_name', 150);
            $table->string('status', 25)->default('DISCONNECTED');
            $table->unsignedInteger('progress_percent')->default(0);
            $table->text('web_url')->nullable();
            $table->json('sync_config')->nullable();
            $table->timestampTz('last_synced_at')->nullable();
            $table->timestampsTz();
        });

        Schema::create('satusehat_sync_logs', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('location_id')->nullable()->constrained('locations')->nullOnDelete();
            $table->string('resource_type', 40);
            $table->uuid('local_entity_id');
            $table->string('ihs_resource_id', 100)->nullable();
            $table->string('status', 20)->default('PENDING');
            $table->text('error_detail')->nullable();
            $table->timestampTz('synced_at')->nullable();
            $table->timestampTz('created_at')->useCurrent();
        });

        Schema::create('notifications', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('recipient_user_id')->constrained('users')->cascadeOnDelete();
            $table->string('title', 180);
            $table->text('body');
            $table->string('link_path', 255)->nullable();
            $table->boolean('is_read')->default(false);
            $table->timestampTz('created_at')->useCurrent();

            $table->index(['tenant_id', 'recipient_user_id', 'is_read', 'created_at'], 'idx_notif_unread');
        });

        Schema::create('system_announcements', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('category', 30);
            $table->string('title', 200);
            $table->text('summary');
            $table->text('image_url')->nullable();
            $table->text('article_url')->nullable();
            $table->timestampTz('published_at')->useCurrent();
            $table->boolean('is_active')->default(true);
        });

        Schema::create('quick_learning_items', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('category_name', 100);
            $table->string('title', 200);
            $table->text('summary')->nullable();
            $table->string('media_type', 20);
            $table->text('thumbnail_url')->nullable();
            $table->text('content_url');
            $table->integer('sort_order')->default(0);
            $table->boolean('is_active')->default(true);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('quick_learning_items');
        Schema::dropIfExists('system_announcements');
        Schema::dropIfExists('notifications');
        Schema::dropIfExists('satusehat_sync_logs');
        Schema::dropIfExists('sweetpew_connections');
        Schema::dropIfExists('bulk_import_errors');
        Schema::dropIfExists('bulk_import_jobs');
        Schema::dropIfExists('accounting_exports');
        Schema::dropIfExists('accounting_companies');
        Schema::dropIfExists('commission_ledger');
        Schema::dropIfExists('commission_rules');
        Schema::dropIfExists('clinic_expenses');
        Schema::dropIfExists('refunds');
        Schema::dropIfExists('credit_note_items');
        Schema::dropIfExists('credit_notes');
        Schema::dropIfExists('payments');
        Schema::dropIfExists('sales_invoice_items');
        Schema::dropIfExists('sales_invoices');
        Schema::dropIfExists('quotation_items');
        Schema::dropIfExists('quotations');
        Schema::dropIfExists('tax_mappings');
        Schema::dropIfExists('messages');
        Schema::dropIfExists('messaging_channel_configs');
        Schema::dropIfExists('message_templates');
        Schema::dropIfExists('message_threads');
        Schema::dropIfExists('prescription_items');
        Schema::dropIfExists('prescription_records');
        Schema::dropIfExists('patient_clinical_notes');
        Schema::dropIfExists('queue_tokens');
        Schema::dropIfExists('appointment_waitlist');
        Schema::dropIfExists('appointments');
    }
};

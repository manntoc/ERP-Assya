<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('appointments', function (Blueprint $table) {
            $table->string('visit_reason', 180)->nullable()->after('visit_reason_static_id');
            $table->json('repeat_rule_json')->nullable()->after('notes');
            $table->uuid('repeat_group_id')->nullable()->after('repeat_rule_json');
            $table->boolean('is_pending_doctor_decision')->default(false)->after('queue_stage');
            $table->string('diagnosis_text', 255)->nullable()->after('inpatient_diagnosis');
        });

        Schema::table('patient_clinical_notes', function (Blueprint $table) {
            $table->string('note_category', 40)->default('Umum')->after('diagnosis_label');
            $table->json('anatomical_annotations_json')->nullable()->after('vitals_json');
        });

        Schema::create('booking_letters', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('appointment_id')->constrained('appointments')->cascadeOnDelete();
            $table->foreignUuid('customer_id')->constrained('customers')->cascadeOnDelete();
            $table->foreignUuid('sub_account_id')->nullable()->constrained('customer_sub_accounts')->nullOnDelete();
            $table->string('letter_type', 30)->default('CONSENT');
            $table->string('title', 180);
            $table->text('body');
            $table->boolean('is_signed')->default(false);
            $table->string('signed_by_name', 120)->nullable();
            $table->timestampTz('signed_at')->nullable();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->index(['tenant_id', 'appointment_id'], 'idx_booking_letters_appt');
        });

        Schema::table('products', function (Blueprint $table) {
            $table->uuid('parent_product_id')->nullable()->after('product_group_name');
            $table->json('images_json')->nullable()->after('highlights_json');
            $table->string('video_url', 500)->nullable()->after('images_json');
            $table->json('alt_supplier_ids_json')->nullable()->after('default_supplier_id');
            $table->unsignedInteger('reminder_days')->nullable()->after('create_booking_reminder');
            $table->text('reminder_message')->nullable()->after('reminder_days');

            $table->index(['tenant_id', 'parent_product_id'], 'idx_products_parent');
        });

        Schema::create('product_price_rules', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('product_id')->constrained('products')->cascadeOnDelete();
            $table->string('rule_kind', 25); // LOCATION, CLIENT_GROUP, QUANTITY
            $table->foreignUuid('location_id')->nullable()->constrained('locations')->cascadeOnDelete();
            $table->foreignUuid('customer_group_id')->nullable()->constrained('customer_groups')->cascadeOnDelete();
            $table->decimal('min_qty', 14, 4)->nullable();
            $table->decimal('price', 18, 2);
            $table->timestampsTz();

            $table->index(['tenant_id', 'product_id', 'rule_kind'], 'idx_prod_price_rules');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('product_price_rules');
        Schema::table('products', function (Blueprint $table) {
            $table->dropIndex('idx_products_parent');
            $table->dropColumn([
                'parent_product_id', 'images_json', 'video_url',
                'alt_supplier_ids_json', 'reminder_days', 'reminder_message',
            ]);
        });
        Schema::dropIfExists('booking_letters');
        Schema::table('patient_clinical_notes', function (Blueprint $table) {
            $table->dropColumn(['note_category', 'anatomical_annotations_json']);
        });
        Schema::table('appointments', function (Blueprint $table) {
            $table->dropColumn([
                'visit_reason', 'repeat_rule_json', 'repeat_group_id',
                'is_pending_doctor_decision', 'diagnosis_text',
            ]);
        });
    }
};

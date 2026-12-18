<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        // 1. Jalur 2: Digital Canvas Signature on Booking Consent Letters
        Schema::table('booking_letters', function (Blueprint $table) {
            if (! Schema::hasColumn('booking_letters', 'signature_data_url')) {
                $table->longText('signature_data_url')->nullable()->after('signed_by_name');
            }
            if (! Schema::hasColumn('booking_letters', 'signer_ip')) {
                $table->string('signer_ip', 64)->nullable()->after('signature_data_url');
            }
        });

        // 2. Jalur 3: Pet Owner Portal PIN/Token & WhatsApp Webhook Secret
        Schema::table('customers', function (Blueprint $table) {
            if (! Schema::hasColumn('customers', 'portal_pin_hash')) {
                $table->string('portal_pin_hash', 255)->nullable()->after('status');
            }
            if (! Schema::hasColumn('customers', 'portal_access_token')) {
                $table->string('portal_access_token', 80)->nullable()->index('idx_cust_portal_token')->after('portal_pin_hash');
            }
        });

        Schema::table('messaging_channel_configs', function (Blueprint $table) {
            if (! Schema::hasColumn('messaging_channel_configs', 'webhook_secret')) {
                $table->string('webhook_secret', 120)->nullable()->after('config_encrypted');
            }
        });

        // 3. Jalur 2: Pet Vaccination & Digital Health Book
        if (! Schema::hasTable('patient_vaccinations')) {
            Schema::create('patient_vaccinations', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
                $table->foreignUuid('customer_id')->constrained('customers')->cascadeOnDelete();
                $table->foreignUuid('sub_account_id')->constrained('customer_sub_accounts')->cascadeOnDelete();
                $table->foreignUuid('appointment_id')->nullable()->constrained('appointments')->nullOnDelete();
                $table->foreignUuid('product_id')->nullable()->constrained('products')->nullOnDelete();
                $table->foreignUuid('administered_by_staff_id')->nullable()->constrained('staff_profiles')->nullOnDelete();
                $table->string('record_kind', 30)->default('VACCINE');
                $table->string('vaccine_name', 160);
                $table->string('batch_number', 80)->nullable();
                $table->string('dose_text', 80)->nullable();
                $table->decimal('weight_kg', 8, 2)->nullable();
                $table->decimal('temperature_c', 5, 2)->nullable();
                $table->date('administered_date');
                $table->date('next_due_date')->nullable();
                $table->string('certificate_no', 60);
                $table->text('notes')->nullable();
                $table->uuid('reminder_id')->nullable();
                $table->timestampsTz();

                $table->index(['tenant_id', 'sub_account_id', 'administered_date'], 'idx_pat_vacc_sub');
                $table->index(['tenant_id', 'next_due_date'], 'idx_pat_vacc_due');
            });
        }

        // 4. Jalur 2: Inpatient Observation & Hourly Treatment Sheet
        if (! Schema::hasTable('inpatient_observation_logs')) {
            Schema::create('inpatient_observation_logs', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
                $table->foreignUuid('appointment_id')->constrained('appointments')->cascadeOnDelete();
                $table->foreignUuid('sub_account_id')->nullable()->constrained('customer_sub_accounts')->nullOnDelete();
                $table->timestampTz('scheduled_at');
                $table->string('category', 30)->default('MEDICATION');
                $table->string('instruction', 255);
                $table->string('dosage_notes', 160)->nullable();
                $table->decimal('temperature_c', 5, 2)->nullable();
                $table->decimal('weight_kg', 8, 2)->nullable();
                $table->unsignedSmallInteger('heart_rate_bpm')->nullable();
                $table->unsignedSmallInteger('resp_rate_bpm')->nullable();
                $table->string('appetite_status', 30)->nullable();
                $table->string('elimination_notes', 160)->nullable();
                $table->text('clinical_notes')->nullable();
                $table->string('task_status', 20)->default('PENDING');
                $table->foreignUuid('completed_by_staff_id')->nullable()->constrained('staff_profiles')->nullOnDelete();
                $table->timestampTz('completed_at')->nullable();
                $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestampsTz();

                $table->index(['tenant_id', 'appointment_id', 'scheduled_at'], 'idx_inpatient_obs_appt');
            });
        }

        // 5. Jalur 2 + 5: Medical Lab / Radiology / Document Attachments
        if (! Schema::hasTable('patient_medical_attachments')) {
            Schema::create('patient_medical_attachments', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
                $table->foreignUuid('customer_id')->constrained('customers')->cascadeOnDelete();
                $table->foreignUuid('sub_account_id')->constrained('customer_sub_accounts')->cascadeOnDelete();
                $table->foreignUuid('appointment_id')->nullable()->constrained('appointments')->nullOnDelete();
                $table->string('category', 30)->default('LAB_RESULT');
                $table->string('title', 180);
                $table->string('file_url', 500);
                $table->string('storage_driver', 30)->default('PUBLIC_LOCAL');
                $table->string('storage_key', 300)->nullable();
                $table->string('mime_type', 100)->nullable();
                $table->unsignedBigInteger('file_size_bytes')->nullable();
                $table->text('result_summary')->nullable();
                $table->boolean('is_visible_in_portal')->default(true);
                $table->foreignUuid('uploaded_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestampsTz();

                $table->index(['tenant_id', 'sub_account_id', 'created_at'], 'idx_med_attach_sub');
            });
        }

        // 6. Jalur 5: Media Object Storage Config (Local vs S3 / Cloudflare R2)
        if (! Schema::hasTable('media_storage_configs')) {
            Schema::create('media_storage_configs', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->foreignUuid('tenant_id')->unique()->constrained('tenants')->cascadeOnDelete();
                $table->string('driver', 30)->default('PUBLIC_LOCAL');
                $table->string('endpoint_url', 255)->nullable();
                $table->string('region', 60)->default('auto');
                $table->string('bucket_name', 120)->nullable();
                $table->string('public_base_url', 255)->nullable();
                $table->string('path_prefix', 100)->default('assya-media');
                $table->text('access_key_encrypted')->nullable();
                $table->text('secret_key_encrypted')->nullable();
                $table->boolean('is_active')->default(false);
                $table->timestampsTz();
            });
        }

        // 7. Jalur 5: Scheduled Stock Opname Sessions & Line Items
        if (! Schema::hasTable('stock_opname_sessions')) {
            Schema::create('stock_opname_sessions', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
                $table->foreignUuid('location_id')->constrained('locations')->restrictOnDelete();
                $table->string('opname_number', 50);
                $table->string('title', 160);
                $table->date('scheduled_date');
                $table->string('status', 25)->default('IN_PROGRESS');
                $table->text('notes')->nullable();
                $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->foreignUuid('finalized_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestampTz('finalized_at')->nullable();
                $table->timestampsTz();

                $table->index(['tenant_id', 'location_id', 'status'], 'idx_opname_loc_status');
            });
        }

        if (! Schema::hasTable('stock_opname_items')) {
            Schema::create('stock_opname_items', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
                $table->foreignUuid('opname_id')->constrained('stock_opname_sessions')->cascadeOnDelete();
                $table->foreignUuid('product_id')->constrained('products')->restrictOnDelete();
                $table->decimal('system_qty', 14, 4)->default(0);
                $table->decimal('counted_qty', 14, 4)->nullable();
                $table->decimal('variance_qty', 14, 4)->default(0);
                $table->decimal('unit_cost', 18, 2)->default(0);
                $table->string('reason_notes', 255)->nullable();
                $table->timestampsTz();

                $table->unique(['opname_id', 'product_id'], 'uniq_opname_prod');
            });
        }

        // 8. Jalur 5: Multi-Stage Inter-Branch Stock Transfer Orders
        if (! Schema::hasTable('stock_transfer_orders')) {
            Schema::create('stock_transfer_orders', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
                $table->string('transfer_number', 50);
                $table->foreignUuid('source_location_id')->constrained('locations')->restrictOnDelete();
                $table->foreignUuid('target_location_id')->constrained('locations')->restrictOnDelete();
                $table->string('status', 25)->default('REQUESTED');
                $table->text('notes')->nullable();
                $table->foreignUuid('requested_by')->nullable()->constrained('users')->nullOnDelete();
                $table->foreignUuid('shipped_by')->nullable()->constrained('users')->nullOnDelete();
                $table->foreignUuid('received_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestampTz('shipped_at')->nullable();
                $table->timestampTz('received_at')->nullable();
                $table->timestampsTz();

                $table->index(['tenant_id', 'status', 'created_at'], 'idx_transfer_status');
            });
        }

        if (! Schema::hasTable('stock_transfer_items')) {
            Schema::create('stock_transfer_items', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
                $table->foreignUuid('transfer_id')->constrained('stock_transfer_orders')->cascadeOnDelete();
                $table->foreignUuid('product_id')->constrained('products')->restrictOnDelete();
                $table->decimal('requested_qty', 14, 4);
                $table->decimal('shipped_qty', 14, 4)->default(0);
                $table->decimal('received_qty', 14, 4)->default(0);
                $table->decimal('unit_cost', 18, 2)->default(0);
                $table->string('batch_number', 80)->nullable();
                $table->date('expiry_date')->nullable();
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('stock_transfer_items');
        Schema::dropIfExists('stock_transfer_orders');
        Schema::dropIfExists('stock_opname_items');
        Schema::dropIfExists('stock_opname_sessions');
        Schema::dropIfExists('media_storage_configs');
        Schema::dropIfExists('patient_medical_attachments');
        Schema::dropIfExists('inpatient_observation_logs');
        Schema::dropIfExists('patient_vaccinations');

        Schema::table('messaging_channel_configs', function (Blueprint $table) {
            if (Schema::hasColumn('messaging_channel_configs', 'webhook_secret')) {
                $table->dropColumn('webhook_secret');
            }
        });

        Schema::table('customers', function (Blueprint $table) {
            foreach (['portal_access_token', 'portal_pin_hash'] as $col) {
                if (Schema::hasColumn('customers', $col)) {
                    $table->dropColumn($col);
                }
            }
        });

        Schema::table('booking_letters', function (Blueprint $table) {
            foreach (['signature_data_url', 'signer_ip'] as $col) {
                if (Schema::hasColumn('booking_letters', $col)) {
                    $table->dropColumn($col);
                }
            }
        });
    }
};

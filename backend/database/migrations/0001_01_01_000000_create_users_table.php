<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('tenants', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('code', 50)->unique();
            $table->string('name', 150);
            $table->char('currency_code', 3)->default('IDR');
            $table->string('timezone', 64)->default('Asia/Jakarta');
            $table->string('locale', 16)->default('id-ID');
            $table->string('status', 20)->default('ACTIVE');
            $table->json('settings_json')->nullable();
            $table->timestampsTz();
            $table->softDeletesTz();
        });

        Schema::create('users', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('username', 100);
            $table->string('email', 255);
            $table->text('password_hash');
            $table->boolean('is_active')->default(true);
            $table->boolean('is_tenant_owner')->default(false);
            $table->timestampTz('last_login_at')->nullable();
            $table->unsignedInteger('failed_attempts')->default(0);
            $table->timestampTz('locked_until')->nullable();
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->unique(['tenant_id', 'username']);
            $table->unique(['tenant_id', 'email']);
        });

        Schema::create('sessions', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->foreignUuid('user_id')->nullable()->index();
            $table->string('ip_address', 45)->nullable();
            $table->text('user_agent')->nullable();
            $table->longText('payload');
            $table->integer('last_activity')->index();
        });

        Schema::create('security_groups', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('name', 120);
            $table->text('description')->nullable();
            $table->boolean('is_system_group')->default(false);
            $table->string('status', 20)->default('ACTIVE');
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignUuid('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->unique(['tenant_id', 'name']);
        });

        Schema::create('security_group_permissions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('security_group_id')->constrained('security_groups')->cascadeOnDelete();
            $table->string('module_key', 50);
            $table->string('resource_key', 80);
            $table->string('action', 30);
            $table->string('scope', 20)->default('ALL');
            $table->timestampTz('created_at')->useCurrent();

            $table->unique(['security_group_id', 'module_key', 'resource_key', 'action'], 'uq_sg_perm');
        });

        Schema::create('user_security_groups', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('user_id')->constrained('users')->cascadeOnDelete();
            $table->foreignUuid('security_group_id')->constrained('security_groups')->cascadeOnDelete();
            $table->foreignUuid('assigned_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('assigned_at')->useCurrent();

            $table->unique(['user_id', 'security_group_id'], 'uq_user_sg');
        });

        Schema::create('access_control_policies', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->unique()->constrained('tenants')->cascadeOnDelete();
            $table->boolean('restrict_to_own_bookings')->default(false);
            $table->boolean('enforce_location_scope')->default(true);
            $table->unsignedInteger('session_timeout_minutes')->default(480);
            $table->unsignedInteger('password_min_length')->default(10);
            $table->foreignUuid('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();
        });

        Schema::create('audit_logs', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('actor_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('module_key', 50);
            $table->string('entity_type', 80);
            $table->uuid('entity_id')->nullable();
            $table->string('action', 40);
            $table->json('before_state')->nullable();
            $table->json('after_state')->nullable();
            $table->string('ip_address', 45)->nullable();
            $table->text('user_agent')->nullable();
            $table->timestampTz('created_at')->useCurrent();

            $table->index(['tenant_id', 'created_at']);
            $table->index(['tenant_id', 'entity_type', 'entity_id'], 'idx_audit_entity');
        });

        Schema::create('locations', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('code', 30);
            $table->string('name', 150);
            $table->string('location_type', 30)->default('CLINIC');
            $table->text('address_line')->nullable();
            $table->string('city', 100)->nullable();
            $table->string('province', 100)->nullable();
            $table->string('postal_code', 20)->nullable();
            $table->string('country', 80)->default('Indonesia');
            $table->string('phone', 40)->nullable();
            $table->string('email', 255)->nullable();
            $table->string('timezone', 64)->default('Asia/Jakarta');
            $table->json('operating_hours')->nullable();
            $table->string('status', 20)->default('ACTIVE');
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->unique(['tenant_id', 'code']);
        });

        Schema::create('facilities', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('location_id')->constrained('locations')->restrictOnDelete();
            $table->string('name', 120);
            $table->string('facility_type', 40)->default('ROOM');
            $table->unsignedInteger('capacity')->default(1);
            $table->string('unit_label', 40)->default('Slot');
            $table->string('status', 20)->default('ACTIVE');
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->index(['tenant_id', 'location_id']);
        });

        Schema::create('closed_dates', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('location_id')->nullable()->constrained('locations')->cascadeOnDelete();
            $table->foreignUuid('facility_id')->nullable()->constrained('facilities')->cascadeOnDelete();
            $table->string('title', 150);
            $table->timestampTz('start_at');
            $table->timestampTz('end_at');
            $table->boolean('is_all_day')->default(true);
            $table->text('reason')->nullable();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->index(['tenant_id', 'location_id', 'start_at', 'end_at'], 'idx_closed_dates_lookup');
        });

        Schema::create('static_data_items', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('module_key', 30);
            $table->string('item_type', 60);
            $table->string('name', 150);
            $table->text('description')->nullable();
            $table->integer('sort_order')->default(0);
            $table->boolean('is_active')->default(true);
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->unique(['tenant_id', 'module_key', 'item_type', 'name'], 'uq_static_data');
        });

        Schema::create('queue_configs', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('location_id')->constrained('locations')->cascadeOnDelete();
            $table->string('queue_prefix', 10)->default('A');
            $table->json('service_lanes')->nullable();
            $table->boolean('sound_enabled')->default(true);
            $table->string('display_welcome_text', 255)->nullable();
            $table->boolean('auto_call_next')->default(false);
            $table->foreignUuid('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->unique(['tenant_id', 'location_id'], 'uq_queue_cfg_loc');
        });

        Schema::create('staff_profiles', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('user_id')->nullable()->unique()->constrained('users')->nullOnDelete();
            $table->foreignUuid('default_location_id')->nullable()->constrained('locations')->nullOnDelete();
            $table->string('first_name', 100);
            $table->string('last_name', 100)->nullable();
            $table->string('nickname', 60)->nullable();
            $table->string('gender', 20)->nullable();
            $table->string('job_title', 120)->nullable();
            $table->string('team_name', 100)->nullable();
            $table->string('registration_number', 80)->nullable();
            $table->string('qualification_ptr', 120)->nullable();
            $table->string('id_type', 40)->nullable();
            $table->string('id_number', 80)->nullable();
            $table->date('date_of_birth')->nullable();
            $table->date('start_date')->nullable();
            $table->date('end_date')->nullable();
            $table->date('annual_review_date')->nullable();
            $table->decimal('sick_leave_quota_days', 6, 2)->default(12.00);
            $table->decimal('annual_leave_quota_days', 6, 2)->default(12.00);
            $table->string('pay_period', 20)->nullable();
            $table->decimal('pay_amount', 18, 2)->nullable();
            $table->unsignedInteger('daily_booking_limit')->nullable();
            $table->json('working_hours_json')->nullable();
            $table->string('phone', 40)->nullable();
            $table->string('email', 255)->nullable();
            $table->string('messenger_handle', 120)->nullable();
            $table->json('address_json')->nullable();
            $table->boolean('email_notifications')->default(true);
            $table->text('bio_description')->nullable();
            $table->text('internal_notes')->nullable();
            $table->text('photo_url')->nullable();
            $table->string('status', 20)->default('ACTIVE');
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->index(['tenant_id', 'status']);
        });

        Schema::create('staff_locations', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('staff_id')->constrained('staff_profiles')->cascadeOnDelete();
            $table->foreignUuid('location_id')->constrained('locations')->cascadeOnDelete();
            $table->boolean('is_primary')->default(false);
            $table->timestampTz('created_at')->useCurrent();

            $table->unique(['staff_id', 'location_id']);
        });

        Schema::create('staff_leave_balances', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('staff_id')->constrained('staff_profiles')->cascadeOnDelete();
            $table->integer('year');
            $table->string('leave_type', 30);
            $table->decimal('entitled_days', 6, 2)->default(0);
            $table->decimal('used_days', 6, 2)->default(0);
            $table->timestampTz('updated_at')->useCurrent();

            $table->unique(['staff_id', 'year', 'leave_type'], 'uq_staff_leave_bal');
        });

        Schema::create('staff_leave_requests', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('staff_id')->constrained('staff_profiles')->cascadeOnDelete();
            $table->string('leave_type', 30);
            $table->date('start_date');
            $table->date('end_date');
            $table->decimal('total_days', 6, 2);
            $table->text('reason')->nullable();
            $table->string('status', 20)->default('PENDING');
            $table->foreignUuid('reviewed_by_id')->nullable()->constrained('staff_profiles')->nullOnDelete();
            $table->timestampTz('reviewed_at')->nullable();
            $table->text('review_note')->nullable();
            $table->timestampsTz();

            $table->index(['tenant_id', 'staff_id', 'status'], 'idx_leave_req_lookup');
        });

        Schema::create('qr_attendance_tokens', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('location_id')->constrained('locations')->cascadeOnDelete();
            $table->string('token_hash', 128)->unique();
            $table->timestampTz('expires_at');
            $table->timestampTz('created_at')->useCurrent();
        });

        Schema::create('staff_timesheets', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('staff_id')->constrained('staff_profiles')->cascadeOnDelete();
            $table->foreignUuid('location_id')->constrained('locations')->restrictOnDelete();
            $table->foreignUuid('qr_token_id')->nullable()->constrained('qr_attendance_tokens')->nullOnDelete();
            $table->date('work_date');
            $table->timestampTz('clock_in_at');
            $table->timestampTz('clock_out_at')->nullable();
            $table->string('source', 20)->default('QR_SCAN');
            $table->string('approval_status', 20)->default('PENDING');
            $table->foreignUuid('approved_by_id')->nullable()->constrained('staff_profiles')->nullOnDelete();
            $table->timestampTz('approved_at')->nullable();
            $table->text('notes')->nullable();
            $table->timestampsTz();

            $table->index(['tenant_id', 'work_date', 'staff_id'], 'idx_timesheet_date');
        });

        Schema::create('staff_annual_reviews', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('staff_id')->constrained('staff_profiles')->cascadeOnDelete();
            $table->foreignUuid('reviewer_id')->nullable()->constrained('staff_profiles')->nullOnDelete();
            $table->date('review_date');
            $table->decimal('rating_score', 3, 2)->nullable();
            $table->text('summary')->nullable();
            $table->string('status', 20)->default('SCHEDULED');
            $table->timestampsTz();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('staff_annual_reviews');
        Schema::dropIfExists('staff_timesheets');
        Schema::dropIfExists('qr_attendance_tokens');
        Schema::dropIfExists('staff_leave_requests');
        Schema::dropIfExists('staff_leave_balances');
        Schema::dropIfExists('staff_locations');
        Schema::dropIfExists('staff_profiles');
        Schema::dropIfExists('queue_configs');
        Schema::dropIfExists('static_data_items');
        Schema::dropIfExists('closed_dates');
        Schema::dropIfExists('facilities');
        Schema::dropIfExists('locations');
        Schema::dropIfExists('audit_logs');
        Schema::dropIfExists('access_control_policies');
        Schema::dropIfExists('user_security_groups');
        Schema::dropIfExists('security_group_permissions');
        Schema::dropIfExists('security_groups');
        Schema::dropIfExists('sessions');
        Schema::dropIfExists('users');
        Schema::dropIfExists('tenants');
    }
};

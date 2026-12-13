<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('appointments', function (Blueprint $table) {
            $table->boolean('is_no_sale_required')->default(false)->after('is_walk_in');
            $table->boolean('is_emergency')->default(false)->after('is_no_sale_required');
            $table->text('front_desk_instructions')->nullable()->after('notes');
            $table->date('follow_up_date')->nullable()->after('front_desk_instructions');
        });

        Schema::create('appointment_services', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('appointment_id')->constrained('appointments')->cascadeOnDelete();
            $table->foreignUuid('service_id')->constrained('services')->restrictOnDelete();
            $table->foreignUuid('staff_id')->nullable()->constrained('staff_profiles')->nullOnDelete();
            $table->unsignedInteger('duration_minutes')->default(30);
            $table->decimal('unit_price', 18, 2)->default(0);
            $table->timestampTz('created_at')->useCurrent();
        });

        Schema::create('appointment_cart_items', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('appointment_id')->constrained('appointments')->cascadeOnDelete();
            $table->string('item_kind', 15);
            $table->foreignUuid('service_id')->nullable()->constrained('services')->restrictOnDelete();
            $table->foreignUuid('product_id')->nullable()->constrained('products')->restrictOnDelete();
            $table->string('description', 200);
            $table->decimal('quantity', 10, 2)->default(1);
            $table->decimal('unit_price', 18, 2)->default(0);
            $table->boolean('is_prescribed')->default(false);
            $table->boolean('is_dispensed')->default(false);
            $table->timestampTz('created_at')->useCurrent();
        });

        Schema::create('patient_vital_records', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignUuid('appointment_id')->constrained('appointments')->cascadeOnDelete();
            $table->foreignUuid('customer_id')->constrained('customers')->cascadeOnDelete();
            $table->foreignUuid('sub_account_id')->nullable()->constrained('customer_sub_accounts')->nullOnDelete();
            $table->decimal('temperature_c', 5, 2)->nullable();
            $table->decimal('weight_kg', 6, 2)->nullable();
            $table->string('behavior', 80)->nullable();
            $table->decimal('bcs_score', 4, 1)->nullable();
            $table->decimal('blood_glucose', 6, 2)->nullable();
            $table->integer('map_bp')->nullable();
            $table->decimal('crt_sec', 4, 2)->nullable();
            $table->integer('heart_rate_bpm')->nullable();
            $table->string('mucous_membrane', 60)->nullable();
            $table->integer('spo2_percent')->nullable();
            $table->integer('respiratory_rate_bpm')->nullable();
            $table->foreignUuid('recorded_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('recorded_at')->useCurrent();
        });

        // Backfill existing appointments into appointment_services
        $existing = DB::table('appointments as a')
            ->join('services as s', 's.id', '=', 'a.service_id')
            ->select('a.id', 'a.tenant_id', 'a.service_id', 'a.staff_id', 's.duration_minutes', 's.base_price')
            ->get();
        foreach ($existing as $row) {
            DB::table('appointment_services')->insert([
                'id' => (string) Str::uuid(),
                'tenant_id' => $row->tenant_id,
                'appointment_id' => $row->id,
                'service_id' => $row->service_id,
                'staff_id' => $row->staff_id,
                'duration_minutes' => $row->duration_minutes ?? 30,
                'unit_price' => $row->base_price ?? 0,
                'created_at' => now(),
            ]);
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('patient_vital_records');
        Schema::dropIfExists('appointment_cart_items');
        Schema::dropIfExists('appointment_services');
        Schema::table('appointments', function (Blueprint $table) {
            $table->dropColumn([
                'is_no_sale_required',
                'is_emergency',
                'front_desk_instructions',
                'follow_up_date',
            ]);
        });
    }
};

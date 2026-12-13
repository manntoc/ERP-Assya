<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('appointments', function (Blueprint $table) {
            $table->string('queue_stage', 25)->default('SCHEDULED')->after('status');
            $table->boolean('is_confirmed')->default(false)->after('queue_stage');
            $table->boolean('is_running_late')->default(false)->after('is_confirmed');
            $table->boolean('is_walk_in')->default(false)->after('is_running_late');
            $table->timestampTz('arrived_at')->nullable()->after('is_walk_in');
            $table->timestampTz('started_at')->nullable()->after('arrived_at');
            $table->timestampTz('completed_at')->nullable()->after('started_at');
            $table->timestampTz('inpatient_admitted_at')->nullable()->after('completed_at');
            $table->timestampTz('inpatient_discharged_at')->nullable()->after('inpatient_admitted_at');
            $table->text('inpatient_diagnosis')->nullable()->after('inpatient_discharged_at');
            $table->text('inpatient_treatment')->nullable()->after('inpatient_diagnosis');
            $table->foreignUuid('lead_doctor_id')->nullable()->after('staff_id')->constrained('staff_profiles')->nullOnDelete();
        });

        DB::table('appointments')->where('status', 'CONFIRMED')->update(['queue_stage' => 'SCHEDULED', 'is_confirmed' => true]);
        DB::table('appointments')->where('status', 'CHECKED_IN')->update(['queue_stage' => 'ARRIVED', 'is_confirmed' => true]);
        DB::table('appointments')->where('status', 'IN_PROGRESS')->update(['queue_stage' => 'STARTED', 'is_confirmed' => true]);
        DB::table('appointments')->where('status', 'COMPLETED')->update(['queue_stage' => 'DONE', 'is_confirmed' => true]);
    }

    public function down(): void
    {
        Schema::table('appointments', function (Blueprint $table) {
            $table->dropConstrainedForeignId('lead_doctor_id');
            $table->dropColumn([
                'queue_stage',
                'is_confirmed',
                'is_running_late',
                'is_walk_in',
                'arrived_at',
                'started_at',
                'completed_at',
                'inpatient_admitted_at',
                'inpatient_discharged_at',
                'inpatient_diagnosis',
                'inpatient_treatment',
            ]);
        });
    }
};

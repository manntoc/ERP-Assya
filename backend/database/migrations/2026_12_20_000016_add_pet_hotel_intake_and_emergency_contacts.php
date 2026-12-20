<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('customers')) {
            Schema::table('customers', function (Blueprint $table) {
                if (! Schema::hasColumn('customers', 'emergency_contact_name')) {
                    $table->string('emergency_contact_name', 120)->nullable()->after('notes');
                }
                if (! Schema::hasColumn('customers', 'emergency_contact_phone')) {
                    $table->string('emergency_contact_phone', 40)->nullable()->after('emergency_contact_name');
                }
            });
        }

        if (Schema::hasTable('customer_sub_accounts')) {
            Schema::table('customer_sub_accounts', function (Blueprint $table) {
                if (! Schema::hasColumn('customer_sub_accounts', 'vaccine_status')) {
                    $table->string('vaccine_status', 120)->nullable()->after('allergies');
                }
                if (! Schema::hasColumn('customer_sub_accounts', 'dewormed_status')) {
                    $table->string('dewormed_status', 120)->nullable()->after('vaccine_status');
                }
                if (! Schema::hasColumn('customer_sub_accounts', 'diet_habit')) {
                    $table->text('diet_habit')->nullable()->after('dewormed_status');
                }
                if (! Schema::hasColumn('customer_sub_accounts', 'temperament')) {
                    $table->string('temperament', 120)->nullable()->after('diet_habit');
                }
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('customers')) {
            Schema::table('customers', function (Blueprint $table) {
                foreach (['emergency_contact_phone', 'emergency_contact_name'] as $col) {
                    if (Schema::hasColumn('customers', $col)) {
                        $table->dropColumn($col);
                    }
                }
            });
        }

        if (Schema::hasTable('customer_sub_accounts')) {
            Schema::table('customer_sub_accounts', function (Blueprint $table) {
                foreach (['temperament', 'diet_habit', 'dewormed_status', 'vaccine_status'] as $col) {
                    if (Schema::hasColumn('customer_sub_accounts', $col)) {
                        $table->dropColumn($col);
                    }
                }
            });
        }
    }
};

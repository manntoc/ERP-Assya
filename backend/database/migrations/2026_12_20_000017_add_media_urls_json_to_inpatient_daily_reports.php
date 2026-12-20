<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('inpatient_daily_reports') && ! Schema::hasColumn('inpatient_daily_reports', 'media_urls_json')) {
            Schema::table('inpatient_daily_reports', function (Blueprint $table) {
                $table->json('media_urls_json')->nullable()->after('photo_url');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('inpatient_daily_reports') && Schema::hasColumn('inpatient_daily_reports', 'media_urls_json')) {
            Schema::table('inpatient_daily_reports', function (Blueprint $table) {
                $table->dropColumn('media_urls_json');
            });
        }
    }
};

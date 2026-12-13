<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        if (! Schema::hasTable('user_refresh_tokens')) {
            Schema::create('user_refresh_tokens', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
                $table->foreignUuid('user_id')->constrained('users')->cascadeOnDelete();
                $table->string('token_hash', 64)->unique();
                $table->timestamp('expires_at');
                $table->timestamp('revoked_at')->nullable();
                $table->timestamp('created_at')->useCurrent();

                $table->index(['user_id', 'revoked_at', 'expires_at'], 'idx_refresh_user_active');
            });
        }

        Schema::table('tenants', function (Blueprint $table) {
            if (! Schema::hasColumn('tenants', 'logo_url')) {
                $table->string('logo_url', 255)->nullable()->after('name');
            }
            if (! Schema::hasColumn('tenants', 'tagline')) {
                $table->string('tagline', 180)->nullable()->after('logo_url');
            }
            if (! Schema::hasColumn('tenants', 'phone')) {
                $table->string('phone', 60)->nullable()->after('tagline');
            }
            if (! Schema::hasColumn('tenants', 'email')) {
                $table->string('email', 150)->nullable()->after('phone');
            }
            if (! Schema::hasColumn('tenants', 'address_line')) {
                $table->string('address_line', 255)->nullable()->after('email');
            }
            if (! Schema::hasColumn('tenants', 'receipt_footer')) {
                $table->string('receipt_footer', 255)->nullable()->after('address_line');
            }
        });
    }

    public function down(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            foreach (['logo_url', 'tagline', 'phone', 'email', 'address_line', 'receipt_footer'] as $col) {
                if (Schema::hasColumn('tenants', $col)) {
                    $table->dropColumn($col);
                }
            }
        });
        Schema::dropIfExists('user_refresh_tokens');
    }
};

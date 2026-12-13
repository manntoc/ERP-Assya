<?php

namespace App\Providers;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        RateLimiter::for('auth-login', function (Request $request) {
            $max = (int) config('app.auth_rate_limit', app()->environment('testing') ? 300 : 15);
            $key = $request->ip() . '|' . strtolower((string) $request->input('identifier', 'anon'));

            return Limit::perMinute(max(1, $max))->by($key);
        });

        RateLimiter::for('public-portal', function (Request $request) {
            $max = (int) config('app.public_portal_rate_limit', app()->environment('testing') ? 300 : 30);

            return Limit::perMinute(max(1, $max))->by((string) $request->ip());
        });
    }
}

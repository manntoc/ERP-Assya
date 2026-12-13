<?php

use App\Domains\CAL\Services\ReminderAutomationService;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Artisan::command('assya:send-reminders {--tenant=}', function (ReminderAutomationService $automation) {
    $tenantId = $this->option('tenant') ?: null;
    $summary = $automation->runDue($tenantId);
    $this->info("Reminder selesai diproses: {$summary['processed']} (Terkirim: {$summary['sent']}, Gagal: {$summary['failed']}).");
})->purpose('Kirim pengingat otomatis H-1 booking, jadwal pelanggan, produk, dan paket promo.');

Schedule::command('assya:send-reminders')->hourly();

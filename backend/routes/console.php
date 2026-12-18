<?php

use App\Domains\CAL\Services\InpatientBillingService;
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

Artisan::command('assya:accrue-inpatient-charges {--tenant=}', function (InpatientBillingService $billing) {
    $tenantId = $this->option('tenant') ?: null;
    $res = $billing->accrueAllActiveInpatients($tenantId);
    $this->info("Auto-billing kandang harian: {$res['appointmentsProcessed']} pasien, +{$res['daysAdded']} hari (Rp {$res['totalAmountAdded']}).");
})->purpose('Tagihkan sewa kandang rawat inap harian otomatis ke keranjang pasien.');

Schedule::command('assya:send-reminders')->hourly();
Schedule::command('assya:accrue-inpatient-charges')->hourly();

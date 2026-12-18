<?php

namespace App\Domains\CAL\Services;

use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Automates H-1 appointment, customer scheduled, product care, and expiring promo package reminders.
 */
class ReminderAutomationService
{
    public function __construct(private readonly OutboundMessagingService $dispatcher)
    {
    }

    /**
     * Dispatch all due reminders for one tenant (or all active tenants when null).
     *
     * @return array{processed: int, sent: int, failed: int, breakdown: array<string, int>}
     */
    public function runDue(?string $tenantId = null): array
    {
        $tenantIds = $tenantId
            ? [$tenantId]
            : DB::table('tenants')->where('status', 'ACTIVE')->pluck('id')->all();

        $summary = [
            'processed' => 0,
            'sent' => 0,
            'failed' => 0,
            'breakdown' => [
                'CUSTOMER_REMINDER' => 0,
                'BOOKING_H1' => 0,
                'PRODUCT_REMINDER' => 0,
                'PACKAGE_EXPIRY' => 0,
                'VACCINE_BOOSTER' => 0,
            ],
        ];

        foreach ($tenantIds as $tid) {
            $this->processCustomerReminders((string) $tid, $summary);
            $this->processTomorrowBookings((string) $tid, $summary);
            $this->processProductCareReminders((string) $tid, $summary);
            $this->processExpiringPackages((string) $tid, $summary);
            $this->processVaccineBoosters((string) $tid, $summary);
        }

        return $summary;
    }

    /**
     * @param array{processed: int, sent: int, failed: int, breakdown: array<string, int>} $summary
     */
    private function processCustomerReminders(string $tenantId, array &$summary): void
    {
        $today = now()->toDateString();
        $rows = DB::table('customer_reminders')
            ->where('tenant_id', $tenantId)
            ->where('status', 'SCHEDULED')
            ->where('due_date', '<=', $today)
            ->get();

        foreach ($rows as $rem) {
            $result = $this->dispatchLoggedReminder(
                $tenantId,
                'CUSTOMER_REMINDER',
                $rem->id,
                $rem->customer_id,
                $rem->channel ?: 'WHATSAPP',
                'Pengingat Klinik: ' . $rem->title,
                trim($rem->title . ($rem->notes ? "\n{$rem->notes}" : '')),
                $summary,
            );

            if ($result !== null) {
                DB::table('customer_reminders')->where('id', $rem->id)->update([
                    'status' => $result['status'],
                    'sent_at' => $result['status'] === 'SENT' ? now() : null,
                    'last_error' => $result['error'],
                    'updated_at' => now(),
                ]);
            }
        }
    }

    /**
     * @param array{processed: int, sent: int, failed: int, breakdown: array<string, int>} $summary
     */
    private function processTomorrowBookings(string $tenantId, array &$summary): void
    {
        $tomorrowStart = now()->addDay()->startOfDay();
        $tomorrowEnd = now()->addDay()->endOfDay();

        $appointments = DB::table('appointments as a')
            ->join('customers as c', 'c.id', '=', 'a.customer_id')
            ->join('services as s', 's.id', '=', 'a.service_id')
            ->leftJoin('customer_sub_accounts as sa', 'sa.id', '=', 'a.sub_account_id')
            ->where('a.tenant_id', $tenantId)
            ->whereNull('a.deleted_at')
            ->whereNotIn('a.status', ['CANCELLED', 'REJECTED'])
            ->whereNotIn('a.queue_stage', ['DONE', 'CANCELLED'])
            ->whereBetween('a.start_at', [$tomorrowStart, $tomorrowEnd])
            ->select(
                'a.id',
                'a.customer_id',
                'a.start_at',
                'c.first_name',
                'c.last_name',
                's.name as service_name',
                'sa.name as patient_name',
            )
            ->get();

        foreach ($appointments as $appt) {
            $channel = $this->preferredCustomerChannel($tenantId, $appt->customer_id);
            $customerName = trim("{$appt->first_name} {$appt->last_name}");
            $petLabel = $appt->patient_name ? " untuk {$appt->patient_name}" : '';
            $timeLabel = Carbon::parse($appt->start_at)->format('d M Y H:i');
            $body = "Halo {$customerName}, ini pengingat jadwal H-1 {$appt->service_name}{$petLabel} pada {$timeLabel}. Mohon konfirmasi kehadiran Anda.";

            $this->dispatchLoggedReminder(
                $tenantId,
                'BOOKING_H1',
                $appt->id,
                $appt->customer_id,
                $channel,
                'Pengingat Jadwal Kunjungan Besok (H-1)',
                $body,
                $summary,
            );
        }
    }

    /**
     * @param array{processed: int, sent: int, failed: int, breakdown: array<string, int>} $summary
     */
    private function processProductCareReminders(string $tenantId, array &$summary): void
    {
        $sales = DB::table('sales_invoice_items as sii')
            ->join('sales_invoices as si', 'si.id', '=', 'sii.invoice_id')
            ->join('products as p', 'p.id', '=', 'sii.item_ref_id')
            ->join('customers as c', 'c.id', '=', 'si.customer_id')
            ->where('si.tenant_id', $tenantId)
            ->whereNull('si.deleted_at')
            ->where('sii.item_kind', 'PRODUCT')
            ->where('p.create_booking_reminder', true)
            ->whereNotNull('p.reminder_days')
            ->where('p.reminder_days', '>', 0)
            ->select(
                'sii.id as line_id',
                'si.customer_id',
                'si.issue_date',
                'c.first_name',
                'c.last_name',
                'p.name as product_name',
                'p.reminder_days',
                'p.reminder_message',
            )
            ->get();

        $today = now()->startOfDay();
        foreach ($sales as $row) {
            $dueOn = Carbon::parse($row->issue_date)->startOfDay()->addDays((int) $row->reminder_days);
            if (! $dueOn->isSameDay($today)) {
                continue;
            }

            $channel = $this->preferredCustomerChannel($tenantId, $row->customer_id);
            $customerName = trim("{$row->first_name} {$row->last_name}");
            $customMsg = trim((string) ($row->reminder_message ?? ''));
            $body = $customMsg !== ''
                ? $customMsg
                : "Halo {$customerName}, sudah {$row->reminder_days} hari sejak pembelian {$row->product_name}. Jangan lupa jadwal kontrol atau pembelian ulang di klinik kami.";

            $this->dispatchLoggedReminder(
                $tenantId,
                'PRODUCT_REMINDER',
                $row->line_id,
                $row->customer_id,
                $channel,
                "Pengingat Produk: {$row->product_name}",
                $body,
                $summary,
            );
        }
    }

    /**
     * @param array{processed: int, sent: int, failed: int, breakdown: array<string, int>} $summary
     */
    private function processExpiringPackages(string $tenantId, array &$summary): void
    {
        $now = now();
        $horizon = now()->addDays(7)->endOfDay();

        $packages = DB::table('customer_packages as cp')
            ->join('promo_packages as pp', 'pp.id', '=', 'cp.promo_package_id')
            ->join('customers as c', 'c.id', '=', 'cp.customer_id')
            ->where('cp.tenant_id', $tenantId)
            ->where('cp.status', 'ACTIVE')
            ->where('cp.remaining_units', '>', 0)
            ->whereNotNull('cp.expires_at')
            ->whereBetween('cp.expires_at', [$now, $horizon])
            ->select(
                'cp.id',
                'cp.customer_id',
                'cp.remaining_units',
                'cp.expires_at',
                'pp.name as package_name',
                'c.first_name',
                'c.last_name',
            )
            ->get();

        foreach ($packages as $pkg) {
            $channel = $this->preferredCustomerChannel($tenantId, $pkg->customer_id);
            $customerName = trim("{$pkg->first_name} {$pkg->last_name}");
            $expiryLabel = Carbon::parse($pkg->expires_at)->format('d M Y');
            $body = "Halo {$customerName}, paket {$pkg->package_name} Anda masih memiliki sisa {$pkg->remaining_units} unit dan akan berakhir pada {$expiryLabel}. Segera jadwalkan kunjungan Anda.";

            $this->dispatchLoggedReminder(
                $tenantId,
                'PACKAGE_EXPIRY',
                $pkg->id,
                $pkg->customer_id,
                $channel,
                "Masa Berlaku Paket {$pkg->package_name} Hampir Habis",
                $body,
                $summary,
            );
        }
    }

    /**
     * Dispatch H-3 to H-0 booster reminders for patient_vaccinations when no pending customer_reminder already covers today.
     *
     * @param array{processed: int, sent: int, failed: int, breakdown: array<string, int>} $summary
     */
    private function processVaccineBoosters(string $tenantId, array &$summary): void
    {
        if (! \Illuminate\Support\Facades\Schema::hasTable('patient_vaccinations')) {
            return;
        }

        $today = now()->toDateString();
        $horizon = now()->addDays(3)->toDateString();

        $dueVaccines = DB::table('patient_vaccinations as pv')
            ->join('customers as c', 'c.id', '=', 'pv.customer_id')
            ->join('customer_sub_accounts as sa', 'sa.id', '=', 'pv.sub_account_id')
            ->where('pv.tenant_id', $tenantId)
            ->whereNotNull('pv.next_due_date')
            ->whereBetween('pv.next_due_date', [$today, $horizon])
            ->select(
                'pv.id',
                'pv.customer_id',
                'pv.vaccine_name',
                'pv.next_due_date',
                'pv.reminder_id',
                'c.first_name',
                'c.last_name',
                'sa.name as pet_name',
            )
            ->get();

        foreach ($dueVaccines as $vac) {
            if ($vac->reminder_id) {
                $remHandledToday = DB::table('reminder_dispatch_logs')
                    ->where('tenant_id', $tenantId)
                    ->where('reminder_kind', 'CUSTOMER_REMINDER')
                    ->where('source_id', $vac->reminder_id)
                    ->where('dispatched_on', $today)
                    ->exists();
                if ($remHandledToday) {
                    continue;
                }
            }

            $channel = $this->preferredCustomerChannel($tenantId, $vac->customer_id);
            $ownerName = trim("{$vac->first_name} {$vac->last_name}");
            $dueFormatted = Carbon::parse($vac->next_due_date)->format('d M Y');
            $body = "Halo {$ownerName}, jadwal vaksinasi/booster {$vac->vaccine_name} untuk {$vac->pet_name} jatuh pada {$dueFormatted}. Silakan reservasi kunjungan melalui portal klinik kami.";

            $this->dispatchLoggedReminder(
                $tenantId,
                'VACCINE_BOOSTER',
                $vac->id,
                $vac->customer_id,
                $channel,
                "Pengingat Booster Vaksin {$vac->pet_name}",
                $body,
                $summary,
            );
        }
    }

    /**
     * Pick active WHATSAPP if customer has PHONE, otherwise active EMAIL, else IN_APP.
     */
    private function preferredCustomerChannel(string $tenantId, string $customerId): string
    {
        $activeChannels = DB::table('messaging_channel_configs')
            ->where('tenant_id', $tenantId)
            ->where('is_active', true)
            ->pluck('channel')
            ->all();

        $hasPhone = DB::table('customer_contacts')
            ->where('tenant_id', $tenantId)
            ->where('customer_id', $customerId)
            ->where('contact_type', 'PHONE')
            ->exists();

        if ($hasPhone && in_array('WHATSAPP', $activeChannels, true)) {
            return 'WHATSAPP';
        }

        $hasEmail = DB::table('customer_contacts')
            ->where('tenant_id', $tenantId)
            ->where('customer_id', $customerId)
            ->where('contact_type', 'EMAIL')
            ->exists();

        if ($hasEmail && (in_array('EMAIL', $activeChannels, true) || $hasEmail)) {
            return 'EMAIL';
        }

        return $hasPhone ? 'WHATSAPP' : 'IN_APP';
    }

    /**
     * Ensure daily idempotency per (tenant, kind, source) and archive into message hub.
     *
     * @param array{processed: int, sent: int, failed: int, breakdown: array<string, int>} $summary
     * @return array{status: string, recipientAddr: ?string, externalId: ?string, error: ?string}|null
     */
    private function dispatchLoggedReminder(
        string $tenantId,
        string $kind,
        string $sourceId,
        string $customerId,
        string $channel,
        string $subject,
        string $bodyText,
        array &$summary,
    ): ?array {
        $today = now()->toDateString();
        $already = DB::table('reminder_dispatch_logs')
            ->where('tenant_id', $tenantId)
            ->where('reminder_kind', $kind)
            ->where('source_id', $sourceId)
            ->where('dispatched_on', $today)
            ->exists();

        if ($already) {
            return null;
        }

        $result = $this->dispatcher->dispatch($tenantId, $channel, $customerId, $subject, $bodyText);

        $threadId = (string) Str::uuid();
        $messageId = (string) Str::uuid();

        DB::transaction(function () use ($tenantId, $kind, $sourceId, $customerId, $channel, $subject, $bodyText, $today, $result, $threadId, $messageId) {
            DB::table('message_threads')->insert([
                'id' => $threadId,
                'tenant_id' => $tenantId,
                'category' => 'CUSTOMER',
                'customer_id' => $customerId,
                'subject' => $subject,
                'last_message_at' => now(),
                'created_at' => now(),
            ]);

            DB::table('messages')->insert([
                'id' => $messageId,
                'tenant_id' => $tenantId,
                'thread_id' => $threadId,
                'folder' => 'SENT',
                'direction' => 'OUTBOUND',
                'channel' => $channel,
                'recipient_addr' => $result['recipientAddr'],
                'body_text' => $bodyText,
                'delivery_status' => $result['status'],
                'external_message_id' => $result['externalId'],
                'error_message' => $result['error'],
                'is_read' => true,
                'sent_at' => $result['status'] === 'SENT' ? now() : null,
                'created_at' => now(),
            ]);

            DB::table('reminder_dispatch_logs')->insert([
                'id' => (string) Str::uuid(),
                'tenant_id' => $tenantId,
                'reminder_kind' => $kind,
                'source_id' => $sourceId,
                'customer_id' => $customerId,
                'channel' => $channel,
                'dispatched_on' => $today,
                'message_id' => $messageId,
                'status' => $result['status'],
                'created_at' => now(),
            ]);
        });

        $summary['processed']++;
        $summary['breakdown'][$kind] = ($summary['breakdown'][$kind] ?? 0) + 1;
        if ($result['status'] === 'SENT') {
            $summary['sent']++;
        } else {
            $summary['failed']++;
        }

        return $result;
    }
}

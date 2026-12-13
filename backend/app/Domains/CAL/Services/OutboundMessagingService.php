<?php

namespace App\Domains\CAL\Services;

use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;

/**
 * Shared outbound dispatcher for IN_APP, EMAIL (SMTP/HTTP), WHATSAPP, and SMS gateways.
 */
class OutboundMessagingService
{
    /**
     * Dispatch a single outbound message using tenant channel configuration and record delivery metadata.
     *
     * @return array{status: string, recipientAddr: ?string, externalId: ?string, error: ?string}
     */
    public function dispatch(
        string $tenantId,
        string $channel,
        ?string $customerId,
        string $subject,
        string $bodyText,
        ?string $explicitRecipient = null,
    ): array {
        $recipient = $explicitRecipient ?: $this->resolveRecipient($tenantId, $customerId, $channel);
        if ($channel === 'IN_APP') {
            return [
                'status' => 'SENT',
                'recipientAddr' => $recipient,
                'externalId' => null,
                'error' => null,
            ];
        }

        $channelRow = DB::table('messaging_channel_configs')
            ->where('tenant_id', $tenantId)
            ->where('channel', $channel)
            ->first();

        if ($channelRow && ! $channelRow->is_active) {
            return [
                'status' => 'FAILED',
                'recipientAddr' => $recipient,
                'externalId' => null,
                'error' => "Channel {$channel} sedang dinonaktifkan pada konfigurasi klinik.",
            ];
        }

        if (! $recipient) {
            return [
                'status' => 'FAILED',
                'recipientAddr' => null,
                'externalId' => null,
                'error' => $channel === 'EMAIL'
                    ? 'Alamat email pelanggan belum tersedia.'
                    : 'Nomor HP/WhatsApp pelanggan belum tersedia.',
            ];
        }

        $config = $this->decodeChannelConfig($channelRow?->config_encrypted);

        if ($channel === 'EMAIL') {
            return $this->sendEmail($recipient, $subject, $bodyText, $config);
        }

        return $this->sendWebhookGateway($channel, $channelRow?->provider_name, $recipient, $subject, $bodyText, $config);
    }

    /**
     * Resolve customer primary EMAIL or PHONE contact.
     */
    public function resolveRecipient(string $tenantId, ?string $customerId, string $channel): ?string
    {
        if (! $customerId) {
            return null;
        }

        $contactType = $channel === 'EMAIL' ? 'EMAIL' : 'PHONE';
        $row = DB::table('customer_contacts')
            ->where('tenant_id', $tenantId)
            ->where('customer_id', $customerId)
            ->where('contact_type', $contactType)
            ->orderByDesc('is_primary')
            ->orderBy('created_at')
            ->first();

        return $row?->contact_value ? trim((string) $row->contact_value) : null;
    }

    /**
     * @return array<string, mixed>
     */
    private function decodeChannelConfig(?string $encrypted): array
    {
        if (! $encrypted) {
            return [];
        }

        try {
            $raw = trim((string) decrypt($encrypted));
        } catch (\Throwable) {
            return [];
        }

        if (str_starts_with($raw, '{')) {
            $parsed = json_decode($raw, true);
            if (is_array($parsed)) {
                return $parsed;
            }
        }

        if (filter_var($raw, FILTER_VALIDATE_URL)) {
            return ['webhookUrl' => $raw];
        }

        return ['apiKey' => $raw];
    }

    /**
     * @param array<string, mixed> $config
     * @return array{status: string, recipientAddr: ?string, externalId: ?string, error: ?string}
     */
    private function sendEmail(string $recipient, string $subject, string $bodyText, array $config): array
    {
        $webhookUrl = $config['webhookUrl'] ?? $config['url'] ?? null;
        if (is_string($webhookUrl) && filter_var($webhookUrl, FILTER_VALIDATE_URL)) {
            return $this->postJsonGateway($webhookUrl, $config, [
                'channel' => 'EMAIL',
                'to' => $recipient,
                'subject' => $subject,
                'text' => $bodyText,
            ], $recipient);
        }

        $previousMailer = Config::get('mail.default');
        try {
            if (! empty($config['host']) && ! empty($config['port'])) {
                Config::set('mail.mailers.tenant_smtp', [
                    'transport' => 'smtp',
                    'host' => $config['host'],
                    'port' => (int) $config['port'],
                    'encryption' => $config['encryption'] ?? null,
                    'username' => $config['username'] ?? null,
                    'password' => $config['password'] ?? null,
                    'timeout' => 10,
                ]);
                Mail::mailer('tenant_smtp')->raw($bodyText, function ($message) use ($recipient, $subject, $config) {
                    $message->to($recipient)->subject($subject ?: 'Notifikasi Klinik Assya');
                    if (! empty($config['fromAddress'])) {
                        $message->from((string) $config['fromAddress'], (string) ($config['fromName'] ?? config('app.name')));
                    }
                });
            } else {
                Mail::raw($bodyText, function ($message) use ($recipient, $subject) {
                    $message->to($recipient)->subject($subject ?: 'Notifikasi Klinik Assya');
                });
            }

            return [
                'status' => 'SENT',
                'recipientAddr' => $recipient,
                'externalId' => 'mail-' . uniqid('', false),
                'error' => null,
            ];
        } catch (\Throwable $e) {
            return [
                'status' => 'FAILED',
                'recipientAddr' => $recipient,
                'externalId' => null,
                'error' => 'Gagal mengirim email SMTP: ' . $e->getMessage(),
            ];
        } finally {
            Config::set('mail.default', $previousMailer);
        }
    }

    /**
     * @param array<string, mixed> $config
     * @return array{status: string, recipientAddr: ?string, externalId: ?string, error: ?string}
     */
    private function sendWebhookGateway(
        string $channel,
        ?string $providerName,
        string $recipient,
        string $subject,
        string $bodyText,
        array $config,
    ): array {
        $webhookUrl = $config['webhookUrl'] ?? $config['url'] ?? $config['endpoint'] ?? null;
        if (! is_string($webhookUrl) || ! filter_var($webhookUrl, FILTER_VALIDATE_URL)) {
            $hint = $providerName ? " ({$providerName})" : '';

            return [
                'status' => 'FAILED',
                'recipientAddr' => $recipient,
                'externalId' => null,
                'error' => "Gateway {$channel}{$hint} memerlukan JSON {\"webhookUrl\":\"https://...\",\"apiKey\":\"...\"} yang valid.",
            ];
        }

        return $this->postJsonGateway($webhookUrl, $config, [
            'channel' => $channel,
            'target' => $recipient,
            'to' => $recipient,
            'phone' => $recipient,
            'subject' => $subject,
            'message' => $bodyText,
        ], $recipient);
    }

    /**
     * @param array<string, mixed> $config
     * @param array<string, mixed> $payload
     * @return array{status: string, recipientAddr: ?string, externalId: ?string, error: ?string}
     */
    private function postJsonGateway(string $url, array $config, array $payload, string $recipient): array
    {
        $headers = ['Accept' => 'application/json'];
        $apiKey = $config['apiKey'] ?? $config['token'] ?? null;
        if (is_string($apiKey) && $apiKey !== '') {
            $headerName = is_string($config['authHeader'] ?? null) ? $config['authHeader'] : 'Authorization';
            $headers[$headerName] = $headerName === 'Authorization' && ! str_starts_with(strtolower($apiKey), 'bearer ')
                ? "Bearer {$apiKey}"
                : $apiKey;
        }

        try {
            $response = Http::timeout(10)->withHeaders($headers)->post($url, $payload);
            if ($response->successful()) {
                $json = $response->json();
                $externalId = is_array($json)
                    ? ($json['id'] ?? $json['message_id'] ?? ($json['data']['id'] ?? null))
                    : null;

                return [
                    'status' => 'SENT',
                    'recipientAddr' => $recipient,
                    'externalId' => $externalId ? (string) $externalId : null,
                    'error' => null,
                ];
            }

            return [
                'status' => 'FAILED',
                'recipientAddr' => $recipient,
                'externalId' => null,
                'error' => "HTTP {$response->status()}: " . mb_substr($response->body(), 0, 240),
            ];
        } catch (\Throwable $e) {
            return [
                'status' => 'FAILED',
                'recipientAddr' => $recipient,
                'externalId' => null,
                'error' => 'Koneksi gateway gagal: ' . $e->getMessage(),
            ];
        }
    }
}

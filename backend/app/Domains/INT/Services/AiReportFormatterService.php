<?php

namespace App\Domains\INT\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;

/**
 * Formats raw paramedic clinical notes into structured, Pawrents-friendly clinic reports
 * via OpenAI-compatible AI gateway (default: Geraikita AI at https://ai.geraikita.com/v1).
 */
class AiReportFormatterService
{
    public const DEFAULT_GREETING = 'Halo pawrents,';
    public const DEFAULT_CLOSING = 'Terima kasih atas perhatian dan kepercayaannya 🙏💙🐱✨';

    /**
     * Known Geraikita GP tariffs (1 GP = Rp1) for A/B estimation alongside token telemetry.
     *
     * @var array<string, array{billingMode: string, minGp: int, inputPer1M: float, outputPer1M: float}>
     */
    private const MODEL_PRICING = [
        'gemini-3.8-flash-token' => ['billingMode' => 'PER_TOKEN', 'minGp' => 10, 'inputPer1M' => 560, 'outputPer1M' => 2300],
        'deepseek-v4-flash-token' => ['billingMode' => 'PER_TOKEN', 'minGp' => 10, 'inputPer1M' => 100, 'outputPer1M' => 200],
        'gpt-6-sol-token' => ['billingMode' => 'PER_TOKEN', 'minGp' => 10, 'inputPer1M' => 1480, 'outputPer1M' => 1780],
        'gpt-6-luna-token' => ['billingMode' => 'PER_TOKEN', 'minGp' => 13, 'inputPer1M' => 670, 'outputPer1M' => 2700],
        'deepseek-v4.1-flash-token' => ['billingMode' => 'PER_TOKEN', 'minGp' => 20, 'inputPer1M' => 200, 'outputPer1M' => 400],
        'claude-sonnet-5-token' => ['billingMode' => 'PER_TOKEN', 'minGp' => 25, 'inputPer1M' => 910, 'outputPer1M' => 2300],
        'deepseek-v4-flash' => ['billingMode' => 'PER_REQUEST', 'minGp' => 20, 'inputPer1M' => 0, 'outputPer1M' => 0],
        'qwen-3-8-flash' => ['billingMode' => 'PER_REQUEST', 'minGp' => 20, 'inputPer1M' => 0, 'outputPer1M' => 0],
        'claude-haiku-5-5' => ['billingMode' => 'PER_REQUEST', 'minGp' => 27, 'inputPer1M' => 0, 'outputPer1M' => 0],
        'gpt-6-luna' => ['billingMode' => 'PER_REQUEST', 'minGp' => 30, 'inputPer1M' => 0, 'outputPer1M' => 0],
        'claude-sonnet-5' => ['billingMode' => 'PER_REQUEST', 'minGp' => 50, 'inputPer1M' => 0, 'outputPer1M' => 0],
        'gpt-6-sol' => ['billingMode' => 'PER_REQUEST', 'minGp' => 60, 'inputPer1M' => 0, 'outputPer1M' => 0],
        'gemini-4-argon' => ['billingMode' => 'PER_REQUEST', 'minGp' => 85, 'inputPer1M' => 0, 'outputPer1M' => 0],
    ];

    /**
     * Extract temperature (°C) and weight (kg) from free-form paramedic text when form inputs are blank.
     *
     * @return array{temperatureC: float|null, weightKg: float|null}
     */
    public function extractVitalsFromText(string $rawText): array
    {
        $temp = null;
        $weight = null;

        if (preg_match('/(?:suhu|temp|t\s*:?)\s*[:=]?\s*(\d{2}(?:[.,]\d{1,2})?)/iu', $rawText, $m)) {
            $val = (float) str_replace(',', '.', $m[1]);
            if ($val >= 10 && $val <= 50) {
                $temp = $val;
            }
        }
        if (preg_match('/(?:bb|berat\s*badan|berat)\s*[:=]?\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:kg)?/iu', $rawText, $m)) {
            $val = (float) str_replace(',', '.', $m[1]);
            if ($val > 0 && $val <= 999) {
                $weight = $val;
            }
        }

        return ['temperatureC' => $temp, 'weightKg' => $weight];
    }

    /**
     * Estimate GP deduction from usage telemetry using Geraikita billing rules.
     *
     * @return array{billingMode: string, estimatedGp: int|null}
     */
    public function estimateCostGp(string $modelId, int $promptTokens, int $completionTokens): array
    {
        $isTokenTier = str_ends_with($modelId, '-token');
        if (isset(self::MODEL_PRICING[$modelId])) {
            $p = self::MODEL_PRICING[$modelId];
            if ($p['billingMode'] === 'PER_REQUEST') {
                return ['billingMode' => 'PER_REQUEST', 'estimatedGp' => $p['minGp']];
            }
            $raw = ($promptTokens / 1_000_000) * $p['inputPer1M'] + ($completionTokens / 1_000_000) * $p['outputPer1M'];
            $gp = max((int) ceil($raw), $p['minGp']);

            return ['billingMode' => 'PER_TOKEN', 'estimatedGp' => $gp];
        }

        return [
            'billingMode' => $isTokenTier ? 'PER_TOKEN' : 'PER_REQUEST',
            'estimatedGp' => null,
        ];
    }

    /**
     * Fetch allowed model IDs directly from the provider `/models` endpoint.
     *
     * @return array<int, array{id: string, billingMode: string}>
     */
    public function fetchAvailableModels(string $baseUrl, string $apiKey): array
    {
        $endpoint = rtrim($baseUrl, '/') . '/models';
        $res = Http::timeout(15)->withToken($apiKey)->acceptJson()->get($endpoint);
        if (! $res->successful()) {
            throw new \RuntimeException('Gagal memuat daftar model (' . $res->status() . '): ' . mb_substr($res->body(), 0, 200));
        }

        $rows = $res->json('data') ?? [];
        if (! is_array($rows)) {
            return [];
        }

        return collect($rows)
            ->map(function ($m) {
                $id = (string) ($m['id'] ?? '');
                if ($id === '') {
                    return null;
                }
                return [
                    'id' => $id,
                    'billingMode' => str_ends_with($id, '-token') ? 'PER_TOKEN' : 'PER_REQUEST',
                ];
            })
            ->filter()
            ->values()
            ->all();
    }

    /**
     * Format raw clinical note via configured AI provider (or fail-open when non-strict).
     *
     * @param  array{petName?: string|null, species?: string|null, serviceName?: string|null, reportPeriod?: string|null, moodStatus?: string|null, appetiteStatus?: string|null, temperatureC?: float|null, weightKg?: float|null, rawNote: string}  $context
     * @return array{usedAi: bool, modelUsed: string|null, billingMode: string|null, greeting: string, intro: string, sections: array<int, array{title: string, items: array<int, string>}>, closing: string, formattedText: string, promptTokens: int, completionTokens: int, totalTokens: int, latencyMs: int, estimatedGp: int|null, error: string|null}
     */
    public function formatReport(string $tenantId, array $context, ?string $modelOverride = null, bool $strict = false): array
    {
        $cfg = DB::table('ai_provider_configs')->where('tenant_id', $tenantId)->first();
        $greeting = trim((string) ($cfg?->greeting_text ?? '')) ?: self::DEFAULT_GREETING;
        $closing = trim((string) ($cfg?->closing_text ?? '')) ?: self::DEFAULT_CLOSING;

        if (! $cfg || (! $strict && ! $cfg->is_active) || empty($cfg->api_key_encrypted)) {
            if ($strict) {
                throw new \RuntimeException('API Key AI Geraikita belum disimpan. Masukkan API Key lalu simpan konfigurasi terlebih dahulu.');
            }
            return $this->unformattedResult($context['rawNote'], $greeting, $closing, null);
        }

        try {
            $apiKey = (string) decrypt($cfg->api_key_encrypted);
        } catch (\Throwable $e) {
            if ($strict) {
                throw new \RuntimeException('Gagal mendekripsi API Key AI. Silakan simpan ulang API Key.');
            }
            return $this->unformattedResult($context['rawNote'], $greeting, $closing, 'Decrypt failed');
        }

        $baseUrl = rtrim((string) ($cfg->base_url ?: 'https://ai.geraikita.com/v1'), '/');
        $modelId = trim((string) ($modelOverride ?: $cfg->model_id ?: 'gemini-3.8-flash-token'));
        $endpoint = "{$baseUrl}/chat/completions";

        $petName = trim((string) ($context['petName'] ?? '')) ?: 'Anabul';
        $species = trim((string) ($context['species'] ?? '')) ?: 'hewan peliharaan';
        $serviceName = trim((string) ($context['serviceName'] ?? '')) ?: 'perawatan klinik';
        $period = trim((string) ($context['reportPeriod'] ?? ''));

        $vitalsParts = [];
        if (isset($context['temperatureC']) && $context['temperatureC'] !== null) {
            $vitalsParts[] = 'Suhu tubuh terukur: ' . str_replace('.', ',', (string) $context['temperatureC']) . '°C';
        }
        if (isset($context['weightKg']) && $context['weightKg'] !== null) {
            $vitalsParts[] = 'Berat badan terukur: ' . str_replace('.', ',', (string) $context['weightKg']) . ' kg';
        }
        if (! empty($context['moodStatus'])) {
            $vitalsParts[] = 'Mood/Aktivitas: ' . $context['moodStatus'];
        }
        if (! empty($context['appetiteStatus'])) {
            $vitalsParts[] = 'Nafsu Makan: ' . $context['appetiteStatus'];
        }

        $systemPrompt = <<<PROMPT
Anda adalah asisten komunikasi medis AssyaVetClinic yang mengubah catatan singkat paramedis menjadi laporan progres rapi, hangat, empatik, dan mudah dipahami pawrents (pemilik hewan) dalam Bahasa Indonesia baku yang natural.

ATURAN KETAT:
1. HANYA gunakan fakta, angka, kondisi organ, dan temuan yang benar-benar ada pada DATA PASIEN dan CATATAN PARAMEDIS. DILARANG KERAS mengarang diagnosis baru, nama obat baru, atau temuan yang tidak disebutkan.
2. Perbaiki salah ketik / singkatan medis paramedis secara alami (misal: "kondidi" -> "kondisi", "bb" -> "Berat badan", "pup" -> "poop", "lembab" -> "lembap", titik desimal suhu/berat ubah ke koma seperti "38,5°C" dan "6,5 kg").
3. Gabungkan temuan pada organ/area yang sama bila disebut terpencar di kalimat (misal: "paw dan kaki normal tidak ada luka" + "kaki tidak ada yang bengkak" -> "Paw dan kaki normal, tidak ditemukan luka maupun pembengkakan.").
4. Kelompokkan ke seksi berikut secara berurutan (HILANGKAN seksi jika tidak ada poin relevan di catatan):
   - "Data Pemeriksaan" (suhu tubuh, berat badan, kantung kemih, hasil swab anus, atau pemeriksaan penunjang lain)
   - "Pemeriksaan Fisik" (mata, telinga, hidung, mulut/gigi/gusi, tenggorokan, paw dan kaki)
   - "Kondisi Kulit dan Bulu" (kerontokan bulu, jamur/scabies, kemerahan/luka kulit)
   - "Kondisi Umum" (ringkasan keseluruhan kondisi hewan, mood, dan nafsu makan)
5. Balas HANYA dalam JSON valid tanpa markdown atau teks tambahan di luar JSON, dengan skema:
{
  "intro": "1 kalimat pembuka menyebut nama hewan, jenis hewan, dan tujuan pemeriksaan/perawatan hari ini",
  "sections": [
    { "title": "Nama Seksi", "items": ["Poin kalimat rapi diakhiri titik."] }
  ]
}
PROMPT;

        $userPrompt = "DATA PASIEN & KONTEKS:\n"
            . "- Nama Hewan: {$petName}\n"
            . "- Jenis/Spesies: {$species}\n"
            . "- Layanan/Konteks: {$serviceName}" . ($period ? " (Laporan {$period})" : '') . "\n"
            . (! empty($vitalsParts) ? '- Data Terstruktur: ' . implode('; ', $vitalsParts) . "\n" : '')
            . "\nCATATAN MENTAH PARAMEDIS:\n"
            . trim($context['rawNote']);

        $startedAt = microtime(true);
        try {
            $res = Http::timeout(25)
                ->withToken($apiKey)
                ->acceptJson()
                ->post($endpoint, [
                    'model' => $modelId,
                    'temperature' => 0.2,
                    'max_tokens' => 900,
                    'messages' => [
                        ['role' => 'system', 'content' => $systemPrompt],
                        ['role' => 'user', 'content' => $userPrompt],
                    ],
                ]);
        } catch (\Throwable $e) {
            if ($strict) {
                throw new \RuntimeException('Koneksi ke AI provider gagal: ' . $e->getMessage());
            }
            return $this->unformattedResult($context['rawNote'], $greeting, $closing, $e->getMessage());
        }

        $latencyMs = (int) round((microtime(true) - $startedAt) * 1000);

        if (! $res->successful()) {
            $errBody = $res->json('error.message') ?? $res->json('message') ?? mb_substr($res->body(), 0, 240);
            $errMsg = "AI HTTP {$res->status()}: {$errBody}";
            if ($strict) {
                throw new \RuntimeException($errMsg);
            }
            return $this->unformattedResult($context['rawNote'], $greeting, $closing, $errMsg);
        }

        $rawContent = (string) ($res->json('choices.0.message.content') ?? '');
        $parsed = $this->parseJsonPayload($rawContent);
        if (! $parsed || empty($parsed['sections'])) {
            if ($strict) {
                throw new \RuntimeException('Format JSON dari AI tidak terbaca. Respons: ' . mb_substr($rawContent, 0, 240));
            }
            return $this->unformattedResult($context['rawNote'], $greeting, $closing, 'Invalid AI JSON');
        }

        $intro = trim((string) ($parsed['intro'] ?? ''));
        if ($intro === '') {
            $intro = "Update kondisi {$species} {$petName} {$serviceName} hari ini:";
        }
        $sections = $parsed['sections'];
        $formattedText = $this->buildPlainText($greeting, $intro, $sections, $closing);

        $promptTokens = (int) ($res->json('usage.prompt_tokens') ?? 0);
        $completionTokens = (int) ($res->json('usage.completion_tokens') ?? 0);
        $totalTokens = (int) ($res->json('usage.total_tokens') ?? ($promptTokens + $completionTokens));
        $cost = $this->estimateCostGp($modelId, $promptTokens, $completionTokens);

        return [
            'usedAi' => true,
            'modelUsed' => $modelId,
            'billingMode' => $cost['billingMode'],
            'greeting' => $greeting,
            'intro' => $intro,
            'sections' => $sections,
            'closing' => $closing,
            'formattedText' => $formattedText,
            'promptTokens' => $promptTokens,
            'completionTokens' => $completionTokens,
            'totalTokens' => $totalTokens,
            'latencyMs' => $latencyMs,
            'estimatedGp' => $cost['estimatedGp'],
            'error' => null,
        ];
    }

    /**
     * Build the Pawrents-friendly multi-section text representation for WhatsApp & clipboard.
     *
     * @param  array<int, array{title: string, items: array<int, string>}>  $sections
     */
    public function buildPlainText(string $greeting, string $intro, array $sections, string $closing): string
    {
        $blocks = [
            $greeting,
            '',
            $intro,
        ];
        foreach ($sections as $sec) {
            if (empty($sec['items'])) {
                continue;
            }
            $blocks[] = '';
            $blocks[] = $sec['title'] . ':';
            foreach ($sec['items'] as $item) {
                $blocks[] = '- ' . $item;
            }
        }
        $blocks[] = '';
        $blocks[] = $closing;

        return implode("\n", $blocks);
    }

    /**
     * Parse structured sections safely from AI JSON or wrapped markdown JSON block.
     *
     * @return array{intro: string, sections: array<int, array{title: string, items: array<int, string>}>}|null
     */
    private function parseJsonPayload(string $content): ?array
    {
        $trimmed = trim($content);
        if (preg_match('/```(?:json)?\s*(\{.*\})\s*```/s', $trimmed, $m)) {
            $trimmed = $m[1];
        } elseif (preg_match('/(\{.*\})/s', $trimmed, $m)) {
            $trimmed = $m[1];
        }

        $decoded = json_decode($trimmed, true);
        if (! is_array($decoded) || ! isset($decoded['sections']) || ! is_array($decoded['sections'])) {
            return null;
        }

        $sections = [];
        foreach ($decoded['sections'] as $sec) {
            if (! is_array($sec) || empty($sec['title']) || empty($sec['items']) || ! is_array($sec['items'])) {
                continue;
            }
            $items = array_values(array_filter(array_map(static fn ($it) => trim((string) $it), $sec['items'])));
            if (! empty($items)) {
                $sections[] = [
                    'title' => rtrim(trim((string) $sec['title']), ':'),
                    'items' => $items,
                ];
            }
        }

        return [
            'intro' => trim((string) ($decoded['intro'] ?? '')),
            'sections' => $sections,
        ];
    }

    /**
     * Clean passthrough when AI is disabled or unreachable (never blocks clinical submission).
     */
    private function unformattedResult(string $rawNote, string $greeting, string $closing, ?string $error): array
    {
        return [
            'usedAi' => false,
            'modelUsed' => null,
            'billingMode' => null,
            'greeting' => $greeting,
            'intro' => '',
            'sections' => [],
            'closing' => $closing,
            'formattedText' => trim($rawNote),
            'promptTokens' => 0,
            'completionTokens' => 0,
            'totalTokens' => 0,
            'latencyMs' => 0,
            'estimatedGp' => null,
            'error' => $error,
        ];
    }
}

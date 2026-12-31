<?php

namespace App\Domains\INT\Services;

use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * Handles tenant-aware media uploads across local public disk and S3-compatible object storage (AWS S3 / Cloudflare R2).
 */
class MediaStorageService
{
    private const SENSITIVE_FOLDERS = ['customer-cards', 'medical-attachments', 'inpatient-daily'];

    public static function isSensitiveStoragePath(string $relPath): bool
    {
        $clean = ltrim(str_replace('\\', '/', $relPath), '/');
        foreach (self::SENSITIVE_FOLDERS as $folder) {
            if ($clean === $folder || str_starts_with($clean, $folder . '/')) {
                return true;
            }
        }
        return false;
    }

    public static function signStorageUrl(?string $rawUrl, int $ttlMinutes = 120): ?string
    {
        if ($rawUrl === null || $rawUrl === '') {
            return $rawUrl;
        }
        $baseUrl = explode('?', $rawUrl, 2)[0];
        if (! str_starts_with($baseUrl, '/storage/')) {
            return $rawUrl;
        }
        $relPath = ltrim(substr($baseUrl, strlen('/storage/')), '/');
        if (! self::isSensitiveStoragePath($relPath)) {
            return $rawUrl;
        }
        $expires = time() + ($ttlMinutes * 60);
        $sig = self::computeStorageSignature($relPath, $expires);
        return "/storage/{$relPath}?expires={$expires}&signature={$sig}";
    }

    public static function verifySignedStoragePath(string $relPath, ?string $expiresRaw, ?string $signature): bool
    {
        $clean = ltrim(str_replace('\\', '/', $relPath), '/');
        if ($expiresRaw === null || $signature === null || ! ctype_digit($expiresRaw)) {
            return false;
        }
        $expires = (int) $expiresRaw;
        if ($expires < time()) {
            return false;
        }
        $expected = self::computeStorageSignature($clean, $expires);
        return hash_equals($expected, $signature);
    }

    private static function computeStorageSignature(string $relPath, int $expires): string
    {
        $secret = (string) (config('app.key') ?: 'assya-media-signing-key');
        return hash_hmac('sha256', "{$relPath}|{$expires}", $secret);
    }
    /**
     * Store an uploaded file using the tenant's active storage driver.
     *
     * @return array{url: string, path: string, driver: string, mimeType: string, sizeBytes: int}
     */
    public function storeUploadedFile(UploadedFile $file, string $tenantId, string $folder = 'uploads'): array
    {
        $mimeType = $file->getMimeType() ?: ($file->getClientMimeType() ?: 'application/octet-stream');
        $sizeBytes = (int) ($file->getSize() ?: 0);
        $ext = strtolower($file->getClientOriginalExtension() ?: $file->extension() ?: 'bin');

        $cfg = DB::table('media_storage_configs')->where('tenant_id', $tenantId)->first();
        $useS3 = $cfg
            && $cfg->is_active
            && $cfg->driver === 'S3_COMPATIBLE'
            && ! empty($cfg->endpoint_url)
            && ! empty($cfg->bucket_name)
            && ! empty($cfg->access_key_encrypted)
            && ! empty($cfg->secret_key_encrypted);

        if ($useS3) {
            return $this->uploadToS3Compatible($file, $cfg, $tenantId, $folder, $ext, $mimeType, $sizeBytes);
        }

        $storedPath = $file->store("{$folder}/{$tenantId}", 'public');

        return [
            'url' => '/storage/' . $storedPath,
            'path' => $storedPath,
            'driver' => 'PUBLIC_LOCAL',
            'mimeType' => $mimeType,
            'sizeBytes' => $sizeBytes,
        ];
    }

    /**
     * Upload object to S3 / Cloudflare R2 using dependency-free AWS Signature V4 over HTTPS PUT.
     *
     * @return array{url: string, path: string, driver: string, mimeType: string, sizeBytes: int}
     */
    private function uploadToS3Compatible(
        UploadedFile $file,
        object $cfg,
        string $tenantId,
        string $folder,
        string $ext,
        string $mimeType,
        int $sizeBytes,
    ): array {
        $prefix = trim((string) ($cfg->path_prefix ?: 'assya-media'), '/');
        $objectKey = "{$prefix}/{$folder}/{$tenantId}/" . now()->format('Y/m') . '/' . Str::uuid() . '.' . $ext;

        $accessKey = (string) decrypt($cfg->access_key_encrypted);
        $secretKey = (string) decrypt($cfg->secret_key_encrypted);
        $region = trim((string) ($cfg->region ?: 'auto'));
        $bucket = trim((string) $cfg->bucket_name);
        $endpoint = rtrim((string) $cfg->endpoint_url, '/');

        $parsed = parse_url($endpoint);
        $host = ($parsed['host'] ?? '') . (isset($parsed['port']) ? ':' . $parsed['port'] : '');
        if ($host === '') {
            throw new RuntimeException('Endpoint S3 / Cloudflare R2 tidak valid.');
        }

        $encodedKey = implode('/', array_map('rawurlencode', explode('/', $objectKey)));
        $basePath = isset($parsed['path']) ? rtrim($parsed['path'], '/') : '';
        $canonicalUri = $basePath . '/' . rawurlencode($bucket) . '/' . $encodedKey;
        $targetUrl = ($parsed['scheme'] ?? 'https') . '://' . $host . $canonicalUri;

        $body = (string) file_get_contents($file->getRealPath());
        $payloadHash = hash('sha256', $body);
        $amzDate = gmdate('Ymd\THis\Z');
        $dateShort = gmdate('Ymd');

        $canonicalHeaders = "content-type:{$mimeType}\n"
            . "host:{$host}\n"
            . "x-amz-content-sha256:{$payloadHash}\n"
            . "x-amz-date:{$amzDate}\n";
        $signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';

        $canonicalRequest = implode("\n", [
            'PUT',
            $canonicalUri,
            '',
            $canonicalHeaders,
            $signedHeaders,
            $payloadHash,
        ]);

        $credentialScope = "{$dateShort}/{$region}/s3/aws4_request";
        $stringToSign = implode("\n", [
            'AWS4-HMAC-SHA256',
            $amzDate,
            $credentialScope,
            hash('sha256', $canonicalRequest),
        ]);

        $kDate = hash_hmac('sha256', $dateShort, 'AWS4' . $secretKey, true);
        $kRegion = hash_hmac('sha256', $region, $kDate, true);
        $kService = hash_hmac('sha256', 's3', $kRegion, true);
        $kSigning = hash_hmac('sha256', 'aws4_request', $kService, true);
        $signature = hash_hmac('sha256', $stringToSign, $kSigning);

        $authHeader = "AWS4-HMAC-SHA256 Credential={$accessKey}/{$credentialScope}, SignedHeaders={$signedHeaders}, Signature={$signature}";

        $res = Http::timeout(25)
            ->withHeaders([
                'Authorization' => $authHeader,
                'x-amz-content-sha256' => $payloadHash,
                'x-amz-date' => $amzDate,
            ])
            ->withBody($body, $mimeType)
            ->put($targetUrl);

        if (! $res->successful()) {
            throw new RuntimeException("Upload S3/R2 gagal (HTTP {$res->status()}): " . mb_substr($res->body(), 0, 200));
        }

        $publicUrl = ! empty($cfg->public_base_url)
            ? rtrim((string) $cfg->public_base_url, '/') . '/' . $objectKey
            : $targetUrl;

        return [
            'url' => $publicUrl,
            'path' => $objectKey,
            'driver' => 'S3_COMPATIBLE',
            'mimeType' => $mimeType,
            'sizeBytes' => $sizeBytes,
        ];
    }
}

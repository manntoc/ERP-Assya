<?php

namespace App\Domains\IAM\Services;

use RuntimeException;

class JwtService
{
    private function secret(): string
    {
        $configured = config('app.key');
        if (! $configured && app()->isProduction()) {
            throw new RuntimeException('APP_KEY wajib diatur pada environment produksi');
        }
        $key = $configured ?: 'assya-dev-fallback-secret-key-2026';
        if (str_starts_with($key, 'base64:')) {
            $decoded = base64_decode(substr($key, 7), true);
            if ($decoded !== false) {
                return $decoded;
            }
        }
        return $key;
    }

    private function base64UrlEncode(string $data): string
    {
        return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
    }

    private function base64UrlDecode(string $data): string
    {
        $remainder = strlen($data) % 4;
        if ($remainder > 0) {
            $data .= str_repeat('=', 4 - $remainder);
        }
        $decoded = base64_decode(strtr($data, '-_', '+/'), true);
        if ($decoded === false) {
            throw new RuntimeException('Invalid base64url segment');
        }
        return $decoded;
    }

    public function issueAccessToken(array $claims, int $ttlSeconds = 900): string
    {
        $now = time();
        $payload = array_merge($claims, [
            'iat' => $now,
            'exp' => $now + $ttlSeconds,
        ]);

        $headerB64 = $this->base64UrlEncode(json_encode(['alg' => 'HS256', 'typ' => 'JWT'], JSON_THROW_ON_ERROR));
        $payloadB64 = $this->base64UrlEncode(json_encode($payload, JSON_THROW_ON_ERROR));
        $sig = hash_hmac('sha256', "$headerB64.$payloadB64", $this->secret(), true);

        return "$headerB64.$payloadB64." . $this->base64UrlEncode($sig);
    }

    public function verify(string $token): array
    {
        $parts = explode('.', $token);
        if (count($parts) !== 3) {
            throw new RuntimeException('Malformed JWT');
        }

        [$headerB64, $payloadB64, $sigB64] = $parts;
        $expectedSig = $this->base64UrlEncode(
            hash_hmac('sha256', "$headerB64.$payloadB64", $this->secret(), true)
        );

        if (! hash_equals($expectedSig, $sigB64)) {
            throw new RuntimeException('Invalid JWT signature');
        }

        $payload = json_decode($this->base64UrlDecode($payloadB64), true, 512, JSON_THROW_ON_ERROR);
        if (! is_array($payload) || ($payload['exp'] ?? 0) < time()) {
            throw new RuntimeException('JWT expired');
        }

        return $payload;
    }
}

<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

/**
 * Prevents duplicate financial or inventory mutations when clients retry with the same X-Idempotency-Key.
 */
class EnsureIdempotency
{
    public function handle(Request $request, Closure $next): Response
    {
        $rawKey = trim((string) ($request->header('X-Idempotency-Key') ?: $request->header('Idempotency-Key') ?: ''));
        if ($rawKey === '' || ! in_array($request->method(), ['POST', 'PUT', 'PATCH'], true)) {
            return $next($request);
        }

        if (strlen($rawKey) > 120) {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'INVALID_IDEMPOTENCY_KEY', 'message' => 'X-Idempotency-Key maksimal 120 karakter.'],
            ], 422);
        }

        $ctx = $request->attributes->get('authContext');
        if (! $ctx || empty($ctx['tenantId'])) {
            return $next($request);
        }

        $tenantId = (string) $ctx['tenantId'];
        $method = strtoupper($request->method());
        $path = '/' . ltrim($request->path(), '/');
        $requestHash = hash('sha256', (string) ($request->getContent() ?: json_encode($request->all())));

        $existing = DB::table('idempotency_keys')
            ->where('tenant_id', $tenantId)
            ->where('idempotency_key', $rawKey)
            ->where('method', $method)
            ->where('path', $path)
            ->first();

        if ($existing) {
            if ($existing->expires_at && now()->gt($existing->expires_at)) {
                DB::table('idempotency_keys')->where('id', $existing->id)->delete();
            } else {
                if (! hash_equals($existing->request_hash, $requestHash)) {
                    return response()->json([
                        'success' => false,
                        'error' => [
                            'code' => 'IDEMPOTENCY_PAYLOAD_MISMATCH',
                            'message' => 'X-Idempotency-Key yang sama tidak boleh dipakai untuk payload transaksi yang berbeda.',
                        ],
                    ], 409);
                }

                return response($existing->response_body, (int) $existing->status_code, [
                    'Content-Type' => 'application/json',
                    'X-Idempotent-Replay' => 'true',
                ]);
            }
        }

        $response = $next($request);
        $status = $response->getStatusCode();

        if ($status < 500) {
            DB::table('idempotency_keys')->insertOrIgnore([
                'id' => (string) Str::uuid(),
                'tenant_id' => $tenantId,
                'user_id' => $ctx['userId'] ?? null,
                'idempotency_key' => $rawKey,
                'method' => $method,
                'path' => $path,
                'request_hash' => $requestHash,
                'status_code' => $status,
                'response_body' => (string) $response->getContent(),
                'expires_at' => now()->addHours(24),
                'created_at' => now(),
            ]);
        }

        return $response;
    }
}

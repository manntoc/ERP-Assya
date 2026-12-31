<?php

use App\Domains\INT\Services\MediaStorageService;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

$serveSpa = static function () {
    $index = public_path('index.html');
    if (is_file($index)) {
        return response()->file($index, ['Content-Type' => 'text/html; charset=UTF-8']);
    }

    return response()->json([
        'app' => config('app.name'),
        'status' => 'ok',
        'apiBase' => '/api/v1',
    ]);
};

Route::get('/', $serveSpa);

// Fallback aman untuk berkas /storage/* + wajib signed URL untuk berkas klinis/kartu sensitif
Route::get('/storage/{path}', function (string $path): BinaryFileResponse|\Illuminate\Http\JsonResponse {
    $relPath = ltrim(str_replace('\\', '/', $path), '/');
    if (MediaStorageService::isSensitiveStoragePath($relPath)) {
        $expires = request()->query('expires');
        $signature = request()->query('signature');
        if (! MediaStorageService::verifySignedStoragePath(
            $relPath,
            is_string($expires) ? $expires : null,
            is_string($signature) ? $signature : null,
        )) {
            return response()->json([
                'success' => false,
                'error' => ['code' => 'LINK_EXPIRED_OR_INVALID', 'message' => 'Tautan media tidak valid atau telah kedaluwarsa.'],
            ], 403);
        }
    }

    $baseDir = realpath(Storage::disk('public')->path(''));
    $target = $baseDir ? realpath($baseDir . DIRECTORY_SEPARATOR . ltrim($path, '/\\')) : false;

    if (! $baseDir || ! $target || ! str_starts_with($target, $baseDir . DIRECTORY_SEPARATOR) || ! is_file($target)) {
        abort(404);
    }

    return response()->file($target);
})->where('path', '.*');

Route::fallback(function () use ($serveSpa) {
    if (request()->is('api/*') || request()->is('storage/*')) {
        return response()->json([
            'success' => false,
            'error' => ['code' => 'NOT_FOUND', 'message' => 'Endpoint tidak ditemukan'],
        ], 404);
    }

    return $serveSpa();
});

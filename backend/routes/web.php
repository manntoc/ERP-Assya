<?php

use Illuminate\Support\Facades\Route;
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

// Fallback aman untuk berkas /storage/* pada shared hosting yang menonaktifkan symlink()
Route::get('/storage/{path}', function (string $path): BinaryFileResponse|\Illuminate\Http\Response {
    $baseDir = realpath(storage_path('app/public'));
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

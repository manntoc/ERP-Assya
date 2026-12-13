# Assya Clinic & Veterinary ERP — Packaging Script untuk Shared Hosting (cPanel / Plesk / DirectAdmin)
# Jalankan dari root repository: powershell -ExecutionPolicy Bypass -File scripts\prepare-shared-hosting.ps1

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$RootDir = Split-Path -Parent $PSScriptRoot
$FrontendDir = Join-Path $RootDir 'frontend'
$BackendDir = Join-Path $RootDir 'backend'
$ReleaseDir = Join-Path $RootDir 'release-shared-hosting'
$AppStageDir = Join-Path $ReleaseDir 'assya-app'
$PublicStageDir = Join-Path $ReleaseDir 'public_html'

Write-Host '=== 1. Build Frontend SPA Produksi (Vite + TypeScript) ===' -ForegroundColor Cyan
Push-Location $RootDir
try {
    pnpm --dir frontend run build
    if ($LASTEXITCODE -ne 0) { throw 'Build frontend gagal.' }
} finally {
    Pop-Location
}

Write-Host '=== 2. Menyiapkan Direktori Staging release-shared-hosting ===' -ForegroundColor Cyan
if (Test-Path $ReleaseDir) {
    Remove-Item -Path $ReleaseDir -Recurse -Force
}
New-Item -ItemType Directory -Path $AppStageDir | Out-Null
New-Item -ItemType Directory -Path $PublicStageDir | Out-Null

# Salin folder inti Laravel ke assya-app (tanpa tests, node_modules, public, .env lokal, atau log)
$DirsToCopy = @('app', 'bootstrap', 'config', 'database', 'resources', 'routes')
foreach ($d in $DirsToCopy) {
    Copy-Item -Path (Join-Path $BackendDir $d) -Destination (Join-Path $AppStageDir $d) -Recurse -Force
}

$FilesToCopy = @('artisan', 'composer.json', 'composer.lock', '.env.production.example')
foreach ($f in $FilesToCopy) {
    $src = Join-Path $BackendDir $f
    if (Test-Path $src) {
        Copy-Item -Path $src -Destination (Join-Path $AppStageDir $f) -Force
    }
}

# Bersihkan bootstrap/cache lama agar tidak membawa path lokal
Get-ChildItem (Join-Path $AppStageDir 'bootstrap\cache') -Filter '*.php' -ErrorAction SilentlyContinue | Remove-Item -Force

# Buat struktur storage kosong yang bersih
$StorageDirs = @(
    'storage\app\public\uploads',
    'storage\framework\cache\data',
    'storage\framework\sessions',
    'storage\framework\views',
    'storage\logs'
)
foreach ($sd in $StorageDirs) {
    New-Item -ItemType Directory -Path (Join-Path $AppStageDir $sd) -Force | Out-Null
}

# Siapkan .env produksi dengan APP_KEY baru (32-byte acak)
$Rng = New-Object System.Security.Cryptography.RNGCryptoServiceProvider
$KeyBytes = New-Object byte[] 32
$Rng.GetBytes($KeyBytes)
$AppKey = 'base64:' + [Convert]::ToBase64String($KeyBytes)
$Utf8NoBom = New-Object System.Text.UTF8Encoding $false
$EnvContent = ((Get-Content (Join-Path $BackendDir '.env.production.example') -Raw) -replace '(?m)^APP_KEY=.*$', "APP_KEY=$AppKey") -replace "`r`n", "`n"
[System.IO.File]::WriteAllText((Join-Path $AppStageDir '.env'), $EnvContent, $Utf8NoBom)

Write-Host '=== 3. Install Composer Produksi (--no-dev --optimize-autoloader) ===' -ForegroundColor Cyan
$ComposerCmd = Get-Command composer -ErrorAction SilentlyContinue
if ($ComposerCmd) {
    Push-Location $AppStageDir
    try {
        composer install --no-dev --prefer-dist --optimize-autoloader --no-interaction --no-progress
        if ($LASTEXITCODE -ne 0) { throw 'Composer install produksi gagal.' }
        Get-ChildItem -Path (Join-Path $AppStageDir 'vendor') -Filter '.git' -Directory -Recurse -Force -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force
    } finally {
        Pop-Location
    }
} else {
    Write-Warning 'Composer tidak ditemukan di PATH; menyalin backend/vendor apa adanya.'
    Copy-Item -Path (Join-Path $BackendDir 'vendor') -Destination (Join-Path $AppStageDir 'vendor') -Recurse -Force
}

Write-Host '=== 4. Menyiapkan Folder Web Root (public_html) ===' -ForegroundColor Cyan
Copy-Item -Path (Join-Path $FrontendDir 'dist\*') -Destination $PublicStageDir -Recurse -Force
foreach ($pubFile in @('.htaccess', 'favicon.ico', 'robots.txt')) {
    $src = Join-Path $BackendDir "public\$pubFile"
    if (Test-Path $src) {
        Copy-Item -Path $src -Destination (Join-Path $PublicStageDir $pubFile) -Force
    }
}

# index.php khusus cPanel Shared Hosting: assya-app berada 1 level di luar public_html
$SharedHostingIndexPhp = @'
<?php

use Illuminate\Foundation\Application;
use Illuminate\Http\Request;

define('LARAVEL_START', microtime(true));

if (file_exists($maintenance = __DIR__.'/../assya-app/storage/framework/maintenance.php')) {
    require $maintenance;
}

require __DIR__.'/../assya-app/vendor/autoload.php';

/** @var Application $app */
$app = require_once __DIR__.'/../assya-app/bootstrap/app.php';
$app->usePublicPath(__DIR__);

$app->handleRequest(Request::capture());
'@
[System.IO.File]::WriteAllText((Join-Path $PublicStageDir 'index.php'), ($SharedHostingIndexPhp -replace "`r`n", "`n"), $Utf8NoBom)

Write-Host '=== 5. Ekspor Dump Database SQL (Opsional untuk phpMyAdmin) ===' -ForegroundColor Cyan
$Mysqldump = Get-ChildItem 'C:\laragon\bin\mysql' -Filter 'mysqldump.exe' -Recurse -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
if (-not $Mysqldump) {
    $Cmd = Get-Command mysqldump -ErrorAction SilentlyContinue
    if ($Cmd) { $Mysqldump = $Cmd.Source }
}
$SqlOut = Join-Path $ReleaseDir '3-database-assya_erp.sql'
if ($Mysqldump) {
    try {
        & $Mysqldump -h 127.0.0.1 -P 3306 -u root --single-transaction --routines --triggers assya_erp > $SqlOut 2>$null
        if ((Test-Path $SqlOut) -and ((Get-Item $SqlOut).Length -gt 0)) {
            $SqlRaw = Get-Content $SqlOut -Raw
            $SqlClean = ($SqlRaw -replace '/\*!\d+\s+DEFINER\s*=\s*[^*]+\*/\s*', '') -replace "`r`n", "`n"
            [System.IO.File]::WriteAllText($SqlOut, $SqlClean, $Utf8NoBom)
            Write-Host "SQL dump berhasil dibuat: $SqlOut" -ForegroundColor Green
        } else {
            Remove-Item $SqlOut -ErrorAction SilentlyContinue
            Write-Warning 'MySQL lokal tidak merespons atau kosong; lewati SQL dump otomatis (gunakan php artisan migrate saat deploy atau nyalakan Laragon terlebih dahulu).'
        }
    } catch {
        Write-Warning "Gagal membuat SQL dump otomatis: $_"
    }
}

# Hapus .env terlebih dahulu? Tidak, .env baru sudah disiapkan tanpa BOM; salin .htaccess & dotfiles juga terbawa
Write-Host '=== 6. Membuat Arsip ZIP Siap Upload ===' -ForegroundColor Cyan
$AppZip = Join-Path $ReleaseDir '1-assya-app.zip'
$PubZip = Join-Path $ReleaseDir '2-public_html.zip'
if (Test-Path $AppZip) { Remove-Item $AppZip -Force }
if (Test-Path $PubZip) { Remove-Item $PubZip -Force }
[System.IO.Compression.ZipFile]::CreateFromDirectory($AppStageDir, $AppZip)
[System.IO.Compression.ZipFile]::CreateFromDirectory($PublicStageDir, $PubZip)

Write-Host ''
Write-Host 'SELESAI! Paket produksi siap diunggah di:' -ForegroundColor Green
Write-Host "  - $AppZip"
Write-Host "  - $PubZip"
if (Test-Path $SqlOut) { Write-Host "  - $SqlOut" }
Write-Host 'Ikuti panduan langkah demi langkah pada DEPLOYMENT.md.' -ForegroundColor Yellow

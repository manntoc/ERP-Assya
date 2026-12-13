# Assya Clinic & Veterinary ERP

Platform manajemen klinik dan layanan veteriner multi-tenant & multi-cabang yang dirancang secara *clean-room* dari hasil Reverse Engineering (Fase 1) dan Arsitektur Sistem (Fase 2).

## Struktur Direktori

- `KRELOSES-REVERSE-ENGINEERING/` — Dokumentasi Arsitektur Fase 2 (`12-SYSTEM-SPECIFICATION`, `13-DATABASE-ARCHITECTURE`, `14-API-SPECIFICATIONS`, `15-UI-UX-DESIGN-SYSTEM`) + `MASTER_PROGRESS.md`.
- `backend/` — **Laravel 11** Modular Monolith API (`app/Domains/{IAM,LOC,CRM,SVC,INV,PRM,CAL,FIN,INT}`) dengan migrasi **MySQL 8.0**, JWT + RBAC middleware, dan PHPUnit Feature Tests.
- `frontend/` — **React 19 + TypeScript + Vite + TailwindCSS 4** SPA dengan sistem desain *Assya Clinical UI* (`Ctrl+K` Command Palette, Dashboard 6 KPI, Kalender Resource, Live Queue Board + Mode TV, Klien & Pasien 360°, Produk & Masking HPP, serta Kasir POS).

## Menjalankan Secara Lokal (Laragon + MySQL 8.0)

### 1. Database MySQL
1. Jalankan MySQL di Laragon (`Start All` atau nyalakan service MySQL 8.0).
2. Buat database `assya_erp`:
   ```sql
   CREATE DATABASE IF NOT EXISTS assya_erp CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   ```
3. Jalankan migrasi dan seeder demo:
   ```powershell
   cd backend
   php artisan migrate --seed
   php artisan serve --port=8000
   ```

### 2. Frontend React + Vite
```powershell
cd frontend
pnpm dev
```
Buka `http://localhost:5173`. Klik **Hubungkan API** dan masuk menggunakan akun demo seeder:
- **Kode Tenant:** `assya-clinic`
- **Email:** `admin@assya.id` (Owner) atau `rina@assya.id` (Veterinarian)
- **Password:** `AssyaDemo!2026`

## Menjalankan Pengujian Otomatis

```powershell
# Backend PHPUnit Feature Tests (SQLite in-memory)
cd backend
php artisan test

# Frontend TypeScript & Vite Production Build
cd frontend
pnpm run build
```

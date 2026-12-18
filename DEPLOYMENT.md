# Assya Clinic & Veterinary ERP — Panduan Produksi & Upload ke Shared Hosting

Panduan ini disusun untuk men-deploy **Assya ERP** (Laravel 11 API + React 19 SPA + MySQL 8.0) ke layanan **Shared Hosting** (cPanel, Hostinger hPanel, Niagahoster, Rumahweb, DirectAdmin, atau Plesk) **dengan atau tanpa akses SSH**.

---

## 1. Arsitektur Aman di Shared Hosting

Pada shared hosting, folder aplikasi Laravel **tidak boleh** diletakkan di dalam `public_html` agar file `.env` (berisi password database & `APP_KEY`) dan `storage/` aman dari akses publik:

```text
/home/<username-hosting>/
├── assya-app/               <-- Hasil ekstrak 1-assya-app.zip (di luar public_html)
│   ├── app/
│   ├── bootstrap/
│   ├── config/
│   ├── database/
│   ├── routes/
│   ├── storage/             <-- Writable (755 / 775)
│   ├── vendor/              <-- Sudah --no-dev --optimize-autoloader
│   ├── artisan
│   └── .env                 <-- Konfigurasi DB & domain produksi
└── public_html/             <-- Hasil ekstrak 2-public_html.zip (Domain Utama)
    ├── assets/              <-- Bundle JS/CSS produksi Vite
    ├── index.html           <-- Frontend React SPA
    ├── index.php            <-- Sudah diarahkan ke ../assya-app/
    ├── .htaccess            <-- Rewrite API/SPA + proteksi dotfiles
    ├── favicon.ico
    └── robots.txt
```

> **Catatan Subdomain (`erp.klinik-anda.id`):** Jika ingin menaruh aplikasi pada subdomain (misal document root berada di `/home/<username>/erp.klinik-anda.id/`), ekstrak `1-assya-app.zip` tetap ke `/home/<username>/assya-app/` dan ekstrak `2-public_html.zip` ke `/home/<username>/erp.klinik-anda.id/`. Karena keduanya sama-sama berada 1 level di bawah `/home/<username>/`, path `../assya-app/` di `index.php` langsung cocok tanpa mengubah kode.

---

## 2. Langkah 1 — Siapkan Paket Produksi di Komputer Lokal

Pastikan MySQL Laragon menyala dan database `assya_erp` berisi skema terbaru (`php backend\artisan migrate --force`). Lalu jalankan skrip packaging:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\prepare-shared-hosting.ps1
```

Skrip ini otomatis melakukan:
1. Build frontend produksi (`pnpm --dir frontend run build` $\to$ `tsc -b && vite build`).
2. Menyiapkan folder `release-shared-hosting/assya-app/` dengan `composer install --no-dev --optimize-autoloader` (tanpa mengganggu folder lokal Anda).
3. Membuat file `.env` produksi awal lengkap dengan `APP_KEY` acak 32-byte baru.
4. Menyusun `release-shared-hosting/public_html/` beserta `index.php` khusus shared hosting (`$app->usePublicPath(__DIR__)`) dan `.htaccess`.
5. Mengekspor dump SQL **`release-shared-hosting/3-database-assya_erp.sql`** (jika MySQL lokal sedang aktif).
6. Menghasilkan arsip siap unggah:
   - `release-shared-hosting/1-assya-app.zip`
   - `release-shared-hosting/2-public_html.zip`
   - `release-shared-hosting/3-database-assya_erp.sql`

---

## 3. Langkah 2 — Buat Database & Import Data di Shared Hosting

1. Masuk ke **cPanel / hPanel** hosting Anda.
2. Buka menu **MySQL® Databases** (atau **Databases**):
   - Buat database baru, contoh: `u1234567_assya_erp`.
   - Buat user MySQL baru, contoh: `u1234567_assya_user`, dengan password kuat.
   - **Add User To Database** $\to$ centang **ALL PRIVILEGES** $\to$ klik **Make Changes**.
   - Catat **Nama Database**, **Username**, **Password**, dan **DB Host** (umumnya `localhost`).
3. **Jika TIDAK punya SSH**, import skema database lewat **phpMyAdmin**:
   - Buka **phpMyAdmin** dari panel hosting.
   - Klik nama database `u1234567_assya_erp` di sebelah kiri.
   - Buka tab **Import** $\to$ pilih **`3-database-assya_erp.sql`** $\to$ klik **Import / Go**.
   *(Jika Anda punya akses SSH dan ingin migrasi bersih tanpa data demo, Anda boleh melewati import SQL ini dan menjalankan `php artisan migrate --force` di Langkah 6).*

---

## 4. Langkah 3 — Upload & Ekstrak File via File Manager

1. Buka **File Manager** di cPanel / hPanel.
2. Masuk ke direktori root akun Anda (`/home/<username>/`, satu tingkat **di atas** `public_html`):
   - Buat folder baru bernama **`assya-app`**.
   - Masuk ke dalam `/home/<username>/assya-app/`.
   - Klik **Upload** $\to$ unggah **`1-assya-app.zip`** $\to$ setelah selesai, klik kanan file zip $\to$ **Extract** ke folder `/home/<username>/assya-app/`.
   - Hapus file `1-assya-app.zip` setelah berhasil diekstrak.
3. Sekarang buka folder **`public_html`** (atau folder document root subdomain Anda, misal `erp.klinik-anda.id`):
   - Pastikan tidak ada file lama (`default.php` atau `index.html` bawaan hosting); hapus jika ada.
   - Klik **Upload** $\to$ unggah **`2-public_html.zip`** $\to$ klik kanan $\to$ **Extract** langsung di `public_html`.
   - Pastikan **Show Hidden Files (dotfiles)** aktif di *Settings* File Manager, lalu verifikasi bahwa file **`.htaccess`** sudah ada di dalam `public_html`.
   - Hapus file `2-public_html.zip`.

---

## 5. Langkah 4 — Sesuaikan File `.env` Produksi & Izin Folder

1. Di File Manager, buka `/home/<username>/assya-app/` (pastikan *Show Hidden Files* aktif).
2. Klik kanan file **`.env`** $\to$ **Edit** dan sesuaikan nilai berikut:
   ```dotenv
   APP_ENV=production
   APP_DEBUG=false
   APP_URL=https://erp.klinik-anda.id

   DB_CONNECTION=mysql
   DB_HOST=localhost
   DB_PORT=3306
   DB_DATABASE=u1234567_assya_erp
   DB_USERNAME=u1234567_assya_user
   DB_PASSWORD=PASSWORD_MYSQL_YANG_DIBUAT_TADI

   SESSION_SECURE_COOKIE=true
   ```
   > **Penting:** Pastikan `APP_KEY` tidak kosong (`base64:...` sudah otomatis dibuat oleh skrip packaging). JWT API menggunakan `APP_KEY` untuk tanda tangan token autentikasi.
3. **Atur Hak Akses (Permissions):**
   - Pada `/home/<username>/assya-app/storage` dan semua subfoldernya $\to$ set permission **755** (atau **775** jika web server berjalan dengan user terpisah).
   - Pada `/home/<username>/assya-app/bootstrap/cache` $\to$ set permission **755** (atau **775**).

---

## 6. Langkah 5 — Atur Versi PHP & Ekstensi di Hosting

1. Buka **Select PHP Version** / **MultiPHP Manager** di cPanel / hPanel.
2. Pilih versi **PHP 8.2** atau **PHP 8.3** (wajib minimal PHP 8.2 untuk Laravel 11) untuk domain/subdomain Anda.
3. Aktifkan ekstensi PHP berikut (biasanya sudah aktif secara default):
   - `pdo_mysql`, `mysqli`, `mbstring`, `openssl`, `tokenizer`, `json`, `ctype`, `xml`, `fileinfo`, `curl`, `zip`.
4. Aktifkan SSL/HTTPS (**SSL/TLS Status $\to$ Run AutoSSL** atau **Let's Encrypt**) dan aktifkan opsi **Force HTTPS Redirect**.

---

## 7. Langkah 6 — Optimasi Opsional (Jika Tersedia SSH / Terminal cPanel)

Jika paket hosting menyediakan fitur **Terminal** atau **SSH**, jalankan perintah berikut:

```bash
cd ~/assya-app

# Jika belum import SQL via phpMyAdmin:
php artisan migrate --force
# Opsional (jika ingin data awal demo Klinik Assya):
php artisan db:seed --force

# Buat cache produksi & symlink storage
php artisan config:cache
php artisan route:cache
php artisan storage:link
```

> **Catatan tentang `storage:link` tanpa SSH:** Jika hosting menonaktifkan fungsi `symlink()`, **Anda tidak perlu khawatir**. File [`backend/routes/web.php`](backend/routes/web.php) sudah dilengkapi route aman `/storage/{path}` untuk menyajikan foto pasien & struk pengeluaran langsung dari `assya-app/storage/app/public/` dengan proteksi path traversal.

---

## 8. Langkah 7 — Pengujian Pasca-Upload (*Smoke Test Checklist*)

Buka domain produksi Anda (`https://erp.klinik-anda.id`) dan pastikan seluruh poin di bawah berjalan:

- [ ] **Health Check Laravel:** Akses `https://erp.klinik-anda.id/up` $\to$ mengembalikan status hijau Laravel `Application up`.
- [ ] **Frontend SPA:** Membuka `https://erp.klinik-anda.id/` menampilkan **Assya Clinic & Veterinary ERP** tanpa error console (cek DevTools *Network* bahwa asset JS/CSS termuat HTTP `200`).
- [ ] **Deep-Link Routing:** Akses `https://erp.klinik-anda.id/#/Product/List` dan `https://erp.klinik-anda.id/#/Calendar/patientQueue/scheduled` langsung membuka modul terkait.
- [ ] **Autentikasi API Live:** Klik **Hubungkan API**, masukkan Kode Tenant, Email, & Password $\to$ indikator header berubah menjadi **`API Live (MySQL)`**.
- [ ] **Upload & Gambar:** Coba unggah foto pasien atau struk pengeluaran dan pastikan gambar tampil (`HTTP 200` via `/storage/...`).
- [ ] **Keamanan `.env`:** Coba akses `https://erp.klinik-anda.id/.env` $\to$ harus ditolak (`403 Forbidden` atau tidak ditemukan karena `.env` berada di luar `public_html`).
- [ ] **Ganti Password Demo (jika memakai data seed awal):** Segera ubah password `admin@assya.id` dan nonaktifkan akun staf demo jika tidak digunakan.

---

## 9. Pemecahan Masalah Umum di Shared Hosting

| Gejala | Penyebab Umum | Solusi Cepat |
|---|---|---|
| **Halaman `/api/v1/...` 404 Not Found** | File `.htaccess` tidak ikut terunggah atau tersembunyi | Aktifkan *Show Hidden Files* di File Manager dan pastikan `.htaccess` berada di `public_html`. |
| **HTTP 500 saat buka `/` atau `/api/v1/auth/login`** | `APP_KEY` kosong, `vendor/` rusak, atau permission `storage/` belum writable | Pastikan `APP_KEY=base64:...` terisi di `.env`, PHP >= 8.2 aktif, & set permission `storage/` ke `755`/`775`. Cek log di `~/assya-app/storage/logs/laravel.log`. |
| **`SQLSTATE[HY000] [1045]`** | Username/password/host DB pada `.env` salah | Cek ulang kredensial di cPanel **MySQL Databases**; coba ganti `DB_HOST=127.0.0.1` jika `localhost` gagal. |
| **Login berhasil lalu token ditolak (`401`)** | Header `Authorization` diblokir Apache CGI/FastCGI | Sudah ditangani di `.htaccess` (`E=HTTP_AUTHORIZATION:%{HTTP:Authorization}`), pastikan blok `RewriteCond` tidak terhapus. |
| **Upload gagal (`Permission denied`)** | Subfolder `storage/app/public/uploads` belum ada atau readonly | Buat folder `uploads` di `~/assya-app/storage/app/public/` dan ubah permission ke `755`. |

---

## 10. Pengembangan Lokal (Laragon + Vite)
Untuk menjalankan ulang di komputer lokal Laragon:
```powershell
# Terminal 1 (Backend API)
Set-Location backend; php artisan serve --host=127.0.0.1 --port=8000

# Terminal 2 (Frontend Vite HMR)
pnpm --dir frontend dev --host 127.0.0.1 --port 5173
```
Kredensial demo lokal (`DatabaseSeeder`): Tenant `assya-clinic` | Owner `admin@assya.id` / `AssyaDemo!2026` | Dokter `rina@assya.id` / `AssyaDemo!2026`.

---

## 11. Auto-Deploy Pembaruan via GitHub Actions (FTPS — Tanpa SSH)

Workflow otomatis sudah tersedia di [`.github/workflows/deploy-shared-hosting.yml`](.github/workflows/deploy-shared-hosting.yml). Setiap kali Anda melakukan `git push` ke branch `main` (atau menjalankan tombol **Run workflow** di tab Actions GitHub), GitHub Actions otomatis melakukan build Vite + Composer `--no-dev`, lalu mengunggah perubahannya ke cPanel lewat **FTPS** tanpa menimpa `.env` maupun `storage/` produksi.

### A. Buat Akun FTP Khusus di cPanel Rumahweb
1. Masuk ke **cPanel** $\to$ buka menu **FTP Accounts**.
2. Isi form *Add FTP Account*:
   - **Log In:** misal `autodeploy` (username lengkap menjadi `autodeploy@domain-anda.com`).
   - **Password:** buat password acak yang kuat.
   - **Directory:** **kosongkan bagian isian path** agar mengarah langsung ke root home `/home/assc7155/` (sehingga bisa menulis ke `public_html/` sekaligus `assya-app/`).
   - **Quota:** `Unlimited`.
3. Klik **Create FTP Account**, lalu catat **FTP Server**, **FTP Username**, dan **FTP Password**.

### B. Simpan Secrets di Repository GitHub
1. Buat repository baru (disarankan **Private**) di GitHub.
2. Di halaman repository GitHub, buka **Settings $\to$ Secrets and variables $\to$ Actions $\to$ New repository secret**, lalu tambahkan:
   - `FTP_SERVER` : contoh `ftp.domain-anda.com` (atau server cPanel, misal `cartenz.iixcp.rumahweb.net`)
   - `FTP_USERNAME` : contoh `autodeploy@domain-anda.com`
   - `FTP_PASSWORD` : password akun FTP pada langkah A
   - *(Opsional jika memakai subdomain)* `FTP_PUBLIC_DIR` : `./erp.domain-anda.com/` (jika tidak diisi otomatis memakai `./public_html/`)
   - *(Opsional)* `FTP_APP_DIR` : default otomatis `./assya-app/`

### C. Hubungkan Repo Lokal & Push Pertama Kali
Jalankan perintah berikut di terminal root `c:\laragon\www\project-assya`:
```powershell
git branch -M main
git remote add origin https://github.com/USERNAME_GITHUB/NAMA_REPO.git
git push -u origin main
```
Setelah `git push`, pantau tab **Actions** di GitHub. Setiap `git push` ke `main` berikutnya akan otomatis membangun dan memperbarui aplikasi produksi Anda di cPanel.

> **Catatan Perubahan Database di Masa Depan:** Jika ada update yang menambahkan migrasi database baru (`backend/database/migrations/*.php`), workflow FTPS memperbarui file kode secara otomatis, lalu Anda cukup mengimpor perubahan skema SQL via **phpMyAdmin**.
> - Untuk upgrade dari deploy awal (Fase 34) menuju Fase 35–38 (Refresh Token, Branding Klinik, Gateway Messaging & Reminder, SATUSEHAT OAuth2, dan Idempotency Keys), cukup impor file **`backend/database/sql/upgrade-fase35-38-cpanel.sql`** di tab **Import** atau **SQL** phpMyAdmin (aman & idempoten untuk MySQL 8.0 maupun MariaDB).
> - Untuk upgrade ke **Fase 39–41 (Jalur 2, 3, 5 + Inpatient Core Suite Poin 1–6: Peta Kandang Visual, Sterilisasi, Auto-Billing Kandang & Stok FEFO, Standing Orders MAR & Ward Nurse Station, Kalkulator Infus/RER/Dosis, Operan SBAR, Laporan Harian WA + Portal, Paket Pemulangan & Resume Medis, Kartu Vaksinasi, Portal Pemilik Hewan, WhatsApp 2-Arah, Stock Opname, Transfer Cabang & Storage S3/R2)**, cukup impor **satu file gabungan** **`backend/database/sql/upgrade-fase39-cpanel.sql`** (identik dengan `release-shared-hosting/7-migrasi-fase39-sql.sql`) melalui phpMyAdmin.
> - Workflow FTPS pada `.github/workflows/deploy-shared-hosting.yml` juga telah dilengkapi penjaga otomatis yang mempertahankan blok **MultiPHP Manager (`AddHandler`)** di `/public_html/.htaccess` cPanel agar versi PHP 8.2/8.3 tidak ter-reset saat auto-deploy.
> - *(Opsional)* Aktifkan **Cron Jobs** di cPanel setiap jam untuk pengingat otomatis & auto-billing sewa kandang harian:
>   `0 * * * * /usr/local/bin/php /home/<username>/assya-app/artisan assya:send-reminders >/dev/null 2>&1`
>   `5 * * * * /usr/local/bin/php /home/<username>/assya-app/artisan assya:accrue-inpatient-charges >/dev/null 2>&1`


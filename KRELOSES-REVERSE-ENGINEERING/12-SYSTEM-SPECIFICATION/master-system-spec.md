# Master System Specification — Assya Clinic & Veterinary ERP (Clean-Room Architecture)

**Versi Dokumen:** 1.0.0  
**Tanggal:** 2026-12-07  
**Status:** Baseline Fase 2 (Milestone 2.1)  
**Sumber Referensi:** Hasil Reverse Engineering Fase 1 (`01-PRODUCT-DISCOVERY` s/d `11-REPORTING-AND-SWEETPEW-MODULE`)

---

## 1. Visi & Ruang Lingkup Sistem

**Assya Clinic & Veterinary ERP** adalah platform manajemen operasional klinik dan layanan perawatan (termasuk klinik hewan/veteriner, grooming, penginapan/boarding, apotek, dan layanan konsultasi medis) berbasis multi-tenant dan multi-cabang. Sistem ini dirancang secara **clean-room** dari temuan Fase 1 untuk mengatasi keterbatasan arsitektur lama (monolitik berbasis hash/legacy MVC, pemisahan identitas klien vs pasien yang kabur, antrean yang gagal inisialisasi, serta ketiadaan transparansi audit dan model stok per batch/lokasi).

### 1.1 Tujuan Arsitektural Utama

1. **Modular Monolith dengan Batas Domain Tegas:** Memisahkan 9 Bounded Context agar mudah berevolusi menjadi layanan terdistribusi tanpa ketergantungan sirkular antar tabel.
2. **Keamanan & Privasi Data Medis/Keuangan:** Isolasi multi-tenant ketat (`tenant_id`), RBAC granular per modul/aksi + pembatasan kepemilikan booking (*own-booking scope*), enkripsi/pembatasan visibilitas HPP (*cost price*), serta kontrol ketat atas resep dan zat psikotropika.
3. **Integritas Finansial & Inventaris Real-Time:** Semua pergerakan stok dicatat sebagai *immutable ledger* per lokasi & batch/kedaluwarsa; seluruh transaksi penjualan, deposit, nota kredit, pajak (SST/PPN), komisi, dan pengeluaran memakai presisi desimal deterministik (`NUMERIC(18,2)`).
4. **Pengalaman Pengguna Modern & Responsif:** Menggantikan struktur indeks lama yang tersebar dengan navigasi terpadu, *Command Palette / Quick Create*, kalender & papan antrean real-time berbasis WebSocket/SSE, dan dasbor analitik yang jelas rumusnya.

---

## 2. Konsolidasi Kapabilitas Fungsional (Dari Fase 1 ke Desain Baru)

Tabel berikut memetakan seluruh 13 area menu yang ditemukan di Fase 1 (`01-PRODUCT-DISCOVERY/navigation-inventory.md`) ke kapabilitas fungsional sistem baru beserta peningkatan desain clean-room.

| No | Area Fase 1 | Modul / Bounded Context Baru | Kapabilitas Inti | Peningkatan Clean-Room atas Sistem Lama |
|---|---|---|---|---|
| 1 | **Beranda** (`/Home/`) | Dashboard & Workspace (`INT` + agregasi read-model) | 6 KPI utama (Booking, Total Penjualan, Klien Baru, Tingkat Booking Ulang, Retensi Klien, Rata-rata Penjualan), grafik komparasi periode, donat kategori booking & grup pelaporan, tab *Upcoming Bookings*, *Quick Learning*, *Recent Activities*, *Announcements*. | Definisi rumus KPI eksplisit, periode pembanding (*YoY/MoM/Previous Period*) terlabel jelas, filter tanggal & lokasi persisten per pengguna, *Activity Feed* terhubung langsung ke `audit_logs`. |
| 2 | **Kalender** (`/Calendar/`) | Calendar & Booking (`CAL`) | Tampilan Hari/Minggu/Bulan/Resource (Staf & Fasilitas), filter EventType/Staf/Fasilitas/Status, *Waiting List*, *Bulk Edit*, panel samping *Antrean Pasien*, buffer waktu sebelum/sesudah booking. | Mesin deteksi konflik jadwal (staf + fasilitas + tanggal tutup lokasi) secara atomik di backend, *state machine* status booking eksplisit, serta sinkronisasi real-time ke Antrean. |
| 3 | **Pusat Pesan** (`/MessageHub/`) | Calendar & Messaging (`CAL`) | Folder *Inbox, Starred, Important, Customer, Partner, Sent, Drafts, All*, pencarian, template pesan, pengiriman otomatis pengingat booking & kedaluwarsa paket. | Abstraksi multi-channel terpadu (`IN_APP`, `EMAIL`, `SMS`, `WHATSAPP`) dengan status pengiriman (`QUEUED`, `SENT`, `DELIVERED`, `FAILED`) dan retry queue. |
| 4 | **Klien** (`/Customer/`) | Client, Patient & CRM (`CRM`) | Profil Klien (Perorangan/Bisnis), *No. Catatan*, Grup Klien/Pelaporan (`Standard`, `VIP`, `VVIP`), Sub-Akun / Pasien (hewan/subjek klinis), Templat Klien dinamis, Registrasi Mandiri (QR/web), Penggabungan Duplikat, Deposit/Credit Balance. | Memisahkan tabel `customers` (pembayar/pemilik) dengan `customer_sub_accounts` (pasien/hewan dengan `species`, `breed`, `gender`, `dob`, `satusehat_ihs_id`), serta alur *Merge* ber-preview konflik dan audit permanen. |
| 5 | **Staf** (`/Staff/`) | Identity, Access & Organization (`IAM`) | Profil Staf, jadwal jam kerja, batas booking/hari, layanan yang dikuasai, lokasi penugasan, Persetujuan Cuti & saldo cuti, Persetujuan Timesheet (termasuk QR Timesheet), Penilaian Tahunan, Security Groups & Access Control. | Pemisahan bersih antara `users` (kredensial login JWT) dan `staff_profiles` (atribut HR & jadwal), matriks izin RBAC deterministik (`resource:action:scope`), dan histori perubahan izin tercatat di `audit_logs`. |
| 6 | **Promosi** (`/Promotion/`) | Promotion & Marketing (`PRM`) | Diskon (*Per Order* / *Per Item*), Paket Promosi (*Service* / *Product*), Kebijakan Paket, Mitra (*Partners*), *News Feed / Articles*, Pengingat Kedaluwarsa Paket. | Mengisi kekosongan *Promotion Dashboard* dengan metrik penebusan diskon & paket aktif, aturan *stacking* dan prioritas diskon yang deterministik, serta masa berlaku & kuota sesi terukur. |
| 7 | **Servis** (`/Service/`) | Service & Clinical Care (`SVC`) | Katalog Servis & Kelas, Pohon Kategori bertingkat (*parent-child*, mis. `Operasi > FRAKTUR`), Rencana Perawatan (*Treatment Plan* & *Diagnosis*), Langganan (*Subscriptions*), Kebijakan & Consent Form, Templat field tambahan, Buffer Time, Impor Massal. | Keterkaitan eksplisit `TreatmentPlan` ke item Servis/Produk & catatan klinis SOAP; penghitungan durasi + buffer otomatis saat booking; impor massal dengan validasi dry-run & log error per baris. |
| 8 | **Produk** (`/Product/`) | Product & Inventory (`INV`) | Katalog Produk (*Standard* / *Group*), SKU & Barcode, Kategori pohon, Bundel (*Regular*, *Obat Racik*, *Bundel Servis*), Harga Bertingkat (*Volume Pricing* per grup produk/klien), Pengisian Stok (*Restock*), Suplier, Mitra Pengiriman, Resep & Psikotropika, Kontrol akses HPP. | Stok dipisah per `location_id` & `product_batches` (batch/expiry/FEFO), seluruh mutasi stok melalui `stock_ledger_entries`, dukungan tanda tangan digital staf pada resep & pelaporan psikotropika. |
| 9 | **Lokasi** (`/Location/`) | Location, Facility & Queue (`LOC`) | Cabang/Lokasi, Fasilitas berkapasitas terbatas (ruang inap/alat), Tanggal Tutup (libur lokasi/fasilitas), QR Timesheet dinamis (rotasi token), Konfigurasi Sistem Antrean, Data Statis. | Token QR Timesheet bertanda tangan (*signed time-bound QR*) untuk mencegah pemalsuan absensi; validasi kapasitas fasilitas pada pemesanan; papan antrean aktif bebas *deadlock*. |
| 10 | **Keuangan** (`/Sale/`) | Finance, Billing & Accounting (`FIN`) | Penawaran (*Quotation*), Penjualan/Invoice, Pembayaran & Saldo Terutang, Nota Kredit (*Credit Note*), Pengeluaran Klinik (5 status + berulang), Komisi Staf & Referral, Tarif & Pemetaan Pajak (SST/PPN), Ekspor Akuntansi. | Siklus dokumen terkunci (*Quotation -> Sale Invoice -> Payment / Credit Note / Refund*), pembukuan multi-pembayaran & pemakaian deposit, pemetaan pajak per item/lokasi, dan persetujuan pengeluaran berjenjang. |
| 11 | **Antrean** (`/Queue/Board`) | Location, Facility & Queue (`LOC`) | Papan antrean pasien/pelanggan multi-tahap (Menunggu, Dipanggil, Konsultasi, Pembayaran, Selesai), panggilan suara/layar, integrasi panel samping Kalender. | State machine antrean real-time (`WAITING -> CALLED -> IN_SERVICE -> READY_FOR_PAYMENT -> COMPLETED / SKIPPED`) berbasis database + event stream agar tidak pernah tersangkut pada splash screen. |
| 12 | **Laporan** (`/Report/`) | Reporting & Analytics (`INT`) | 9 kelompok laporan (Frequently Used, Bookings, Customers, Deposit, Expenses, Products, Sales, Service, Staff) — mencakup `Daily reconciliation`, `Daily audit`, `SST filing`, `Batches`, `Expiry`, `Prescription book`, `Psychotropic substances`, `Satusehat integration`. | Katalog laporan deklaratif dengan filter terstandar, RBAC per laporan (memblokir HPP/psikotropika bagi role non-berwenang), dan ekspor asinkron (`CSV`, `XLSX`, `PDF`) yang diaudit. |
| 13 | **Sweetpew** (`/Sweetpew/`) | External Integrations (`INT`) | Pengelolaan toko/kanal storefront eksternal (`Store`, `Status`, `Progress`, `Web Link`, `Actions`) dan sinkronisasi booking dari kanal eksternal (`ShowSweetpewBookings`). | Didefinisikan sebagai *Plugin/Channel Connector* dengan status koneksi, log sinkronisasi idempoten, dan Webhook API terautentikasi. |

---

## 3. Arsitektur Tingkat Tinggi (High-Level Architecture)

```text
+-------------------------------------------------------------------------+
|                        CLIENT CHANNELS (Web / Kiosk / QR)               |
|  Admin SPA  |  Queue Display TV  |  Self-Reg Kiosk  |  Sweetpew / Web   |
+-------------------------------------------------------------------------+
                                    |
                            HTTPS / WSS (JSON)
                                    v
+-------------------------------------------------------------------------+
|                    API GATEWAY & SECURITY LAYER                         |
|  JWT Auth  |  Tenant Resolver  |  RBAC & Scope Guard  |  Rate Limiter   |
+-------------------------------------------------------------------------+
                                    |
+-------------------------------------------------------------------------+
|                    MODULAR MONOLITH APPLICATION CORE                    |
|                                                                         |
|  +---------+  +---------+  +---------+  +---------+  +---------------+  |
|  |   IAM   |  |   LOC   |  |   CRM   |  |   SVC   |  |      INV      |  |
|  +---------+  +---------+  +---------+  +---------+  +---------------+  |
|  +---------+  +---------+  +---------+  +---------------------------+  |
|  |   PRM   |  |   CAL   |  |   FIN   |  |    INT (Report/Sync)      |  |
|  +---------+  +---------+  +---------+  +---------------------------+  |
|                                                                         |
|              In-Process Event Bus (Outbox Pattern -> Async Jobs)        |
+-------------------------------------------------------------------------+
           |                                                 |
           v                                                 v
+-------------------------------+       +---------------------------------+
|   PostgreSQL 16+ (Primary)    |       |  Redis + Object Storage (S3)    |
|   UUID PK, ACID, RLS/Tenant   |       |  Queue PubSub, Cache, Media     |
+-------------------------------+       +---------------------------------+
```

---

## 4. Kebutuhan Non-Fungsional (NFR)

1. **Multi-Tenancy & Isolasi Data:** Setiap tabel bisnis utama memiliki `tenant_id UUID NOT NULL` yang diindeks dan ditegakkan di lapisan aplikasi (dan siap untuk PostgreSQL Row-Level Security).
2. **Keamanan & Kepatuhan Privasi:**
   - Autentikasi JWT (*Access Token* berumur pendek 15 menit + *Refresh Token* rotasi tersimpan hash).
   - Data sensitif (catatan klinis, resep psikotropika, harga pokok produk, gaji/kompensasi staf) hanya dapat diakses oleh role yang memiliki izin eksplisit.
   - Seluruh perubahan izin (`AccessControl`), pengaturan modul (`Settings`), penggabungan klien (`CustomerMerge`), penyesuaian stok, nota kredit, dan ekspor laporan sensitif wajib menulis ke `audit_logs`.
3. **Konsistensi Transaksional & Konkurensi:**
   - Pemesanan slot kalender dan pengurangan stok batch menggunakan transaksi ACID dengan *row-level locking* (`SELECT ... FOR UPDATE`) atau *optimistic locking* (`version` column) untuk mencegah *double-booking* dan stok negatif ilegal.
   - Penomoran dokumen (Invoice, Quotation, Credit Note, Restock, Record No, Queue Token) dijamin unik per tenant/lokasi/hari melalui sequence atau generator atomik.
4. **Kinerja & Skalabilitas:**
   - Query daftar dan kalender ditargetkan `< 200 ms` p95 melalui indeks komposit `(tenant_id, location_id, ...)` dan soft-delete partial index `WHERE deleted_at IS NULL`.
   - Laporan agregat berat & ekspor file dijalankan via antrean tugas latar belakang agar tidak memblokir thread HTTP.
5. **Lokalisasi & Mata Uang:**
   - Default mata uang **IDR (`Rp`)** dengan presisi `NUMERIC(18,2)` untuk nilai uang dan `NUMERIC(14,4)` untuk kuantitas stok.
   - Semua stempel waktu disimpan dalam `TIMESTAMPTZ` (UTC) dan diformat sesuai `timezone` milik `tenants` / `locations` (default `Asia/Jakarta`).
6. **Integrasi Eksternal Terkelola (ACL):**
   - Integrasi **SATUSEHAT** (Kemenkes RI) dan **Sweetpew** diisolasi melalui *Anti-Corruption Layer* dengan pola *Transactional Outbox* dan *retry with exponential backoff*.

---

## 5. Resolusi Kesenjangan Fase 1 (Evidence Governance)

Pada Fase 1, beberapa area berstatus `UNKNOWN` atau `BLOCKED` demi menjaga privasi dan integritas sistem produksi. Desain Fase 2 menetapkan keputusan arsitektural baku untuk seluruh area tersebut:

| Area Fase 1 (`UNKNOWN` / `BLOCKED`) | Keputusan Clean-Room Fase 2 |
|---|---|
| `Customer` vs `Patient/Pet` & `Sub Akun` | Dipisahkan menjadi `customers` (entitas legal/pembayar/kontak) dan `customer_sub_accounts` (subjek klinis/hewan peliharaan/pasien). Satu `customer` dapat memiliki banyak `sub_accounts`. |
| `ServiceSettings` & `ProductSettings` (BLOCKED) | Dimodelkan eksplisit dalam tabel `service_settings` (buffer, wajib field klien, aturan booking, pengingat) dan `product_settings` (`require_click_to_view_cost`, `restrict_cost_to_security_groups`, `require_staff_signature_on_rx`). |
| `QR Timesheet` (BLOCKED) | Diimplementasikan sebagai `qr_attendance_tokens` (kode rotasi berkala per lokasi dengan TTL) yang divalidasi saat staf memindai untuk mencatat `staff_timesheets` (`clock_in_at`, `clock_out_at`). |
| `Queue Board` (`Initializing Queue ...` BLOCKED) | Dirancang ulang menjadi mesin status antrean deterministik (`queue_configs` + `queue_tokens`) yang sinkron dua arah dengan `appointments` dan `sales_invoices`. |
| `SecurityGroup / AccessControl` matriks izin | Dimodelkan sebagai `security_groups` + `security_group_permissions` (`module_key`, `resource_key`, `action`, `scope`: `ALL` / `OWN` / `LOCATION`) + `staff_own_booking_only` flag. |
| `Sweetpew` (HYPOTHESIS/UNKNOWN) | Dimodelkan sebagai konektor storefront eksternal (`sweetpew_connections`) dengan status, persentase progres sinkronisasi, tautan web, dan sumber booking `SWEETPEW` di kalender. |
| `Bulk Import` format file | Ditetapkan mendukung `CSV` dan `XLSX` dengan tahap *upload -> validate/preview -> commit*, serta tabel `bulk_import_jobs` dan `bulk_import_errors`. |

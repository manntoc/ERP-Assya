# Wireframe Specifications — Assya Clinic & Veterinary ERP

**Dokumen:** `15-UI-UX-DESIGN-SYSTEM/wireframe-specifications.md`  
**Tujuan:** Merancang ulang pengalaman antarmuka agar lebih cepat, terstruktur, dan bebas hambatan navigasi dibandingkan tata letak indeks bertingkat pada sistem lama yang diamati di Fase 1.

---

## 1. Perbandingan Optimasi UX (Sistem Lama vs Desain Baru)

| Aspek | Temuan Sistem Lama (Fase 1) | Optimasi Desain Baru (Fase 2) |
|---|---|---|
| **Navigasi Modul** | Halaman indeks `/Service/`, `/Product/`, `/Location/` hanya berisi daftar tautan ke subhalaman; butuh 2–3 klik untuk mencapai data. | **Collapsible Sidebar Rail** dikelompokkan dalam 4 klaster + **Top Sub-Nav Tabs** langsung di dalam modul. Klik modul langsung membuka daftar/workspace utama. |
| **Pencarian & Quick Create** | Pencarian `mega-search-input` dan menu petir terpisah. | **Unified Command Palette (`Ctrl+K`)** menggabungkan pencarian global (Klien/Pasien/SKU/Invoice) dan tombol **+ Quick Action**. |
| **Antrean Pasien** | `/Queue/Board` tertahan di splash `Initializing Queue ...`. | **Live Queue Board** terhubung ke WebSocket dengan *fallback polling*, mode Staf (drag/tombol panggil) dan mode **Layar TV Ruang Tunggu** (*full-screen*). |
| **Klien vs Pasien** | Sub-akun/hewan tercampur dalam form Klien panjang. | **Client 360 Workspace** dengan kartu Pemilik di kiri dan tab **Pasien / Hewan** terpisah beserta riwayat SOAP & resep per pasien. |

---

## 2. Global App Shell & Navigasi Terstruktur

```text
+-----------------------------------------------------------------------------------+
| [Logo Assya]  [Cabang: Klinik Pusat v]   [ Search / Quick Action (Ctrl+K)      ]  |
|                                          [Calendar] [Queue] [Bell(3)] [Dr. Rina v]|
+--------------+--------------------------------------------------------------------+
| NAV RAIL     | SUB-NAV TABS (Kontekstual sesuai modul aktif)                      |
|              |--------------------------------------------------------------------|
| OPERASIONAL  |                                                                    |
| - Beranda    |                                                                    |
| - Kalender   |                     MAIN WORKSPACE CANVAS                          |
| - Antrean    |                     (Max-width fluid, 24px padding)                |
| - Pesan (5)  |                                                                    |
|              |                                                                    |
| KLINIS & CRM |                                                                    |
| - Klien/Pasien                                                                    |
| - Servis     |                                                                    |
|              |                                                                    |
| INVENTARIS   |                                                                    |
| - Produk     |                                                                    |
| - Promosi    |                                                                    |
|              |                                                                    |
| BISNIS       |                                                                    |
| - Keuangan   |                                                                    |
| - Laporan    |                                                                    |
| - Staf & IAM |                                                                    |
| - Lokasi     |                                                                    |
| - Integrasi  |                                                                    |
+--------------+--------------------------------------------------------------------+
```

- **Location Switcher Permanen:** Berada di top bar kiri agar staf multi-cabang langsung tahu konteks lokasi aktif untuk Kalender, Antrean, Stok, dan Kasir.

---

## 3. Wireframe 1: Dashboard Beranda (`Beranda > Gambaran`)

Mempertahankan seluruh 5 tab Fase 1 (`Gambaran`, `Booking Mendatang`, `Pembelajaran Cepat`, `Aktivitas Terbaru`, `Pengumuman`) dengan penyempurnaan kejelasan rumus dan filter persisten:

```text
+-----------------------------------------------------------------------------------+
| Beranda                               [Cabang: Semua v] [Periode: 30 Hari Terakhir]|
| [Gambaran*] [Booking Mendatang] [Pembelajaran Cepat] [Aktivitas] [Pengumuman]     |
+-----------------------------------------------------------------------------------+
| +---------------------+ +---------------------+ +---------------------+           |
| | Booking             | | Total Penjualan     | | Klien Baru          |           |
| | 412   (+12.4% vs    | | Rp 148.500.000      | | 58    (+8.2% vs     |           |
| |       30h lalu)     | | (+15.1% vs lalu)    | |       30h lalu)     |           |
| +---------------------+ +---------------------+ +---------------------+           |
| +---------------------------------------------+ +-------------------------------+ |
| | Nilai Penjualan (Rp) — Saat Ini vs Lalu     | | Booking per Kategori          | |
| | [Grouped Bar Chart - Hover Tooltip]         | | (Donat: Konsultasi, Boarding, | |
| |                                             | |  Grooming, Operasi)           | |
| +---------------------------------------------+ +-------------------------------+ |
| +---------------------------------------------+ +-------------------------------+ |
| | Penjualan per Grup Pelaporan (Rp)           | | Metrik Retensi & Rata-rata    | |
| | (Donat: VVIP, VIP, Standard, Unidentified)  | | Rebook: 64% | Retensi: 78%    | |
| |                                             | | Avg Sale: Rp 360.436          | |
| +---------------------------------------------+ +-------------------------------+ |
+-----------------------------------------------------------------------------------+
```

- **Aturan Visibilitas RBAC:** Kartu `Total Penjualan`, `Rata-rata nilai penjualan`, dan grafik `Penjualan per Grup Pelaporan` otomatis disembunyikan apabila pengguna tidak memiliki izin `FIN.sale:READ`.

---

## 4. Wireframe 2: Kalender Resource, Waitlist & Panel Antrean

Mengoptimalkan kontrol FullCalendar yang teramati di Fase 1 (`H / M / B`, `EventType`, `Staf`, `FacilityUnit`, `Daftar Tunggu`, `Antrean Pasien`):

```text
+-----------------------------------------------------------------------------------+
| Kalender  [<] [Hari Ini] [>]  7 Des 2026     [Hari | Minggu* | Bulan | Resource]  |
| Filter: [Cabang v] [Staf v] [Fasilitas v] [Tipe v] [Toggles v]  [+ Waitlist] [+Buat]|
+----------------------------------------------------------------+------------------+
| TIME   | Dr. Rina (Poli 1)     | Dr. Budi (Bedah)  | Kandang A | ANTREAN HARI INI |
|--------|-----------------------|-------------------|-----------| (Collapsible)    |
| 09:00  | [CONFIRMED]           | [IN_PROGRESS]     | [BOARD]   | [A-012] Milo     |
|        | Milo (Kucing)         | Rocky (Anjing)    | Luna      | Menunggu -> [Pgl]|
|        | Konsultasi Umum       | Operasi Fraktur   | Rawat     |------------------|
| 09:30  | +buffer 10m           |                   | Inap      | [A-013] Coco     |
| 10:00  | [DRAFT] Slot Online   |                   |           | Di Poli 1        |
|        | (Sweetpew #SW-992)    |                   |           |------------------|
| 10:30  | [CLOSED / ISTIRAHAT]  |                   |           | DAFTAR TUNGGU(2) |
|        |                       |                   |           | - Bruno (Groom)  |
+----------------------------------------------------------------+------------------+
```

- **Slide-Over Booking Modal/Drawer:** Klik slot kosong langsung membuka drawer di kanan berisi pilihan *Klien -> Sub-Akun (Pasien) -> Servis -> Staf -> Fasilitas*, menampilkan peringatan real-time jika menyentuh `ClosedDate`, kapasitas fasilitas penuh, atau `daily_booking_limit` staf tercapai.

---

## 5. Wireframe 3: Papan Antrean Real-Time (`/queue`)

Menyediakan 2 mode tampilan untuk menyelesaikan kebuntuan papan antrean Fase 1:

1. **Mode Staf (Interactive Kanban Board):**
   - 4 kolom status: `Menunggu (WAITING)` | `Dipanggil (CALLED)` | `Sedang Dilayani (IN_SERVICE)` | `Siap Bayar (READY_FOR_PAYMENT)`.
   - Setiap kartu menampilkan `display_code` (`A-012`), nama pasien + spesies, nama pemilik, poli/layanan, dan waktu tunggu berjalan (*live timer*).
   - Tombol satu klik: `[Panggil Suara]`, `[Mulai Layani]`, `[Kirim ke Kasir]`, `[Lewati]`.
2. **Mode Layar Ruang Tunggu (TV Kiosk View):**
   - Panel kiri besar menampilkan nomor yang sedang dipanggil (`A-012 -> POLI 1`) dengan kontras tinggi dan notifikasi audio TTS; panel kanan menampilkan 6 antrean berikutnya.

---

## 6. Wireframe 4: Client & Patient 360 Workspace (`/customers/:id`)

Mengatasi form Klien yang terlalu panjang di Fase 1 dengan tata letak dua kolom:

- **Kolom Kiri (Ringkasan Klien & Dompet):** Nama, `No. Catatan`, Grup (`VIP`), Saldo Deposit/Kredit (`Rp 450.000`), Paket Sesi Aktif, Kontak Utama (WhatsApp/Email), dan tombol `[+ Tagih Invoice]` / `[Gabung Duplikat]`.
- **Kolom Kanan (Tab Terstruktur):**
  1. `Pasien / Sub-Akun` (Daftar kartu hewan/pasien; klik kartu membuka timeline **Catatan Klinis SOAP**, **Resep**, & **Rencana Perawatan**).
  2. `Riwayat Booking`
  3. `Keuangan (Invoice / Quote / Credit Note)`
  4. `Pengingat & Komunikasi` (terhubung ke Message Hub)
  5. `Field Kustom & Dokumen (Foto/Video)`

---

## 7. Wireframe 5: Kasir / Sales Invoice Split-Screen & Resep Psikotropika

```text
+---------------------------------------------------+-------------------------------+
| INVOICE #INV-2026-0891 (UNPAID)                   | RINGKASAN & PEMBAYARAN        |
| Klien: Andi Wijaya (VIP) | Pasien: Milo           |                               |
|---------------------------------------------------| Subtotal      Rp   650.000,00 |
| Item                    Qty   Harga      Total    | Diskon Item  -Rp    50.000,00 |
| 1. Konsultasi Umum       1    150.000   150.000   | Pajak (PPN)   Rp    66.000,00 |
|    Staf: Dr. Rina                                 |-------------------------------|
| 2. Amoxicillin 250mg     2    100.000   200.000   | TOTAL         Rp   666.000,00 |
|    [Batch B-24 | Exp 10/27] (Volume Tier Applied) | Saldo Kredit  Rp   450.000,00 |
| 3. Paket Grooming 5x     1    300.000   300.000   | [x] Pakai Saldo Kredit        |
|                                                   |-------------------------------|
| [+ Tambah Servis/Produk/Bundel/Paket]             | Sisa Bayar    Rp   216.000,00 |
|                                                   | Metode: [QRIS] [Tunai] [Kartu]|
|                                                   | [ SIMPAN & BAYAR SEKARANG ]   |
+---------------------------------------------------+-------------------------------+
```

- **Modal Penandatanganan Resep (`Sign & Dispense`):** Khusus resep dengan produk `is_prescription_required = true` atau `is_psychotropic = true`, apoteker/kasir tidak dapat menandai obat diserahkan sebelum dokter menandatangani dengan PIN/autentikasi (`signed_by_staff_id`), serta menampilkan badge peringatan merah **ZAT PSIKOTROPIKA — WAJIB TANDA TANGAN DOKTER**.

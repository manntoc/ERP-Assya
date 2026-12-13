# Design Tokens & Component System — Assya Clinical UI

**Dokumen:** `15-UI-UX-DESIGN-SYSTEM/design-tokens.md`  
**Prinsip Desain:** *Clarity under Clinical Pressure* — kontras tinggi WCAG 2.1 AA, kepadatan informasi adaptif (*Comfortable* untuk resepsionis/kasir, *Compact* untuk kalender & tabel stok), angka tabular untuk nominal IDR (`Rp`) dan kuantitas, serta pembedaan visual tegas antara data publik/operasional dan data sensitif (HPP/psikotropika).

---

## 1. Palet Warna (Color Tokens)

### 1.1 Semantic Surface & Neutral Tokens (Light Mode Default + Dark Mode Ready)

| Token | Light Hex | Dark Hex | Penggunaan |
|---|---|---|---|
| `--bg-canvas` | `#F6F8FA` | `#0B1117` | Latar belakang utama aplikasi |
| `--bg-surface` | `#FFFFFF` | `#131B24` | Kartu, tabel, drawer, modal |
| `--bg-surface-subtle` | `#EEF2F6` | `#1B2633` | Header tabel, area input hover, sidebar aktif |
| `--border-default` | `#D8E0E8` | `#273545` | Garis pemisah panel & border kartu |
| `--border-focus` | `#0F766E` | `#2DD4BF` | Focus ring aksesibilitas (`2px solid`) |
| `--text-primary` | `#0F172A` | `#F1F5F9` | Judul, angka KPI, teks utama |
| `--text-secondary` | `#475569` | `#94A3B8` | Label field, metadata, subjudul |
| `--text-muted` | `#64748B` | `#64748B` | Placeholder, timestamp sekunder |

### 1.2 Brand & Action Tokens

| Token | Value | Penggunaan |
|---|---|---|
| `--brand-primary` | `#0F766E` (Deep Clinical Teal) | Tombol aksi utama (*Save, Confirm, Pay*), indikator aktif |
| `--brand-primary-hover` | `#115E59` | State hover tombol utama |
| `--brand-primary-soft` | `#CCFBF1` | Latar pill aktif, sorotan baris terpilih |
| `--brand-accent` | `#2563EB` (Cobalt Blue) | Tautan navigasi, grafik seri "Saat Ini", informasi kalender |

### 1.3 Status & Domain Semantic Tokens

| Kategori | Token | Hex | Penggunaan |
|---|---|---|---|
| **Success / Paid / Active** | `--status-success-fg` / `--bg` | `#15803D` / `#DCFCE7` | Invoice `PAID`, stok aman, antrean `COMPLETED`, tren KPI naik |
| **Warning / Pending / Draft** | `--status-warning-fg` / `--bg` | `#B45309` / `#FEF3C7` | Status `PENDING`, `PARTIALLY_PAID`, stok mendekati `reorder_point`, event `DRAFT` |
| **Danger / Void / Expired** | `--status-danger-fg` / `--bg` | `#B91C1C` / `#FEE2E2` | `CANCELLED`, `NO_SHOW`, batch kedaluwarsa, label obat **Psikotropika** |
| **Info / In-Progress** | `--status-info-fg` / `--bg` | `#0369A1` / `#E0F2FE` | Antrean `CALLED` / `IN_SERVICE`, `CHECKED_IN`, sinkronisasi `SYNCING` |
| **Restricted / Masked** | `--status-locked-fg` / `--bg` | `#6D28D9` / `#EDE9FE` | Field HPP terkunci (*Click-to-reveal*), catatan klinis terbatas |

---

## 2. Tipografi (Typography Scale)

- **Font Utama (UI & Prose):** `'Plus Jakarta Sans', 'Inter', system-ui, -apple-system, sans-serif`
- **Font Angka & Kode (SKU, No. Invoice, Antrean, Nominal IDR):** `'JetBrains Mono', 'IBM Plex Mono', monospace` dengan `font-variant-numeric: tabular-nums` wajib pada seluruh sel tabel keuangan, stok, dan jam kalender.

| Token | Size / Line-Height | Weight | Penggunaan |
|---|---|---|---|
| `--text-display-kpi` | `28px / 34px` | `700` | Angka utama 6 kartu KPI Dashboard Beranda & nomor panggilan TV Antrean |
| `--text-page-title` | `22px / 28px` | `700` | Judul halaman utama (`Beranda`, `Kalender`, `Penjualan`) |
| `--text-section` | `16px / 22px` | `600` | Judul kartu grafik, judul panel drawer |
| `--text-body` | `14px / 20px` | `400` | Teks konten form, pesan, catatan SOAP |
| `--text-table` | `13px / 18px` | `500` | Sel tabel data padat, label filter |
| `--text-caption` | `12px / 16px` | `500` | Badge status, helper text, timestamp |

---

## 3. Spacing, Radius, Elevation & Breakpoints

### 3.1 Skala Spasi (4px Base Grid)
`--space-1: 4px`, `--space-2: 8px`, `--space-3: 12px`, `--space-4: 16px`, `--space-5: 20px`, `--space-6: 24px`, `--space-8: 32px`, `--space-10: 40px`.

### 3.2 Border Radius
- `--radius-sm`: `6px` (badge, input kecil, tombol kalender H/M/B)
- `--radius-md`: `10px` (tombol standar, input form, sel filter)
- `--radius-lg`: `14px` (kartu KPI, kartu grafik, panel drawer)
- `--radius-full`: `9999px` (pill status, avatar staf/hewan, tombol Quick Create)

### 3.3 Elevation (Shadow Tokens)
- `--shadow-card`: `0 1px 2px rgba(15, 23, 42, 0.05), 0 1px 3px rgba(15, 23, 42, 0.08)`
- `--shadow-popover`: `0 10px 25px -5px rgba(15, 23, 42, 0.12), 0 8px 10px -6px rgba(15, 23, 42, 0.06)`
- `--shadow-drawer`: `-8px 0 30px rgba(15, 23, 42, 0.14)`

### 3.4 Responsive Breakpoints
- `xs` (`< 640px`): Mobile (registrasi mandiri, QR scan staf, ringkasan jadwal)
- `md` (`>= 768px`): Tablet (mode kasir/POS & antrean resepsionis)
- `lg` (`>= 1024px`): Desktop standar (sidebar rail 240px + konten utama)
- `xl` (`>= 1440px`): Wide Clinic Monitor / Kalender multi-staf & TV Antrean

---

## 4. Spesifikasi Komponen UI Orisinal

1. **Command Palette & Quick Create (`Cmd/Ctrl + K`):** Menggantikan ikon petir statis dengan modal pencari cepat lintas entitas (Klien, Pasien, SKU, Invoice) sekaligus pemicu aksi cepat (*New Booking, New Invoice, New Restock, Register Client*).
2. **Sensitive Cost Mask Pill (`MaskedCostCell`):** Komponen khusus produk/laporan HPP. Menampilkan `Rp ••••••` dengan ikon mata; klik memanggil `POST /products/{id}/cost-reveal`, mencatat audit log, lalu menampilkan nilai selama 30 detik sebelum otomatis tertutup kembali.
3. **Psychotropic & Rx Badge (`ControlledDrugBadge`):** Chip merah dengan ikon perisai pada produk `is_psychotropic = true` dan indikator status tanda tangan dokter pada resep.
4. **Status Pill Deterministik:** Warna seragam di Kalender, Antrean, dan Keuangan (`DRAFT` = abu/kuning, `CONFIRMED` = teal, `CHECKED_IN` = biru, `COMPLETED/PAID` = hijau, `CANCELLED/VOID` = merah).
5. **Data Table Toolbar Terpadu:** Menggantikan baris tombol generik lama (`Baru, Filter, Cari, Hapus, Aksi, Konfig, Ekspor`) dengan toolbar dua lapis: baris atas untuk pencarian instan + filter aktif berbentuk *removable chips* + tombol aksi utama (`+ Baru`), serta *bulk action bar* mengambang yang muncul hanya saat baris dicentang.
6. **Split Slide-Over Drawer (`480px` / `720px`):** Untuk pratinjau/edit cepat Appointment, Profil Pasien, dan Rincian Invoice tanpa kehilangan posisi scroll pada halaman daftar atau kalender.

# KRELOSES Reverse Engineering & Clean-Room Architecture — Master Progress

## Progress Fase 1 — Reverse Engineering & Discovery

| Tahap | Status | Catatan |
|---|---|---|
| Tahap 1 — Discovery Beranda & Navigasi | COMPLETED | Dokumentasi ada di `01-PRODUCT-DISCOVERY`; beberapa halaman sensitif sengaja tidak dibuka |
| Tahap 2A — Deep Discovery Dashboard Beranda | PARTIALLY COMPLETED | Empat tab diamati; Aktivitas Terbaru dibatasi demi privasi |
| Tahap 2B — Deep Discovery Promosi | PARTIALLY COMPLETED | Semua submodul dipetakan; banyak halaman kosong/daftar kosong, Settings dibatasi |
| Tahap 2C — Deep Discovery Servis | PARTIALLY COMPLETED | Sitemap dan struktur utama dipetakan; record/setting bernilai sensitif tidak dibaca |
| Tahap 2D — Deep Discovery Produk | PARTIALLY COMPLETED | Sitemap dan struktur halaman dipetakan; detail/record sensitif dibatasi |
| Tahap 2E — Deep Discovery Lokasi | PARTIALLY COMPLETED | Indeks, struktur daftar aman, dan label UI dipetakan; QR/konfigurasi berpotensi sensitif tidak dibuka |
| Tahap 2F — Deep Discovery Klien & Staf | PARTIALLY COMPLETED | Navigasi dan struktur field dipetakan; record personal, leave approval, dan alur merge dibatasi |
| Tahap 2G — Deep Discovery Kalender & Pusat Pesan | PARTIALLY COMPLETED | Kontrol kalender/folder pesan dipetakan; event, pesan, booking modal, dan konfigurasi pesan dibatasi |
| Tahap 2H — Deep Discovery Keuangan & Antrean Board | PARTIALLY COMPLETED | Indeks dan kontrol aman keuangan terpetakan; board antrean tertahan pada splash inisialisasi |
| Tahap 2I — Deep Discovery Laporan & Sweetpew | PARTIALLY COMPLETED | Katalog/jenis report dan struktur Sweetpew dipetakan; output agregat dan tindakan tidak dijalankan |

---

## Progress Fase 2 — Clean-Room System Design & Architecture

| Milestone | Deliverable | Folder / File | Status | Catatan |
|---|---|---|---|---|
| Milestone 2.1 | Master System Specification | `12-SYSTEM-SPECIFICATION/master-system-spec.md` | COMPLETED | Konsolidasi spesifikasi kebutuhan & domain boundaries |
| Milestone 2.1 | Domain Boundaries (DDD) | `12-SYSTEM-SPECIFICATION/domain-boundaries.md` | COMPLETED | Pemetaan 9 Bounded Contexts & Context Map |
| Milestone 2.1 | Business Rules Specification | `12-SYSTEM-SPECIFICATION/business-rules-spec.md` | COMPLETED | Aturan bisnis baku per domain (resolusi CONFIRMED/UNKNOWN Fase 1) |
| Milestone 2.2 | PostgreSQL DDL Schema | `13-DATABASE-ARCHITECTURE/schema.sql` | COMPLETED | Skema PostgreSQL lengkap: PK UUID, FK, constraints, indexes |
| Milestone 2.2 | ERD Diagram (Mermaid) | `13-DATABASE-ARCHITECTURE/erd-diagram.md` | COMPLETED | Diagram relasi entitas per bounded context |
| Milestone 2.2 | Data Dictionary | `13-DATABASE-ARCHITECTURE/data-dictionary.md` | COMPLETED | Kamus data rinci setiap tabel & kolom |
| Milestone 2.3 | OpenAPI 3.0 Specification | `14-API-SPECIFICATIONS/openapi-spec.yaml` | COMPLETED | REST API contract lintas 9 bounded contexts |
| Milestone 2.3 | Auth & RBAC Routes | `14-API-SPECIFICATIONS/auth-and-rbac-routes.md` | COMPLETED | Skema autentikasi JWT & middleware RBAC |
| Milestone 2.4 | Design Tokens | `15-UI-UX-DESIGN-SYSTEM/design-tokens.md` | COMPLETED | Warna, tipografi, spacing, komponen UI orisinal |
| Milestone 2.4 | Wireframe Specifications | `15-UI-UX-DESIGN-SYSTEM/wireframe-specifications.md` | COMPLETED | Tata letak antarmuka modern |

---

## Progress Fase 3 — Project Scaffolding & Core Implementation

| Komponen | Direktori / File | Status | Catatan |
|---|---|---|---|
| Backend Laravel 11 & MySQL 8.0 Migrations | `backend/database/migrations/` | COMPLETED | 4 file migrasi mencakup 9 Bounded Contexts + `DatabaseSeeder` demo |
| Backend Auth JWT, RBAC & Domain APIs | `backend/app/Domains/`, `backend/app/Http/Middleware/`, `backend/routes/api.php` | COMPLETED | JWT HS256, `RbacAuthorize`, `restrict_to_own_bookings`, masking HPP, conflict check, queue & POS |
| Backend Feature Tests | `backend/tests/Feature/AssyaErpWorkflowTest.php` | COMPLETED | 10/10 tests lulus (Fase 3 CRUD penuh + Fase 4 RBAC Matrix, CSV Import, Templates, Uploads, SATUSEHAT) |
| Frontend React 19 + TS + Tailwind 4 | `frontend/src/` | COMPLETED | 13 modul penuh ala Kreloses (Toolbar bulk/filter/konfig/ekspor, multi-tab form, 0 placeholder) |

---

## Progress Fase 4 — Production-Grade Polish & Operational Parity

| Fitur Polish | Target File | Status | Catatan |
|---|---|---|---|
| Resource TimeGrid Kalender | `frontend/src/modules/CalendarView.tsx` | COMPLETED | Tampilan grid jam `08:00–19:00` x kolom staf, klik slot kosong langsung buka modal booking terisi otomatis, toggle Grid/List |
| Editor Matriks RBAC & Audit Log | `backend/app/Domains/IAM/Controllers/AuthIamController.php`, `frontend/src/modules/StaffView.tsx` | COMPLETED | `PUT /iam/security-groups/{groupId}/permissions` + editor checkbox matriks per modul/aksi/scope + tab Log Audit (`GET /audit-logs`) |
| Auto-Refresh Board Antrean Live | `frontend/src/modules/QueueBoardView.tsx`, `frontend/src/App.tsx` | COMPLETED | Polling otomatis tiap 3 detik (dapat di-pause/resume) untuk sinkronisasi real-time Mode Staf & Mode Layar TV |
| Templat Pesan & Konfigurasi Channel | `backend/app/Domains/CAL/Controllers/CalendarController.php`, `frontend/src/modules/MessageHubView.tsx` | COMPLETED | Tab `Templat Pesan` (`GET/POST/DELETE /message-templates`) & `Konfigurasi Channel` terenkripsi (`EMAIL`, `SMS`, `WHATSAPP`) |
| Impor Massal CSV Nyata & Audit Baris Error | `backend/app/Domains/INT/Controllers/DashboardReportController.php`, `frontend/src/modules/IntegrationsView.tsx` | COMPLETED | Upload multipart CSV `SERVICE/PRODUCT/CUSTOMER` (`POST /bulk-imports`), pencatatan error per baris ke `bulk_import_errors` |
| Upload Foto Pasien & Storage Link | `backend/app/Domains/INT/Controllers/DashboardReportController.php`, `frontend/src/modules/CustomersView.tsx`, `frontend/src/services/api.ts` | COMPLETED | `POST /uploads` ke disk `public` (`storage:link` aktif) & unggah foto sub-akun pasien langsung dari panel detail |
| Sinkronisasi SATUSEHAT FHIR | `backend/app/Domains/INT/Controllers/DashboardReportController.php`, `frontend/src/modules/IntegrationsView.tsx` | COMPLETED | Trigger `POST /integrations/satusehat/sync` menetapkan `satusehat_ihs_id` pada sub-akun pasien & mencatat histori `satusehat_sync_logs` |

---

## Progress Fase 5 — Operational Polish & End-to-End Readiness

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Upload Struk Pengeluaran & Cetak Kwitansi POS | `backend/app/Domains/FIN/Controllers/FinanceController.php`, `frontend/src/modules/FinancePosView.tsx` | COMPLETED | Upload struk `clinic_expense` + preview link `receiptUrl` serta modal cetak kwitansi POS (`window.print()`) |
| Pengajuan Cuti & Scanner QR Timesheet | `frontend/src/modules/StaffView.tsx` | COMPLETED | Form pengajuan cuti staf (`POST /staff/leaves`) dan absensi Kios QR Clock-In / Clock-Out (`POST /timesheets/scan`) |
| Verifikasi PHPUnit, Build & Live HTTP | `backend/tests/Feature/AssyaErpWorkflowTest.php`, `http://127.0.0.1:5173` | COMPLETED | Seluruh alur terverifikasi PHPUnit (10/10), build produksi Vite, dan probe HTTP live (otomatisasi Chrome DevTools belum tersambung karena remote debugging belum aktif) |

---

## Progress Fase 6 — Full Sub-Module CRUD & Reporting Parity

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Persistensi Foto Pasien & Pengingat Klien | `backend/app/Domains/CRM/Controllers/CustomerController.php`, `frontend/src/modules/CustomersView.tsx`, `frontend/src/types/erp.ts` | COMPLETED | `photoUrl` bertahan di `GET /customers` + UI **Pengingat Kunjungan / Follow-Up** (`POST /customers/{id}/reminders`) |
| Kelengkapan Aksi Hapus Sub-Modul | `ServicesView.tsx`, `ProductsView.tsx`, `PromotionsView.tsx`, `LocationsView.tsx` | COMPLETED | Tombol hapus terhubung ke endpoint `DELETE` pada kategori servis, rencana perawatan, kebijakan, bundel, suplier, paket, mitra, tanggal tutup, & data statis |
| Kueri SQL Laporan Menyeluruh & Filter Cabang | `backend/app/Domains/INT/Controllers/DashboardReportController.php`, `frontend/src/modules/ReportsView.tsx` | COMPLETED | Pemetaan prefix kategori laporan + kueri nyata Stok, Batch/Expiry, Resep, Pelanggan/SATUSEHAT, Penjualan, Pengeluaran, & Staf + filter cabang |

---

## Progress Fase 7 — Live Dashboard Analytics & Real-Time Feeds

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Agregasi Nyata Grafik & Feed Beranda | `backend/app/Domains/INT/Controllers/DashboardReportController.php` | COMPLETED | Agregasi SQL nyata untuk `bookingsByCategory`, `salesByReportingGroup`, `upcomingBookings`, dan `recentActivities` (`audit_logs`) |
| Beranda Bebas Data Statis + Navigasi Cepat | `frontend/src/modules/DashboardView.tsx`, `frontend/src/App.tsx`, `frontend/src/types/erp.ts` | COMPLETED | Tab Booking Mendatang, Aktivitas Terbaru, Pembelajaran Cepat, & Pengumuman (News Feed) terhubung langsung ke state/API live |

---

## Progress Fase 8 — Self-Service Portal, Calendar Reschedule & Mobile Shell

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Portal Registrasi Mandiri Publik & Approval Klien | `backend/app/Domains/CRM/Controllers/CustomerController.php`, `backend/routes/api.php`, `frontend/src/modules/CustomersView.tsx` | COMPLETED | Konfigurasi slug publik (`PUT /self-registrations/config`), submit publik tanpa JWT (`POST /public/self-register/{slug}`), & approval otomatis membuat Klien + Pasien + Saldo Kredit |
| Alokasi Fasilitas & Reschedule Booking | `backend/app/Domains/CAL/Controllers/CalendarController.php`, `frontend/src/modules/CalendarView.tsx`, `frontend/src/services/api.ts` | COMPLETED | Pemilihan fasilitas/ruangan/kandang saat booking & modal ubah/reschedule jadwal (`PUT /appointments/{id}`) |
| Drawer Navigasi Responsif Mobile | `frontend/src/App.tsx` | COMPLETED | Tombol toggle hamburger menu untuk layar mobile/tablet |

---

## Progress Fase 9 — Session Persistence, Global Search, POS Promo & Bundle Split

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Persistensi Sesi JWT & Tombol Logout | `frontend/src/services/api.ts`, `frontend/src/App.tsx` | COMPLETED | Token tersimpan aman di `sessionStorage` + auto-restore sesi saat reload + tombol keluar JWT |
| Pencarian Global Lintas Modul (`Ctrl+K`) | `frontend/src/components/CommandPalette.tsx` | COMPLETED | Pencarian instan klien, pasien, SKU produk, servis, & nomor invoice langsung menuju modul terkait |
| Penerapan Diskon Promosi di Kasir POS | `backend/app/Domains/FIN/Controllers/FinanceController.php`, `frontend/src/modules/FinancePosView.tsx` | COMPLETED | Pemotongan diskon `%` / nominal dari tabel `discounts` saat terbit invoice POS & rincian di Kwitansi |
| Code-Splitting `React.lazy` & `Suspense` | `frontend/src/App.tsx` | COMPLETED | Pemecahan bundle per modul sehingga chunk utama jauh lebih ringan |

---

## Progress Fase 10 — Walk-In Queue, Multi-Item POS Cart & Printable Prescription

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Penerbitan Antrean Walk-In Langsung | `frontend/src/modules/QueueBoardView.tsx`, `frontend/src/App.tsx` | COMPLETED | Modal **Ambil Antrean Walk-In** (`POST /queue/tokens`) untuk Poli Konsultasi (`A`), Grooming (`G`), & Kasir (`P`) |
| Keranjang POS Multi-Item | `frontend/src/modules/FinancePosView.tsx` | COMPLETED | Penambahan banyak baris Servis + Produk dalam satu invoice lengkap dengan estimasi subtotal & diskon promo |
| Lembar Cetak Resep Klinis / Veteriner | `frontend/src/modules/ProductsView.tsx` | COMPLETED | Pratinjau cetak (`window.print()`) resep termasuk status tanda tangan & label obat psikotropika |

---

## Progress Fase 11 — Staff RBAC Role Assignment, CSV Templates & Production Runbook

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Penugasan Lokasi & Grup Keamanan Staf | `backend/app/Domains/IAM/Controllers/AuthIamController.php`, `backend/routes/api.php`, `frontend/src/modules/StaffView.tsx`, `frontend/src/types/erp.ts` | COMPLETED | Endpoint `PUT /staff/{id}/access` + tab **Akses & Cabang** untuk mengatur `staff_locations` & `user_security_groups` per staf |
| Unduh Template Contoh CSV Impor | `frontend/src/modules/IntegrationsView.tsx` | COMPLETED | Unduh 1-klik contoh file CSV untuk modul Servis, Produk, & Klien sesuai skema parser |
| Runbook Deployment Produksi | `DEPLOYMENT.md` | COMPLETED | Panduan lengkap setup `.env`, MySQL, Nginx reverse proxy, build SPA, pengujian PHPUnit, & checklist pra-go-live |

---

## Progress Fase 12 — Waitlist Conversion, Stock Ledger & Staff Account Provisioning

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Konversi Daftar Tunggu ke Booking | `backend/app/Domains/CAL/Controllers/CalendarController.php`, `backend/routes/api.php`, `frontend/src/modules/CalendarView.tsx` | COMPLETED | Endpoint `POST /waitlist/{id}/convert` + tombol **Jadwalkan** & **Batalkan** langsung pada tabel Daftar Tunggu |
| Buku Besar Mutasi Stok (Ledger) | `backend/app/Domains/INV/Controllers/ProductInventoryController.php`, `backend/routes/api.php`, `frontend/src/modules/ProductsView.tsx` | COMPLETED | Endpoint `GET /stock-ledger` & tab **Buku Besar Stok** menampilkan audit trail mutasi masuk/keluar per batch & cabang |
| Aktivasi Akun Login Staf Baru | `backend/app/Domains/IAM/Controllers/AuthIamController.php`, `backend/routes/api.php`, `frontend/src/modules/StaffView.tsx` | COMPLETED | Endpoint `POST /staff/{id}/account` + form **Aktifkan Akun Login Staf (JWT)** beserta penugasan Grup Keamanan RBAC |

---

## Progress Fase 13 — POS FEFO Stock Deduction, Ledger Field Sync & Full SOAP Form

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Potong Stok FEFO & Ledger Penjualan POS | `backend/app/Domains/FIN/Controllers/FinanceController.php` | COMPLETED | Penjualan `PRODUCT` di POS otomatis memotong batch FEFO, stok lokasi, & mencatat `stock_ledger_entries` (`SALES_INVOICE`) |
| Sinkronisasi Kolom Buku Besar Stok (`qty_delta`/`qty_after`) | `frontend/src/modules/ProductsView.tsx` | COMPLETED | Penyelarasan nama kolom `qty_delta` dan `qty_after` pada tab **Buku Besar Stok** |
| Form Klinis S-O-A-P Lengkap & Pilihan Pasien | `frontend/src/modules/CalendarView.tsx` | COMPLETED | Dropdown sub-akun pasien, kode ICD, dan keempat kolom Subjective, Objective, Assessment, & Plan |

---

## Progress Fase 14 — Financial Void Stock Reversal, Audit Completeness & Multi-Tenant Hardening

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Pembalikan Stok & Ledger Saat Void Invoice | `backend/app/Domains/FIN/Controllers/FinanceController.php` | COMPLETED | `DELETE /sales-invoices/{id}` menolak jika ada pembayaran/kredit & mengembalikan stok lokasi/batch + `VOID_REVERSAL` ledger |
| Kelengkapan Audit Log POS | `backend/app/Domains/FIN/Controllers/FinanceController.php` | COMPLETED | Pencatatan `AuditLogger` untuk pembuatan invoice, pembayaran, dan pembatalan (`VOID`) |
| Verifikasi Isolasi Multi-Tenant & Void Reversal | `backend/tests/Feature/AssyaErpWorkflowTest.php` | COMPLETED | Penambahan unit/feature test isolasi lintas tenant (`other-vet` vs `assya-clinic`) & pengembalian stok void (12/12 tests lulus) |

---

## Progress Fase 15 — Customer Deposit Top-Up & Credit Ledger Audit

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Top-Up Deposit & Mutasi Buku Besar Kredit Klien | `backend/app/Domains/CRM/Controllers/CustomerController.php`, `backend/routes/api.php`, `frontend/src/modules/CustomersView.tsx` | COMPLETED | Endpoint `GET /customers/{id}/credit-ledger` & `POST /customers/{id}/credit-topup` + modal UI Top-Up & riwayat mutasi deposit (`TOP_UP`, `INVOICE_APPLIED`, `MERGE_TRANSFER`) |

---

## Progress Fase 16 — 360° Client Timeline & POS Dynamic Tax Override

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Timeline Riwayat Kunjungan & Tagihan di Profil Klien | `frontend/src/modules/CustomersView.tsx`, `frontend/src/App.tsx` | COMPLETED | Panel 360° Klien menampilkan **Riwayat Kunjungan** & **Riwayat Tagihan POS** milik klien terpilih |
| Pemilihan Tarif Pajak Dinamis pada POS | `backend/app/Domains/FIN/Controllers/FinanceController.php`, `frontend/src/modules/FinancePosView.tsx`, `frontend/src/services/api.ts` | COMPLETED | Parameter `taxRateId` opsional pada `POST /sales-invoices` & dropdown tarif pajak di modal Buat Invoice POS |

---

## Progress Fase 17 — Product Categories Tree, Delivery Partners & Restock Supplier

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Pohon Kategori Produk & Mitra Pengiriman | `backend/app/Domains/INV/Controllers/ProductInventoryController.php`, `backend/routes/api.php`, `frontend/src/modules/ProductsView.tsx` | COMPLETED | CRUD penuh `product_categories` (induk-anak) dan `delivery_agents` pada tab **Kategori & Kurir** |
| Pemilihan Suplier pada Order Restock | `frontend/src/modules/ProductsView.tsx` | COMPLETED | Dropdown **Suplier** terhubung langsung pada form **Buat Order Pengisian Stok** |

---

## Progress Fase 18 — Customer Package Redemption & Service Category/Policy Linking

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Pendaftaran & Redeem Paket Sesi Pelanggan | `backend/app/Domains/PRM/Controllers/PromotionController.php`, `backend/routes/api.php`, `frontend/src/modules/PromotionsView.tsx`, `frontend/src/App.tsx` | COMPLETED | Endpoint `customer-packages` + `redeem` dan tab **Paket Pelanggan (Redeem)** untuk memotong sisa sesi paket ber-audit log |
| Pemetaan Kategori & Kebijakan pada Form Servis | `frontend/src/modules/ServicesView.tsx`, `frontend/src/types/erp.ts` | COMPLETED | Dropdown **Kategori Servis** & **Kebijakan** langsung pada modal tambah/edit Servis |

---

## Progress Fase 19 — Service Subscriptions & Promotion Expiry Settings

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Paket Langganan Servis Berkala | `backend/app/Domains/SVC/Controllers/ServiceController.php`, `backend/routes/api.php`, `frontend/src/modules/ServicesView.tsx` | COMPLETED | Endpoint `service-subscriptions` (`WEEKLY`/`MONTHLY`/`QUARTERLY`/`YEARLY`) + tab **Langganan** |
| Pengaturan Pengingat Kedaluwarsa Promosi | `backend/app/Domains/PRM/Controllers/PromotionController.php`, `backend/routes/api.php`, `frontend/src/modules/PromotionsView.tsx` | COMPLETED | Endpoint `GET/PUT /promotions/settings` & tab **Pengaturan** untuk notifikasi pengingat paket |

---

## Progress Fase 20 — Staff Commissions, POS Auto-Accrual & Refunds

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Aturan Komisi & Buku Besar Komisi Otomatis POS | `backend/app/Domains/FIN/Controllers/FinanceController.php`, `backend/routes/api.php`, `frontend/src/modules/FinancePosView.tsx` | COMPLETED | CRUD `commission_rules`, akrual otomatis ke `commission_ledger` saat terbit invoice POS, & aksi pencairan (`PAYOUT`) pada tab **Komisi Staf** |
| Manajemen Pengembalian Dana (Refund) | `backend/app/Domains/FIN/Controllers/FinanceController.php`, `backend/routes/api.php`, `frontend/src/modules/FinancePosView.tsx` | COMPLETED | Endpoint `GET/POST /refunds` dengan validasi batas Nota Kredit & tab **Refund** |

---

## Progress Fase 21 — Customer Service Subscriptions & Treatment Plan Items

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Rincian Item Rencana Perawatan | `backend/app/Domains/SVC/Controllers/ServiceController.php`, `backend/routes/api.php`, `frontend/src/modules/ServicesView.tsx` | COMPLETED | CRUD `treatment_plan_items` (Servis/Produk) terintegrasi langsung pada tab **Rencana Perawatan** |
| Langganan Servis Aktif Pelanggan | `backend/app/Domains/SVC/Controllers/ServiceController.php`, `backend/routes/api.php`, `frontend/src/modules/ServicesView.tsx` | COMPLETED | Endpoint `customer-service-subscriptions` (enroll, consume session, renew cycle, cancel) pada tab **Langganan** |

---

## Progress Fase 22 — Staff Leave Balances & Annual Performance Reviews

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Kuota & Pemotongan Saldo Cuti Otomatis | `backend/app/Domains/IAM/Controllers/AuthIamController.php`, `backend/routes/api.php`, `frontend/src/modules/StaffView.tsx` | COMPLETED | Endpoint `GET/PUT /staff/leave-balances` + validasi & pemotongan otomatis `used_days` saat approval cuti |
| Penilaian Kinerja Tahunan Staf | `backend/app/Domains/IAM/Controllers/AuthIamController.php`, `backend/routes/api.php`, `frontend/src/modules/StaffView.tsx` | COMPLETED | CRUD `staff_annual_reviews` beserta skor & ringkasan pada tab **Penilaian Kinerja** |

---

## Progress Fase 23 — Accounting Exports & Credit Note Line Items

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Rincian Baris Nota Kredit & Restock Gudang | `backend/app/Domains/FIN/Controllers/FinanceController.php`, `frontend/src/modules/FinancePosView.tsx` | COMPLETED | Dukungan `credit_note_items` pada penerbitan Nota Kredit termasuk opsi restock produk otomatis ke `stock_ledger_entries` |
| Perusahaan Akuntansi & Ekspor Jurnal CSV | `backend/app/Domains/FIN/Controllers/FinanceController.php`, `backend/routes/api.php`, `frontend/src/modules/FinancePosView.tsx` | COMPLETED | CRUD `accounting_companies` & generator CSV jurnal double-entry (`accounting_exports`) pada tab **Akuntansi** |

---

## Progress Fase 24 — Location Queue Configs & Customer Custom Fields

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Konfigurasi Antrean Cabang (`queue_configs`) | `backend/app/Domains/LOC/Controllers/LocationQueueController.php`, `backend/routes/api.php`, `frontend/src/modules/LocationsView.tsx` | COMPLETED | Endpoint `GET/PUT /queue/configs` untuk prefix antrean (dipakai otomatis oleh `issueToken`), suara, auto-call, & teks layar TV |
| Templat & Field Kustom Klien (`customer_templates`) | `backend/app/Domains/CRM/Controllers/CustomerController.php`, `backend/routes/api.php`, `frontend/src/modules/CustomersView.tsx` | COMPLETED | CRUD templat field dinamis + penyimpanan `customer_field_values` langsung di panel 360° Klien |

---

## Progress Fase 25 — Targeted Promotions & Package Policies

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Target Diskon Spesifik & Evaluasi POS | `backend/app/Domains/PRM/Controllers/PromotionController.php`, `backend/app/Domains/FIN/Controllers/FinanceController.php`, `frontend/src/modules/PromotionsView.tsx` | COMPLETED | Dukungan `discount_targets` (Servis/Produk tertentu) dan kalkulasi subtotal item yang memenuhi target di kasir POS |
| Kebijakan Paket Promosi (`package_policies`) | `backend/app/Domains/PRM/Controllers/PromotionController.php`, `backend/routes/api.php`, `frontend/src/modules/PromotionsView.tsx` | COMPLETED | CRUD kebijakan paket (`allow_transfer`, `allow_partial_refund`) dan tautan ke paket promosi pada tab **Kebijakan Paket** |

---

## Progress Fase 26 — Real-Time Dashboard KPIs, Announcements & Quick Learning

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Kalkulasi SQL Real-Time KPI Beranda | `backend/app/Domains/INT/Controllers/DashboardReportController.php` | COMPLETED | Mengganti `rebook_rate`, `retention`, dan perbandingan periode 30 hari (`deltaPercent`) dengan agregasi SQL nyata |
| Pengumuman Sistem & Pembelajaran Cepat | `backend/app/Domains/INT/Controllers/DashboardReportController.php`, `backend/routes/api.php`, `frontend/src/modules/DashboardView.tsx` | COMPLETED | CRUD `system_announcements` & `quick_learning_items` langsung pada tab **Pengumuman** dan **Pembelajaran Cepat** |

---

## Progress Fase 27 — Branch Service Pricing, Service Templates & Tax Mappings

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Harga Servis per Cabang (`service_locations`) | `backend/app/Domains/SVC/Controllers/ServiceController.php`, `backend/app/Domains/FIN/Controllers/FinanceController.php`, `frontend/src/modules/ServicesView.tsx` | COMPLETED | Override tarif servis per cabang + evaluasi otomatis saat penerbitan invoice POS pada tab **Harga Cabang** |
| Templat Servis (`service_templates`) | `backend/app/Domains/SVC/Controllers/ServiceController.php`, `backend/routes/api.php`, `frontend/src/modules/ServicesView.tsx` | COMPLETED | CRUD templat isian layanan pada tab **Templat** |
| Pemetaan Pajak Otomatis (`tax_mappings`) | `backend/app/Domains/FIN/Controllers/FinanceController.php`, `backend/routes/api.php`, `frontend/src/modules/FinancePosView.tsx` | COMPLETED | Aturan pemetaan tarif pajak berdasarkan lokasi/tipe item dengan prioritas + evaluasi otomatis saat terbit invoice POS |

---

## Progress Fase 28 — Live Browser E2E Walkthrough & Console Polish

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Uji E2E Browser Live Lintas 13 Modul | `http://127.0.0.1:5173`, seluruh modul frontend & API live | COMPLETED | Login JWT (`API Live (MySQL)`), verifikasi visual & navigasi 13 modul beserta sub-tab Fase 20–27 (`195/196` HTTP 200, 0 JS exception) |
| Perbaikan Favicon 404 & Autocomplete Login | `frontend/index.html`, `frontend/src/App.tsx` | COMPLETED | Penambahan inline SVG favicon dan atribut `name` / `autoComplete` form autentikasi |

---

## Progress Fase 29 — Kreloses-Parity 8-Stage Patient Queue & Rawat Inap (`Antrean Pasien`)

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Skema & API Siklus Antrean Pasien 8 Tahap + Rawat Inap | `backend/database/migrations/2026_12_09_000005_add_patient_queue_lifecycle_to_appointments.php`, `backend/app/Domains/CAL/Controllers/CalendarController.php`, `backend/routes/api.php` | COMPLETED | Endpoint `GET /patient-queue` (filter tanggal, offsite, staf, dokter utama, fasilitas + `totals` per tab) dan `POST /patient-queue/{id}/transition` |
| UI Tab **Antrean Pasien** pada Modul Kalender | `frontend/src/modules/CalendarView.tsx` | COMPLETED | 8 tab (`Online`, `Terjadwal`, `Kedatangan`, `Memulai`, `Apotek`, `Pembayaran`, `Selesai`, `Rawat Inap`) + modal admisi & manajemen Rawat Inap |

---

## Progress Fase 30 — Booking Overview Workspace, Vitals, Cart Auto-Routing & POS Billing Correlation

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Multi-Servis, Keranjang Pasien, & Tanda Vital | `backend/database/migrations/2026_12_09_000006_create_booking_overview_and_correlation_tables.php`, `backend/app/Domains/CAL/Controllers/CalendarController.php`, `backend/routes/api.php` | COMPLETED | CRUD `appointment_services`, `appointment_cart_items` (+ `Keranjang Lama`), `patient_vital_records`, flag `Tidak dikenakan biaya`, & instruksi resepsionis |
| Auto-Routing Apotek $\leftrightarrow$ Pembayaran $\leftrightarrow$ Selesai POS | `backend/app/Domains/CAL/Controllers/CalendarController.php`, `backend/app/Domains/FIN/Controllers/FinanceController.php`, `frontend/src/modules/CalendarView.tsx` | COMPLETED | `COMPLETE_CONSULT` otomatis ke **Apotek** jika ada item resep, `Buat Invoice POS` terisi otomatis dari Booking + Keranjang, & pelunasan POS otomatis memindahkan ke **Selesai** |

---

## Progress Fase 31 — Kreloses-Parity Full Product Lifecycle, Volume Pricing, Goods-In Restock & Audit History

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Skema & API Lengkap Produk, Suplier, Bundel, Volume Pricing & Audit Diff | `backend/database/migrations/2026_12_13_000007_enhance_products_restock_bundles_for_kreloses_parity.php`, `backend/app/Domains/INV/Controllers/ProductInventoryController.php`, `backend/routes/api.php` | COMPLETED | Field lengkap `Standar`/`Grup Varian`, mode resep `NONE`/`BASIC`/`DOSAGE`, *soft warning* harga pasar, *Overview* 5 tab (`Gambaran`, `Catatan`, `Lot`, `Ledger`, `Histori` diff JSON), `adjust-stock` & transfer cabang, serta edit Suplier & Bundel |
| Korelasi Harga Bertingkat POS & Siklus Restock Goods-In | `backend/app/Domains/INV/Controllers/ProductInventoryController.php`, `backend/app/Domains/FIN/Controllers/FinanceController.php`, `backend/tests/Feature/AssyaErpWorkflowTest.php` | COMPLETED | Multi-tier `%` diskon `volume_pricing_rules` otomatis menghitung tarif net di kasir POS, serta siklus `DRAFT`/`ORDERED`/`PARTIAL`/`RECEIVED` pada `receiveRestock` (terima/tolak/batal, nomor batch, expiry, & update HPP produk) |
| UI Dashboard Submodul Produk, Overview 5-Tab, & Wizard Goods-In | `frontend/src/modules/ProductsView.tsx`, `frontend/src/types/erp.ts` | COMPLETED | Filter lanjutan, *Overview* 5-tab + modal diff perubahan, modal form multi-tab, editor multi-tier bertingkat, wizard `Proses Stok` Goods-In, serta tab Pengaturan Produk |

---

## Progress Fase 32 — Full Kreloses Booking & Patient Queue Parity (Repeat, 11-Metric Statistik, Anatomical Diagram & Letters)

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Skema & API Booking Lanjutan (`booking_letters`, Repeat Rule, Anatomical Diagram & 11-Metric Vital Comparison) | `backend/database/migrations/2026_12_13_000008_complete_booking_and_product_kreloses_parity.php`, `backend/app/Domains/CAL/Controllers/CalendarController.php`, `backend/routes/api.php` | COMPLETED | Alasan kunjungan (`visitReason`), booking berulang `DAILY`/`WEEKLY`/`MONTHLY` (`repeatConfig`), transisi `CONVERT_INPATIENT_CASE`/`RETURN_TO_RECEPTIONIST`/`ASSIGN_TO_ME`, komparasi 11 metrik vital (*Latest* vs *Previous* + delta), anotasi diagram anatomi, CRUD & TTD surat booking (`letters`), `switch-patient`, serta konteks klien + histori + notifikasi + pengingat produk |
| UI Antrean & 2-Column Booking Overview Workspace Paritas Kreloses | `frontend/src/modules/CalendarView.tsx` | COMPLETED | Menu overflow `⋯` baris antrean, form booking dengan Perulangan + Alasan Kunjungan + Langsung datang/Darurat + Booking-lanjutan, 2-column Booking Overview (`Gambaran`, `Surat`, `Histori`, `Notifikasi`, `Keranjang Lama`, `Booking Sebelumnya` + panel kanan Sub-Akun switcher), tabel komparasi 11 metrik Statistik, pin diagram anatomi (`CAT_DORSAL`/`DOG_DORSAL`/`DENTAL_CANINE`), top-up Deposit, & `Cetak Label Resep` |

---

## Progress Fase 33 — Full Kreloses Product Parity (Auto Variants, Location/Client/Qty Pricing, Split Stock & Bulk Update)

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Auto-Generate Varian, Multi-Mode Price Rules (`LOCATION`/`CLIENT_GROUP`/`QUANTITY`), Split Stock & Bulk Update | `backend/database/migrations/2026_12_13_000008_complete_booking_and_product_kreloses_parity.php`, `backend/app/Domains/INV/Controllers/ProductInventoryController.php`, `backend/app/Domains/FIN/Controllers/FinanceController.php`, `backend/routes/api.php` | COMPLETED | Auto-generate SKU varian anak (`generateVariants`), `product_price_rules` terintegrasi POS `sales-invoices`, `splitStock` (`SPLIT_OUT`/`SPLIT_IN`), `bulkUpdate` (status, kategori, suplier, penyesuaian harga `%`), media foto/video, suplier alternatif, & pengingat booking |
| UI Produk Paritas Penuh & Verifikasi End-to-End | `frontend/src/modules/ProductsView.tsx`, `frontend/src/types/erp.ts`, `backend/tests/Feature/AssyaErpWorkflowTest.php` | COMPLETED | Checkbox massal + `Pembaruan Massal`, dropdown `Konfig` kolom, UI grup varian otomatis, modal Foto/Video/Suplier Alt, `Bagikan (Split)`, manajer Aturan Harga, `Restock Overview`, `Supplier Overview`; terverifikasi PHPUnit full suite (`15 tests, 374 assertions`, `0` gagal) & `vite build` (`2230 modules`, `0` error TS) |

---

## Progress Fase 34 — Exact 100% Kreloses Parity (Deep-Link URL Routing, SOAP Dictation, Restock Days-Left/Budget Wizard & Bundle Price Groups)

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Deep-Link URL Router + Halaman Dedicated Booking Overview | `frontend/src/utils/deepLink.ts`, `frontend/src/App.tsx`, `frontend/src/modules/CalendarView.tsx`, `frontend/src/modules/ProductsView.tsx` | COMPLETED | Routing hash per submodul & *Overview* (`#/Calendar/patientQueue/{lane}`, `#/Calendar/bookingOverview/{id}`, `#/Product/Overview/{id}`, `#/Product/Restock/Overview/{id}`, `#/Product/Supplier/Overview/{id}`) lengkap dengan sinkronisasi tombol Back/Forward browser & halaman dedicated 2-kolom untuk *Booking Overview* |
| SOAP Voice Dictation (*Web Speech API*) | `frontend/src/hooks/useVoiceDictation.ts`, `frontend/src/modules/CalendarView.tsx` | COMPLETED | Rekam suara (*Dictate* `id-ID` *live interim transcript*) langsung ke field `S / O` & `A / P` baik di *Booking Overview* maupun tab *Catatan Klinis SOAP* |
| Wizard Restock 3-Langkah (*Sisa Hari Stok*, *Margin Kotor %*, *Anggaran*, & *Pembulatan*) + Sub-Kelompok Harga Bundel | `backend/database/migrations/2026_12_13_000009_add_restock_budget_and_bundle_price_groups.php`, `backend/app/Domains/INV/Controllers/ProductInventoryController.php`, `backend/app/Domains/FIN/Controllers/FinanceController.php`, `backend/routes/api.php`, `frontend/src/modules/ProductsView.tsx`, `backend/tests/Feature/AssyaErpWorkflowTest.php` | COMPLETED | Endpoint `/restock-suggestions` (`daysOfStockLeft`, `avgDailySales`, `grossMarginPercent`, `suggestedOrderQty`), `budgetLimit` & `roundingUnit` di `restock_orders`, `additionalPriceGroups` di `product_bundles` terintegrasi POS `itemKind = BUNDLE` + pengurangan stok FEFO item bundel; terverifikasi PHPUnit full suite (`16 tests, 396 assertions`, `0` gagal) & `vite build` (`2232 modules`, `0` error TS) |

---

## Progress Fase 35 — Session Refresh Token, Manajemen Password & Branding Kop Klinik (Prioritas 1)

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Refresh Token Rotation & Auto-Refresh Frontend | `backend/database/migrations/2026_12_14_000010_add_refresh_tokens_and_clinic_branding.php`, `backend/app/Domains/IAM/Controllers/AuthIamController.php`, `backend/routes/api.php`, `frontend/src/services/api.ts` | COMPLETED | Tabel `user_refresh_tokens`, endpoint `POST /auth/refresh` (rotasi SHA-256 + pencabutan token lama) & `POST /auth/logout`, serta interceptor *single-flight retry* 401 otomatis di frontend |
| Ganti Password Mandiri & Reset Password Staf | `backend/app/Domains/IAM/Controllers/AuthIamController.php`, `frontend/src/App.tsx`, `frontend/src/modules/StaffView.tsx` | COMPLETED | Endpoint `POST /auth/change-password` + modal UI `Ubah Password Saya` di header serta `POST /staff/{id}/reset-password` di panel akses staf |
| Branding Logo Klinik & Kop Cetakan Terpadu | `frontend/src/components/ClinicLetterhead.tsx`, `frontend/src/modules/LocationsView.tsx`, `FinancePosView.tsx`, `ProductsView.tsx`, `CalendarView.tsx` | COMPLETED | Endpoint `GET/PUT /clinic-branding`, upload logo + edit kop pada tab **Branding & Kop Klinik**, serta render otomatis pada header, Kwitansi POS, Lembar Resep, Etiket Obat, & Surat Persetujuan |

---

## Progress Fase 36 — Gateway Pesan Riil, Pengingat Otomatis, Portal Booking Online & SATUSEHAT OAuth2 (Prioritas 2)

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Outbound Dispatch WhatsApp/SMS/SMTP & Pelacakan Error Gateway | `backend/database/migrations/2026_12_14_000011_add_outbound_dispatch_and_satusehat_config.php`, `backend/app/Domains/CAL/Services/OutboundMessagingService.php`, `backend/app/Domains/CAL/Controllers/CalendarController.php`, `frontend/src/modules/MessageHubView.tsx` | COMPLETED | Pengiriman `WHATSAPP`/`SMS` via HTTP JSON webhook & `EMAIL` via SMTP/API dari `messaging_channel_configs`; status riil `SENT`/`FAILED`, `external_message_id`, dan `error_message` tersimpan di tabel `messages` |
| Otomasi Pengingat Jatuh Tempo (H-1 Booking, Klien, Produk & Paket) | `backend/app/Domains/CAL/Services/ReminderAutomationService.php`, `backend/app/Domains/INT/Controllers/DashboardReportController.php`, `backend/routes/console.php`, `frontend/src/modules/MessageHubView.tsx` | COMPLETED | Endpoint `POST /reminders/run-due`, Artisan command `assya:send-reminders` (jadwal per jam), tabel idempotensi harian `reminder_dispatch_logs`, serta tombol **Kirim Pengingat Jatuh Tempo** di Pusat Pesan |
| Portal Booking Online Publik (`#/Booking/{slug}`) -> Tab Antrean Online | `backend/app/Domains/CAL/Controllers/CalendarController.php`, `backend/routes/api.php`, `frontend/src/modules/PublicBookingView.tsx`, `frontend/src/utils/deepLink.ts`, `frontend/src/App.tsx`, `frontend/src/modules/CalendarView.tsx` | COMPLETED | Endpoint publik `GET/POST /public/online-booking/{slug}` & rute SPA tanpa login `#/Booking/{slug}` dengan auto-registrasi klien/pasien baru & masuk langsung ke `appointments` (`queue_stage = ONLINE`, `is_confirmed = false`) |
| Konfigurasi OAuth2 SATUSEHAT Kemenkes & FHIR R4 Sync | `backend/app/Domains/INT/Controllers/DashboardReportController.php`, `backend/routes/api.php`, `frontend/src/modules/IntegrationsView.tsx`, `backend/tests/Feature/AssyaErpWorkflowTest.php`, `release-shared-hosting/5-migrasi-fase36-sql.sql` | COMPLETED | Endpoint `GET/PUT /integrations/satusehat/config`, cache token OAuth2 `client_credentials`, sync FHIR R4 `STAGING`/`PRODUCTION` dengan fallback `SIMULATION`; terverifikasi PHPUnit full suite (`18 tests, 465 assertions`, `0` gagal) & `vite build` (`2234 modules`, `0` error TS) |

---

## Progress Fase 37 — Security Hardening, Idempotency Key, Audit Trail & Backup Snapshot (Prioritas 3)

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Idempotency Key Transaksi Kritis Keuangan & Stok | `backend/database/migrations/2026_12_14_000012_add_idempotency_keys_table.php`, `backend/app/Http/Middleware/EnsureIdempotency.php`, `backend/bootstrap/app.php`, `frontend/src/services/api.ts`, `release-shared-hosting/6-migrasi-fase37-sql.sql` | COMPLETED | Tabel `idempotency_keys` + middleware `idempotent` (`X-Idempotency-Key` / `Idempotency-Key`, deteksi *payload mismatch* `409`, & *replay* aman 24 jam) pada POS Invoice, Pembayaran, Refund, Nota Kredit, Adjust/Split Stok, & Terima Restock |
| Rate Limiting, HTTP Security Headers & Granular RBAC Matrix | `backend/app/Providers/AppServiceProvider.php`, `backend/app/Http/Middleware/SecurityHeaders.php`, `backend/routes/api.php`, `frontend/src/modules/StaffView.tsx` | COMPLETED | Throttle `auth-login` (`15/min`) & `public-portal` (`30/min`), header `nosniff`/`SAMEORIGIN`/`Referrer-Policy`/`Permissions-Policy`, pengetatan RBAC modul Refund/Expenses/Accounting/SATUSEHAT/Backup/Import/Reminder, serta perluasan matriks RBAC (+`EXPORT` & 19 resource) di UI |
| Filter Audit Log, Ekspor CSV & Backup Snapshot Tenant JSON | `backend/app/Domains/IAM/Controllers/AuthIamController.php`, `backend/app/Domains/INT/Controllers/DashboardReportController.php`, `frontend/src/modules/StaffView.tsx`, `backend/tests/Feature/AssyaErpWorkflowTest.php` | COMPLETED | Filter & ekspor CSV audit trail (`GET /audit-logs/export`), unduh snapshot data klinik ber-checksum SHA-256 (`GET /system/backup-export`), terverifikasi PHPUnit full suite (`19 tests, 503 assertions`, `0` gagal) & `vite build` (`2234 modules`, `0` error TS) |

---

## Progress Fase 38 — Pusat Notifikasi Real-Time, SQL Upgrade cPanel Gabungan & Finalisasi Rilis (Prioritas 4)

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| Pusat Notifikasi Real-Time Header (`GET/POST /notifications`) | `backend/app/Domains/INT/Controllers/DashboardReportController.php`, `backend/routes/api.php`, `frontend/src/App.tsx`, `backend/tests/Feature/AssyaErpWorkflowTest.php` | COMPLETED | Dropdown lonceng notifikasi real-time dengan badge jumlah belum dibaca, navigasi deep-link otomatis (mis. dari booking online), `Tandai Dibaca`, & *auto-refresh* 60 detik |
| Skrip SQL Upgrade cPanel Idempoten & Dokumentasi Cron/Deploy | `backend/database/sql/upgrade-fase35-38-cpanel.sql`, `DEPLOYMENT.md` | COMPLETED | Gabungan SQL upgrade Fase 35–38 kompatibel MySQL 8.0 & MariaDB (`INFORMATION_SCHEMA` safe DDL) serta panduan phpMyAdmin & Cron `assya:send-reminders`; terverifikasi PHPUnit full suite (`20 tests, 513 assertions`, `0` gagal) & `vite build` (`2234 modules`, `0` error TS) |

---

## Progress Fase 39 — Fitur Klinis Veteriner Lanjutan (Jalur 2), Portal Pemilik Hewan & WA 2-Arah (Jalur 3), serta Stock Opname, Transfer Cabang & Cloud Storage S3/R2 (Jalur 5)

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| **Jalur 2:** Kartu Vaksinasi & Sertifikat, Lembar Observasi Rawat Inap, Lampiran Lab/USG & Tanda Tangan Kanvas Digital | `backend/database/migrations/2026_12_17_000013_add_vet_clinical_portal_stock_and_storage_features.php`, `backend/app/Domains/CAL/Controllers/VetClinicalController.php`, `backend/app/Domains/CAL/Controllers/CalendarController.php`, `frontend/src/components/PatientHealthBookModal.tsx`, `frontend/src/components/SignaturePadModal.tsx`, `frontend/src/modules/CalendarView.tsx`, `frontend/src/modules/CustomersView.tsx` | COMPLETED | Tabel `patient_vaccinations` (+ auto reminder booster & cetak Sertifikat Vaksin), `inpatient_observation_logs` (jadwal obat/infus/pakan, tren suhu/berat & checklist perawat), `patient_medical_attachments` (cek darah/rontgen/USG), serta kanvas TTD digital (`signature_data_url`) pada Surat Persetujuan |
| **Jalur 3:** Portal Pemilik Hewan Mandiri (`#/Portal/{slug}`) & Inbox WhatsApp 2-Arah (*Webhook Inbound*) | `backend/app/Domains/CRM/Controllers/OwnerPortalController.php`, `backend/app/Domains/CAL/Controllers/CalendarController.php`, `frontend/src/modules/PublicOwnerPortalView.tsx`, `frontend/src/modules/MessageHubView.tsx`, `frontend/src/utils/deepLink.ts`, `frontend/src/App.tsx` | COMPLETED | Login pemilik hewan via PIN 6-digit / No. Rekam Klien / Magic Link untuk melihat vaksin, hasil lab, observasi rawat inap, deposit, paket & kwitansi; webhook `POST /public/webhooks/whatsapp/{tenantCode}` ke `INBOX` + balas di thread + auto-konfirmasi booking via balasan `"YA"`/`"BATAL"` |
| **Jalur 5:** Stock Opname Terjadwal, Transfer Request Antar-Cabang Bertahap & Storage S3 / Cloudflare R2 (+ Proteksi `.htaccess` MultiPHP) | `backend/app/Domains/INT/Services/MediaStorageService.php`, `backend/app/Domains/INV/Controllers/ProductInventoryController.php`, `backend/app/Domains/INT/Controllers/DashboardReportController.php`, `frontend/src/modules/ProductsView.tsx`, `frontend/src/modules/IntegrationsView.tsx`, `.github/workflows/deploy-shared-hosting.yml`, `backend/database/sql/upgrade-fase39-cpanel.sql` | COMPLETED | Driver S3/Cloudflare R2 Signature V4 tanpa dependency tambahan, sesi `stock_opname_sessions` + posting selisih & berita acara, siklus `stock_transfer_orders` (`REQUESTED -> IN_TRANSIT -> RECEIVED/REJECTED`), preservasi otomatis handler MultiPHP cPanel saat FTPS deploy; terverifikasi PHPUnit full suite (`21 tests, 569 assertions`, `0` gagal) & `vite build` (`2237 modules`, `0` error TS) |

---

## Progress Fase 40 — Inpatient Core Suite: Peta Kandang Visual, Sterilisasi & Auto-Billing/Stok FEFO (Poin 1 & 2)

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| **Poin 1:** Peta Kandang Visual (*Ward & Cage Board*), Zona Isolasi, Proteksi Sterilisasi & Pindah Kandang | `backend/database/migrations/2026_12_17_000014_add_inpatient_cage_board_and_autobilling.php`, `backend/app/Domains/CAL/Controllers/VetClinicalController.php`, `backend/app/Domains/CAL/Controllers/CalendarController.php`, `backend/app/Domains/LOC/Controllers/LocationQueueController.php`, `frontend/src/components/InpatientWardBoard.tsx`, `frontend/src/modules/CalendarView.tsx` | COMPLETED | Pengelompokan bangsal (`GENERAL`, `ICU`, `ISOLATION`, `BOARDING`), tarif harian per kandang, status `STERILIZATION` otomatis saat pasien pulang/pindah (+ blokir `409` admisi sebelum disinfeksi), riwayat `inpatient_cage_transfers`, dan tab UI **`Peta Kandang Rawat Inap`** |
| **Poin 2:** Auto-Billing Sewa Kandang Harian, Korelasi Checklist Obat $\to$ Tagihan/Stok FEFO & Kontrol Deposit/Plafon | `backend/app/Domains/CAL/Services/InpatientBillingService.php`, `backend/app/Domains/FIN/Controllers/FinanceController.php`, `backend/routes/console.php`, `frontend/src/modules/CalendarView.tsx`, `backend/tests/Feature/AssyaErpWorkflowTest.php`, `backend/database/sql/upgrade-fase39-cpanel.sql` | COMPLETED | Akrual tarif kandang harian idempoten (+ upgrade tarif otomatis saat pindah ke ICU/Isolasi & Artisan command `assya:accrue-inpatient-charges`), checklist `DONE` obat/BHP langsung masuk `appointment_cart_items` + potong stok FEFO (`stock_deducted = true`, anti-potong ganda saat terbit Invoice POS), serta alarm *Running Bill vs Deposit & Plafon Biaya*; terverifikasi PHPUnit full suite (`22 tests, 608 assertions`, `0` gagal) & `vite build` (`2238 modules`, `0` error TS) |

---

## Progress Fase 41 — Inpatient Core Suite: MAR Standing Orders, Kalkulator Klinis, SBAR/WA Harian & Paket Pemulangan (Poin 3–6)

| Fitur | Target File | Status | Catatan |
|---|---|---|---|
| **Poin 3:** Standing Orders (*MAR Jadwal Berulang*) & *Centralized Ward Nurse Station* | `backend/database/migrations/2026_12_18_000015_add_inpatient_mar_handover_daily_report_and_discharge.php`, `backend/app/Domains/CAL/Controllers/InpatientCareController.php`, `frontend/src/components/InpatientNurseStation.tsx`, `frontend/src/modules/CalendarView.tsx`, `frontend/src/utils/deepLink.ts` | COMPLETED | Pembuatan slot terapi berulang (`q6h`/`q8h`/`q12h`/`q24h`) ke `inpatient_observation_logs`, tombol Hentikan Jadwal, serta papan kerja perawat lintas pasien (`OVERDUE` / `DUE_SOON` / `UPCOMING` / `DONE`) dengan eksekusi 1-klik (`Selesai & Tagih` FEFO / `Lewati`) |
| **Poin 4:** Kalkulator Klinis Rawat Inap (Infus `ml/jam` & `gtt/mnt`, Kalori RER/DER, Dosis `mg/kg`) | `frontend/src/components/InpatientCalculatorsPanel.tsx`, `frontend/src/modules/CalendarView.tsx` | COMPLETED | Perhitungan otomatis kecepatan infusion pump (`ml/jam` & macro/micro `tetes/mnt`), kebutuhan kalori `70 × BB^0.75 × DER`, dan konversi dosis `mg/kg` $\to$ `ml` dengan tombol terapkan langsung ke form observasi & Standing Order |
| **Poin 5:** Operan Shift (*SBAR*) & Laporan Harian Pemilik + Kirim WhatsApp 1-Klik & Portal Pemilik | `backend/app/Domains/CAL/Controllers/InpatientCareController.php`, `backend/app/Domains/CRM/Controllers/OwnerPortalController.php`, `frontend/src/modules/CalendarView.tsx`, `frontend/src/modules/PublicOwnerPortalView.tsx` | COMPLETED | Catatan operan `PAGI`/`SIANG`/`MALAM` (`inpatient_shift_handovers`) + konfirmasi penerimaan shift (`ack`), serta `inpatient_daily_reports` dengan upload foto kondisi, mood/nafsu makan, ringkasan tagihan berjalan, dispatch WhatsApp 1-klik, dan tampil realtime di **Pet Owner Portal** |
| **Poin 6:** Paket Pemulangan (*Discharge Summary* + Resep Obat Pulang + Kontrol + Sterilisasi Kandang) | `backend/app/Domains/CAL/Controllers/InpatientCareController.php`, `frontend/src/components/InpatientDischargeModal.tsx`, `frontend/src/modules/CalendarView.tsx`, `backend/tests/Feature/AssyaErpWorkflowTest.php`, `backend/database/sql/upgrade-fase39-cpanel.sql` | COMPLETED | Penerbitan `inpatient_discharge_summaries` siap cetak berkop klinik, auto-create `prescription_records` & `appointment_cart_items` obat pulang (`DISPENSE`), akrual sewa kandang hari akhir, auto-reminder kontrol (`customer_reminders`), transisi kandang ke `STERILIZATION` |
| **Paritas Ergonomi Kreloses Rawat Inap:** Grafik Vital + Entri Massal, `Batalkan Rawat Inap`, Penanda Baris/Filter `Hanya Saya`/Grup Kandang & `Slip Resep Obat` | `backend/app/Domains/CAL/Controllers/CalendarController.php`, `backend/routes/api.php`, `frontend/src/components/VitalTrendAndBulkModal.tsx`, `frontend/src/components/RxSlipModal.tsx`, `frontend/src/modules/CalendarView.tsx`, `frontend/src/App.tsx` | COMPLETED | Modal grafik garis SVG historis + **`Entri Massal`** (`/vitals/bulk`), aksi **`Batalkan Rawat Inap`** (`CANCEL_DISCHARGE` + validasi kandang), badge `Bebas Biaya` / `Klien Baru` / `Kontrol`, filter **`Hanya Saya`**, `<optgroup>` zona kandang, serta modal **`Slip Resep Obat`** per baris keranjang |
| **Paritas Penuh Edit Booking, `Ubah Sub Akun` & Rollback Antrean 8-Tahap:** Modal Edit Booking di Seluruh Antrean (`Kedatangan` s/d `Selesai` + `Rawat Inap` + Grid Kalender + Overview) | `backend/app/Domains/CAL/Controllers/CalendarController.php`, `frontend/src/components/EditBookingModal.tsx`, `frontend/src/modules/CalendarView.tsx`, `frontend/src/types/erp.ts`, `backend/tests/Feature/AssyaErpWorkflowTest.php` | COMPLETED | Perluasan `PUT /appointments/{id}` (edit sub-akun, cabang, fasilitas, jadwal/durasi, status, multi-baris servis + harga, flag `Bebas Biaya`/`Walk-In`/`Offsite`/`Darurat`, catatan + audit log), modal **`Ubah Sub Akun`** (`/switch-patient` memindah note/vital booking), rollback lengkap (`SET_TENTATIVE`, `RETURN_SCHEDULED`, `RETURN_STARTED`, `RETURN_DISPENSE`), terverifikasi PHPUnit (`23 tests, 679 assertions`) & `vite build` |
| **Menu Cepat Klien (`⚡`), Scan Card OCR & Merge Klien Duplikat:** Kamera/Upload OCR KTP/SIM/Kartu Nama (`tesseract.js`) + Deteksi Duplikat & Penggabungan Klien Menyeluruh | `backend/app/Domains/CRM/Services/CustomerCardOcrService.php`, `backend/app/Domains/CRM/Controllers/CustomerController.php`, `backend/routes/api.php`, `frontend/src/components/ScanCardOcrModal.tsx`, `frontend/src/components/MergeCustomersModal.tsx`, `frontend/src/modules/CustomersView.tsx`, `frontend/src/App.tsx`, `backend/tests/Feature/AssyaErpWorkflowTest.php` | COMPLETED | `POST /customers/scan-card` (ekstrak NIK, Nama, Gender, Telp, Email, Alamat KTP/SIM/Kartu Nama + simpan foto kartu + cek duplikat), `GET /customers/merge-preview` & upgrade `POST /customers/merge` (memindahkan seluruh relasi `customer_id` di ~21 tabel klinis/POS/CRM + saldo deposit), tombol **`⚡ Menu Cepat`** di header & toolbar Klien |
| **Paritas Penuh Multi-Hewan Booking, Scope Edit Perulangan & `Booking-lanjutan` Klik Slot:** Checkbox Multi-Pasien + Inline Sub-Akun, `THIS_ONLY`/`THIS_AND_FOLLOWING`/`ALL` di `Edit Booking`, Quick Create `⚡` & Banner Slot-Picker Kalender | `backend/app/Domains/CAL/Controllers/CalendarController.php`, `frontend/src/components/EditBookingModal.tsx`, `frontend/src/modules/CalendarView.tsx`, `frontend/src/modules/FinancePosView.tsx`, `frontend/src/modules/ProductsView.tsx`, `frontend/src/modules/ServicesView.tsx`, `frontend/src/App.tsx`, `backend/tests/Feature/AssyaErpWorkflowTest.php` | COMPLETED | Pemilihan multi-hewan (`subAccountIds[]`) + `+ Buat Sub Akun Baru` langsung saat buat booking, 3 opsi cakupan saat edit seri berulang (`repeatScope`), seluruh aksi **`⚡ Menu Cepat`** langsung membuka modal buat baru di modul target, dan **`Booking-lanjutan`** mode pilih tanggal/slot di TimeGrid Kalender; terverifikasi PHPUnit (`24 tests, 713 assertions`) & `vite build` (`2268 modules`) |

---

## Arsip Detail Fase 1 (Tahap 2C–2I)

### Progress Tahap 2C — Servis

| Submodul | Status | Catatan |
|---|---|---|
| Indeks & Overview | COMPLETED | Sepuluh submodul dan ringkasan deskripsi tercatat |
| Laporan Servis | PARTIALLY COMPLETED | Filter dan struktur agregat dicatat; isi data/chart dibatasi |
| Daftar Servis | PARTIALLY COMPLETED | Header dan filter dicatat; form tambah/detail tidak dibuka |
| Rencana Perawatan | PARTIALLY COMPLETED | Header/filter dicatat; diagnosis/row tidak dibaca |
| Langganan | PARTIALLY COMPLETED | Filter nama/status; hasil kosong pada filter aktif |
| Kategori | PARTIALLY COMPLETED | Pohon dan relasi parent-child terlihat; editor tidak dibuka |
| Kebijakan | PARTIALLY COMPLETED | Header tabel tercatat; nilai aturan tidak dibuka |
| Templat | PARTIALLY COMPLETED | Halaman kosong; struktur form tidak dibuka |
| Data Statis | PARTIALLY COMPLETED | Header dan tipe opsi dicatat; isi baris tidak dibaca |
| Pengaturan | BLOCKED | Form editable dan tab Histori; nilai tidak dicatat |
| Impor | PARTIALLY COMPLETED | Halaman/log impor diamati; format file belum terlihat |

Dokumentasi Tahap 2C: `05-SERVICE-MODULE/`.

### Progress Tahap 2D — Produk

| Submodul | Status | Catatan |
|---|---|---|
| Indeks & Overview | COMPLETED | Sebelas tautan dan deskripsi tercatat |
| Laporan Produk | PARTIALLY COMPLETED | Dashboard/filter dan report catalog teramati; laporan medis tidak dibuka |
| Daftar Produk | PARTIALLY COMPLETED | Header/filter dicatat; detail record tidak dibuka |
| Bundel | PARTIALLY COMPLETED | Header serta tipe/status filter dicatat |
| Kategori Produk | PARTIALLY COMPLETED | Tree diamati; form tidak dibuka |
| Harga Bertingkat | PARTIALLY COMPLETED | Filter tercatat; daftar kosong |
| Pengisian Stok | PARTIALLY COMPLETED | Header/filter/alasan dicatat; detail tidak dibuka |
| Mitra Pengiriman | PARTIALLY COMPLETED | Daftar kosong |
| Suplier | PARTIALLY COMPLETED | Header dicatat; nilai kontak tidak dibaca |
| Data Statis | PARTIALLY COMPLETED | Header dan tipe opsi dicatat |
| Pengaturan | BLOCKED | Form editable; nilai tidak dicatat |
| Impor | PARTIALLY COMPLETED | Log terlihat; format file belum tampak |

Dokumentasi Tahap 2D: `06-PRODUCT-MODULE/`.

### Progress Tahap 2E — Lokasi

| Submodul | Status | Catatan |
|---|---|---|
| Indeks & Overview | COMPLETED | Enam tautan dan deskripsi fungsi tercatat |
| Daftar Lokasi | PARTIALLY COMPLETED | Kolom dan tombol dicatat; nilai baris serta form tidak diperiksa |
| Fasilitas | PARTIALLY COMPLETED | Kolom dan tombol dicatat; nilai baris serta form tidak diperiksa |
| Tanggal Tutup | PARTIALLY COMPLETED | Judul dan tombol dicatat; header tabel tidak terdeteksi |
| QR Timesheet | BLOCKED | Tidak dibuka untuk menghindari QR aktual dan data individual staf |
| Sistem Antrean | PARTIALLY COMPLETED | Judul dan kontrol generik terlihat; nilai dan board tidak dibaca |
| Data Statis | PARTIALLY COMPLETED | Kolom dan tombol dicatat; nilai baris tidak diperiksa |
| Pengaturan Lokasi | BLOCKED | Tautan settings mandiri tidak terlihat; tombol Konfig tidak dibuka |

Dokumentasi Tahap 2E: `07-LOCATION-MODULE/`.

### Progress Tahap 2F — Klien & Staf

| Submodul | Status | Catatan |
|---|---|---|
| Indeks Klien | COMPLETED | Delapan submenu dan deskripsi tercatat |
| Daftar Klien | PARTIALLY COMPLETED | Header/filter action tercatat; nilai baris tidak dibaca |
| Form Klien | PARTIALLY COMPLETED | Field labels/tab saja; tidak disimpan |
| Penggabungan | PARTIALLY COMPLETED | Indeks dan tombol list tercatat; merge detail tidak dibuka |
| Scan/member card | BLOCKED | Tidak ditemukan link/area teramati; tidak menebak path |
| Indeks Staf | COMPLETED | Delapan submenu dan deskripsi tercatat |
| Daftar/form Staf | PARTIALLY COMPLETED | Tombol dan field labels tercatat; nilai personal tidak dibaca |
| Cuti & Timesheet | BLOCKED | Halaman approval tidak dibuka karena memuat data HR/attendance individual |
| Security Groups | PARTIALLY COMPLETED | Kolom group list dan struktur access control dicatat; tidak ada nilai izin diubah |

Dokumentasi Tahap 2F: `08-CLIENT-AND-STAFF-MODULE/`.

### Progress Tahap 2G — Kalender & Pusat Pesan

| Submodul | Status | Catatan |
|---|---|---|
| Tampilan Kalender | PARTIALLY COMPLETED | Mode tanggal, navigasi, filter dan toggle tercatat; nilai pilihan tidak dibaca |
| Appointment/Booking | BLOCKED | Tombol Buat/slot tidak dipilih; form tidak dibuka |
| Booking status/legend | PARTIALLY COMPLETED | Kelas `draft` teramati; legend dan status lain belum diverifikasi |
| Message Hub | PARTIALLY COMPLETED | Folder dan kontrol tercatat; isi pesan tidak dibuka |
| Message Templates | BLOCKED | Tidak ada tautan teramati; Settings tidak dibuka |
| Messaging Channels | UNKNOWN | Channel dan delivery status tidak terkonfirmasi |

Dokumentasi Tahap 2G: `09-CALENDAR-AND-MESSAGING-MODULE/`.

### Progress Tahap 2H — Keuangan & Antrean Board

| Submodul | Status | Catatan |
|---|---|---|
| Indeks Keuangan | COMPLETED | Tautan dan deskripsi 13 area dicatat |
| Penjualan/Invoice | PARTIALLY COMPLETED | Judul dan tombol dicatat; kolom/nominal tidak diambil |
| Penawaran | PARTIALLY COMPLETED | Deskripsi dan list controls dicatat; detail tidak dibuka |
| Nota Kredit | PARTIALLY COMPLETED | Deskripsi dan list controls dicatat; record tidak dibaca |
| Pengeluaran | PARTIALLY COMPLETED | Tabs status dan filter IDs tercatat; nilai transaksi tidak dibaca |
| Antrean Board | BLOCKED | Splash `Initializing Queue ...`; kolom/kartu tidak muncul |

Dokumentasi Tahap 2H: `10-FINANCE-AND-QUEUE-MODULE/`.

### Progress Tahap 2I — Laporan & Sweetpew

| Submodul | Status | Catatan |
|---|---|---|
| Katalog Laporan | COMPLETED | Kategori dan judul report tercatat tanpa membuka semua hasil |
| Filter Laporan | PARTIALLY COMPLETED | Satu report sample menunjukkan Location/Brand/Supplier/Category; export tidak dijalankan |
| Ekspor | BLOCKED | Format tidak terkonfirmasi; tombol Export tidak ditekan |
| Sweetpew | PARTIALLY COMPLETED | Header tabel dicatat; nilai record/tautan dan aksi tidak dibuka |

Dokumentasi Tahap 2I: `11-REPORTING-AND-SWEETPEW-MODULE/`.

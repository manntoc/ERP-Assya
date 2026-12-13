# Business Rules Specification — Assya Clinic & Veterinary ERP

**Dokumen:** `12-SYSTEM-SPECIFICATION/business-rules-spec.md`  
**Konvensi:**  
- Setiap aturan diberi ID unik `BR-<DOMAIN>-<NNN>`.  
- Tag `[F1: CONFIRMED]` menandakan aturan berakar langsung dari observasi terkonfirmasi Fase 1; `[F2: CLEAN-ROOM]` menandakan ketetapan desain baru untuk menutup celah `UNKNOWN` / `BLOCKED` Fase 1.

---

## 1. Identity, Access & Organization (`IAM`)

- **BR-IAM-001 `[F1: CONFIRMED]` — Isolasi Multi-Tenant:** Seluruh entitas bisnis terikat pada satu `tenant_id`. Pengguna tidak pernah dapat membaca atau memodifikasi data milik tenant lain.
- **BR-IAM-002 `[F1: CONFIRMED]` — Pemisahan User vs StaffProfile:** Tidak semua staf wajib memiliki akun login (`users`), namun setiap akun login operasional harus terhubung ke `staff_profiles` dalam tenant yang sama.
- **BR-IAM-003 `[F1: CONFIRMED]` — Security Groups & RBAC:** Hak akses diatur melalui `security_groups` (`module_key`, `resource_key`, `action`, `scope`). Staf dapat tergabung dalam satu atau lebih grup keamanan; izin efektif adalah gabungan (*union*) izin tertinggi dari grup aktifnya, kecuali dibatasi oleh kebijakan eksplisit (`access_control_policies`).
- **BR-IAM-004 `[F1: CONFIRMED]` — Pembatasan Booking Milik Sendiri:** Kebijakan `restrict_to_own_bookings` membatasi staf agar hanya dapat melihat/mengelola `appointments` di mana `appointments.staff_id = current_staff.id`, kecuali staf tersebut memiliki override role Administrator.
- **BR-IAM-005 `[F2: CLEAN-ROOM]` — Batas Booking Harian Staf:** Jika `staff_profiles.daily_booking_limit` diset (> 0), sistem menolak pembuatan booking baru untuk staf tersebut pada tanggal yang sama apabila jumlah booking aktif (`CONFIRMED`, `CHECKED_IN`, `IN_PROGRESS`, `COMPLETED`) telah mencapai batas.
- **BR-IAM-006 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Alur Persetujuan Cuti:** `staff_leave_requests` mengikuti siklus `PENDING -> APPROVED | REJECTED | CANCELLED`. Saat disetujui (`APPROVED`), sistem memvalidasi sisa saldo (`staff_leave_balances`) sesuai jenis cuti (sakit/tahunan) dan mengunci jadwal staf di kalender (`CAL`).
- **BR-IAM-007 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — QR Timesheet Dinamis:** QR absensi di lokasi (`qr_attendance_tokens`) memiliki `expires_at` (maksimal 5 menit / rotasi dinamis) dan tanda tangan HMAC agar tidak dapat difoto untuk absensi jarak jauh. Staf hanya dapat `CLOCK_IN` atau `CLOCK_OUT` ke lokasi tempat ia ditugaskan (`staff_locations`).
- **BR-IAM-008 `[F2: CLEAN-ROOM]` — Immutable Audit Log:** Setiap mutasi pada `security_group_permissions`, `access_control_policies`, `service_settings`, `product_settings`, `customer_merge_logs`, `credit_notes`, serta ekspor laporan sensitif wajib menulis rekaman permanen ke `audit_logs`.

---

## 2. Location, Facility & Queue (`LOC`)

- **BR-LOC-001 `[F1: CONFIRMED]` — Multi-Cabang:** Lokasi (`locations`) membedakan tipe operasional (`CLINIC`, `BRANCH`, `MOBILE_OFFSITE`, `WAREHOUSE`) dengan status `ACTIVE` atau `INACTIVE`. Lokasi `INACTIVE` tidak muncul pada pilihan booking baru.
- **BR-LOC-002 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Kapasitas Fasilitas:** Setiap fasilitas (`facilities`, mis. kandang rawat inap, ruang operasi, mesin USG) terikat ke tepat satu `location_id` dan memiliki `capacity >= 1`. Jumlah booking yang tumpang tindih pada fasilitas yang sama tidak boleh melebihi `capacity`.
- **BR-LOC-003 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Tanggal Tutup (*Closed Dates*):** `closed_dates` dapat berlaku untuk seluruh lokasi (`facility_id IS NULL`) atau spesifik pada satu fasilitas (`facility_id IS NOT NULL`). Pembuatan appointment baru pada rentang tanggal/jam tutup harus ditolak (kecuali override oleh Supervisor dengan alasan tercatat).
- **BR-LOC-004 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Mesin Antrean Real-Time:** Nomor antrean (`queue_tokens`) dibuat unik per `(tenant_id, location_id, queue_date, prefix, sequence_no)` dengan siklus status:  
  `WAITING -> CALLED -> IN_SERVICE -> READY_FOR_PAYMENT -> COMPLETED` (atau `SKIPPED` / `CANCELLED`).  
  Pemanggilan antrean mencatat `called_at`, `called_by_staff_id`, dan `counter_label`.
- **BR-LOC-005 `[F1: CONFIRMED]` — Data Statis Terkontrol:** Nilai dropdown reusable (`static_data_items`) dikelompokkan per `module` dan `item_type` (mis. `SERVICE:CANCELLATION_REASON`, `PRODUCT:BRAND`, `PRODUCT:RESTOCK_REASON`). Item yang sedang direferensikan oleh transaksi historis tidak boleh dihapus keras (*hard delete*), melainkan dinonaktifkan (`is_active = false`).

---

## 3. Client, Patient & CRM (`CRM`)

- **BR-CRM-001 `[F1: CONFIRMED]` — Tipe Klien & Nomor Catatan:** `customers` mendukung tipe `INDIVIDUAL` dan `BUSINESS`, dengan `record_number` (*No. Catatan*) unik per tenant (otomatis dibuat jika kosong).
- **BR-CRM-002 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Pemisahan Klien & Sub-Akun/Pasien:** Setiap `customer_sub_accounts` (hewan peliharaan/pasien atau anggota keluarga) wajib terhubung ke satu `customer_id` induk. Catatan medis, jadwal vaksinasi, dan rencana perawatan menempel pada `sub_account_id`, sedangkan penagihan invoice dan saldo kredit menempel pada `customer_id`.
- **BR-CRM-003 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Aturan Penggabungan Duplikat (*Customer Merge*):** Penggabungan membutuhkan `source_customer_id` != `target_customer_id` dalam tenant yang sama, memilih strategi resolusi tiap field yang konflik, memindahkan seluruh `sub_accounts`, `appointments`, `sales_invoices`, `customer_packages`, dan menggabungkan `credit_balance` ke target, menandai `source_customer` sebagai `MERGED` (soft-archived), dan mencatat snapshot lengkap sebelum/sesudah ke `customer_merge_logs`.
- **BR-CRM-004 `[F1: CONFIRMED]` — Registrasi Mandiri:** Pengajuan registrasi mandiri (`self_registration_submissions`) berstatus `PENDING` hingga diverifikasi/dikonfirmasi atau otomatis dipadankan berdasarkan nomor telepon/email agar mencegah duplikasi klien.
- **BR-CRM-005 `[F2: CLEAN-ROOM]` — Saldo Deposit / Kredit Klien:** `customer_credit_balances` hanya boleh dimutasi melalui transaksi terverifikasi (`DEPOSIT_TOPUP`, `INVOICE_PAYMENT`, `CREDIT_NOTE_ISSUED`, `REFUND_PAID`). Saldo tidak boleh bernilai negatif.

---

## 4. Service & Clinical Care (`SVC`)

- **BR-SVC-001 `[F1: CONFIRMED]` — Tipe Layanan:** Katalog layanan (`services`) terbagi menjadi `SERVICE` (janji temu 1-ke-1) dan `CLASS` (sesi berkelompok dengan `max_capacity > 1`).
- **BR-SVC-002 `[F1: CONFIRMED]` — Hierarki Kategori Servis:** `service_categories` mendukung pohon bertingkat tanpa batas melalui `parent_id` (mis. `Operasi > FRAKTUR`), dengan larangan siklus (*no circular parent reference*).
- **BR-SVC-003 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Waktu Jeda (*Buffer Time*):** Durasi pemblokiran kalender aktual adalah `buffer_before_minutes + duration_minutes + buffer_after_minutes`. Nilai buffer per servis menimpa (*override*) nilai default pada `service_settings`. Jika opsi `enforce_gap_between_bookings = true` aktif, sistem menolak booking yang menabrak zona buffer booking berdekatan.
- **BR-SVC-004 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Kebijakan & Persetujuan (*Service Policy*):** Setiap servis atau langganan dapat mengaitkan `service_policy_id` yang mendefinisikan `cancellation_window_hours`, `reschedule_window_hours`, `refund_percentage`, dan `consent_text`. Pembatalan di luar batas jam gratis dapat dikenakan biaya penalti atau pemotongan deposit.
- **BR-SVC-005 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Rencana Perawatan (*Treatment Plan*):** `treatment_plans` mengaitkan diagnosis klinis, lokasi, masa berlaku (`duration_days`), dan item komposisi (`treatment_plan_items` berupa Servis atau Produk beserta `quantity_sessions`). Penebusan sesi mengurangi sisa kuota dan terhenti otomatis setelah `expires_at` terlewati.
- **BR-SVC-006 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Langganan Servis (*Service Subscription*):** Langganan memiliki siklus tagihan (`WEEKLY`, `MONTHLY`, `QUARTERLY`, `YEARLY`), `auto_renew` boolean, kuota sesi per siklus, dan status (`ACTIVE`, `PAUSED`, `EXPIRED`, `CANCELLED`).
- **BR-SVC-007 `[F1: CONFIRMED]` — Informasi Wajib Klien pada Booking:** `service_settings.required_client_fields` (JSONB flags untuk `phone`, `email`, `messenger`, `address`, `id_number`) divalidasi saat konfirmasi booking online maupun resepsionis.

---

## 5. Product & Inventory (`INV`)

- **BR-INV-001 `[F1: CONFIRMED]` — Tipe Produk & SKU Unik:** Produk bertipe `STANDARD` atau `GROUP`. `sku` wajib unik per tenant (`UNIQUE (tenant_id, sku)` saat `deleted_at IS NULL`).
- **BR-INV-002 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Bundel & Obat Racik:** `product_bundles` memiliki tipe `REGULAR`, `COMPOUND_MED` (*Obat Racik*), atau `SERVICE_BUNDLE` dengan status `DRAFT`, `ACTIVE`, `INACTIVE`. Hanya bundel `ACTIVE` yang boleh dijual. Saat penjualan dikonfirmasi, seluruh komponen produk dalam `product_bundle_items` dikurangi stoknya secara proporsional; untuk `COMPOUND_MED`, komposisi dapat disesuaikan per resep sebelum finalisasi.
- **BR-INV-003 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Harga Bertingkat (*Volume Pricing*):** Aturan `volume_pricing_rules` dievaluasi berdasarkan prioritas: (1) Spesifik `product_id` + `customer_group_id`, (2) Spesifik `product_id` semua grup, (3) `product_group` + `customer_group_id`. Jika kuantitas item memenuhi `min_qty <= qty <= COALESCE(max_qty, INFINITY)`, harga tier berlaku menggantikan harga standar.
- **BR-INV-004 `[F2: CLEAN-ROOM]` — Stok Per Lokasi & FEFO Batch:** Stok dilacak per `(location_id, product_id)` dan dipecah ke `product_batches` (`batch_number`, `expiry_date`, `qty_remaining`). Pengeluaran stok otomatis memilih batch dengan `expiry_date` terdekat (*First-Expired, First-Out / FEFO*) dan menolak pengeluaran jika batch telah kedaluwarsa (`expiry_date < CURRENT_DATE`) atau stok tersedia kurang (kecuali tenant mengizinkan `allow_negative_stock = true`).
- **BR-INV-005 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Immutable Stock Ledger:** Tidak ada kode yang boleh mengubah `qty_on_hand` tanpa menyisipkan baris ke `stock_ledger_entries` (`RESTOCK`, `SALE`, `CREDIT_NOTE_RETURN`, `TRANSFER_IN`, `TRANSFER_OUT`, `ADJUSTMENT`, `WASTE_EXPIRED`).
- **BR-INV-006 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Restock Workflow:** `restock_orders` mencatat alasan (`SCHEDULED`, `UNEXPECTED_LOW_STOCK`) dan alur `DRAFT -> ORDERED -> PARTIALLY_RECEIVED -> RECEIVED | CANCELLED`. Hanya status `RECEIVED` / `PARTIALLY_RECEIVED` yang menambah stok fisik dan membuat batch baru.
- **BR-INV-007 `[F1: CONFIRMED]` — Keamanan HPP & Tanda Tangan Resep:**
  - Sesuai `product_settings`: jika `restrict_cost_to_security_groups = true`, field `cost_price` di-mask (`null`) dari respon API bagi pengguna di luar grup berwenang; jika `require_click_to_view_cost = true`, UI menyembunyikan nilai secara default dan mencatat event akses saat dibuka.
  - Jika `require_staff_signature_on_rx = true`, resep (`prescription_records`) terutama untuk produk `is_psychotropic = true` tidak dapat berstatus `DISPENSED` sebelum memiliki `signed_by_staff_id` dan `signed_at`.

---

## 6. Promotion & Marketing (`PRM`)

- **BR-PRM-001 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Diskon & Aturan Stacking:** `discounts` dibedakan menjadi cakupan `PER_ORDER` atau `PER_ITEM`, dengan status `ACTIVE` / `INACTIVE` serta masa berlaku (`valid_from` s/d `valid_until`) dan kuota `max_uses`. Secara default, maksimal 1 diskon `PER_ITEM` per baris dan 1 diskon `PER_ORDER` per invoice kecuali `is_stackable = true`. Diskon tidak boleh menghasilkan `line_total < 0`.
- **BR-PRM-002 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Paket Promosi & Kedaluwarsa:** `promo_packages` dapat berisi item `SERVICE` maupun `PRODUCT`. Saat dibeli klien, sistem menerbitkan `customer_packages` dengan `remaining_units` dan `expires_at`. Pengingat kedaluwarsa (`promotion_settings`) memicu pesan otomatis H-N hari/minggu sebelum `expires_at`.
- **BR-PRM-003 `[F1: CONFIRMED]` — Mitra & News Feed:** `partners` menyimpan relasi rujukan/kerja sama eksternal, sedangkan `news_articles` mendukung siklus `DRAFT -> PUBLISHED -> ARCHIVED` untuk distribusi informasi ke klien.

---

## 7. Calendar, Booking & Messaging (`CAL`)

- **BR-CAL-001 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Siklus Status Booking:** Status `appointments` terstandar:  
  `DRAFT -> PENDING -> CONFIRMED -> CHECKED_IN -> IN_PROGRESS -> COMPLETED`  
  Transisi keluar yang sah: `CANCELLED`, `NO_SHOW`, atau `REJECTED` (untuk booking online). Pembatalan, penjadwalan ulang, dan penolakan booking online wajib menyertakan alasan dari `static_data_items` bila diwajibkan oleh `service_settings`.
- **BR-CAL-002 `[F2: CLEAN-ROOM]` — Anti Double-Booking:** Untuk layanan bertipe `SERVICE`, pada rentang `[start_at - buffer_before, end_at + buffer_after)`, staf yang sama tidak boleh memiliki dua booking aktif sekaligus (`CONFIRMED`, `CHECKED_IN`, `IN_PROGRESS`), dan fasilitas tidak boleh melebihi `capacity`.
- **BR-CAL-003 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Daftar Tunggu (*Waitlist*):** Jika slot penuh, klien dapat masuk ke `appointment_waitlist` dengan preferensi tanggal, layanan, lokasi, dan staf. Ketika slot terbuka (akibat pembatalan), staf/sistem dapat mengonversi entri waitlist menjadi booking.
- **BR-CAL-004 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Message Hub Multi-Channel:** Pesan dalam `messages` diklasifikasikan menurut folder (`INBOX`, `SENT`, `DRAFTS`), penanda (`is_starred`, `is_important`), kategori (`CUSTOMER`, `PARTNER`, `SYSTEM`), dan channel (`IN_APP`, `EMAIL`, `SMS`, `WHATSAPP`). Pengiriman eksternal mencatat `delivery_status` (`QUEUED`, `SENT`, `DELIVERED`, `FAILED`) dan `retry_count`.

---

## 8. Finance, Billing & Accounting (`FIN`)

- **BR-FIN-001 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Siklus Penawaran ke Penjualan:** `quotations` (`DRAFT -> SENT -> ACCEPTED | REJECTED | EXPIRED`) dapat dikonversi secara atomik menjadi satu `sales_invoices` (`DRAFT -> ISSUED`) dengan menyalin seluruh line item dan mengunci stok saat `ISSUED`.
- **BR-FIN-002 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Status Pembayaran Invoice:** `sales_invoices` menghitung `total_amount = subtotal - discount_total + tax_total` dan `balance_due = total_amount - paid_amount - credit_applied`. Status pembayaran otomatis diturunkan:
  - `UNPAID`: `paid_amount + credit_applied = 0`
  - `PARTIALLY_PAID`: `0 < paid_amount + credit_applied < total_amount`
  - `PAID`: `balance_due = 0`
  - `OVERPAID` / Deposit: kelebihan pembayaran otomatis dikreditkan ke `customer_credit_balances` atau dicatat sebagai `REFUND` tertunda.
- **BR-FIN-003 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Nota Kredit (*Credit Note*):** `credit_notes` harus merujuk pada `sales_invoice_id` yang sah dan berstatus `ISSUED` / `PAID` / `PARTIALLY_PAID`. Total nilai akumulasi nota kredit pada satu invoice tidak boleh melebihi `sales_invoices.total_amount`. Saat disetujui (`APPROVED`), nota kredit mengurangi `balance_due` invoice atau menambah `customer_credit_balances`, dan dapat memicu pengembalian stok bila item produk dikembalikan dalam kondisi layak jual.
- **BR-FIN-004 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Pengeluaran Klinik 5 Tahap:** `clinic_expenses` mengikuti 5 kelompok alur yang diamati di Fase 1: `CURRENT` (draf/baru), `PENDING_APPROVAL`, `PENDING_PAYMENT`, `COMPLETED`, dan `RECURRING` (templat berulang dengan `recurrence_rule` yang menghasilkan entri `CURRENT`/`PENDING_APPROVAL` terjadwal).
- **BR-FIN-005 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Pajak & Pemetaan Pajak:** Tarif pajak (`tax_rates`, mis. PPN/SST) dipetakan melalui `tax_mappings` berdasarkan kombinasi `location_id` dan kategori/item. Invoice mengunci `tax_rate_percent` pada saat penerbitan agar audit pajak (`SST filing`) tetap akurat meski tarif diubah kemudian.
- **BR-FIN-006 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Komisi Staf & Referral:** Komisi dihitung setelah invoice mencapai status `PAID` (atau sesuai konfigurasi basis akrual/kas) berdasarkan `commission_rules` (% atau nilai tetap per servis/produk/staf/referral) dan dicatat ke `commission_ledger` untuk keperluan pembayaran dan pembalikan jika terjadi `CreditNote` / `Refund`.

---

## 9. Reporting, Bulk Import & Integrations (`INT`)

- **BR-INT-001 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Katalog Laporan & Pembatasan Akses:** Laporan dikelompokkan ke 8 kategori utama (`Bookings`, `Customers`, `Deposit`, `Expenses`, `Products`, `Sales`, `Service`, `Staff`) + `Frequently Used`. Laporan sensitif (`Products - Cost`, `Prescription book`, `Psychotropic substances`, `Staff performance`, `Daily audit`) memerlukan izin RBAC spesifik serta mencatat peristiwa ekspor ke `audit_logs`.
- **BR-INT-002 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Impor Massal (*Bulk Import*):** Mendukung unggahan `CSV`/`XLSX` untuk modul `SERVICE`, `PRODUCT`, `CUSTOMER`. Setiap pekerjaan mencatat `total_rows`, `imported_count`, `rejected_count`, status (`VALIDATING`, `PROCESSING`, `COMPLETED`, `COMPLETED_WITH_ERRORS`, `FAILED`), dan detail error per nomor baris (`bulk_import_errors`).
- **BR-INT-003 `[F1: CONFIRMED + F2: CLEAN-ROOM]` — Konektor Sweetpew & SATUSEHAT:**
  - `sweetpew_connections` menyinkronkan katalog/slot terpilih ke toko online eksternal secara idempoten (berbasis `external_booking_id`) dan melacak `progress_percent`.
  - `satusehat_sync_logs` mengelola pengiriman data pasien/encounter/kondisi ke API SATUSEHAT dengan payload tervalidasi dan status `PENDING | SYNCED | FAILED`.

# Pemetaan Bounded Contexts & Domain Boundaries (DDD)

**Dokumen:** `12-SYSTEM-SPECIFICATION/domain-boundaries.md`  
**Tujuan:** Menetapkan batas domain (*Bounded Contexts*), *Ubiquitous Language*, pola integrasi antar-konteks (*Context Map*), dan *Domain Events* untuk mencegah kebocoran model data maupun ketergantungan sirkular.

---

## 1. Peta Bounded Context (9 Konteks Terisolasi)

| Kode | Bounded Context | Tanggung Jawab Inti | Entitas Agregat Utama |
|---|---|---|---|
| **IAM** | Identity, Access & Organization | Autentikasi JWT, isolasi tenant, profil & jadwal staf, cuti, timesheet/QR, grup keamanan & RBAC, audit log global. | `Tenant`, `User`, `StaffProfile`, `SecurityGroup`, `StaffLeaveRequest`, `StaffTimesheet`, `AuditLog` |
| **LOC** | Location, Facility & Queue | Cabang/lokasi operasional, fasilitas berkapasitas terbatas, tanggal tutup, konfigurasi antrean & papan antrean real-time, data statis terpusat. | `Location`, `Facility`, `ClosedDate`, `QueueConfig`, `QueueToken`, `StaticDataItem` |
| **CRM** | Client, Patient & CRM | Klien (perorangan/bisnis), sub-akun/pasien (hewan/subjek klinis), grup klien, templat profil, registrasi mandiri, penggabungan duplikat, saldo deposit/kredit. | `Customer`, `CustomerSubAccount`, `CustomerGroup`, `CustomerMergeLog`, `CustomerCreditBalance` |
| **SVC** | Service & Clinical Care | Katalog servis & kelas, pohon kategori servis, kebijakan & persetujuan, templat booking, rencana perawatan, langganan servis, catatan klinis/diagnosis. | `Service`, `ServiceCategory`, `ServicePolicy`, `TreatmentPlan`, `ServiceSubscription`, `PatientClinicalNote` |
| **INV** | Product & Inventory | Katalog produk, kategori produk, bundel (reguler/racik/servis), harga bertingkat, stok per lokasi & batch/kedaluwarsa, restock, suplier, mitra kirim, buku resep & psikotropika. | `Product`, `ProductBatch`, `ProductBundle`, `VolumePricingRule`, `RestockOrder`, `StockLedgerEntry`, `PrescriptionRecord` |
| **PRM** | Promotion & Marketing | Diskon (*Per Order* / *Per Item*), paket promosi & penebusan kuota sesi/nilai klien, kebijakan paket, mitra, *News Feed*, pengingat kedaluwarsa paket. | `Discount`, `PromoPackage`, `CustomerPackage`, `PackagePolicy`, `Partner`, `NewsArticle` |
| **CAL** | Calendar, Booking & Messaging | Jadwal janji temu (staf + fasilitas), daftar tunggu (*waitlist*), pusat pesan multi-folder & multi-channel, templat pesan & pengingat otomatis. | `Appointment`, `AppointmentWaitlist`, `MessageThread`, `Message`, `MessageTemplate` |
| **FIN** | Finance, Billing & Accounting | Penawaran (*Quotation*), invoice penjualan (*Sale*), pembayaran, nota kredit, refund, pengeluaran klinik, tarif & pemetaan pajak, komisi staf/referral, ekspor akuntansi. | `Quotation`, `SalesInvoice`, `Payment`, `CreditNote`, `Refund`, `ClinicExpense`, `CommissionLedger`, `TaxRate` |
| **INT** | Reporting, Bulk Import & Integrations | Katalog laporan & ekspor, metrik dasbor Beranda, impor massal CSV/XLSX, pengumuman & *Quick Learning*, notifikasi sistem, konektor **Sweetpew** & **SATUSEHAT**. | `BulkImportJob`, `SweetpewConnection`, `SatusehatSyncLog`, `Notification`, `SystemAnnouncement` |

---

## 2. Context Map (Pola Hubungan Antar-Konteks)

```text
                       +-------------------+
                       |        IAM        | (Shared Identity / Auth Kernel)
                       +-------------------+
                         /   |       |    \
          (Customer-Supplier)|       |     (Published Language: Staff/Perms)
                       v     v       v      v
+-------+           +-----+  |    +-----+  +-----+
|  LOC  |---------->| CAL |<-+----| SVC |  | CRM |
+-------+ (Conform) +-----+       +-----+  +-----+
   |                   | \           |       /  |
   |                   |  \          |      /   |
   |                   v   \         v     v    |
   |                +-----+ \------>+-----+     |
   |                | PRM |-------->| FIN |<----+
   |                +-----+         +-----+
   |                   |               ^
   |                   v               |
   +----------------->+-----+----------+
                      | INV |
                      +-----+
                         |
                         v (Open Host Service / Read Models + ACL)
                      +-----+
                      | INT | <====> [Sweetpew / SATUSEHAT External APIs]
                      +-----+
```

### Penjelasan Relasi Integrasi

1. **IAM -> Semua Konteks (`Shared Kernel` ringan / ID Reference):**
   - Setiap konteks hanya menyimpan `tenant_id`, `created_by` (`user_id`), atau `staff_id` tanpa me-mutate tabel `users` / `security_groups`.
   - Middleware RBAC mengevaluasi izin melalui modul **IAM** sebelum perintah masuk ke domain handler.
2. **LOC -> CAL, SVC, INV, FIN (`Upstream / Published Language`):**
   - `location_id` dan `facility_id` menjadi konteks operasional wajib pada penjadwalan (`CAL`), stok (`INV`), dan transaksi (`FIN`).
   - `CAL` wajib memeriksa `ClosedDate` dan `Facility.capacity` dari `LOC` sebelum mengonfirmasi booking.
3. **CRM -> CAL, SVC, PRM, FIN (`Customer-Supplier`):**
   - `CAL` dan `FIN` mereferensikan `customer_id` dan opsional `customer_sub_account_id`.
   - Saat terjadi penggabungan klien (`CustomerMerged`), konteks `CRM` memublikasikan event agar `CAL`, `FIN`, dan `PRM` memindahkan referensi `customer_id` lama ke `target_customer_id` secara konsisten (atau mempertahankan riwayat melalui alias tabel).
4. **SVC + INV + PRM -> FIN (`Published Language` untuk Pricing & Line Items):**
   - `FIN` tidak menyimpan katalog produk/servis sendiri; `SalesInvoiceItem` merekam **snapshot** harga, nama item, tarif pajak, dan referensi ID asal (`SERVICE`, `PRODUCT`, `BUNDLE`, `PROMO_PACKAGE`, `TREATMENT_PLAN`) agar perubahan harga katalog di masa depan tidak merusak histori invoice.
   - `FIN` memanggil kontrak domain `INV` untuk mereservasi/mengurangi stok saat invoice dikonfirmasi dan mengembalikan stok saat `CreditNote` atau pembatalan terjadi.
5. **CAL <-> LOC Queue (`Event-Driven`):**
   - Saat status `Appointment` berubah menjadi `CHECKED_IN`, `CAL` memancarkan `AppointmentCheckedIn` dan `LOC` otomatis menerbitkan/memperbarui `QueueToken`.
6. **INT (Reporting & External Connectors) -> Semua Konteks (`CQRS Read Models` & `Anti-Corruption Layer`):**
   - **Laporan & Dashboard Beranda:** membaca dari *read views* / query terindeks lintas konteks tanpa mengunci transaksi OLTP.
   - **Sweetpew & SATUSEHAT:** dibungkus oleh *Anti-Corruption Layer (ACL)* di konteks `INT` sehingga perubahan format API pihak ketiga tidak pernah menyentuh skema inti `CRM`, `SVC`, atau `CAL`.

---

## 3. Batasan Kepemilikan Data (Strict Ownership Rules)

1. **Dilarang Cross-Context Write Langsung:** Konteks `FIN` tidak boleh langsung `UPDATE product_location_stocks`; mutasi harus lewat layanan domain `INV` agar `stock_ledger_entries` selalu tercatat.
2. **Pemisahan Klien vs Pasien:** Konteks `FIN` menagih ke `Customer` (pembayar), sedangkan konteks `SVC` dan `INV` (resep) mencatat konteks klinis pada `CustomerSubAccount` (pasien/hewan).
3. **Isolasi Data Sensitif:**
   - Kolom `cost_price` berada di `INV` (`products`, `product_batches`) dan dijaga oleh izin khusus `inventory.cost:read`.
   - Catatan klinis (`patient_clinical_notes`) dan resep psikotropika (`prescription_records`) hanya dapat diakses oleh role klinis/apoteker berwenang.
4. **Snapshot Keuangan:** Setiap `sales_invoice_items`, `quotation_items`, dan `credit_note_items` menyimpan `unit_price`, `tax_rate_percent`, `discount_amount`, dan `line_total` sebagai nilai historis yang tidak boleh berubah ketika katalog `SVC`/`INV`/`PRM` diedit.

---

## 4. Katalog Domain Events Utama

| Domain Event | Produser | Konsumen | Efek Samping |
|---|---|---|---|
| `CustomerMerged` | `CRM` | `CAL`, `FIN`, `PRM`, `SVC` | Re-link seluruh booking, invoice, saldo kredit, paket aktif, dan sub-akun ke `target_customer_id`. |
| `AppointmentScheduled` | `CAL` | `CAL` (Messaging), `INT` (Notif) | Menjadwalkan pengingat klien & staf sesuai `service_settings`. |
| `AppointmentCheckedIn` | `CAL` | `LOC` (Queue) | Membuat atau memindahkan `QueueToken` ke tahap `WAITING`. |
| `SaleInvoiceConfirmed` | `FIN` | `INV`, `PRM`, `CRM` | Mengurangi stok (`INV`), memotong kuota paket/diskon (`PRM`), menghitung poin/saldo kredit (`CRM`), mencatat komisi (`FIN`). |
| `CreditNoteIssued` | `FIN` | `INV`, `CRM` | Opsional pengembalian stok (`restock`) dan penambahan saldo kredit klien (`customer_credit_balances`). |
| `RestockReceived` | `INV` | `INV` (Ledger/Batch), `FIN` | Menambah `product_batches`, mencatat `stock_ledger_entries`, dan opsional membuat draf `clinic_expenses`. |
| `PrescriptionSigned` | `INV` | `INT` (Audit & Reports) | Mengunci resep agar tidak dapat diedit ulang dan memasukkan ke buku resep / laporan psikotropika. |
| `PackageExpiringSoon` | `PRM` | `CAL` (Messaging) | Mengirim pengingat ke klien melalui channel sesuai `promotion_settings`. |
| `StaffLeaveApproved` | `IAM` | `CAL` | Menandai staf tidak tersedia pada kalender di rentang tanggal cuti dan memicu penanda konflik jika ada booking. |

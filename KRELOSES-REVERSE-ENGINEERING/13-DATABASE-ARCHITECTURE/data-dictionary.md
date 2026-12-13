# Kamus Data Rinci (Data Dictionary) — Assya Clinic & Veterinary ERP

**Dokumen:** `13-DATABASE-ARCHITECTURE/data-dictionary.md`  
**Referensi DDL:** `13-DATABASE-ARCHITECTURE/schema.sql`

> [!NOTE]
> **Konvensi Standar Seluruh Tabel:**
> - `id` (`UUID`, `PK`, `DEFAULT gen_random_uuid()`): Pengenal unik global bebas tebak (anti-IDOR).
> - `tenant_id` (`UUID`, `NOT NULL`, `FK -> tenants.id`): Kunci isolasi multi-tenant wajib pada seluruh tabel bisnis.
> - `created_at`, `updated_at` (`TIMESTAMPTZ`, `NOT NULL`, `DEFAULT NOW()`): Stempel waktu UTC otomatis diperbarui via trigger.
> - `deleted_at` (`TIMESTAMPTZ`, `NULL`): Penanda *soft-delete* pada entitas master/transaksional utama; indeks unik memakai klausa parsial `WHERE deleted_at IS NULL`.

---

## 1. Bounded Context: IAM (`Identity, Access & Organization`)

### 1.1 `tenants`
Menyimpan profil organisasi/klinik induk untuk isolasi multi-tenant.
- `code` (`VARCHAR(50)`, `UNIQUE`, `NOT NULL`): Kode slug unik tenant.
- `name` (`VARCHAR(150)`, `NOT NULL`): Nama resmi klinik/grup usaha.
- `currency_code` (`CHAR(3)`, `DEFAULT 'IDR'`): Mata uang utama pelaporan.
- `timezone` (`VARCHAR(64)`, `DEFAULT 'Asia/Jakarta'`): Zona waktu acuan tampilan.
- `status` (`VARCHAR(20)`): `ACTIVE | SUSPENDED | ARCHIVED`.
- `settings_json` (`JSONB`): Konfigurasi global tenant.

### 1.2 `users`
Akun kredensial autentikasi sistem (dipisahkan dari atribut HR staf).
- `username` (`VARCHAR(100)`, `NOT NULL`): Nama pengguna unik per tenant (case-insensitive).
- `email` (`VARCHAR(255)`, `NOT NULL`): Email login unik per tenant.
- `password_hash` (`TEXT`, `NOT NULL`): Hash Argon2id/Bcrypt kata sandi.
- `is_active` (`BOOLEAN`, `DEFAULT TRUE`): Status aktif login.
- `is_tenant_owner` (`BOOLEAN`, `DEFAULT FALSE`): Penanda pemilik utama tenant.
- `failed_attempts` (`INTEGER`), `locked_until` (`TIMESTAMPTZ`): Proteksi brute-force login.

### 1.3 `security_groups`, `security_group_permissions`, `user_security_groups`, `access_control_policies`
Implementasi RBAC berdasarkan Fase 1 `/SecurityGroup/List` & `/SecurityGroup/AccessControl`.
- `security_groups`: `name`, `description`, `is_system_group`, `status` (`ACTIVE | INACTIVE`).
- `security_group_permissions`: `module_key` (mis. `CALENDAR`, `FINANCE`, `INVENTORY`), `resource_key` (mis. `cost_price`, `appointment`), `action` (`READ | CREATE | UPDATE | DELETE | EXPORT | APPROVE | CONFIGURE`), `scope` (`ALL | LOCATION | OWN`).
- `access_control_policies`: `restrict_to_own_bookings` (`BOOLEAN`, langsung memetakan kontrol *"Batasi staf agar hanya dapat melihat booking milik mereka sendiri"*), `enforce_location_scope`, `session_timeout_minutes`, `password_min_length`.

### 1.4 `staff_profiles`, `staff_locations`, `staff_leave_balances`, `staff_leave_requests`, `qr_attendance_tokens`, `staff_timesheets`, `staff_annual_reviews`
- `staff_profiles`: Memetakan seluruh label form `/Staff/Add`: `first_name`, `last_name`, `nickname`, `gender`, `job_title`, `team_name`, `registration_number` (STR/SIP dokter), `qualification_ptr`, `id_type`, `id_number`, `date_of_birth`, `start_date`, `end_date`, `annual_review_date`, `sick_leave_quota_days`, `annual_leave_quota_days`, `pay_period` (`HOURLY | DAILY | WEEKLY | MONTHLY`), `pay_amount` (`NUMERIC(18,2)`), `daily_booking_limit`, `working_hours_json`, `phone`, `email`, `messenger_handle`, `address_json`, `status` (`ACTIVE | ON_LEAVE | INACTIVE | TERMINATED`).
- `staff_leave_balances`: `year`, `leave_type` (`ANNUAL | SICK | UNPAID | SPECIAL`), `entitled_days`, `used_days`, `remaining_days` (*generated column*).
- `staff_leave_requests`: `start_date`, `end_date`, `total_days`, `status` (`PENDING | APPROVED | REJECTED | CANCELLED`), `reviewed_by_id`, `reviewed_at`.
- `qr_attendance_tokens`: `location_id`, `token_hash` (`UNIQUE`), `expires_at` (token dinamis anti-spoofing).
- `staff_timesheets`: `work_date`, `clock_in_at`, `clock_out_at`, `source` (`QR_SCAN | MANUAL | ADMIN_ADJUST`), `approval_status` (`PENDING | APPROVED | REJECTED`).

### 1.5 `audit_logs`
Rekam jejak permanen (*append-only*) seluruh perubahan kritis & akses sensitif.
- `actor_user_id`, `module_key`, `entity_type`, `entity_id`, `action`, `before_state` (`JSONB`), `after_state` (`JSONB`), `ip_address` (`INET`), `user_agent`.

---

## 2. Bounded Context: LOC (`Location, Facility, Queue & Static Data`)

### 2.1 `locations`
Memetakan `/Location/List` (`Nama`, `Tipe`, `Alamat`, `Kota`, `Telepon`, `Status`).
- `code` (`VARCHAR(30)`), `name` (`VARCHAR(150)`), `location_type` (`CLINIC | BRANCH | MOBILE_OFFSITE | WAREHOUSE`), `address_line`, `city`, `province`, `postal_code`, `phone`, `email`, `timezone`, `operating_hours` (`JSONB`), `status` (`ACTIVE | INACTIVE`).

### 2.2 `facilities`
Memetakan `/Facility/List` (`Nama`, `Lokasi`, `Kapasitas`, `Unit`, `Status`).
- `location_id` (`FK -> locations.id`), `name`, `facility_type` (`ROOM | INPATIENT_CAGE | OPERATING_THEATER | EQUIPMENT | GROOMING_STATION`), `capacity` (`INTEGER >= 1`), `unit_label`, `status` (`ACTIVE | MAINTENANCE | INACTIVE`).

### 2.3 `closed_dates`
Memetakan `/ClosedDate/List`.
- `location_id` (opsional), `facility_id` (opsional), `title`, `start_at`, `end_at`, `is_all_day`, `reason`.

### 2.4 `static_data_items`
Konsolidasi tabel `StaticData` lintas modul (`Tipe`, `Nama`, `Deskripsi`).
- `module_key` (`PROMOTION | SERVICE | PRODUCT | LOCATION | CLIENT | STAFF | FINANCE`), `item_type`, `name`, `description`, `sort_order`, `is_active`.

### 2.5 `queue_configs` & `queue_tokens`
Implementasi bersih `/Queue/Dashboard` dan `/Queue/Board`.
- `queue_configs`: `location_id`, `queue_prefix`, `service_lanes` (`JSONB`), `sound_enabled`, `display_welcome_text`, `auto_call_next`.
- `queue_tokens`: `queue_date`, `lane_name`, `token_prefix`, `sequence_no`, `display_code` (mis. `A-014`), `counter_label`, `status` (`WAITING | CALLED | IN_SERVICE | READY_FOR_PAYMENT | COMPLETED | SKIPPED | CANCELLED`), `checked_in_at`, `called_at`, `completed_at`.

---

## 3. Bounded Context: CRM (`Client, Patient/Sub-Account & Credit`)

### 3.1 `customer_groups`
Memetakan segmen pelaporan Beranda & Klien (`Belum teridentifikasi`, `Standard`, `VIP`, `VVIP`, `Custom`).
- `name`, `reporting_segment` (`UNIDENTIFIED | STANDARD | VIP | VVIP | CUSTOM`), `is_active`.

### 3.2 `customers`
Memetakan `/Customer/List` & `/Customer/Add`.
- `record_number` (*No. Catatan*, unik per tenant), `customer_type` (`INDIVIDUAL | BUSINESS`), `title`, `first_name`, `middle_name`, `last_name`, `nickname`, `gender`, `date_of_birth`, `id_type`, `id_number`, `occupation`, `ethnicity`, `religion`, `marital_status`, `referred_by_customer_id` (self-FK), `portal_username`, `joined_at`, `status` (`ACTIVE | INACTIVE | MERGED`), `merged_into_customer_id`.

### 3.3 `customer_sub_accounts`
Pemodelan eksplisit untuk *Sub Akun / Pasien / Hewan Peliharaan* (menutup ambiguitas Fase 1 dan mendukung laporan `By diagnosis, species & gender` serta `Satusehat integration`).
- `customer_id` (`FK -> customers.id`), `sub_account_code`, `name`, `subject_kind` (`PET | HUMAN_DEPENDENT | OTHER`), `species`, `breed`, `gender` (`MALE | FEMALE | NEUTERED_MALE | SPAYED_FEMALE | UNKNOWN`), `date_of_birth`, `microchip_number`, `satusehat_ihs_id`, `allergies`, `status` (`ACTIVE | DECEASED | INACTIVE`).

### 3.4 `customer_contacts`, `customer_addresses`, `customer_reminders`, `customer_templates`, `customer_field_values`, `customer_merge_logs`, `self_registration_*`, `customer_credit_*`
- `customer_contacts`: `contact_type` (`PHONE | EMAIL | MESSENGER`), `contact_value`, `is_primary`, `is_opt_in`.
- `customer_merge_logs`: `source_customer_id`, `target_customer_id`, `resolution_strategy` (`JSONB`), `source_snapshot` (`JSONB`), `merged_by`, `merged_at`.
- `customer_credit_balances` & `customer_credit_ledger`: Menyimpan saldo deposit/kredit klien (`balance_amount >= 0`) dan mutasi audit (`DEPOSIT_TOPUP | INVOICE_APPLIED | CREDIT_NOTE_ADDED | REFUND_DEDUCTED | MERGE_TRANSFER`).

---

## 4. Bounded Context: SVC (`Service & Clinical Care`)

### 4.1 `service_categories`, `service_policies`, `services`, `service_locations`, `staff_services`, `service_templates`, `service_settings`
- `service_categories`: Pohon hierarki (`parent_id` self-FK, `name`, `color_hex`, `sort_order`).
- `service_policies`: Memetakan `/ServicePolicy` (`name`, `cancellation_window_hours`, `reschedule_window_hours`, `refund_percentage`, `consent_required`, `consent_text`, `status`).
- `services`: Memetakan `/Service/List` (`code`, `name`, `service_type` `SERVICE | CLASS`, `color_hex`, `duration_minutes`, `buffer_before_minutes`, `buffer_after_minutes`, `max_capacity`, `base_price`, `tax_rate_id`, `allow_online_booking`, `status`).
- `service_settings`: Konfigurasi tunggal per tenant: `default_buffer_before_min`, `default_buffer_after_min`, `enforce_gap_between_bookings`, `default_initial_status`, `required_client_fields` (`JSONB`), `client_reminder_config`, `staff_reminder_config`.

### 4.2 `treatment_plans`, `treatment_plan_items`, `service_subscriptions`, `customer_service_subscriptions`, `patient_clinical_notes`
- `treatment_plans`: Memetakan `/ServicePlan/Dashboard` (`name`, `diagnosis`, `location_id`, `duration_days`, `total_price`, `status`).
- `treatment_plan_items`: Menghubungkan rencana perawatan ke `SERVICE` atau `PRODUCT` beserta `quantity_sessions`.
- `patient_clinical_notes`: Catatan klinis SOAP (`diagnosis_code`, `diagnosis_label`, `subjective_text`, `objective_text`, `assessment_text`, `plan_text`, `vitals_json`) terkait ke `sub_account_id` dan `appointment_id`.

---

## 5. Bounded Context: INV (`Product & Inventory`)

### 5.1 `product_categories`, `suppliers`, `delivery_agents`, `products`
- `products`: Memetakan `/Product/List` (`sku` unik, `barcode`, `name`, `product_type` `STANDARD | GROUP`, `product_group_name`, `unit_name`, `pricing_mode` `FIXED | TIERED | MANUAL`, `sell_price`, `cost_price`, `track_inventory`, `reorder_point`, `is_prescription_required`, `is_psychotropic`, `status`).

### 5.2 `product_location_stocks`, `product_batches`, `stock_ledger_entries`
- `product_location_stocks`: `qty_on_hand`, `qty_reserved`, `qty_available` (*generated column*), `version` (*optimistic lock*).
- `product_batches`: `batch_number`, `expiry_date`, `unit_cost`, `qty_received`, `qty_remaining` (mendukung FEFO & laporan `Batches`/`Expiry`).
- `stock_ledger_entries`: Buku besar mutasi stok (`movement_type`, `qty_delta`, `qty_after`, `unit_cost`, `reference_type`, `reference_id`).

### 5.3 `product_bundles`, `product_bundle_items`, `volume_pricing_rules`, `volume_pricing_tiers`, `restock_orders`, `restock_order_items`, `prescription_records`, `prescription_items`, `product_settings`
- `product_bundles`: `bundle_type` (`REGULAR | COMPOUND_MED | SERVICE_BUNDLE`), `pricing_mode`, `bundle_price`, `status` (`DRAFT | ACTIVE | INACTIVE`).
- `volume_pricing_rules` & `volume_pricing_tiers`: Harga bertingkat per `product_id` atau `product_group_name` dan opsional `customer_group_id`.
- `restock_orders`: `restock_number`, `location_id`, `supplier_id`, `reason_type` (`SCHEDULED | UNEXPECTED_LOW_STOCK | OTHER`), `estimated_arrival_at`, `status`.
- `prescription_records` & `prescription_items`: Mendukung laporan *Prescription book* & *Psychotropic substances*, lengkap dengan `signed_by_staff_id`, `signed_at`, dan `is_psychotropic`.
- `product_settings`: `require_click_to_view_cost`, `restrict_cost_to_security_groups`, `allowed_cost_group_ids`, `require_staff_signature_on_rx`, `allow_negative_stock`.

---

## 6. Bounded Context: PRM (`Promotion & Marketing`)

- `discounts` & `discount_targets`: `scope` (`PER_ORDER | PER_ITEM`), `discount_type` (`PERCENTAGE | FIXED_AMOUNT`), `discount_value`, `max_uses`, `used_count`, `is_stackable`, `valid_from`, `valid_until`, `status`.
- `promo_packages`, `promo_package_items`, `package_policies`, `customer_packages`: Paket gabungan servis/produk, masa berlaku (`validity_days`, `expires_at`), sisa unit (`remaining_units`).
- `partners`, `news_articles`, `promotion_settings`: Mitra eksternal, artikel News Feed, dan pengingat kedaluwarsa paket (`expiry_reminder_channel`, `expiry_reminder_unit`, `expiry_reminder_timing`).

---

## 7. Bounded Context: CAL (`Calendar & Messaging`)

- `appointments`: `location_id`, `facility_id`, `customer_id`, `sub_account_id`, `service_id`, `staff_id`, `event_type`, `status` (`DRAFT | PENDING | CONFIRMED | CHECKED_IN | IN_PROGRESS | COMPLETED | CANCELLED | NO_SHOW | REJECTED`), `start_at`, `end_at`, `buffer_before_min`, `buffer_after_min`, `external_source` (`INTERNAL | ONLINE_SELF | SWEETPEW`), `version`.
- `appointment_waitlist`: Antrean tunggu slot penuh (`preferred_date`, `service_id`, `preferred_staff_id`, `status`).
- `message_threads`, `messages`, `message_templates`, `messaging_channel_configs`: Folder `INBOX | SENT | DRAFTS`, flags `is_starred`, `is_important`, kategori `CUSTOMER | PARTNER | SYSTEM`, channel `IN_APP | EMAIL | SMS | WHATSAPP`, dan status pengiriman.

---

## 8. Bounded Context: FIN (`Finance, Billing, Tax & Commission`)

- `tax_rates` & `tax_mappings`: Tarif pajak (`rate_percent`, `is_inclusive`) dan pemetaan ke lokasi/kategori/item.
- `quotations` & `quotation_items`: Penawaran sebelum konversi ke invoice (`DRAFT | SENT | ACCEPTED | REJECTED | EXPIRED | CONVERTED`).
- `sales_invoices` & `sales_invoice_items`: `invoice_no`, `subtotal`, `discount_total`, `tax_total`, `total_amount`, `paid_amount`, `credit_applied`, `balance_due` (*generated column*), `payment_status` (`DRAFT | UNPAID | PARTIALLY_PAID | PAID | OVERPAID | VOID`).
- `payments`: `payment_method` (`CASH | CARD | BANK_TRANSFER | QRIS | EWALLET | DEPOSIT_CREDIT`), `amount`, `is_deposit_topup`, `collected_by_staff_id`.
- `credit_notes` & `credit_note_items`: Penyesuaian nilai invoice dengan `disposition` (`APPLY_TO_INVOICE | CUSTOMER_CREDIT | REFUND`) dan flag `restock_product`.
- `refunds`: Pengembalian dana (`INVOICE_REFUND | DEPOSIT_RETURN`).
- `clinic_expenses`: 5 status Fase 1 (`CURRENT | PENDING_APPROVAL | PENDING_PAYMENT | COMPLETED | RECURRING`), `reporting_date`, `receipt_date`, `payment_due_date`, `recurrence_rule`.
- `commission_rules` & `commission_ledger`: Aturan & buku besar komisi `STAFF` dan `REFERRAL`.
- `accounting_companies` & `accounting_exports`: Pengaturan entitas akuntansi & riwayat ekspor jurnal.

---

## 9. Bounded Context: INT (`Bulk Import, Integrations & Workspace`)

- `bulk_import_jobs` & `bulk_import_errors`: Log impor `CSV`/`XLSX` (`module_key`, `total_rows`, `imported_count`, `rejected_count`, `status`) serta error per baris.
- `sweetpew_connections`: Pemetaan langsung tabel `/Sweetpew/#/` (`store_name`, `status`, `progress_percent`, `web_url`, `sync_config`).
- `satusehat_sync_logs`: Log sinkronisasi FHIR (`PATIENT | PRACTITIONER | ENCOUNTER | CONDITION`, `ihs_resource_id`, `status`).
- `notifications`, `system_announcements`, `quick_learning_items`: Notifikasi header, tab *Pengumuman*, dan tab *Pembelajaran Cepat* pada Beranda.

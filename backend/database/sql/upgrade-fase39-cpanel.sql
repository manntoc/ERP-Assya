-- =====================================================================
-- ASSYA CLINIC ERP — Skrip Upgrade Database Fase 39 (Jalur 2, 3 & 5)
-- Kartu Vaksinasi, Observasi Rawat Inap, Lampiran Medis, TTD Kanvas,
-- Portal Pemilik Hewan, WhatsApp 2-Arah, Stock Opname, Transfer Cabang,
-- dan Penyimpanan Media S3 / Cloudflare R2.
-- Aman & idempoten dijalankan di MySQL 8.0 maupun MariaDB via phpMyAdmin.
-- =====================================================================

-- 1. Kolom Tanda Tangan Kanvas pada booking_letters
SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'booking_letters' AND COLUMN_NAME = 'signature_data_url') = 0,
  'ALTER TABLE `booking_letters` ADD COLUMN `signature_data_url` LONGTEXT NULL AFTER `signed_by_name`, ADD COLUMN `signer_ip` VARCHAR(64) NULL AFTER `signature_data_url`',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 2. Kolom PIN & Token Portal Pemilik Hewan pada customers
SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'customers' AND COLUMN_NAME = 'portal_pin_hash') = 0,
  'ALTER TABLE `customers` ADD COLUMN `portal_pin_hash` VARCHAR(255) NULL AFTER `status`, ADD COLUMN `portal_access_token` VARCHAR(80) NULL AFTER `portal_pin_hash`, ADD INDEX `idx_cust_portal_token` (`portal_access_token`)',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 3. Kolom Webhook Secret pada messaging_channel_configs
SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'messaging_channel_configs' AND COLUMN_NAME = 'webhook_secret') = 0,
  'ALTER TABLE `messaging_channel_configs` ADD COLUMN `webhook_secret` VARCHAR(120) NULL AFTER `config_encrypted`',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 4. Tabel Kartu Vaksinasi & Buku Kesehatan Digital Hewan
CREATE TABLE IF NOT EXISTS `patient_vaccinations` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tenant_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `customer_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sub_account_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `appointment_id` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `product_id` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `administered_by_staff_id` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `record_kind` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'VACCINE',
  `vaccine_name` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `batch_number` varchar(80) COLLATE utf8mb4_unicode_ci NULL,
  `dose_text` varchar(80) COLLATE utf8mb4_unicode_ci NULL,
  `weight_kg` decimal(8,2) NULL,
  `temperature_c` decimal(5,2) NULL,
  `administered_date` date NOT NULL,
  `next_due_date` date NULL,
  `certificate_no` varchar(60) COLLATE utf8mb4_unicode_ci NOT NULL,
  `notes` text COLLATE utf8mb4_unicode_ci NULL,
  `reminder_id` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_pat_vacc_sub` (`tenant_id`, `sub_account_id`, `administered_date`),
  KEY `idx_pat_vacc_due` (`tenant_id`, `next_due_date`),
  CONSTRAINT `pat_vacc_tenant_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
  CONSTRAINT `pat_vacc_cust_fk` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`) ON DELETE CASCADE,
  CONSTRAINT `pat_vacc_sub_fk` FOREIGN KEY (`sub_account_id`) REFERENCES `customer_sub_accounts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `pat_vacc_appt_fk` FOREIGN KEY (`appointment_id`) REFERENCES `appointments` (`id`) ON DELETE SET NULL,
  CONSTRAINT `pat_vacc_prod_fk` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE SET NULL,
  CONSTRAINT `pat_vacc_staff_fk` FOREIGN KEY (`administered_by_staff_id`) REFERENCES `staff_profiles` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Tabel Lembar Observasi & Treatment Sheet Rawat Inap
CREATE TABLE IF NOT EXISTS `inpatient_observation_logs` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tenant_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `appointment_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sub_account_id` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `scheduled_at` timestamp NOT NULL,
  `category` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'MEDICATION',
  `instruction` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `dosage_notes` varchar(160) COLLATE utf8mb4_unicode_ci NULL,
  `temperature_c` decimal(5,2) NULL,
  `weight_kg` decimal(8,2) NULL,
  `heart_rate_bpm` smallint unsigned NULL,
  `resp_rate_bpm` smallint unsigned NULL,
  `appetite_status` varchar(30) COLLATE utf8mb4_unicode_ci NULL,
  `elimination_notes` varchar(160) COLLATE utf8mb4_unicode_ci NULL,
  `clinical_notes` text COLLATE utf8mb4_unicode_ci NULL,
  `task_status` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `completed_by_staff_id` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `completed_at` timestamp NULL DEFAULT NULL,
  `created_by` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_inpatient_obs_appt` (`tenant_id`, `appointment_id`, `scheduled_at`),
  CONSTRAINT `inp_obs_tenant_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
  CONSTRAINT `inp_obs_appt_fk` FOREIGN KEY (`appointment_id`) REFERENCES `appointments` (`id`) ON DELETE CASCADE,
  CONSTRAINT `inp_obs_sub_fk` FOREIGN KEY (`sub_account_id`) REFERENCES `customer_sub_accounts` (`id`) ON DELETE SET NULL,
  CONSTRAINT `inp_obs_staff_fk` FOREIGN KEY (`completed_by_staff_id`) REFERENCES `staff_profiles` (`id`) ON DELETE SET NULL,
  CONSTRAINT `inp_obs_user_fk` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Tabel Lampiran Hasil Lab, Radiologi & Dokumen Medis
CREATE TABLE IF NOT EXISTS `patient_medical_attachments` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tenant_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `customer_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sub_account_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `appointment_id` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `category` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'LAB_RESULT',
  `title` varchar(180) COLLATE utf8mb4_unicode_ci NOT NULL,
  `file_url` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `storage_driver` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PUBLIC_LOCAL',
  `storage_key` varchar(300) COLLATE utf8mb4_unicode_ci NULL,
  `mime_type` varchar(100) COLLATE utf8mb4_unicode_ci NULL,
  `file_size_bytes` bigint unsigned NULL,
  `result_summary` text COLLATE utf8mb4_unicode_ci NULL,
  `is_visible_in_portal` tinyint(1) NOT NULL DEFAULT 1,
  `uploaded_by` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_med_attach_sub` (`tenant_id`, `sub_account_id`, `created_at`),
  CONSTRAINT `med_att_tenant_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
  CONSTRAINT `med_att_cust_fk` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`) ON DELETE CASCADE,
  CONSTRAINT `med_att_sub_fk` FOREIGN KEY (`sub_account_id`) REFERENCES `customer_sub_accounts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `med_att_appt_fk` FOREIGN KEY (`appointment_id`) REFERENCES `appointments` (`id`) ON DELETE SET NULL,
  CONSTRAINT `med_att_user_fk` FOREIGN KEY (`uploaded_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Tabel Konfigurasi Object Storage S3 / Cloudflare R2
CREATE TABLE IF NOT EXISTS `media_storage_configs` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tenant_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `driver` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PUBLIC_LOCAL',
  `endpoint_url` varchar(255) COLLATE utf8mb4_unicode_ci NULL,
  `region` varchar(60) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'auto',
  `bucket_name` varchar(120) COLLATE utf8mb4_unicode_ci NULL,
  `public_base_url` varchar(255) COLLATE utf8mb4_unicode_ci NULL,
  `path_prefix` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'assya-media',
  `access_key_encrypted` text COLLATE utf8mb4_unicode_ci NULL,
  `secret_key_encrypted` text COLLATE utf8mb4_unicode_ci NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT 0,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `media_storage_configs_tenant_id_unique` (`tenant_id`),
  CONSTRAINT `media_storage_tenant_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Tabel Sesi Stock Opname Terjadwal & Item
CREATE TABLE IF NOT EXISTS `stock_opname_sessions` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tenant_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `location_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `opname_number` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `title` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `scheduled_date` date NOT NULL,
  `status` varchar(25) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'IN_PROGRESS',
  `notes` text COLLATE utf8mb4_unicode_ci NULL,
  `created_by` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `finalized_by` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `finalized_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_opname_loc_status` (`tenant_id`, `location_id`, `status`),
  CONSTRAINT `opname_tenant_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
  CONSTRAINT `opname_loc_fk` FOREIGN KEY (`location_id`) REFERENCES `locations` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `opname_created_fk` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `opname_final_fk` FOREIGN KEY (`finalized_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `stock_opname_items` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tenant_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `opname_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `product_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `system_qty` decimal(14,4) NOT NULL DEFAULT 0,
  `counted_qty` decimal(14,4) NULL,
  `variance_qty` decimal(14,4) NOT NULL DEFAULT 0,
  `unit_cost` decimal(18,2) NOT NULL DEFAULT 0,
  `reason_notes` varchar(255) COLLATE utf8mb4_unicode_ci NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_opname_prod` (`opname_id`, `product_id`),
  CONSTRAINT `opname_item_tenant_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
  CONSTRAINT `opname_item_session_fk` FOREIGN KEY (`opname_id`) REFERENCES `stock_opname_sessions` (`id`) ON DELETE CASCADE,
  CONSTRAINT `opname_item_prod_fk` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Tabel Transfer Request Antar-Cabang Bertahap & Item
CREATE TABLE IF NOT EXISTS `stock_transfer_orders` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tenant_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `transfer_number` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `source_location_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `target_location_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(25) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'REQUESTED',
  `notes` text COLLATE utf8mb4_unicode_ci NULL,
  `requested_by` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `shipped_by` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `received_by` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `shipped_at` timestamp NULL DEFAULT NULL,
  `received_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_transfer_status` (`tenant_id`, `status`, `created_at`),
  CONSTRAINT `transfer_tenant_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
  CONSTRAINT `transfer_src_loc_fk` FOREIGN KEY (`source_location_id`) REFERENCES `locations` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `transfer_dst_loc_fk` FOREIGN KEY (`target_location_id`) REFERENCES `locations` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `transfer_req_user_fk` FOREIGN KEY (`requested_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `transfer_shp_user_fk` FOREIGN KEY (`shipped_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `transfer_rcv_user_fk` FOREIGN KEY (`received_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `stock_transfer_items` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tenant_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `transfer_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `product_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `requested_qty` decimal(14,4) NOT NULL,
  `shipped_qty` decimal(14,4) NOT NULL DEFAULT 0,
  `received_qty` decimal(14,4) NOT NULL DEFAULT 0,
  `unit_cost` decimal(18,2) NOT NULL DEFAULT 0,
  `batch_number` varchar(80) COLLATE utf8mb4_unicode_ci NULL,
  `expiry_date` date NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `transfer_item_tenant_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
  CONSTRAINT `transfer_item_order_fk` FOREIGN KEY (`transfer_id`) REFERENCES `stock_transfer_orders` (`id`) ON DELETE CASCADE,
  CONSTRAINT `transfer_item_prod_fk` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- TAMBAHAN FASE 40 — Inpatient Core Suite (Peta Kandang Visual, Zona
-- Isolasi, Sterilisasi, Pindah Kandang, Auto-Billing Harian & Stok FEFO)
-- =====================================================================

-- 10. Kolom Bangsal/Zona, Status Sterilisasi & Tarif Harian Kandang pada facilities
SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facilities' AND COLUMN_NAME = 'ward_zone') = 0,
  'ALTER TABLE `facilities` ADD COLUMN `ward_zone` VARCHAR(30) NOT NULL DEFAULT ''GENERAL'' AFTER `facility_type`, ADD COLUMN `cage_status` VARCHAR(25) NOT NULL DEFAULT ''AVAILABLE'' AFTER `ward_zone`, ADD COLUMN `daily_rate` DECIMAL(18,2) NOT NULL DEFAULT 0.00 AFTER `capacity`, ADD COLUMN `billing_service_id` CHAR(36) NULL AFTER `daily_rate`, ADD COLUMN `last_sterilized_at` TIMESTAMP NULL DEFAULT NULL AFTER `status`, ADD COLUMN `sterilized_by_staff_id` CHAR(36) NULL AFTER `last_sterilized_at`',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 11. Kolom Alert Infeksius/Kritis, Plafon Biaya & Penanda Tagihan Harian pada appointments
SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'appointments' AND COLUMN_NAME = 'inpatient_alert_flags') = 0,
  'ALTER TABLE `appointments` ADD COLUMN `inpatient_alert_flags` VARCHAR(160) NULL AFTER `inpatient_treatment`, ADD COLUMN `estimated_cost_ceiling` DECIMAL(18,2) NULL AFTER `inpatient_alert_flags`, ADD COLUMN `cage_billed_through_date` DATE NULL AFTER `estimated_cost_ceiling`',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 12. Tabel Riwayat Pindah Kandang (inpatient_cage_transfers)
CREATE TABLE IF NOT EXISTS `inpatient_cage_transfers` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tenant_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `appointment_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `from_facility_id` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `to_facility_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `reason` varchar(255) COLLATE utf8mb4_unicode_ci NULL,
  `marked_sterilization` tinyint(1) NOT NULL DEFAULT 1,
  `transferred_by` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `transferred_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_cage_trf_appt` (`tenant_id`, `appointment_id`, `transferred_at`),
  CONSTRAINT `cage_trf_tenant_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
  CONSTRAINT `cage_trf_appt_fk` FOREIGN KEY (`appointment_id`) REFERENCES `appointments` (`id`) ON DELETE CASCADE,
  CONSTRAINT `cage_trf_from_fk` FOREIGN KEY (`from_facility_id`) REFERENCES `facilities` (`id`) ON DELETE SET NULL,
  CONSTRAINT `cage_trf_to_fk` FOREIGN KEY (`to_facility_id`) REFERENCES `facilities` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `cage_trf_user_fk` FOREIGN KEY (`transferred_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 13. Kolom Korelasi Obat/Servis & Tagihan Otomatis pada inpatient_observation_logs
SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inpatient_observation_logs' AND COLUMN_NAME = 'billable_kind') = 0,
  'ALTER TABLE `inpatient_observation_logs` ADD COLUMN `billable_kind` VARCHAR(15) NULL AFTER `clinical_notes`, ADD COLUMN `product_id` CHAR(36) NULL AFTER `billable_kind`, ADD COLUMN `service_id` CHAR(36) NULL AFTER `product_id`, ADD COLUMN `billable_qty` DECIMAL(10,2) NOT NULL DEFAULT 1.00 AFTER `service_id`, ADD COLUMN `auto_bill_on_done` TINYINT(1) NOT NULL DEFAULT 1 AFTER `billable_qty`, ADD COLUMN `billed_cart_item_id` CHAR(36) NULL AFTER `auto_bill_on_done`',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 14. Kolom Anti-Potong Stok Ganda & Idempotensi Auto-Billing pada appointment_cart_items
SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'appointment_cart_items' AND COLUMN_NAME = 'stock_deducted') = 0,
  'ALTER TABLE `appointment_cart_items` ADD COLUMN `stock_deducted` TINYINT(1) NOT NULL DEFAULT 0 AFTER `is_dispensed`, ADD COLUMN `source_ref_type` VARCHAR(40) NULL AFTER `stock_deducted`, ADD COLUMN `source_ref_id` VARCHAR(80) NULL AFTER `source_ref_type`',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- =====================================================================
-- TAMBAHAN FASE 41 — Inpatient Core Suite Poin 3 s/d 6:
-- Standing Orders / MAR Berulang, SBAR Handover, Daily Report WA,
-- dan Discharge Summary + Obat Pulang
-- =====================================================================

-- 15. Jadwal Terapi Berulang (inpatient_standing_orders)
CREATE TABLE IF NOT EXISTS `inpatient_standing_orders` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tenant_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `appointment_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sub_account_id` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `category` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'MEDICATION',
  `instruction` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `dosage_notes` varchar(160) COLLATE utf8mb4_unicode_ci NULL,
  `billable_kind` varchar(15) COLLATE utf8mb4_unicode_ci NULL,
  `product_id` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `service_id` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `billable_qty` decimal(10,2) NOT NULL DEFAULT 1.00,
  `interval_hours` smallint unsigned NOT NULL DEFAULT 8,
  `total_doses` smallint unsigned NOT NULL DEFAULT 6,
  `start_at` timestamp NOT NULL,
  `status` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `stopped_at` timestamp NULL DEFAULT NULL,
  `created_by` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_standing_ord_appt` (`tenant_id`, `appointment_id`, `status`),
  CONSTRAINT `stand_ord_tenant_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
  CONSTRAINT `stand_ord_appt_fk` FOREIGN KEY (`appointment_id`) REFERENCES `appointments` (`id`) ON DELETE CASCADE,
  CONSTRAINT `stand_ord_sub_fk` FOREIGN KEY (`sub_account_id`) REFERENCES `customer_sub_accounts` (`id`) ON DELETE SET NULL,
  CONSTRAINT `stand_ord_user_fk` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inpatient_observation_logs' AND COLUMN_NAME = 'standing_order_id') = 0,
  'ALTER TABLE `inpatient_observation_logs` ADD COLUMN `standing_order_id` CHAR(36) NULL AFTER `appointment_id`, ADD INDEX `idx_obs_standing_ord` (`standing_order_id`)',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 16. Operan Shift Jaga SBAR (inpatient_shift_handovers)
CREATE TABLE IF NOT EXISTS `inpatient_shift_handovers` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tenant_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `appointment_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `shift_name` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PAGI',
  `situation` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `background` text COLLATE utf8mb4_unicode_ci NULL,
  `assessment` text COLLATE utf8mb4_unicode_ci NULL,
  `recommendation` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `handover_by_staff_id` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `acknowledged_by_staff_id` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `acknowledged_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_handover_appt` (`tenant_id`, `appointment_id`, `created_at`),
  CONSTRAINT `handover_tenant_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
  CONSTRAINT `handover_appt_fk` FOREIGN KEY (`appointment_id`) REFERENCES `appointments` (`id`) ON DELETE CASCADE,
  CONSTRAINT `handover_by_fk` FOREIGN KEY (`handover_by_staff_id`) REFERENCES `staff_profiles` (`id`) ON DELETE SET NULL,
  CONSTRAINT `handover_ack_fk` FOREIGN KEY (`acknowledged_by_staff_id`) REFERENCES `staff_profiles` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 17. Laporan Harian Pemilik & Portal (inpatient_daily_reports)
CREATE TABLE IF NOT EXISTS `inpatient_daily_reports` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tenant_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `appointment_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sub_account_id` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `report_date` date NOT NULL,
  `report_period` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PAGI',
  `mood_status` varchar(60) COLLATE utf8mb4_unicode_ci NULL,
  `appetite_status` varchar(30) COLLATE utf8mb4_unicode_ci NULL,
  `temperature_c` decimal(5,2) NULL,
  `weight_kg` decimal(8,2) NULL,
  `summary_text` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `photo_url` varchar(500) COLLATE utf8mb4_unicode_ci NULL,
  `sent_via_whatsapp` tinyint(1) NOT NULL DEFAULT 0,
  `message_id` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `created_by_staff_id` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_daily_rep_appt` (`tenant_id`, `appointment_id`, `report_date`),
  CONSTRAINT `drep_tenant_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
  CONSTRAINT `drep_appt_fk` FOREIGN KEY (`appointment_id`) REFERENCES `appointments` (`id`) ON DELETE CASCADE,
  CONSTRAINT `drep_sub_fk` FOREIGN KEY (`sub_account_id`) REFERENCES `customer_sub_accounts` (`id`) ON DELETE SET NULL,
  CONSTRAINT `drep_staff_fk` FOREIGN KEY (`created_by_staff_id`) REFERENCES `staff_profiles` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 18. Resume Medis Pemulangan Pasien (inpatient_discharge_summaries)
CREATE TABLE IF NOT EXISTS `inpatient_discharge_summaries` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tenant_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `appointment_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `customer_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sub_account_id` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `summary_number` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `discharge_condition` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'IMPROVED',
  `final_diagnosis` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `hospital_course` text COLLATE utf8mb4_unicode_ci NULL,
  `home_care_instructions` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `diet_restrictions` text COLLATE utf8mb4_unicode_ci NULL,
  `follow_up_date` date NULL,
  `take_home_meds_json` json NULL,
  `discharged_by_staff_id` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `discharged_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `inpatient_discharge_summaries_appointment_id_unique` (`appointment_id`),
  CONSTRAINT `dsch_tenant_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
  CONSTRAINT `dsch_appt_fk` FOREIGN KEY (`appointment_id`) REFERENCES `appointments` (`id`) ON DELETE CASCADE,
  CONSTRAINT `dsch_cust_fk` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`) ON DELETE CASCADE,
  CONSTRAINT `dsch_sub_fk` FOREIGN KEY (`sub_account_id`) REFERENCES `customer_sub_accounts` (`id`) ON DELETE SET NULL,
  CONSTRAINT `dsch_staff_fk` FOREIGN KEY (`discharged_by_staff_id`) REFERENCES `staff_profiles` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

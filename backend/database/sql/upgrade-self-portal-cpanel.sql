-- =====================================================================
-- ASSYAVETCLINIC — Skrip Upgrade Database Self-Registration & Pet Hotel
-- Aman & idempoten dijalankan di MySQL 8.0 maupun MariaDB via phpMyAdmin.
-- =====================================================================

-- 1. Kontak Darurat Pemilik pada tabel customers
SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'customers' AND COLUMN_NAME = 'emergency_contact_name') = 0,
  'ALTER TABLE `customers` ADD COLUMN `emergency_contact_name` VARCHAR(120) NULL AFTER `notes`, ADD COLUMN `emergency_contact_phone` VARCHAR(40) NULL AFTER `emergency_contact_name`',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 2. Profil Boarding / Pet Hotel pada tabel customer_sub_accounts
SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'customer_sub_accounts' AND COLUMN_NAME = 'vaccine_status') = 0,
  'ALTER TABLE `customer_sub_accounts` ADD COLUMN `vaccine_status` VARCHAR(120) NULL AFTER `allergies`, ADD COLUMN `dewormed_status` VARCHAR(120) NULL AFTER `vaccine_status`, ADD COLUMN `diet_habit` TEXT NULL AFTER `dewormed_status`, ADD COLUMN `temperament` VARCHAR(120) NULL AFTER `diet_habit`',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 3. Lampiran Multi-Foto & File pada tabel inpatient_daily_reports
SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inpatient_daily_reports' AND COLUMN_NAME = 'media_urls_json') = 0,
  'ALTER TABLE `inpatient_daily_reports` ADD COLUMN `media_urls_json` JSON NULL AFTER `photo_url`',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 4. Tabel Konfigurasi Provider AI (Geraikita AI) & Kolom Output Terstruktur Laporan Harian
CREATE TABLE IF NOT EXISTS `ai_provider_configs` (
  `id` CHAR(36) NOT NULL,
  `tenant_id` CHAR(36) NOT NULL,
  `provider` VARCHAR(40) NOT NULL DEFAULT 'GERAIKITA',
  `base_url` VARCHAR(255) NOT NULL DEFAULT 'https://ai.geraikita.com/v1',
  `api_key_encrypted` TEXT NULL,
  `model_id` VARCHAR(100) NOT NULL DEFAULT 'gemini-3.8-flash-token',
  `greeting_text` VARCHAR(255) NULL,
  `closing_text` VARCHAR(255) NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NULL DEFAULT NULL,
  `updated_at` TIMESTAMP NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ai_provider_configs_tenant_id_unique` (`tenant_id`),
  CONSTRAINT `ai_provider_configs_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inpatient_daily_reports' AND COLUMN_NAME = 'formatted_sections_json') = 0,
  'ALTER TABLE `inpatient_daily_reports` ADD COLUMN `formatted_sections_json` JSON NULL AFTER `summary_text`, ADD COLUMN `formatted_report_text` TEXT NULL AFTER `formatted_sections_json`, ADD COLUMN `ai_model_used` VARCHAR(100) NULL AFTER `formatted_report_text`, ADD COLUMN `ai_tokens_used` INT NULL AFTER `ai_model_used`',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

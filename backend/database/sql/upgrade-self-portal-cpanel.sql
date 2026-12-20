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

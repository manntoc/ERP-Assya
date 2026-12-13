-- =====================================================================
-- ASSYA CLINIC ERP — Skrip Upgrade Database Gabungan (Fase 35 s/d 38)
-- Aman & idempoten dijalankan berkali-kali di MySQL 8.0 maupun MariaDB
-- via cPanel phpMyAdmin (Pilih Database -> tab SQL -> Tempel/Import -> Go).
-- =====================================================================

-- 1. Tabel Refresh Token (Fase 35)
CREATE TABLE IF NOT EXISTS `user_refresh_tokens` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tenant_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `token_hash` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `expires_at` timestamp NOT NULL,
  `revoked_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `user_refresh_tokens_token_hash_unique` (`token_hash`),
  KEY `idx_refresh_user_active` (`user_id`,`revoked_at`,`expires_at`),
  KEY `user_refresh_tokens_tenant_id_foreign` (`tenant_id`),
  CONSTRAINT `user_refresh_tokens_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
  CONSTRAINT `user_refresh_tokens_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Kolom Branding & Kop Klinik pada tenants (Fase 35, aman untuk MySQL 8 & MariaDB)
SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tenants' AND COLUMN_NAME = 'logo_url') = 0,
  'ALTER TABLE `tenants` ADD COLUMN `logo_url` varchar(255) NULL AFTER `name`, ADD COLUMN `tagline` varchar(180) NULL AFTER `logo_url`, ADD COLUMN `phone` varchar(60) NULL AFTER `tagline`, ADD COLUMN `email` varchar(150) NULL AFTER `phone`, ADD COLUMN `address_line` varchar(255) NULL AFTER `email`, ADD COLUMN `receipt_footer` varchar(255) NULL AFTER `address_line`',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 3. Kolom Pelacakan Gateway pada messages & customer_reminders (Fase 36)
SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'messages' AND COLUMN_NAME = 'external_message_id') = 0,
  'ALTER TABLE `messages` ADD COLUMN `external_message_id` varchar(160) NULL AFTER `delivery_status`, ADD COLUMN `error_message` text NULL AFTER `external_message_id`',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'customer_reminders' AND COLUMN_NAME = 'sent_at') = 0,
  'ALTER TABLE `customer_reminders` ADD COLUMN `sent_at` timestamp NULL DEFAULT NULL AFTER `status`, ADD COLUMN `last_error` text NULL AFTER `sent_at`',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 4. Tabel Konfigurasi OAuth2 SATUSEHAT & Log Idempotensi Reminder (Fase 36)
CREATE TABLE IF NOT EXISTS `satusehat_configs` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tenant_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `environment` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'SIMULATION',
  `organization_id` varchar(120) COLLATE utf8mb4_unicode_ci NULL,
  `auth_base_url` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'https://api-satusehat-stg.dto.kemkes.go.id/oauth2/v1',
  `fhir_base_url` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'https://api-satusehat-stg.dto.kemkes.go.id/fhir-r4/v1',
  `client_id_encrypted` text COLLATE utf8mb4_unicode_ci NULL,
  `client_secret_encrypted` text COLLATE utf8mb4_unicode_ci NULL,
  `access_token_encrypted` text COLLATE utf8mb4_unicode_ci NULL,
  `token_expires_at` timestamp NULL DEFAULT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT 0,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `satusehat_configs_tenant_id_unique` (`tenant_id`),
  CONSTRAINT `satusehat_configs_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `reminder_dispatch_logs` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tenant_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `reminder_kind` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  `source_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `customer_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `channel` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `dispatched_on` date NOT NULL,
  `message_id` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `status` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'SENT',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_rem_dispatch` (`tenant_id`, `reminder_kind`, `source_id`, `dispatched_on`),
  KEY `reminder_dispatch_logs_customer_id_foreign` (`customer_id`),
  CONSTRAINT `reminder_dispatch_logs_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
  CONSTRAINT `reminder_dispatch_logs_customer_id_foreign` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Tabel Idempotency Keys Transaksi Kritis Keuangan & Stok (Fase 37)
CREATE TABLE IF NOT EXISTS `idempotency_keys` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tenant_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NULL,
  `idempotency_key` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `method` varchar(10) COLLATE utf8mb4_unicode_ci NOT NULL,
  `path` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `request_hash` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status_code` smallint unsigned NOT NULL,
  `response_body` longtext COLLATE utf8mb4_unicode_ci NOT NULL,
  `expires_at` timestamp NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_idem_scope` (`tenant_id`, `idempotency_key`, `method`, `path`),
  KEY `idx_idem_expires` (`expires_at`),
  CONSTRAINT `idempotency_keys_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
  CONSTRAINT `idempotency_keys_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

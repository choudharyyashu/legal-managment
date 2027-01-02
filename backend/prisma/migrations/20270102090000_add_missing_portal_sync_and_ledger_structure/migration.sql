-- Structure that schema.prisma and the code use but that no earlier migration created: client portal sign-in, calendar
-- and document sync ids, the source of a journal entry, and accounting periods. Without it a database built from the
-- migrations alone refuses trust deposits and payouts with error 503.
--
-- The live database already has all of it, added by hand. Each part is therefore added only when it is missing, and
-- there this migration changes no data and adds nothing. It can be run again after an interruption.

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'clients' AND COLUMN_NAME = 'portal_password_hash') = 0,
  'ALTER TABLE `clients` ADD COLUMN `portal_password_hash` VARCHAR(255) NULL',
  'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'clients' AND COLUMN_NAME = 'portal_failed_attempts') = 0,
  'ALTER TABLE `clients` ADD COLUMN `portal_failed_attempts` INTEGER NOT NULL DEFAULT 0',
  'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'clients' AND COLUMN_NAME = 'portal_locked_until') = 0,
  'ALTER TABLE `clients` ADD COLUMN `portal_locked_until` DATETIME(3) NULL',
  'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'calendar_events' AND COLUMN_NAME = 'external_provider') = 0,
  'ALTER TABLE `calendar_events` ADD COLUMN `external_provider` VARCHAR(30) NULL',
  'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'calendar_events' AND COLUMN_NAME = 'external_event_id') = 0,
  'ALTER TABLE `calendar_events` ADD COLUMN `external_event_id` VARCHAR(255) NULL',
  'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'documents' AND COLUMN_NAME = 'external_provider') = 0,
  'ALTER TABLE `documents` ADD COLUMN `external_provider` VARCHAR(30) NULL',
  'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'documents' AND COLUMN_NAME = 'external_file_id') = 0,
  'ALTER TABLE `documents` ADD COLUMN `external_file_id` VARCHAR(255) NULL',
  'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'documents' AND COLUMN_NAME = 'external_folder_path') = 0,
  'ALTER TABLE `documents` ADD COLUMN `external_folder_path` VARCHAR(500) NULL',
  'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'general_ledger_journals' AND COLUMN_NAME = 'is_locked') = 0,
  'ALTER TABLE `general_ledger_journals` ADD COLUMN `is_locked` BOOLEAN NOT NULL DEFAULT false',
  'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'general_ledger_journals' AND COLUMN_NAME = 'source_type') = 0,
  'ALTER TABLE `general_ledger_journals` ADD COLUMN `source_type` VARCHAR(50) NULL',
  'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'general_ledger_journals' AND COLUMN_NAME = 'source_id') = 0,
  'ALTER TABLE `general_ledger_journals` ADD COLUMN `source_id` VARCHAR(36) NULL',
  'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- Looked up by column, not by name: the live database has the calendar index under another name.
SET @sql = IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'calendar_events' AND COLUMN_NAME = 'external_event_id') = 0,
  'CREATE UNIQUE INDEX `calendar_events_external_provider_external_event_id_key` ON `calendar_events`(`external_provider`, `external_event_id`)',
  'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'general_ledger_journals' AND COLUMN_NAME = 'source_id') = 0,
  'CREATE UNIQUE INDEX `general_ledger_journals_source_type_source_id_key` ON `general_ledger_journals`(`source_type`, `source_id`)',
  'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'general_ledger_journals' AND COLUMN_NAME = 'transaction_date') = 0,
  'CREATE INDEX `idx_journal_transaction_date` ON `general_ledger_journals`(`transaction_date`)',
  'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

CREATE TABLE IF NOT EXISTS `accounting_periods` (
    `id` VARCHAR(36) NOT NULL,
    `period_name` VARCHAR(50) NOT NULL,
    `start_date` DATE NOT NULL,
    `end_date` DATE NOT NULL,
    `is_closed` BOOLEAN NOT NULL DEFAULT false,
    `closed_at` DATETIME(3) NULL,
    `closed_by_user_id` VARCHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `accounting_periods_start_date_end_date_key`(`start_date`, `end_date`),
    PRIMARY KEY (`id`),
    CONSTRAINT `accounting_periods_closed_by_user_id_fkey` FOREIGN KEY (`closed_by_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

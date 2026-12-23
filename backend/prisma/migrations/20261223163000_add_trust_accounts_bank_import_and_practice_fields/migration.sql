-- Migration: Trust Bank Accounts, Pending/Available/Returned Funds, Bank Statement Imports, and Practice Sub-Forms

-- CreateTable
CREATE TABLE `trust_bank_accounts` (
    `id` VARCHAR(36) NOT NULL,
    `account_name` VARCHAR(150) NOT NULL,
    `bank_name` VARCHAR(150) NOT NULL,
    `account_number_last4` VARCHAR(10) NOT NULL,
    `routing_last4` VARCHAR(10) NULL,
    `gl_account_number` INTEGER NOT NULL DEFAULT 1020,
    `is_primary` BOOLEAN NOT NULL DEFAULT false,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AlterTable
ALTER TABLE `trust_sub_ledgers`
    ADD COLUMN `trust_bank_account_id` VARCHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
    ADD COLUMN `pending_balance` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN `available_balance` DECIMAL(12, 2) NOT NULL DEFAULT 0.00;

UPDATE `trust_sub_ledgers` SET `available_balance` = `balance` WHERE `pending_balance` = 0.00;

-- AlterTable
ALTER TABLE `trust_transactions`
    ADD COLUMN `trust_bank_account_id` VARCHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
    ADD COLUMN `clearance_status` VARCHAR(20) NOT NULL DEFAULT 'CLEARED',
    ADD COLUMN `available_at` DATETIME(3) NULL,
    ADD COLUMN `cleared_at` DATETIME(3) NULL,
    ADD COLUMN `returned_at` DATETIME(3) NULL,
    ADD COLUMN `return_reason` VARCHAR(255) NULL;

-- CreateTable
CREATE TABLE `bank_statement_imports` (
    `id` VARCHAR(36) NOT NULL,
    `account_scope` VARCHAR(20) NOT NULL,
    `trust_bank_account_id` VARCHAR(36) NULL,
    `reconciliation_month` VARCHAR(7) NOT NULL,
    `file_name` VARCHAR(255) NOT NULL,
    `uploaded_by_user_id` VARCHAR(36) NOT NULL,
    `total_rows` INTEGER NOT NULL DEFAULT 0,
    `matched_count` INTEGER NOT NULL DEFAULT 0,
    `unmatched_count` INTEGER NOT NULL DEFAULT 0,
    `duplicate_count` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_bank_import_scope_month`(`account_scope`, `reconciliation_month`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `bank_statement_lines` (
    `id` VARCHAR(36) NOT NULL,
    `import_id` VARCHAR(36) NOT NULL,
    `transaction_date` DATE NOT NULL,
    `description` TEXT NOT NULL,
    `reference_number` VARCHAR(100) NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `line_type` VARCHAR(20) NOT NULL,
    `row_hash` VARCHAR(64) NOT NULL,
    `match_status` VARCHAR(20) NOT NULL DEFAULT 'UNMATCHED',
    `matched_source_id` VARCHAR(60) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `bank_statement_lines_row_hash_key`(`row_hash`),
    INDEX `idx_bank_line_import`(`import_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AlterTable
ALTER TABLE `family_law_cases`
    ADD COLUMN `petitioner_gross_monthly_income` DECIMAL(12, 2) NULL,
    ADD COLUMN `petitioner_net_monthly_income` DECIMAL(12, 2) NULL,
    ADD COLUMN `respondent_gross_monthly_income` DECIMAL(12, 2) NULL,
    ADD COLUMN `respondent_net_monthly_income` DECIMAL(12, 2) NULL;

-- AlterTable
ALTER TABLE `immigration_parties`
    ADD COLUMN `country_of_birth` VARCHAR(100) NULL,
    ADD COLUMN `nationality` VARCHAR(100) NULL,
    ADD COLUMN `passport_number_last4` VARCHAR(10) NULL,
    ADD COLUMN `visa_category` VARCHAR(100) NULL,
    ADD COLUMN `i94_number` VARCHAR(50) NULL,
    ADD COLUMN `entry_date` DATE NULL,
    ADD COLUMN `status_expiration_date` DATE NULL,
    ADD COLUMN `uscis_receipt_number` VARCHAR(50) NULL,
    ADD COLUMN `priority_date` DATE NULL;

-- CreateTable
CREATE TABLE `criminal_discovery_items` (
    `id` VARCHAR(36) NOT NULL,
    `criminal_case_id` VARCHAR(36) NOT NULL,
    `item_title` VARCHAR(255) NOT NULL,
    `category` VARCHAR(100) NOT NULL,
    `bates_range` VARCHAR(100) NULL,
    `disclosed_by` VARCHAR(50) NOT NULL,
    `disclosure_date` DATE NULL,
    `status` VARCHAR(50) NOT NULL DEFAULT 'Received',
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `idx_criminal_discovery_case`(`criminal_case_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `litigation_judgments` (
    `id` VARCHAR(36) NOT NULL,
    `litigation_case_id` VARCHAR(36) NOT NULL,
    `judgment_title` VARCHAR(255) NOT NULL,
    `judgment_type` VARCHAR(100) NOT NULL,
    `prevailing_party` VARCHAR(200) NOT NULL,
    `judgment_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
    `judgment_date` DATE NOT NULL,
    `interest_rate` DECIMAL(5, 2) NULL,
    `abstract_recorded_date` DATE NULL,
    `enforcement_status` VARCHAR(50) NOT NULL DEFAULT 'Entered',
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `idx_litigation_judgment_case`(`litigation_case_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `idx_trust_subledger_bank_account` ON `trust_sub_ledgers`(`trust_bank_account_id`);
CREATE INDEX `idx_trust_tx_clearance_status` ON `trust_transactions`(`clearance_status`);
CREATE INDEX `idx_trust_tx_bank_account` ON `trust_transactions`(`trust_bank_account_id`);

-- AddForeignKey
ALTER TABLE `trust_sub_ledgers` ADD CONSTRAINT `trust_sub_ledgers_trust_bank_account_id_fkey` FOREIGN KEY (`trust_bank_account_id`) REFERENCES `trust_bank_accounts`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `trust_transactions` ADD CONSTRAINT `trust_transactions_trust_bank_account_id_fkey` FOREIGN KEY (`trust_bank_account_id`) REFERENCES `trust_bank_accounts`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `bank_statement_imports` ADD CONSTRAINT `bank_statement_imports_trust_bank_account_id_fkey` FOREIGN KEY (`trust_bank_account_id`) REFERENCES `trust_bank_accounts`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `bank_statement_imports` ADD CONSTRAINT `bank_statement_imports_uploaded_by_user_id_fkey` FOREIGN KEY (`uploaded_by_user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `bank_statement_lines` ADD CONSTRAINT `bank_statement_lines_import_id_fkey` FOREIGN KEY (`import_id`) REFERENCES `bank_statement_imports`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `criminal_discovery_items` ADD CONSTRAINT `criminal_discovery_items_criminal_case_id_fkey` FOREIGN KEY (`criminal_case_id`) REFERENCES `criminal_cases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `litigation_judgments` ADD CONSTRAINT `litigation_judgments_litigation_case_id_fkey` FOREIGN KEY (`litigation_case_id`) REFERENCES `litigation_cases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Bills the firm owes to its suppliers, and the payments recorded against them. Adds two tables and account 2000.
-- No existing table or row is changed.

CREATE TABLE IF NOT EXISTS `vendor_bills` (
    `id` VARCHAR(36) NOT NULL,
    `bill_code` VARCHAR(50) NOT NULL,
    `vendor_name` VARCHAR(255) NOT NULL,
    `bill_number` VARCHAR(100) NOT NULL,
    `bill_date` DATE NOT NULL,
    `due_date` DATE NOT NULL,
    `expense_account_number` INTEGER NOT NULL,
    `description` VARCHAR(500) NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `paid_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    `status` VARCHAR(30) NOT NULL DEFAULT 'Open',
    `created_by_user_id` VARCHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `vendor_bills_bill_code_key`(`bill_code`),
    INDEX `idx_vendor_bill_status_due`(`status`, `due_date`),
    INDEX `idx_vendor_bill_number`(`bill_number`),
    PRIMARY KEY (`id`),
    CONSTRAINT `vendor_bills_expense_account_number_fkey` FOREIGN KEY (`expense_account_number`) REFERENCES `chart_of_accounts`(`account_number`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `vendor_bills_created_by_user_id_fkey` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `vendor_bill_payments` (
    `id` VARCHAR(36) NOT NULL,
    `vendor_bill_id` VARCHAR(36) NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `payment_date` DATE NOT NULL,
    `payment_method` VARCHAR(50) NOT NULL,
    `reference` VARCHAR(100) NULL,
    `voided_at` DATETIME(3) NULL,
    `void_reason` VARCHAR(500) NULL,
    `recorded_by_user_id` VARCHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_vendor_bill_payment_bill`(`vendor_bill_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `vendor_bill_payments_vendor_bill_id_fkey` FOREIGN KEY (`vendor_bill_id`) REFERENCES `vendor_bills`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `vendor_bill_payments_recorded_by_user_id_fkey` FOREIGN KEY (`recorded_by_user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- An account 2000 the firm already has is left as it is.
INSERT IGNORE INTO `chart_of_accounts` (`account_number`, `account_name`, `account_type`, `is_active`)
VALUES (2000, 'Accounts Payable', 'Liability', true);

-- AlterTable
ALTER TABLE `matters` ADD COLUMN `is_litigation_contested` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `documents` ADD COLUMN `client_visible` BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE `trust_disbursement_requests` (
    `id` VARCHAR(36) NOT NULL,
    `matter_id` VARCHAR(36) NOT NULL,
    `request_type` VARCHAR(30) NOT NULL DEFAULT 'DISBURSEMENT',
    `to_matter_id` VARCHAR(36) NULL,
    `invoice_id` VARCHAR(36) NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `source_reference` VARCHAR(100) NOT NULL,
    `purpose` TEXT NOT NULL,
    `destination_account` VARCHAR(150) NULL,
    `confirm_duplicate` BOOLEAN NOT NULL DEFAULT false,
    `confirm_not_invoiced` BOOLEAN NOT NULL DEFAULT false,
    `status` VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    `requested_by_user_id` VARCHAR(36) NOT NULL,
    `decided_by_user_id` VARCHAR(36) NULL,
    `decided_at` DATETIME(3) NULL,
    `decision_note` VARCHAR(500) NULL,
    `trust_transaction_id` VARCHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `trust_disbursement_requests_status_created_at_idx`(`status`, `created_at`),
    INDEX `trust_disbursement_requests_matter_id_idx`(`matter_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `probate_creditor_claims` (
    `id` VARCHAR(36) NOT NULL,
    `probate_case_id` VARCHAR(36) NOT NULL,
    `claimant_name` VARCHAR(200) NOT NULL,
    `claimant_address` VARCHAR(255) NULL,
    `claim_basis` TEXT NULL,
    `claim_amount` DECIMAL(12, 2) NOT NULL,
    `received_date` DATE NULL,
    `priority_class` VARCHAR(100) NULL,
    `status` VARCHAR(50) NOT NULL DEFAULT 'Received',
    `allowed_amount` DECIMAL(12, 2) NULL,
    `decision_date` DATE NULL,
    `paid_amount` DECIMAL(12, 2) NULL,
    `paid_date` DATE NULL,
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `probate_creditor_claims_probate_case_id_idx`(`probate_case_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `probate_account_entries` (
    `id` VARCHAR(36) NOT NULL,
    `probate_case_id` VARCHAR(36) NOT NULL,
    `entry_date` DATE NOT NULL,
    `entry_type` VARCHAR(30) NOT NULL,
    `description` TEXT NOT NULL,
    `counterparty` VARCHAR(200) NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `allocation` VARCHAR(20) NULL,
    `reference` VARCHAR(100) NULL,
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `probate_account_entries_probate_case_id_idx`(`probate_case_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `litigation_proof_elements` (
    `id` VARCHAR(36) NOT NULL,
    `litigation_case_id` VARCHAR(36) NOT NULL,
    `claim_title` VARCHAR(255) NOT NULL,
    `element` TEXT NULL,
    `supporting_evidence` TEXT NULL,
    `missing_evidence` TEXT NULL,
    `witnesses` TEXT NULL,
    `assigned_research` TEXT NULL,
    `status` VARCHAR(50) NOT NULL DEFAULT 'Active Review',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `litigation_proof_elements_litigation_case_id_idx`(`litigation_case_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `litigation_holds` (
    `id` VARCHAR(36) NOT NULL,
    `litigation_case_id` VARCHAR(36) NOT NULL,
    `recipient_name` VARCHAR(200) NOT NULL,
    `department` VARCHAR(150) NULL,
    `devices_covered` TEXT NULL,
    `issued_date` DATE NULL,
    `acknowledged_date` DATE NULL,
    `released_date` DATE NULL,
    `status` VARCHAR(50) NOT NULL DEFAULT 'Not Sent',
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `litigation_holds_litigation_case_id_idx`(`litigation_case_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `litigation_service_parties` (
    `id` VARCHAR(36) NOT NULL,
    `litigation_case_id` VARCHAR(36) NOT NULL,
    `party_name` VARCHAR(200) NOT NULL,
    `party_type` VARCHAR(100) NULL,
    `registered_agent` VARCHAR(200) NULL,
    `process_server` VARCHAR(200) NULL,
    `service_method` VARCHAR(150) NULL,
    `attempts_count` INTEGER NULL,
    `service_date` DATE NULL,
    `proof_filed_date` DATE NULL,
    `response_due_date` DATE NULL,
    `response_status` VARCHAR(100) NULL,
    `status` VARCHAR(50) NOT NULL DEFAULT 'Pending',
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `litigation_service_parties_litigation_case_id_idx`(`litigation_case_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `bankruptcy_chapter13_plans` (
    `id` VARCHAR(36) NOT NULL,
    `bankruptcy_case_id` VARCHAR(36) NOT NULL,
    `plan_months` INTEGER NOT NULL,
    `priority_debt` DECIMAL(12, 2) NOT NULL,
    `secured_arrears` DECIMAL(12, 2) NOT NULL,
    `attorney_fee_balance` DECIMAL(12, 2) NOT NULL,
    `unsecured_debt` DECIMAL(12, 2) NOT NULL,
    `unsecured_dividend_pct` DECIMAL(5, 2) NOT NULL,
    `trustee_fee_pct` DECIMAL(5, 2) NOT NULL,
    `monthly_payment` DECIMAL(12, 2) NOT NULL,
    `total_funding` DECIMAL(12, 2) NOT NULL,
    `status` VARCHAR(50) NOT NULL DEFAULT 'Draft',
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `bankruptcy_chapter13_plans_bankruptcy_case_id_key`(`bankruptcy_case_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `bankruptcy_section521_items` (
    `id` VARCHAR(36) NOT NULL,
    `bankruptcy_case_id` VARCHAR(36) NOT NULL,
    `document_title` VARCHAR(200) NOT NULL,
    `status` VARCHAR(50) NOT NULL DEFAULT 'Pending',
    `received_date` DATE NULL,
    `filed_date` DATE NULL,
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `uq_section521_document`(`bankruptcy_case_id`, `document_title`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `criminal_plea_offers` (
    `id` VARCHAR(36) NOT NULL,
    `criminal_case_id` VARCHAR(36) NOT NULL,
    `offer_date` DATE NOT NULL,
    `offered_by` VARCHAR(150) NULL,
    `charges_covered` TEXT NULL,
    `offer_terms` TEXT NOT NULL,
    `sentence_recommendation` TEXT NULL,
    `expires_on` DATE NULL,
    `conveyed_to_client_on` DATE NULL,
    `client_decision` VARCHAR(50) NULL,
    `client_decision_on` DATE NULL,
    `status` VARCHAR(50) NOT NULL DEFAULT 'Open',
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `criminal_plea_offers_criminal_case_id_idx`(`criminal_case_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `family_property_items` (
    `id` VARCHAR(36) NOT NULL,
    `family_law_case_id` VARCHAR(36) NOT NULL,
    `item_type` VARCHAR(20) NOT NULL,
    `description` TEXT NOT NULL,
    `category` VARCHAR(100) NULL,
    `classification` VARCHAR(50) NOT NULL,
    `fair_market_value` DECIMAL(12, 2) NULL,
    `encumbrance` DECIMAL(12, 2) NULL,
    `title_holder` VARCHAR(150) NULL,
    `proposed_award` VARCHAR(50) NULL,
    `petitioner_amount` DECIMAL(12, 2) NULL,
    `respondent_amount` DECIMAL(12, 2) NULL,
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `family_property_items_family_law_case_id_idx`(`family_law_case_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `workflow_rules` (
    `id` VARCHAR(36) NOT NULL,
    `practice_area_id` VARCHAR(50) NULL,
    `stage_id` VARCHAR(50) NULL,
    `rule_type` VARCHAR(30) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `config` JSON NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `updated_by_user_id` VARCHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `workflow_rules_practice_area_id_rule_type_idx`(`practice_area_id`, `rule_type`),
    INDEX `workflow_rules_stage_id_idx`(`stage_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `portal_credentials` (
    `client_id` VARCHAR(36) NOT NULL,
    `password_hash` VARCHAR(100) NOT NULL,
    `failed_attempts` INTEGER NOT NULL DEFAULT 0,
    `locked_until` DATETIME(3) NULL,
    `password_set_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`client_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `trust_disbursement_requests` ADD CONSTRAINT `trust_disbursement_requests_matter_id_fkey` FOREIGN KEY (`matter_id`) REFERENCES `matters`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trust_disbursement_requests` ADD CONSTRAINT `trust_disbursement_requests_to_matter_id_fkey` FOREIGN KEY (`to_matter_id`) REFERENCES `matters`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trust_disbursement_requests` ADD CONSTRAINT `trust_disbursement_requests_requested_by_user_id_fkey` FOREIGN KEY (`requested_by_user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trust_disbursement_requests` ADD CONSTRAINT `trust_disbursement_requests_decided_by_user_id_fkey` FOREIGN KEY (`decided_by_user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `probate_creditor_claims` ADD CONSTRAINT `probate_creditor_claims_probate_case_id_fkey` FOREIGN KEY (`probate_case_id`) REFERENCES `probate_cases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `probate_account_entries` ADD CONSTRAINT `probate_account_entries_probate_case_id_fkey` FOREIGN KEY (`probate_case_id`) REFERENCES `probate_cases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `litigation_proof_elements` ADD CONSTRAINT `litigation_proof_elements_litigation_case_id_fkey` FOREIGN KEY (`litigation_case_id`) REFERENCES `litigation_cases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `litigation_holds` ADD CONSTRAINT `litigation_holds_litigation_case_id_fkey` FOREIGN KEY (`litigation_case_id`) REFERENCES `litigation_cases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `litigation_service_parties` ADD CONSTRAINT `litigation_service_parties_litigation_case_id_fkey` FOREIGN KEY (`litigation_case_id`) REFERENCES `litigation_cases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `bankruptcy_chapter13_plans` ADD CONSTRAINT `bankruptcy_chapter13_plans_bankruptcy_case_id_fkey` FOREIGN KEY (`bankruptcy_case_id`) REFERENCES `bankruptcy_cases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `bankruptcy_section521_items` ADD CONSTRAINT `bankruptcy_section521_items_bankruptcy_case_id_fkey` FOREIGN KEY (`bankruptcy_case_id`) REFERENCES `bankruptcy_cases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `criminal_plea_offers` ADD CONSTRAINT `criminal_plea_offers_criminal_case_id_fkey` FOREIGN KEY (`criminal_case_id`) REFERENCES `criminal_cases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `family_property_items` ADD CONSTRAINT `family_property_items_family_law_case_id_fkey` FOREIGN KEY (`family_law_case_id`) REFERENCES `family_law_cases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `workflow_rules` ADD CONSTRAINT `workflow_rules_practice_area_id_fkey` FOREIGN KEY (`practice_area_id`) REFERENCES `practice_areas`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `workflow_rules` ADD CONSTRAINT `workflow_rules_stage_id_fkey` FOREIGN KEY (`stage_id`) REFERENCES `workflow_stages`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `portal_credentials` ADD CONSTRAINT `portal_credentials_client_id_fkey` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;


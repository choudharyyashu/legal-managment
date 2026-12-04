-- Additive migration: persist PI settlement version metadata on document drafts
ALTER TABLE `document_drafts`
  ADD COLUMN `settlement_version_id` VARCHAR(36) NULL,
  ADD COLUMN `settlement_version_number` INT NULL;

CREATE INDEX `idx_doc_drafts_settlement_ver`
  ON `document_drafts`(`matter_id`, `template_id`, `settlement_version_number`);

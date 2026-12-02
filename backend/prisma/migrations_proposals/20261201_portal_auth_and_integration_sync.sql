-- ==============================================================================
-- LEGALPRO PROPOSED ADDITIVE SCHEMA MIGRATION (2026-12-01)
-- Do NOT apply to production without explicit Managing Partner authorization.
-- ==============================================================================

-- 1. Independent Client Portal Password/PIN Hash & Lockout Columns
ALTER TABLE `clients`
  ADD COLUMN `portal_password_hash` VARCHAR(255) NULL AFTER `portal_access_enabled`,
  ADD COLUMN `portal_failed_attempts` INT NOT NULL DEFAULT 0 AFTER `portal_password_hash`,
  ADD COLUMN `portal_locked_until` DATETIME(3) NULL AFTER `portal_failed_attempts`;

-- 2. Calendar Event External Provider Deduplication ID (Microsoft Graph Outlook)
ALTER TABLE `calendar_events`
  ADD COLUMN `external_provider` VARCHAR(30) NULL AFTER `is_court_appearance`,
  ADD COLUMN `external_event_id` VARCHAR(255) NULL AFTER `external_provider`,
  ADD UNIQUE INDEX `uq_calendar_external_event` (`external_provider`, `external_event_id`);

-- 3. Document External Sync Metadata (Dropbox Business / SharePoint / DocuSign)
ALTER TABLE `documents`
  ADD COLUMN `external_provider` VARCHAR(30) NULL AFTER `bates_number_end`,
  ADD COLUMN `external_file_id` VARCHAR(255) NULL AFTER `external_provider`,
  ADD COLUMN `external_folder_path` VARCHAR(500) NULL AFTER `external_file_id`;

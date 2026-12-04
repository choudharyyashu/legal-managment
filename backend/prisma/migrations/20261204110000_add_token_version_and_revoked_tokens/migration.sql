-- Additive migration: add token_version to users and create revoked_tokens table
-- Non-destructive: preserves all existing users (default token_version = 1) and tables.

ALTER TABLE `users` ADD COLUMN `token_version` INTEGER NOT NULL DEFAULT 1;

CREATE TABLE `revoked_tokens` (
  `id` VARCHAR(36) NOT NULL,
  `token_hash` VARCHAR(64) NOT NULL,
  `token_type` VARCHAR(32) NOT NULL DEFAULT 'token',
  `user_id` VARCHAR(36) NULL,
  `expires_at` DATETIME(3) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  PRIMARY KEY (`id`),
  UNIQUE INDEX `revoked_tokens_token_hash_key`(`token_hash`),
  INDEX `revoked_tokens_expires_at_idx`(`expires_at`),
  INDEX `revoked_tokens_user_id_idx`(`user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

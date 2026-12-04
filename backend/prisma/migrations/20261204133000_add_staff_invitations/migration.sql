-- Additive migration: single-use staff/super-admin invitation tokens (SHA-256 hashed only)
CREATE TABLE `staff_invitations` (
  `id` VARCHAR(36) NOT NULL,
  `user_id` VARCHAR(36) NOT NULL,
  `email` VARCHAR(150) NOT NULL,
  `token_hash` VARCHAR(64) NOT NULL,
  `status` VARCHAR(30) NOT NULL DEFAULT 'Pending',
  `expires_at` DATETIME(3) NOT NULL,
  `created_by_user_id` VARCHAR(36) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `used_at` DATETIME(3) NULL,
  `revoked_at` DATETIME(3) NULL,

  UNIQUE INDEX `staff_invitations_token_hash_key`(`token_hash`),
  INDEX `idx_staff_invitations_user_status`(`user_id`, `status`),
  INDEX `idx_staff_invitations_expires`(`expires_at`),
  PRIMARY KEY (`id`),
  CONSTRAINT `staff_invitations_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `staff_invitations_created_by_user_id_fkey` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Attorneys may approve, reject and send documents. Super Admin holds the same keys, because the Roles screen only
-- offers keys that Super Admin has. A role that already has a key is left alone; on an empty database this adds nothing
-- and the seed adds the keys.
INSERT IGNORE INTO `role_permissions` (`id`, `role_id`, `permission_key`, `granted_at`)
SELECT UUID(), r.`id`, p.`permission_key`, NOW(3)
FROM `roles` r
CROSS JOIN (
    SELECT 'documents:approve' AS `permission_key`
    UNION ALL SELECT 'documents:reject'
    UNION ALL SELECT 'documents:send'
) p
WHERE r.`id` IN ('super_admin', 'attorney');

-- A new document stays hidden from the client until the firm shows it. Documents already stored keep their setting.
ALTER TABLE `documents` ALTER COLUMN `client_visible` SET DEFAULT false;

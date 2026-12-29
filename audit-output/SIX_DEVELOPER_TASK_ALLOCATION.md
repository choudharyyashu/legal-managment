# Recommended six-developer audit/remediation allocation

This is a proposed non-overlapping work split, not an assertion that any developer was assigned or any fix was implemented. Shared interfaces and approval gates must be agreed before code changes.

| Developer | Ownership | Dependencies / acceptance evidence |
|---|---|---|
| 1 | Dashboard, navigation, search, firm aggregates | API response contracts; role-specific dashboard snapshots; no mock production data |
| 2 | Clients, matters, nine practice areas, intake/conflict, client portal | Shared auth/matter-access; isolated DB scenarios, conversion persistence and Client A/B isolation |
| 3 | Document repository, OCR, 300 automations, Word/PDF, approval/versioning | Catalog mapping + attorney-provided legal text; synthetic-matter output evidence; no silent overwrite |
| 4 | Tasks, calendar, activities, communications, notifications, workflow execution | Matter association and duplicate semantics; provider limitations; event replay tests |
| 5 | Billing, expenses, PI calculation/settlement, trust/GL, reconciliation, financial reports | Finance-owner review; isolated DB concurrency tests; three-way sample reconciliation and audit trail |
| 6 | RFP compliance, users/RBAC, integrations, settings, security, audit logs and deployment | Provider sandboxes, current deployment SHA, secure health config, migration parity and release checklist |

Cross-module owners: auth/matter-access (2 + 6), document generation (3 + 4), PI-to-trust posting (3 + 5), integration event/idempotency (4 + 6). One designated reviewer should approve cross-boundary API/schema changes to prevent overlapping ownership.

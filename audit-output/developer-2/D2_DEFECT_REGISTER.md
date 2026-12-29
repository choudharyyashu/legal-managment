# D2 — DEFECT REGISTER

**Audit Date:** December 29, 2026 | **Mode:** Read-Only (No code/DB modified)

| Defect ID | Module | Severity | Description | Source / DB Ref | Recommended Correction |
|---|---|---|---|---|---|
| **D2-01** | Practice Areas | **LOW** | No dynamic CRUD API routes exist for `practice_areas` (seeded statically). | `backend/src/modules/practice-areas/` | Document as static catalog or add admin-only CRUD routes if required by client. |
| **D2-02** | Intake Permissions | **MEDIUM** | `PUT /api/v1/intakes/:id` uses `requirePermission('intake:create')` instead of a dedicated `intake:edit` permission. | `backend/src/modules/intakes/intake.routes.ts:49-51` | Introduce/check `intake:edit` permission key in RBAC seed & route guard. |
| **D2-03** | Clients / Matters | **LOW** | No `DELETE` route exists on clients/matters (uses `PATCH /:id/status` archival — compliant with legal record retention). | `client.routes.ts`, `matter.routes.ts` | Document archival-by-design clearly in handover notes. |
| **D2-04** | Client Data Integrity | **MEDIUM** | `1` duplicate non-null email exists in Live DB `clients` table (`clients_dup_email = 1`). | Live DB `clients.email` | Inspect duplicate row & decide whether to merge/update and enforce uniqueness where appropriate. |
| **D2-05** | Client Portal Live Test | **NOT VERIFIED** | Interactive 2-account cross-client negative test pending Playwright + test portal credentials. | `backend/src/modules/portal/portal.routes.ts` | Execute live negative test once isolated test DB/Playwright is set up. |

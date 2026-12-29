# D2 — INTAKE & CONFLICT AUDIT

**Audit Date:** December 29, 2026 | **Mode:** Read-Only  
**Files:** `backend/src/modules/intakes/intake.{routes,controller,service,validation}.ts`, `frontend/src/features/intake/`

## Findings
- **Routes & Security:** Protected by `requireAuth`, `blockDemoFirmDataAccess`, `guardMatterReference`, `guardRecordParam`, and permission checks (`intake:view`, `intake:create`, `intake:conflict_review`, `clients:create`, `matters:create`).
- **Defect `D2-02` (`MEDIUM`):** `PUT /api/v1/intakes/:id` (`intake.routes.ts:49-51`) uses `requirePermission('intake:create')` instead of a dedicated `intake:edit` permission.
- **Live DB Evidence:** `intakes_total = 10`, `intakes_dup_number = 0`, `conflict_logs_total = 8`, `related_parties_total = 6`.
- **`INT-26-0001` Audit Trail:** Verified earlier via immutable `audit_logs` — properly created as `pa-civ` (`Apex Logistics LLC`) → `CLI-1001` → `26-CIV-0101` (`26-FAM-0101` belongs to `CLI-1004`).

## Status: **PARTIAL** (Strong workflow & conflict scan logs; minor permission granularity gap `D2-02`)

# D2 — MATTER MANAGEMENT AUDIT

**Audit Date:** December 29, 2026 | **Mode:** Read-Only  
**Files:** `backend/src/modules/matters/matter.{routes,controller,service,validation}.ts`, `frontend/src/features/matters/`

## Findings
- **Routes & Auth:** All endpoints protected by `requireAuth`, `blockDemoFirmDataAccess`, and `requirePermission('matters:*')` + Zod validation.
- **Endpoints:** `GET /`, `GET /:id`, `GET /:id/overview-panels`, `PUT /:id/overview-panels`, `POST /`, `PUT /:id`, `PATCH /:id/status`, `POST /:id/staff`, `DELETE /:id/staff/:userId`, nested `related-parties`, plus PI sub-endpoints (`insurance`, `demands`, `records-requests`).
- **Ethical Wall:** Enforced in `matter.service.ts:32-62, 122-158, 266-295`.
- **Live DB Evidence:** `matters_total = 18`, `matters_orphan_client = 0`, `matters_orphan_pa = 0`, `matters_dup_number = 0`, `matter_staff_total = 9`, `matter_stage_hist_total = 14`.
- **3 Practice Areas With 0 Matters:** `Appeals`, `Criminal Defense`, `Probate` have `0` live matters (documented in earlier audits).

## Status: **PASS** (Core CRUD, staff assignment, stage history, and ethical wall all verified; 0 orphan/duplicate matters)

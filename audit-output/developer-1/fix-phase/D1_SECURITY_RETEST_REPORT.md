# D1 — SECURITY RETEST REPORT

**Date:** December 29, 2026

## Ethical-Wall & Authorization Verification

| Check | Result | Evidence |
|---|---|---|
| `GET /api/v1/reports/dashboard` requires `dashboard:view` | **PASS** | `report.routes.ts` (`requireAuth`, `blockDemoFirmDataAccess`, `requirePermission`) |
| Client counts exclude screened-only clients (`D1-02`) | **PASS (Code)** | `report.service.ts:13-21, 50-52` (`clientWhere` applied to all 3 `prisma.client.count()` queries) |
| Matter/task/invoice/trust/GL counts exclude screened matters | **PASS** | `matterWhere` & `matterLinkedWhere` applied across all queries |
| Global search does not leak local items after remote `0` response (`D1-03a`) | **PASS** | `Topbar.jsx` uses `remoteSearchLoaded` flag authoritatively |
| Task RBAC isolation (`task-rbac-isolation.test.ts`) | **PASS** | `5 / 5` assertions passed (`403 TASK_ACCESS_DENIED` on cross-user tampering) |
| Zero modification to authentication / authorization guards | **PASS** | All existing guards preserved |

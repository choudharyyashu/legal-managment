# D2 — PRACTICE AREA AUDIT

**Audit Date:** December 29, 2026 | **Mode:** Read-Only  
**Files:** `backend/src/modules/practice-areas/practice-records.ts`, `frontend/src/data/practiceAreas.js`

## Findings
- **Live DB Evidence:** All **9 / 9** practice areas exist in `practice_areas` (`APP`, `BK`, `CIV`, `CRIM`, `FAM`, `IMM`, `EVICT`, `PI`, `PROB`).
- **Dynamic Management Gap (`D2-01`):** `backend/src/modules/practice-areas/` contains only `practice-records.ts` — **no CRUD API routes** exist for creating, editing, or disabling practice areas dynamically. They are managed via seed/migrations.

## Status: **PARTIAL** (All 9 exist & work across matters/workflows; no dynamic admin CRUD API)

# Intake & Conflicts Test Report

**Files:** `frontend/src/features/intake/pages/IntakeList.jsx`, `ConflictSearchModal.jsx`, `PIIntakeQuestionnaire.jsx`, `backend/src/modules/intakes/intake.controller.ts`, `intake.service.ts`  
**Model:** `Intake` (`intakes`) — **11** records in live Railway DB.

| Test Area | Result | Evidence & Findings |
|---|---|---|
| Intake Workflow & Isolation | **PASS** | `client-intake-corrections.test.ts`: **20 passed, 0 failed** (practice area preservation, structured PI questionnaire, zero leakage, auto-draft `CAT-096`). |
| Conflict Search & Reviewer Audit | **PASS** | Searches clients, intakes, adverse/related parties; records `conflict_status`, `reviewed_by_user_id`, `reviewed_at`, `conflict_notes`. |
| `INT-26-0001` / `CLI-1001` Verification | **PARTIALLY WORKING** | Live DB confirms `INT-26-0001` (`Apex Logistics LLC`, `pa-civ`) -> `CLI-1001` -> `26-CIV-0101` (`39e1dca2-...`). `26-FAM-0101` belongs to `CLI-1002` (`DEMO TEST Client Two`), not `CLI-1001`. |
| `INT-26-0009` Date Sync | **PASS** | Verified synced `accidentDate: "2026-12-15"` on `INT-26-0009` matching `26-PI-0105`. |
| `intake-rules-isolated.test.ts` | **BLOCKED** | Blocked when `TEST_DATABASE_URL` MySQL server is offline. |

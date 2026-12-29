# Practice Areas Test Report

**Files:** `frontend/src/data/practiceAreas.js`, `frontend/src/features/specialty-practices/*`, `backend/src/modules/practice-areas/*`, `backend/src/scripts/seed-workflow-stages.ts`  
**Models:** `PracticeArea` (`9` rows), `WorkflowStage` (`41` rows).

| Practice Area | DB ID | Stages | Live Matters | Status |
|---|---|---|---|---|
| Personal Injury | `pa-pi` | 7 | 6 | **PASS** (PI settlement `$60k` / `$60.5k` verified) |
| Probate | `pa-prob` | 7 | 0 | **PASS** (All 7 stages `PROB-1`..`PROB-7` verified in DB & `seed-workflow-stages.ts`) |
| Immigration | `pa-imm` | 6 | 1 | **PASS** (Router & DB model present) |
| Bankruptcy | `pa-bk` | 5 | 1 | **PASS** (Router & DB model present) |
| Civil/Commercial Litigation | `pa-civ` | 4 | 4 | **PASS** (Router & DB model present) |
| Family Law | `pa-fam` | 3 | 4 | **PASS** (Router & DB model present) |
| Criminal Defense | `pa-crim` | 3 | 0 | **PASS** (Router & DB model present) |
| Appeals | `pa-app` | 3 | 0 | **PASS** (Router & DB model present) |
| Landlord-Tenant/Evictions | `pa-evict` | 3 | 1 | **PASS** (Router & DB model present) |

**Findings:**
- Practice areas are **statically seeded** (`backend/prisma/seed.ts`), not dynamically created by end-users.
- `practice-areas-isolated.test.ts` **FAILED** on `legal_test` due to `clients_client_number_key` collision in `client.service.ts:326` (setup failure before practice-area assertions).

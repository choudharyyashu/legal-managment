# LegalPro — Intake, Client, and Matter Linking Read-Only Audit

**Audit Date:** December 4, 2026  
**Target Chain:** `INT-26-0001` → `CLI-1001` → `26-FAM-0101`  
**Mode:** Strictly Read-Only (zero code, schema, DB, or Git modifications)

---

## A. Git Safety Findings

- **Repository Root:** `c:/Users/abc/Desktop/yashwant projects/legal-pro`
- **Branch & HEAD:** `main` (`dd1b72e [origin/main] ii`)
- **Working Tree:** Preserved all prior uncommitted Super Admin security changes, `CAT-143`/`CAT-150` implementation changes, and user-generated local draft binaries (`DFT-26-0132`..`0134`). Zero edits, resets, stashes, commits, or migrations were executed.

---

## B. Database Evidence (Live MySQL Read-Only Snapshot)

| Record | Observed DB Values |
|---|---|
| **Intake `INT-26-0001`** | `id`: `8f94d856-390d-4f8d-802e-2042b6384f8d`, `prospectiveClient`: `"Johnathan Smith"`, `email`: `"test@gmail.com"`, `phone`: `"2342424553"`, `practiceAreaId`: `"pa-fam"`, `conflictStatus`: `"Cleared"`, `reviewedByUserId`: `"8640f71a-0142-42f4-a4c0-732537dcd9b7"`, `reviewedAt`: `"2026-12-02T05:13:13.574Z"`, `convertedToClient`: `true`, `convertedClientId`: `"cd3d1dd2-ea2a-4755-9108-d13cb91ec43c"`, `convertedMatterId`: `"c7d23915-9234-4e8b-9e44-ed80a2abec9b"`. |
| **Client `CLI-1001`** | `id`: `cd3d1dd2-ea2a-4755-9108-d13cb91ec43c`, `name`: `"Johnathan Smith"`, `email`: `"j.smith@example.com"`, `phone`: `"(801) 555-0144"`, `status`: `"Active"`, `portalAccessEnabled`: `true`. |
| **Matter `26-FAM-0101`** | `id`: `c7d23915-9234-4e8b-9e44-ed80a2abec9b`, `clientId`: `"cd3d1dd2-ea2a-4755-9108-d13cb91ec43c"` (`CLI-1001`), `title`: `"divorce"`, `practiceAreaId`: `"pa-fam"`, `status`: `"Active"`. |
| **Legacy Placeholder Matter `INTAKE-INT-26-0001`** | `id`: `e3cfa1cf-dedd-4c6f-8d44-bcf839288662`, `clientId`: `"a318b999-03a2-47dc-b1fa-df76315bd10c"` (`CLT-INT-INT-26-0001`), `title`: `"test - Intake Inquiry"`, `status`: `"Intake"`. |

**Persistence Confirmation:** All foreign keys (`convertedClientId`, `convertedMatterId`, `Matter.clientId`) are persisted in MySQL `intakes` and `matters` tables.

---

## C. Backend Implementation

1. **Intake Creation & Retrieval (`intake.routes.ts`, `intake.service.ts`):** Fully implemented (`POST /intakes`, `GET /intakes`, `GET /intakes/:id`).
2. **Conflict Check & Clearance:** Fully implemented (`runConflictCheck`, `clearConflict`), requires `intake:conflict_review`.
3. **Convert to New Client / New Matter (`convertToClient` L449, `convertToMatter` L534):** Fully implemented with conflict-clearance gate and `ALREADY_CONVERTED` duplicate guard.
4. **Link Existing Client & Matter (`POST /api/v1/intakes/:id/link-conversion` → `IntakeService.linkExistingConversion` L810–910):** Fully implemented inside `prisma.$transaction`:
   - Validates conflict clearance (`isConflictClearedForConversion`).
   - Validates target `client` and target `matter` exist (`CLIENT_NOT_FOUND`, `MATTER_NOT_FOUND`).
   - Enforces `matter.clientId === client.id` (`CLIENT_MATTER_MISMATCH`).
   - Prevents overwriting different prior links (`INTAKE_CLIENT_CONFLICT`, `INTAKE_MATTER_CONFLICT`).
   - Persists `convertedToClient: true`, `convertedClientId`, `convertedMatterId`, and writes `INTAKE_CONVERSION_LINKED` audit log (`12` entries observed in `audit_logs` for `INT-26-0001`).

---

## D. Frontend Implementation (`PARTIALLY IMPLEMENTED` / Code-Inspected)

- **View Linked Client & Matter (`frontend/src/features/intake/pages/IntakeList.jsx` L301–325, L516–549):** Displays linked `convertedClientNumber` and `convertedMatterNumber` in both the table and detail drawer with clickable links to `/clients/:id` and `/matters/:id`.
- **Convert Intake to Client / Matter:** Wired via `convertIntakeToClient` (`POST /intakes/:id/convert-client`) and client-page matter creation.
- **Missing UI for Linking Existing Records:** `frontend/src/services/intakeService.js` and `IntakeList.jsx` have **no** UI modal or service method calling `POST /api/v1/intakes/:id/link-conversion` to link an intake to an already-existing client + matter from the browser. *(Not browser-verified.)*

---

## E. Identity & Relationship Validation

- **Foreign Keys Match:** `INT-26-0001.convertedClientId` = `CLI-1001.id`, `INT-26-0001.convertedMatterId` = `26-FAM-0101.id`, and `26-FAM-0101.clientId` = `CLI-1001.id`.
- **Name Match:** Both `INT-26-0001.prospectiveClient` and `CLI-1001.name` are `"Johnathan Smith"`.
- **Contact & Legacy Artifacts to Confirm with Dusten:**
  1. `INT-26-0001` has placeholder contact info (`email: "test@gmail.com"`, `phone: "2342424553"`), whereas `CLI-1001` has `email: "j.smith@example.com"`, `phone: "(801) 555-0144"`.
  2. Legacy placeholder matter `INTAKE-INT-26-0001` (`CLT-INT-INT-26-0001`, `"test - Intake Inquiry"`) and `DFT-26-0001` (`"Conflict Search Report (FLAGGED) - test"`, `Under Review`) still exist alongside the cleared/converted `INT-26-0001` → `26-FAM-0101`.

---

## F. Document Association

- **`26-FAM-0101` Drafts & Vault:** `43` `DocumentDraft` rows (`40` `Approved`, `3` `Draft`: `DFT-26-0003` `CAT-010`, `DFT-26-0004` `CAT-246`, `DFT-26-0009` `CAT-001`) and `41` `Document` vault records; `.docx` and `.pdf` files verified on disk.
- **Orphan / Legacy Conflict Draft:** `DFT-26-0001` (`CAT-003` `"Conflict Search Report (FLAGGED) - test"`) remains attached to `INTAKE-INT-26-0001` (`CLT-INT-INT-26-0001`) rather than `26-FAM-0101` / `CLI-1001`.
- *(Note: The 16 Word/PDF deliverables requirement is tracked separately.)*

---

## G. Security

- All intake routes (`backend/src/modules/intakes/intake.routes.ts`) require `requireAuth` and granular RBAC permissions (`intake:view`, `intake:create`, `intake:conflict_review`, `clients:create`, `matters:create`).
- `linkExistingConversion` validates `matter.clientId === client.id` and rejects conflicting re-links (`409`).
- Client portal isolation (`role: 'client'` blocked from staff routes; cross-client matter access blocked).

---

## H. Testing

| Test File | Executed? | Result | Data Source |
|---|---|---|---|
| `backend/src/tests/client-intake-corrections.test.ts` | **Yes** (Safe, isolated) | **PASS (20/20)** | Mocked Prisma |
| `backend/src/tests/intake-conversion-desync.test.ts` | **No** (Creates/deletes `Intake` & `Client` in DB) | Requires isolated test DB | Live Prisma |
| `backend/src/tests/link-conversion-route-auth.test.ts` | **No** (Hits live HTTP `baseUrl` with credentials) | Requires isolated test server | Live HTTP |

---

## I. Completion Matrix

| Requirement | Code implementation | Database status | Runtime verification | Remaining work |
|---|---|---|---|---|
| Intake exists | `VERIFIED` | `INT-26-0001` exists | `VERIFIED` (DB read) | None |
| Client exists | `VERIFIED` | `CLI-1001` (`Johnathan Smith`) exists | `VERIFIED` (DB read) | Confirm email/phone parity |
| Matter exists | `VERIFIED` | `26-FAM-0101` (`divorce`) exists | `VERIFIED` (DB read) | None |
| Intake linked to client | `VERIFIED` | `convertedClientId` = `CLI-1001.id` | `VERIFIED` (DB read) | None |
| Intake linked to matter | `VERIFIED` | `convertedMatterId` = `26-FAM-0101.id` | `VERIFIED` (DB read) | None |
| Client linked to matter | `VERIFIED` | `26-FAM-0101.clientId` = `CLI-1001.id` | `VERIFIED` (DB read) | None |
| Identity consistency | `PARTIALLY IMPLEMENTED` | Name matches; email/phone differ (`test@gmail.com` vs `j.smith@example.com`); legacy `INTAKE-INT-26-0001` `"test"` exists | `PARTIALLY IMPLEMENTED` | Confirm with Dusten whether to clean up `test@gmail.com` & `INTAKE-INT-26-0001` |
| Document association | `VERIFIED` | `43` drafts & `41` vault docs on `26-FAM-0101`; `DFT-26-0001` still on `INTAKE-INT-26-0001` | `VERIFIED` (DB + disk) | Archive/relink `DFT-26-0001` if needed |
| Audit history | `VERIFIED` | `12` `INTAKE_CONVERSION_LINKED` + `3` conflict scan + `1` matter + `1` intake logs | `VERIFIED` (DB read) | None |
| Authorization | `VERIFIED` | RBAC on all routes (`intake.routes.ts`) | `IMPLEMENTED BUT NOT VERIFIED` (live HTTP test not run) | Run `link-conversion-route-auth.test.ts` against isolated test server |

---

## J. Exact Remaining Implementation Plan

1. **Already Working:** `INT-26-0001 → CLI-1001 → 26-FAM-0101` DB foreign keys, transactional `IntakeService.linkExistingConversion`, RBAC guards, audit logs, and `IntakeList.jsx` display links.
2. **Partially Working:** Identity/legacy cleanup (`INT-26-0001` email/phone vs `CLI-1001`, plus `INTAKE-INT-26-0001` / `DFT-26-0001` `"test"` placeholder); `IntakeList.jsx` shows links but cannot invoke `link-conversion` from UI.
3. **Missing:** Frontend `linkConversion` service method (`frontend/src/services/intakeService.js`) and "Link to Existing Client/Matter" UI modal in `frontend/src/features/intake/pages/IntakeList.jsx`.
4. **Files Needed for Future UI Enhancement:** `frontend/src/services/intakeService.js`, `frontend/src/features/intake/pages/IntakeList.jsx`.
5. **DB Migration / Data Correction:** No schema migration needed. Optional data cleanup on `INT-26-0001` email/phone and `INTAKE-INT-26-0001` / `DFT-26-0001` **only after Dusten's confirmation**.
6. **Requires Client Authorization:** Dusten's confirmation on whether `INT-26-0001` (`test@gmail.com`) and legacy `INTAKE-INT-26-0001` / `DFT-26-0001` (`"Conflict Search Report (FLAGGED) - test"`) should be updated/archived.

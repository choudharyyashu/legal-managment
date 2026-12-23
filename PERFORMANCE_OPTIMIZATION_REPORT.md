# Performance Optimization Report — `legal-managment`

Date: 2026-12-23
Scope: Performance only. No business logic, RBAC/permissions, Utah RPC 1.7 conflict checks, audit logging, validation, or `.env`/credentials were changed.

---

## 1. Root Causes / Bottlenecks Found

### Backend

1. **Per-request authentication cost against remote MySQL (`requireAuth`, `TokenService`)**
   - Every authenticated request performed a **sequential `revoked_tokens` lookup** (`TokenService.isRevoked`) **followed by** a Prisma `user.findUnique` with nested `roleRel.permissions`.
   - Prisma loads nested `include` relations with separate SQL queries, so auth alone cost **~4 sequential network round trips per request** (revoked token + user + role + role_permissions).
   - Because the database is a remote Railway MySQL instance, every extra sequential round trip adds significant latency to every page/API call, and it multiplies quickly on login where the frontend fires 8-10 list endpoints at once.

2. **Ethical-wall screening query repeated on every list endpoint**
   - `screenedMatterConditions()` → `getScreenedMatterIds()` queried **all walled matters** on every list request for every non-super-admin user (intakes, tasks, time, expenses, billing, calendar, communications, documents, PI matters). That is one extra remote query per list call, usually returning an empty list.

3. **Route-level record guards doing work for Super Admin**
   - `guardRecordParam` / `guardRecord` resolved the record's `matterId` with a database lookup **before** `assertMatterAccess`, even for `super_admin` (who is never screened). Every `/:id` route call paid an avoidable query for Super Admin.

4. **Sequential validation queries in create/update flows**
   - `MatterService.createMatter`: client, practiceArea, attorney, each staff member (`N` queries in a loop), explicit stage check and initial stage lookup were all awaited **sequentially** (up to 7-8 round trips) before the write. The post-write `findUnique` with includes added ~4 more queries, and staff assignments were inserted one-by-one (`N` queries).
   - `UserService.createUser`: duplicate-email check, role lookup and bcrypt hashing were sequential.
   - `UserService.updateUser`: user fetch, role lookup and duplicate-email check were sequential; when role was unchanged it also re-queried role permissions after the user fetch.
   - `UserService.setUserStatus`: role-permission lookup waited for the status update instead of running concurrently.
   - `ClientService.createClient`: attorney validation and client-number generation were sequential.
   - `ClientService.updateClient`: existing-client fetch and attorney validation were sequential.
   - `ClientService.getClient360`: `relatedParties` was fetched **after** the main `Promise.all` batch (an extra sequential round trip on the Client 360 page).

5. **Pre-flight collision lookups on every create**
   - `ClientService.generateClientNumber` and `MatterService.generateMatterNumber` did a `findFirst` for the latest number **plus** a `findUnique` existence loop. Both create paths already retry on unique-constraint violations (`P2002`), so the second lookup was redundant on every create.

6. **Single-statement writes wrapped in interactive transactions**
   - `UserService.changeOwnPassword`, `UserService.adminSetPassword` and `AuthService.resetPassword` opened a `prisma.$transaction` around a single `user.update`, adding `BEGIN`/`COMMIT` round trips with no multi-statement benefit.

7. **Duplicate matter lookups inside PI auto-drafting on the save path**
   - `AutoDraftService.verifyPIMatter` first called `MatterService.getMatterByIdOrNumber` (formatted matter with includes/counts) and then re-fetched the same matter with `practiceArea`, `client`, `responsibleAttorney` includes. This runs synchronously in `saveIncident` and in intake → matter conversion (`draftFromIncident`).

8. **Redundant full-intake pre-fetch before conversion transactions**
   - `IntakeService.convertToClient` and `convertToMatter` loaded the intake **with all relations** (`getIntakeByIdOrNumber`) only to use its `id`, then locked and re-read the intake again inside the transaction.


9. **Health check serialized two DB connection tests** (`/api/v1/health`).

### Frontend

1. **Login / startup waterfall in `AuthContext`**
   - On session restore, `getMe()` → `refreshUsers()` → `getRoles()` were awaited sequentially. Staff roster and role matrix are independent and can be fetched in parallel.

2. **Full-list re-fetch after user mutations**
   - `addUser`, `updateUser`, `toggleUserStatus`, `deleteUser` awaited `refreshUsers()` (a full remote user/directory list fetch) after the mutation even though the API already returns the created/updated user. This blocked the Save/Done UI feedback.

3. **Full-list re-fetch after intake conversion / linking**
   - `ClientContext.convertIntakeToClient`, `convertIntakeToMatter` and `linkIntakeConversion` awaited `Promise.all([refreshClients(), refreshIntakes()])` after the mutation, even though the conversion response already contains the updated `client` and `intake`. On intake → client flow this delayed navigation to Client Details by two heavy list requests.

4. **Redundant context refreshes after matter creation/conversion**
   - `MatterForm` awaited `refreshIntakes()` after converting an intake, and `ClientDetails` fired `refreshClients()`, `refreshIntakes()` and `refreshMatters()` after matter creation, even though `MatterContext`/`ClientContext` state was already updated from the mutation response.

5. **Payment recording forced two full reloads**
   - `TimeContext.recordPayment` awaited `refreshInvoices()` + `refreshPayments()` although the backend `POST /billing/payments` response already returns `{ payment, updatedInvoice }`. The frontend `billingService.recordPayment` also discarded `updatedInvoice`.

6. **Dashboard fetched 50 full document records just to count them**

---

## 2. Files Modified and What Each Change Does

### Backend

> Note: the auth-cache files (`authCache.ts`, `middleware/auth.ts`, `token.service.ts`, and the `UserService` cache invalidation calls) were already present in the current merge commit (`6d7c2d1` / `177ec3d`) when this pass resumed; they were re-verified end-to-end here and the remaining invalidation hooks (`AuthService.resetPassword`, `InvitationService.acceptInvitation`) plus all other optimizations below were added/applied in this pass.

| File | Change |
|---|---|
| `backend/src/utils/authCache.ts` *(new)* | In-memory, size-bounded, TTL-based cache for (a) the auth user snapshot (`status`, `role`, `tokenVersion`, authoritative role permissions) and (b) revoked-token lookups. Includes immediate-invalidation helpers. Disable via `AUTH_CACHE_TTL_MS=0` / `AUTH_REVOCATION_CACHE_TTL_MS=0`. Defaults: 15s user snapshot, 10s revocation. |
| `backend/src/middleware/auth.ts` | `requireAuth` reads the live auth snapshot from the cache; on miss it performs the same `user.findUnique` (with `roleRel.permissions`) and caches the result. **All checks still execute on every request**: token signature/expiry/purpose, persistent revocation, account `Active` status, `tokenVersion` match, client-portal rejection, and authoritative DB permissions (stale JWT claims are still overridden). Missing users are never cached. |
| `backend/src/modules/auth/token.service.ts` | `isRevoked` consults the revocation cache (fail-closed on DB errors preserved). `revoke()` immediately writes a positive cache entry so a revoked token is rejected on the next request without waiting for TTL. `cleanupExpiredRevocations` prunes expired cache entries. `verifyRefreshToken` runs the token + tokenId revocation lookups in parallel after local JWT verification. |
| `backend/src/modules/users/user.service.ts` | `createUser`: duplicate-email check, role lookup and bcrypt hash run in parallel (privilege-escalation guard still checked first). `updateUser`: user (with `roleRel.permissions`), role and duplicate-email lookups run in parallel; avoids a separate permission query when the role is unchanged; invalidates the auth cache for that user. `setUserStatus`: status update and permission lookup run in parallel; invalidates auth cache. `changeOwnPassword` / `adminSetPassword`: single atomic `user.update` instead of a single-statement interactive transaction; invalidates auth cache after `tokenVersion` increment. `updateRolePermissions`: clears all cached auth snapshots after changing role permissions. |
| `backend/src/modules/auth/auth.service.ts` | `resetPassword` uses a single atomic `user.update` and invalidates the cached auth snapshot after incrementing `tokenVersion`. |
| `backend/src/modules/auth/invitation.service.ts` | `acceptInvitation` invalidates the cached auth snapshot for the user after `tokenVersion` is incremented. |
| `backend/src/utils/screenedMatterCache.ts` *(new)* | Shared, TTL-bounded per-user cache of ethically-screened matter ids (default 10s, `SCREENED_MATTER_CACHE_TTL_MS=0` disables). |
| `backend/src/middleware/matterAccess.ts` | `getScreenedMatterIds` uses the screened-matter cache (super_admin still returns `[]` with no query). `guardRecordParam` skips the record lookup entirely for `super_admin` (never screened; matches `assertMatterAccess`). |
| `backend/src/modules/matters/matter.service.ts` | `generateMatterNumber`: removed redundant pre-flight `findUnique` collision loop (unique constraint + `P2002` retry still protect creation). `createMatter`: client, practice area, attorney, staff validations, explicit-stage check and initial-stage lookup now run in one parallel `Promise.all` batch; the write uses `include` on `create`/`update` to avoid the post-write `findUnique` (4 queries); staff assignments use `createMany` when available (1 query instead of `N`, with mock-compatible fallback) and only the assignment relation is re-read when needed. Invalidates the screened-matter cache on create/update/status change. |
| `backend/src/modules/clients/client.service.ts` | `generateClientNumber`: removed redundant collision lookup (retry loop preserved). `createClient`: attorney validation runs concurrently with client-number generation. `updateClient`: existing-client lookup and attorney validation run concurrently. `getClient360`: `relatedParties` query moved into the existing parallel batch. |
| `backend/src/modules/intakes/intake.service.ts` | `convertToClient` / `convertToMatter` resolve the intake id with a single tiny query inside the locked transaction instead of pre-loading the full intake with all relations. All conflict checks, locking (`FOR UPDATE`), clearance gating, audit records and transaction atomicity are unchanged. |
| `backend/src/modules/documents/events/auto-draft.service.ts` | `verifyPIMatter` replaced two sequential matter lookups with one query that includes `practiceArea`, `client`, `responsibleAttorney` and `staffAssignments`, and still enforces `MatterService.isUserAuthorizedForMatter` (Utah RPC 1.10) before returning the matter. |
| `backend/src/app.ts` | `/api/v1/health` runs the direct MySQL test and Prisma test in parallel. |

### Frontend

| File | Change |
|---|---|
| `frontend/src/context/AuthContext.jsx` | Session restore fetches the staff roster and role matrix in parallel (`Promise.all`). Added `applyUserToRoster` to merge a mutation response into local roster state; `addUser`/`updateUser`/`toggleUserStatus`/`deleteUser` now update state immediately from the response and refresh the list in the background (non-blocking). |
| `frontend/src/context/ClientContext.jsx` | Added `applyIntakeUpdate` (exposed on context). `convertIntakeToClient`, `convertIntakeToMatter` and `linkIntakeConversion` update `clients`/`intakes` from the mutation response instead of awaiting full list re-fetches. |
| `frontend/src/context/TimeContext.jsx` | `recordPayment` applies the returned `payment` and `updatedInvoice` directly to state; only falls back to a full refresh if the response lacks those objects. |
| `frontend/src/features/matters/forms/MatterForm.jsx` | Intake conversion updates the intake in context from `result.intake` instead of awaiting `refreshIntakes()`. |
| `frontend/src/features/clients/pages/ClientDetails.jsx` | Removed redundant `refreshIntakes()` / `refreshMatters()` after matter creation (state already updated by contexts); kept background `refreshClients()` for matter counts. Removed now-unused context bindings. |
| `frontend/src/features/dashboard/pages/Dashboard.jsx` | Uses new lightweight `documentService.getDocumentsCount()` for the documents card instead of downloading 50 document records. |
| `frontend/src/services/documentService.js` | Added `getDocumentsCount()` (`GET /documents?limit=1`, reads `pagination.total`). |
| `frontend/src/services/billingService.js` | `recordPayment` returns the full response data (`{ payment, updatedInvoice, paymentReference }`) so callers can update state without refetching. |

---

## 3. Verification Commands and Results

Run from the repository root (`legal-managment/`):

| Command | Result |
|---|---|
| `cd backend; npx tsc --noEmit` | **PASS** (`TSC_EXIT=0`, no TypeScript errors) |
| `cd frontend; npm run build` | **PASS** (`BUILD_EXIT=0`, Vite build completed; only pre-existing chunk-size / circular-chunk warnings) |
| `cd backend; npx tsx src/tests/super-admin-session-security.test.ts` | **PASS** — "ALL 20 SUPER ADMIN PASSWORD & SESSION SECURITY TESTS PASSED!" (confirms immediate session invalidation on password change / admin reset / reset flow and refresh-token rotation still work with the cache) |
| `cd backend; npx tsx src/tests/matter-access-guard.test.ts` | **PASS** — "Matter access guard: 126 passed, 0 failed (103 routes)" |
| `cd backend; npx tsx src/tests/remediation-verification.test.ts` | **PASS** — "ALL REMEDIATION & INTEGRATION VERIFICATION CHECKS PASSED (100%)" |
| `cd backend; npx tsx src/tests/demo-isolation-and-invitation.test.ts` | **PASS** — "ALL DEMO ISOLATION & SINGLE-USE INVITATION TESTS PASSED!" |
| `cd backend; npx tsx src/tests/client-portal.test.ts` | **PASS** — "ALL 8 PUBLIC CLIENT PORTAL TESTS PASSED CLEANLY" |
| `cd backend; npx tsx src/tests/security-guards-mocked.test.ts` | **PASS** — "Security/guard mocked summary: 0 failed" |
| `cd backend; npx tsx src/tests/task04-intake-isolation-related-parties.test.ts` | **PASS** — "7/7 passed, 0 failed" |
| `cd backend; npx tsx src/tests/link-conversion-route-auth.test.ts` | **PASS** — "ALL ROUTE AUTH & RBAC TESTS PASSED!" |
| `cd backend; npx tsx src/tests/intake-link-conversion-frontend.test.ts` | **PASS** — "ALL 10 INTAKE EXISTING CLIENT & MATTER LINKING TESTS PASSED!" |
| `cd backend; npx tsx src/tests/document-approval-p2000.test.ts` | **PASS** — "9/9 TESTS PASSED" |
| `cd backend; npx tsx src/tests/cat096-approval-mocked.test.ts` | **PASS** — "17 passed, 0 failed of 17" |
| `cd backend; npx tsx src/tests/execute-settlement-mocked.test.ts` | **PASS** — "21 passed, 0 failed of 21" |
| `cd backend; npx tsx src/tests/financial-mutation-rbac.test.ts` | **PASS** — "RBAC mutation guard summary: 0 failed" |
| `cd backend; npx tsx src/tests/intake-conversion-desync.test.ts` | **FAIL (pre-existing data baseline, unrelated)** — suite connects to the live Railway DB and stops at its first read-only assertion: seed matter `26-FAM-0101` is not present in the current database. No code path modified by this task runs before that assertion. |
| `cd backend; npx tsx src/tests/priority1-4-issue-resolution.test.ts` | **PARTIAL (pre-existing data baseline, unrelated)** — RBAC/role-permission cases P3.1–P3.6 and P4.1–P4.2 PASS (including the `ROLE_PERMISSIONS_UPDATED` paths); case P2.1 fails on a live DB reconciliation fixture expecting a `$16,000` balanced baseline (actual `0`), which is test data, not application performance code. |

No `.env` files or database credentials were modified.

---

## 4. Remaining Bottlenecks and Risks to Be Aware Of

### Remaining bottlenecks

1. **Frontend bundle size / eager route imports**
   - `frontend/src/app/router.jsx` eagerly imports every page. The production build still produces a ~1.8 MB `index` chunk (≈416 KB gzip) plus split `vendor`/`icons`/specialty chunks. Converting route components to `React.lazy` with a Suspense fallback would materially improve first paint on Login/initial load; it was left out of this pass to avoid a large, risky routing refactor.
2. **Startup fan-out of context list endpoints**
   - After login the contexts (`Client`, `Matter`, `Task`, `Time`, `Branding`, `Notification`) still request up to 100-record lists in parallel. They are now much faster because each request skips ~3-4 auth round trips, but lazy-loading per route (or reducing default `limit`) is a further possible improvement.
3. **Audit log writes remain awaited on mutation paths**
   - `createAuditLog` is intentionally still awaited so audit records are durable before the HTTP response (required for audit integrity and asserted by several tests). Each mutation therefore still pays one audit insert round trip (plus any explicit transaction round trips in conversion flows).
4. **PI document drafting remains synchronous in some save paths**
   - `PersonalInjuryService.saveIncident` / intake → matter conversion still `await AutoDraftService.handleAccidentSaved` (`DraftService.generateDraft` + review-task creation). The duplicate matter lookup inside it was removed, but document generation itself is inherently multi-query and CPU work. Moving it fully behind the event bus was avoided because callers/tests rely on the returned `autoDraftResult` / warnings.
5. **Prisma `include` relation loading**
   - Prisma still executes separate SQL queries for nested `include` relations (e.g., login's `roleRel.permissions`, list endpoints' nested includes). Login/refresh are not cached at the user-snapshot level (only per-request middleware auth is), so login still performs ~3 sequential queries plus bcrypt verification. Switching to `relationLoadStrategy: 'join'` or flattened selects is a future option.
6. **Connection pooling**
   - Prisma uses the pool configured by `DATABASE_URL` (not modified). If Railway MySQL latency rises, tuning `connection_limit` / `pool_timeout` in the connection string (outside this task's scope) may help under concurrency.

### Risks / operational notes

- **Auth cache TTL semantics:** `AUTH_CACHE_TTL_MS` (default 15s) and `AUTH_REVOCATION_CACHE_TTL_MS` (default 10s) are in-process. Revocation and all user/role mutations performed through the app take effect **immediately** in the process because they invalidate/populate the cache synchronously. However:
  - Changes made **directly in the database** (outside the API) become visible only after the TTL expires.
  - If the backend is ever scaled to **multiple instances**, a token revoked on one instance is rejected on another instance only after the 10s revocation TTL (or via the shared DB lookup on cache miss). Set `AUTH_REVOCATION_CACHE_TTL_MS=0` and `AUTH_CACHE_TTL_MS=0` to restore strictly per-request DB verification if multi-instance immediate revocation is required.
- **Screened-matter cache:** cache is keyed by `userId|role` and cleared whenever matters are created/updated through `MatterService`. Direct DB edits to a matter's `description` (Ethical Wall header) could take up to 10s (`SCREENED_MATTER_CACHE_TTL_MS`) to reflect in list filtering.
- **Removed pre-flight number collision loops:** client/matter number generation now relies on the DB unique constraint and the existing `P2002` retry loops. Under heavy concurrent creates the first insert attempt may fail and retry once; correctness is preserved.
- **Validation ordering in `MatterService.createMatter`:** independent lookups now run together; validation errors are still raised in the same precedence order (client → practice area → attorney → staff → stage). If multiple references are invalid simultaneously, the reported error is still the first in that order (results are validated sequentially after the parallel fetch).
- **Pre-existing unrelated repository state:** the working tree arrived with an in-progress merge and a staged change in `backend/src/tests/all-integrations-production-ready.test.ts`; it was not created or modified by this task and was left untouched.




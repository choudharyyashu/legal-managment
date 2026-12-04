# LegalPro — Super Admin Password Change & Session Invalidation Security Audit

**Audit Date:** December 4, 2026  
**Auditor Role:** Senior Backend Security Engineer (Read-Only Audit)  
**Repository:** `c:\Users\abc\Desktop\yashwant projects\legal-pro`  
**Audit Scope:** Strictly Read-Only (zero source edits, zero DB mutations, zero credential changes, zero Git operations)

---

## 1. Git & Project Safety Baseline (Phase 1)

| Check | Observed Evidence |
|---|---|
| Repository Root | `c:/Users/abc/Desktop/yashwant projects/legal-pro` |
| Current Branch & HEAD | `main` (`63fe3e0 yashu`) |
| `git status --short` | `?? LEGALPRO_DUSTEN_DEC4_READ_ONLY_STATUS_AUDIT.md` (prior audit report; `0` modified/staged files) |
| Merge / Rebase / Cherry-Pick / Revert State | All `False` (`.git/MERGE_HEAD`, `.git/rebase-merge`, `.git/rebase-apply`, `.git/CHERRY_PICK_HEAD`, `.git/REVERT_HEAD`) |
| Swap Files (`*.swp`, `*.swo`, `*.swn`) | None outside `node_modules`/`.git` |
| Backend Auth & User Folders | `backend/src/modules/auth/`, `backend/src/modules/users/`, `backend/src/middleware/` |
| Frontend Auth & Settings Folders | `frontend/src/features/auth/`, `frontend/src/features/settings/`, `frontend/src/context/AuthContext.jsx`, `frontend/src/services/userService.js` |

---

## 2. Exact Password-Change Flow (Phase 2)

### 2.1 Self Password Change (`POST /api/v1/users/me/change-password`)
1. **Frontend UI:** `frontend/src/features/settings/pages/UserManagement.jsx` (L69–75, L287–305, L562+) provides the "Change own password" modal (`handleChangeOwnPassword`), calling `userService.changeOwnPassword(currentPassword, newPassword)` (`frontend/src/services/userService.js` L44–45 → `POST /users/me/change-password`).
2. **Backend Route & Controller:** `backend/src/modules/users/user.routes.ts` (L17 `requireAuth`, L32–36 `POST /me/change-password` with `changePasswordSchema`) → `UserController.changeOwnPassword` (`backend/src/modules/users/user.controller.ts` L127–139).
3. **Service & DB Update:** `UserService.changeOwnPassword` (`backend/src/modules/users/user.service.ts` L388–419):
   - Looks up `prisma.user.findUnique({ where: { id: userId } })` (L394).
   - Verifies `currentPassword` against `user.passwordHash` via `PasswordService.verify` (L397–400).
   - Enforces password complexity via `PasswordService.validateStrength(newPassword)` (L402–403).
   - Hashes `newPassword` using `PasswordService.hash` (`bcryptjs` with `SALT_ROUNDS = 12`, `backend/src/modules/auth/password.service.ts` L3, L12–14).
   - Updates `passwordHash` in MySQL `users` table (`prisma.user.update({ where: { id: userId }, data: { passwordHash: newHash } })`, L406).
   - Writes `USER_PASSWORD_CHANGED_SELF` audit log (L408–418).

### 2.2 Admin Force-Set Password (`PATCH /api/v1/users/:id/set-password`)
1. **Frontend UI:** `UserManagement.jsx` (L77–79, L310–328, L451–460) opens the "Set / Reset Password" modal (`handleAdminSetPassword`), calling `userService.adminSetPassword(userId, newPassword)` (`userService.js` L52–53 → `PATCH /users/${userId}/set-password`). *(Note: `AuthContext.jsx` L207–213 still contains a legacy unused `resetPassword` stub returning a static message.)*
2. **Backend Route & Service:** `user.routes.ts` (L66–71, guarded by `requirePermission('users:manage')`) → `UserController.adminSetPassword` (`user.controller.ts` L145–157) → `UserService.adminSetPassword` (`user.service.ts` L424–457).
   - Checks `updaterContext.userRole !== 'super_admin'` (L431–433) — throws `403 INSUFFICIENT_ROLE` if caller is not `super_admin`.
   - Does **not** require `currentPassword` (force-set by Super Admin).
   - Validates strength, hashes with `bcrypt` (12 rounds), updates `passwordHash` (L441–442), and logs `USER_PASSWORD_ADMIN_RESET`.

### 2.3 Forgot / Reset Password (`POST /api/v1/auth/forgot-password` & `/reset-password`)
- `auth.routes.ts` (L50–61) → `AuthService.forgotPassword` & `AuthService.resetPassword` (`auth.service.ts` L306–396).
- Generates a 1-hour JWT with `purpose: 'PASSWORD_RESET'` (`token.service.ts` L102–108), verifies it, updates `passwordHash` (L375–378), and revokes the reset token in memory (`TokenService.revoke(input.token)`, L381).

### 2.4 Direct Answers to Phase 2 Questions
1. **Does password change update DB `passwordHash`?** **Yes** (`user.service.ts` L406, L442; `auth.service.ts` L375–378).
2. **Is old password verified before self-change?** **Yes** (`user.service.ts` L397–400 via `PasswordService.verify`).
3. **Is new password securely hashed?** **Yes** (`bcryptjs`, `SALT_ROUNDS = 12` in `password.service.ts` L3, L12–14).
4. **Does fresh login use the latest DB `passwordHash`?** **Yes** (`AuthService.login` queries `prisma.user.findUnique` by email and compares against `user.passwordHash`, `auth.service.ts` L62–89).
5. **Can old password still authenticate for a NEW login after password change?** **No** (code-verified: `passwordHash` is overwritten in DB and `AuthService.login` verifies against `user.passwordHash` with `bcrypt.compare`).
6. **Are there alternate login routes bypassing password verification?** **No** for staff accounts. All non-test staff `TokenService.generateAccessToken` calls are exclusively in `AuthService.login` (`auth.service.ts` L143) and `AuthService.refresh` (`auth.service.ts` L221). `portal.service.ts` (L64) issues `role: 'client'` tokens, which `requireAuth` rejects (`auth.ts` L28–30).
7. **Can `adminSetPassword` bypass expected security checks?** It intentionally skips `currentPassword`, enforces `PasswordService.validateStrength`, and restricts execution to `userRole === 'super_admin'` in `UserService.adminSetPassword` (L431–433). However, it **also fails to invalidate existing sessions** of the target user.

---

## 3. Existing JWT Session Invalidation & Refresh Token Behavior (Phase 3)

### 3.1 JWT Lifecycle Trace
- **Access Token (`TokenService.generateAccessToken`, `token.service.ts` L28–34):** HS256, default `15m` expiry (`config.jwtAccessExpiresIn`), payload (`auth.types.ts` L3–10): `{ userId, userCode, email, role, permissions, isDemoAccount }`. **No `tokenVersion` field.**
- **Refresh Token (`TokenService.generateRefreshToken`, `token.service.ts` L39–52):** HS256, default `7d` expiry (`config.jwtRefreshExpiresIn`), HTTP-only `SameSite=Strict` cookie (`auth.controller.ts` L8–16) + JSON body, payload (`auth.types.ts` L12–16): `{ userId, tokenId, tokenVersion }`.
- **Auth Middleware (`requireAuth`, `backend/src/middleware/auth.ts` L11–97):**
  - Verifies access token (`TokenService.verifyAccessToken`, checks in-memory `revokedTokens` and `payload.purpose`, `token.service.ts` L57–75).
  - Queries DB `prisma.user.findUnique` (`auth.ts` L35–63) for `id, email, status, role, roleRel.permissions`.
  - Rejects deleted (`!liveUser`) or deactivated (`liveUser.status !== 'Active'`) users (L65–74).
  - **Does NOT check any `tokenVersion` or password-change timestamp (`passwordChangedAt`).**
- **Database Schema (`backend/prisma/schema.prisma` L20–76):** `User` model has **no `tokenVersion`**, **no `passwordChangedAt`**, and **no session/token-revocation table**.
- **Revocation Store (`token.service.ts` L12, L168–187):** `revokedTokens` is an **in-memory `Map<string, RevocationEntry>`** cleaned every 15 minutes.

### 3.2 Direct Answers to Phase 3 Questions
1. **Does the system maintain a `tokenVersion` in DB?** **No** (`schema.prisma` L20–76). Refresh tokens carry an incrementing integer `payload.tokenVersion` (`auth.service.ts` L230) that is **never compared against the DB**.
2. **Is `tokenVersion` embedded in access JWT?** **No** (`auth.types.ts` L3–10).
3. **Does `requireAuth` compare JWT version with DB version?** **No** (`auth.ts` L35–91).
4. **Does password change invalidate all existing sessions?** **No.** `UserService.changeOwnPassword` (`user.service.ts` L388–419) never touches `TokenService` or any session/version state.
5. **Does password reset invalidate all existing sessions?** **No.** `AuthService.resetPassword` (`auth.service.ts` L354–396) only revokes the reset token (`L381`), not existing access or refresh tokens.
6. **Does `adminSetPassword` invalidate existing sessions?** **No.** (`user.service.ts` L424–457).
7. **Is `revokedTokens` persistent or in-memory?** **In-memory `Map` only** (`token.service.ts` L12).
8. **What happens to existing sessions after a backend restart?** All entries in `revokedTokens` (including logged-out access/refresh tokens and used password-reset tokens!) are **lost on restart**, allowing previously logged-out or reset tokens to become valid again until their JWT `exp` expires.
9. **Can an old JWT continue accessing protected APIs after password change?** **Yes**, until its `15m` expiry — **and indefinitely via refresh token rotation**!
10. **Are refresh tokens invalidated on password change?** **No.** Because `AuthService.refresh` (`auth.service.ts` L185–248) only checks `user.status === 'Active'` and in-memory `revokedTokens`, an attacker holding an existing `7d` refresh token can mint brand-new access and refresh tokens **for up to 7 days after a Super Admin password change**.

---

## 4. Super Admin Specific Security Findings (Phase 4)

- **Role & Permission Handling:** `requirePermission` (`auth.ts` L156–159) grants universal bypass when `req.user.role === 'super_admin'`. `requireAuth` refreshes `role` and `permissions` from DB on every request (`auth.ts` L77–85).
- **Demo Restrictions:** `Login.jsx` (L22–26, L251–270) removes 1-click `super_admin` demo login and gates non-admin demo email prefill behind `VITE_ENABLE_DEMO_LOGIN === 'true'`. `blockDemoSensitiveMutation` (`auth.ts` L102–120) blocks `.test`/`demo.` accounts and `DEMO_MODE` sessions from sensitive mutations.
- **Route Guard Defense-in-Depth Gap:** `user.routes.ts` (L66–71) protects `PATCH /:id/set-password` with `requirePermission('users:manage')` rather than `requireRole(['super_admin'])`. While `UserService.adminSetPassword` (L431–433) enforces `userRole === 'super_admin'`, the route middleware itself permits any user with `users:manage` to reach the controller/service.

---

## 5. Automated Test Coverage (Phase 5)

| Test File | Test Case | Executed? | Status | Evidence |
|---|---|---|---|---|
| `backend/src/tests/remediation-verification.test.ts` | Section 2: RBAC, Demo Guard, Token Purpose Confusion, `forgotPassword` token non-exposure | **Yes** (Safe, mocked Prisma) | **PASS** (5/5 sections) | Ran `npx tsx src/tests/remediation-verification.test.ts` (Exit 0). Verifies `TOKEN_INVALID_PURPOSE`, `DEMO_INTEGRATION_ACCESS_DENIED`, and `resetToken === undefined`. |
| `backend/src/tests/auth-rbac-test-suite.ts` | Tests 1–3, 11, 13, 14 (Login, invalid password, deactivation, forgot/reset password, logout) | **No** (Mutates live DB/server) | **Not Executed** | Inspected L54–410: tests `/auth/login`, `/auth/reset-password`, `/auth/logout` against a running server. |
| *Requirements A, B, C, D* | Self password change (`changeOwnPassword`), wrong current password, old password rejected on fresh login, new password accepted | **Not Covered** | **Not Covered** | No automated test calls `POST /users/me/change-password` or verifies old-password rejection after change. |
| *Requirements E, F, G, H, J* | Existing JWT rejected after password change, multi-browser session invalidation, reset/admin-set-password session invalidation, restart persistence of revocations | **Not Covered** | **Not Covered** | Mechanism (`tokenVersion` / persistent revocation) does not exist in codebase. |
| *Requirement I* | Expired/invalid tokens rejected | **Partial (Code)** | **Not Executed** for `exp` | `token.service.ts` L70–74, L92–96 handles `TokenExpiredError`. |

---

## 6. Safe Manual Verification Plan (Staging / Test Super Admin Only) (Phase 6)

> **Warning:** Execute ONLY against a dedicated staging/test Super Admin account — never against production or Dusten's live Super Admin account without explicit authorization.

1. **Test 1 — Old Password Fresh Login:** Sign in as test Super Admin with `OldPass` → `POST /api/v1/users/me/change-password` to `NewPass` → attempt `POST /api/v1/auth/login` with `OldPass`. **Expected:** `401 INVALID_CREDENTIALS`.
2. **Test 2 — New Password Fresh Login:** `POST /api/v1/auth/login` with `NewPass`. **Expected:** `200 OK` with fresh `accessToken` and `refreshToken`.
3. **Test 3 — Existing Session in Another Browser:** Sign in Browser A and Browser B (`GET /api/v1/auth/me` works in both) → change password in Browser A → call `GET /api/v1/auth/me` in Browser B with Browser B's old `accessToken`. **Expected (after fix):** `401 SESSION_INVALIDATED`. *(Current buggy behavior: returns `200 OK` until 15m expiry.)*
4. **Test 4 — Refresh Token Invalidation:** After password change in Browser A, send Browser B's old `refreshToken` cookie/body to `POST /api/v1/auth/refresh`. **Expected (after fix):** `401 REFRESH_TOKEN_REVOKED` / `SESSION_INVALIDATED`. *(Current buggy behavior: returns `200 OK` with new tokens for up to 7 days.)*
5. **Test 5 — Backend Restart Persistence:** Log out or change password → restart backend process → replay old `accessToken`, `refreshToken`, and `resetToken`. **Expected (after fix):** All rejected (`401`/`400`). *(Current buggy behavior: in-memory `revokedTokens` `Map` is cleared on restart, so old non-expired tokens succeed.)*

---

## 7. Security Vulnerabilities Summary (Phase 7)

| Severity | Vulnerability | Exact Location | Impact |
|---|---|---|---|
| **CRITICAL** | **No Global Session / Refresh Token Invalidation on Password Change, Reset, or Admin Force-Reset** | `schema.prisma` L20–76; `user.service.ts` L406, L442; `auth.service.ts` L185–248, L375–381; `auth.ts` L35–91 | An attacker with a stolen `15m` access token or `7d` refresh token retains full `super_admin` access and can mint new tokens for up to 7 days even after the Super Admin changes their password. |
| **HIGH** | **In-Memory `revokedTokens` Map Lost on Backend Restart** | `token.service.ts` L12, L168–187 | Any logout revocation, rotated refresh token, or consumed `1h` password-reset token is wiped on server restart/redeploy, allowing token replay. |
| **MEDIUM** | **Route Middleware Missing Explicit `requireRole(['super_admin'])` on `PATCH /users/:id/set-password`** | `user.routes.ts` L66–71 (relies on service-level check `user.service.ts` L431) | Weakens defense-in-depth at the router layer if `users:manage` is granted to a non-super-admin role. |
| **LOW** | **Stale `resetPassword` Stub in `AuthContext.jsx`** | `frontend/src/context/AuthContext.jsx` L207–213 | Dead client-side stub returning a fake success message (unused by `UserManagement.jsx`, which calls `userService.adminSetPassword`). |

---

## 8. Recommended Fixes (Not Implemented)

1. **Add `tokenVersion Int @default(1) @map("token_version")` to `User` (`schema.prisma`):**
   - Include `tokenVersion` in both `JWTAccessPayload` and `JWTRefreshPayload` (`auth.types.ts`, `token.service.ts`).
   - Increment `tokenVersion: { increment: 1 }` atomically inside `UserService.changeOwnPassword`, `UserService.adminSetPassword`, and `AuthService.resetPassword` (and optionally on "Log out all devices").
   - Compare `payload.tokenVersion !== liveUser.tokenVersion` in `requireAuth` (`auth.ts`) and `AuthService.refresh` (`auth.service.ts`), returning `401 SESSION_INVALIDATED` on mismatch.
2. **Persist Token Revocations in MySQL (or Redis):**
   - Replace/back `revokedTokens` `Map` in `token.service.ts` with a DB table (`revoked_tokens` keyed by `tokenId`/`jti` or SHA-256 hash + `expiresAt`) so logouts, refresh rotations, and consumed password-reset tokens survive restarts.
3. **Harden `PATCH /users/:id/set-password` Route Guard:**
   - Add `requireRole(['super_admin'])` in `user.routes.ts` L68 alongside `UserService.adminSetPassword` check.
4. **Add Automated Security Integration Tests:**
   - Cover old-password rejection after change, cross-session access-token rejection, refresh-token rejection, and simulated restart persistence.

---

## 9. Verification Classification

- **Verified Behavior (Executed):** `remediation-verification.test.ts` passed (`5/5` sections, mocked Prisma) confirming `TOKEN_INVALID_PURPOSE`, `DEMO_INTEGRATION_ACCESS_DENIED`, and `forgotPassword` `resetToken` non-exposure.
- **Code-Based Findings (Static Inspection):** Password hashing (`bcrypt` 12 rounds), `passwordHash` DB updates, absence of `tokenVersion` in `User` schema/JWT/`requireAuth`/`AuthService.refresh`, in-memory `revokedTokens` `Map`, and `UserManagement.jsx` password modals.
- **Unverified Behavior:** Live MySQL/HTTP execution of password change, cross-browser session survival, and restart replay (blocked by strict read-only audit rule).
- **Tests Not Executed:** `auth-rbac-test-suite.ts` (mutates live server/DB) and manual staging tests in Section 6.

# Security and permission audit

## Positive source evidence

- Global Helmet/CORS/rate limiting are configured in `backend/src/app.ts`.
- Auth middleware verifies live user status, token version and role permissions (`backend/src/middleware/auth.ts`). Auth routes have rate limits. Refresh cookie is `HttpOnly`, and is `Secure` under production Node mode, with `SameSite=strict` (`auth.controller.ts`).
- Matter access guard and ethical-wall helpers exist (`backend/src/middleware/matterAccess.ts`). Financial and practice-area routers generally apply authentication and per-route permissions.
- Public API read-only GET requests to 25 protected route roots returned 401 without a token.

## Findings / limits

1. **High:** browser staff access token is persisted in `localStorage` (`frontend/src/services/apiClient.js:18-38`), increasing impact if XSS occurs.
2. **High:** live health reports `NODE_ENV=development`; it publicly returns DB version/status, runtime, commit, uptime and memory (`app.ts:175-215`). Development error handling may disclose internal messages/stacks.
3. **Medium:** request and error logs include raw `originalUrl` (`app.ts:145-156`, `middleware/errorHandler.ts:61-76`); query parameters can contain sensitive identifiers/tokens.
4. **Medium:** in-process auth/revocation cache means cross-process revocation behavior should be tested; source audit notes short cache TTLs but no multi-instance invalidation test was performed.
5. No credentialed role-by-role permission tests, cross-client portal test, tenant data test or active penetration test was run.
6. User-provided PDF contains plaintext privileged credentials. They are intentionally not reproduced here. Rotate credentials and revoke existing sessions.

## Live access-gate check

Unauthenticated GET checks to clients, matters, intake, tasks, calendar, documents, time, expenses, billing, trust, ledger, reconciliation, PI, communications, litigation, bankruptcy, immigration, probate, family law, criminal, appeals, evictions, integrations, workflows and portal matters all returned 401. This is a narrow negative check only.

# D2 — CLIENT PORTAL SECURITY AUDIT

**Audit Date:** December 29, 2026 | **Mode:** Read-Only  
**Files:** `backend/src/modules/portal/portal.routes.ts`, `portal.service.ts`

## Verified Security Controls
- Rate limiters: `portalLoginLimiter` (`10 / 15m`), `portalResetLimiter` (`5 / hr`).
- Upload safety: extension allowlist (`.pdf`, `.doc`, `.docx`, `.png`, `.jpg`, `.jpeg`, `.txt`), `25 MB` max size.
- `requireClientPortalAuth`: enforces `payload.role === 'client'` (staff JWT rejected), live DB `client.status === 'Active'`, `portalAccessEnabled === true`, and `credentialVersion` session invalidation on password reset.
- Ownership isolation (`portal.service.ts:286-301`): `verifyMatterOwnership` rejects any `matter.clientId !== clientId` with `403 forbidden`.
- Live DB: `portal_credentials_total = 4`.
- **Blocked:** Interactive 2-account live browser/API negative test requires test portal passwords / Playwright.

## Status: **PARTIAL** (Strong code-level security; live 2-account negative test pending)

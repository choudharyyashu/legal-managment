# D1 — API VERIFICATION REPORT

**Date:** December 29, 2026

- **`GET /api/v1/reports/dashboard`:** Ethical-wall `clientWhere` added to all 3 client count queries; zero breaking change to response contract.
- **`researchService.globalSearch(q)`:** Remote response now treated authoritatively once loaded; errors surfaced cleanly in dropdown instead of silent swallow.
- **No duplicate APIs created; no database migrations or schema changes performed.**

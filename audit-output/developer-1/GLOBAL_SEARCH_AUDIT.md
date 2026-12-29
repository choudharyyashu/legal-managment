# GLOBAL SEARCH AUDIT

**Audit Date:** December 29, 2026 | **Mode:** Read-Only  
**Primary File:** `frontend/src/components/layout/Topbar.jsx` (lines 213–415)

## Findings

1. **Real Backend Search Wired:** Calls `researchService.globalSearch(q)` with **220ms debounce** when `q.length >= 2`.
2. **Categories Covered:** Clients, Matters, Tasks, Documents & OCR Text, Communications.
3. **Defect D1-03a (Fallback Logic):** Lines `239-247` fall back to local React context arrays whenever `remoteSearch.<entity>.length === 0`. If the backend intentionally returns `0` matches (e.g., restricted/screened records or empty search), the fallback may still match locally cached context items.
4. **Defect D1-03b (Task Navigation Link):** Clicking any Task search result (`Topbar.jsx:364`) unconditionally navigates to **`/tasks/mine`**, even when the task belongs to another user or team.
5. **Defect D1-03c (Matter Context Ignored):** Global search does not pass `activeMatter.id` to scope results when the user has locked a single-matter workspace.
6. **Defect D1-08 (Silent Error Handling):** `.catch(() => {})` on line `228` swallows search API failures silently with no error indicator.
7. **Responsive Layout:** Dropdown uses `min-w-[280px] sm:min-w-full max-w-[calc(100vw-2rem)]` — **mobile-safe**.

## Overall Status: **PARTIAL**

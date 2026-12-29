# D2 — DATABASE INTEGRITY REPORT (Live Railway MySQL `9.7.4`)

**Audit Date:** December 29, 2026 | **Mode:** Read-Only

| Check | Value | Status |
|---|---:|---|
| `clients_total` | `10` | OK |
| `clients_active` | `10` | OK |
| **`clients_dup_email`** | **`1`** | **DEFECT (`D2-04`)** |
| `clients_dup_number` | `0` | PASS |
| `matters_total` | `18` | OK |
| `matters_orphan_client` | `0` | PASS |
| `matters_orphan_pa` | `0` | PASS |
| `matters_dup_number` | `0` | PASS |
| `practice_areas_total` | `9` | PASS |
| `intakes_total` | `10` | OK |
| `intakes_dup_number` | `0` | PASS |
| `conflict_logs_total` | `8` | OK |
| `matter_staff_total` | `9` | OK |
| `matter_stage_hist_total` | `14` | OK |
| `portal_credentials_total` | `4` | OK |
| `related_parties_total` | `6` | OK |

## Status: **PARTIAL** (`1` duplicate client email detected — zero orphans, zero duplicate IDs/numbers)

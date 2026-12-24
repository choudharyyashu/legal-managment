# Sample Three-Way Trust Reconciliation Verification Pack (2026-12-24)

> **Important Notice:** This is a **sample / verification reconciliation** aligned with the live demo trust ledger balances (`TRU-26-0001` = `$5,000.00`, `TRU-26-0002` = `$0.00`, `GL 2100` = `$5,000.00`). It is **not** an official bank reconciliation signed off against the firm’s actual December 2026 bank statement (`three_way_reconciliations` currently holds `0` saved records).

## 1. Three-Way Tie-Out Summary

| Component | Source | Balance |
|---|---|---:|
| **Adjusted Bank Statement Balance** | `SAMPLE_IOLTA_BANK_STATEMENT_DEC_2026.csv` (Ending `$5,000.00` + `$0.00` deposits in transit − `$0.00` outstanding checks) | **$5,000.00** |
| **Trust Cash / Liability Book Balance (`GL 2100`)** | Live DB `general_ledger_entries` (`account_number = 2100`: Credit `$205,000.00` − Debit `$200,000.00`, 12 entries) | **$5,000.00** |
| **Sum of Individual Client/Matter Trust Sub-Ledgers** | `TRU-26-0001` (`$5,000.00`) + `TRU-26-0002` (`$0.00`) | **$5,000.00** |
| **Reconciliation Variance** | Adjusted Bank − GL Book − Client Sub-Ledgers | **$0.00** |

## 2. Client / Matter Sub-Ledger Breakdown

| Sub-Ledger | Client | Matter | Status | Ending Balance |
|---|---|---|---|---:|
| `TRU-26-0001` | `CLI-1003` | `26-PI-0101` | Active | **$5,000.00** |
| `TRU-26-0002` | `CLI-1004` | `26-PI-0102` | Fully Disbursed (v2) | **$0.00** |
| **Total** | | | | **$5,000.00** |

## 3. How to Record the Official Reconciliation Once Real Bank Statement Arrives

1. Log in as Managing Partner / Billing Staff → **4. Billing & Accounting → Trust Reconciliation**.
2. Upload the official December 2026 IOLTA bank statement CSV (duplicate lines are automatically rejected).
3. Verify deposits in transit, outstanding checks, bank fees/interest, and confirm **Variance = `$0.00`**.
4. Record reviewer sign-off and lock the accounting period.

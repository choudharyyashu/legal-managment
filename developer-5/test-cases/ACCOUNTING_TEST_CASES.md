# Accounting Module Test Cases

| TC ID | Scenario | Steps | Expected Result | Observed Code Status |
|---|---|---|---|---|
| **TC-ACC-01** | Unbalanced manual journal | Submit journal with Debit `$500`, Credit `$400` on `/billing/general-ledger` | Rejected (`Debit !== Credit`) | **PASS** (`LedgerService.executePostJournal`) |
| **TC-ACC-02** | Closed / certified month lock | Certify 3-way trust or operating reconciliation for month `M`, post journal dated in `M` | Rejected with `ACCOUNTING_PERIOD_CLOSED` | **PASS** (`LedgerService.assertPeriodOpen`) |
| **TC-ACC-03** | Trust overdraft prevention | Disburse `$6,000` from `$5,000` trust ledger | Rejected with `INSUFFICIENT_TRUST_FUNDS` | **PASS** (`TrustService.executeDisbursementOperation`) |
| **TC-ACC-04** | Duplicate trust deposit | Submit two deposits with identical `sourceReference` and `amount` | Second blocked with `409 DUPLICATE_TRUST_TRANSACTION` | **PASS** (`assertNotDuplicate`) |
| **TC-ACC-05** | Pending deposit reversal | Create `PENDING` trust deposit, then reverse it via `reverseTransaction` | `balance` and `pendingBalance` both revert | **FAIL (`DEF-D5-004`)** — `pendingBalance` hold remains |
| **TC-ACC-06** | Trust dual-control approval | Maker (`billing`) creates request above threshold, tries self-approval; Checker (`supervisor`) approves | Self-approval blocked; Checker succeeds | **MANUAL REQUIRED** (live multi-user flow) |
| **TC-ACC-07** | CSV import identical same-day rows | Import CSV with 2 identical `$500` checks on same date | Both rows imported | **FAIL (`DEF-D5-005`)** — 2nd row skipped as `DUPLICATE` |
| **TC-ACC-08** | Operating reconciliation opening balance | Certify operating recon with wrong `statementOpeningBalance` | Rejected if opening ≠ prior closing | **FAIL (`DEF-D5-006`)** — certifies if variance is `$0` |

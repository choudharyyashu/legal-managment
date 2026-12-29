# Payment Management Test Cases

| TC ID | Scenario | Steps | Expected Result | Observed Code Status |
|---|---|---|---|---|
| **TC-PAY-01** | Partial payment | Record `$400` on `$1,000` invoice | `paidAmount = $400`, `balanceDue = $600`, `Partially Paid` | **PASS** (code) / **MANUAL REQUIRED** (UI) |
| **TC-PAY-02** | Full payment | Record remaining `$600` | `paidAmount = $1,000`, `balanceDue = $0`, `Paid` | **PASS** (code) / **MANUAL REQUIRED** (UI) |
| **TC-PAY-03** | Multi-invoice allocation | `POST /billing/payments/allocate` across 2 invoices | Both invoices updated atomically | **PASS** (code) |
| **TC-PAY-04** | Overpayment rejection | Pay `$700` on `$500` balance | Rejected (`PAYMENT_EXCEEDS_BALANCE`) | **PASS** |
| **TC-PAY-05** | Zero / negative payment | Pay `$0` or `-$50` | Rejected (`INVALID_PAYMENT_AMOUNT`) | **PASS** |
| **TC-PAY-06** | Trust Transfer with uncleared deposit | Deposit `$1,000` with `clearanceStatus = PENDING`, pay `$500` invoice via `Trust Transfer` | Rejected (`INSUFFICIENT_CLEARED_TRUST_FUNDS`) | **FAIL (`DEF-D5-010`)** — payment succeeds using uncleared balance |
| **TC-PAY-07** | Reverse / refund invoice payment | Reverse an erroneous payment on `/billing/payments` | Reverses GL and restores invoice `balanceDue` | **FAIL (`DEF-D5-011`)** — feature missing |

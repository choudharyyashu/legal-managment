# Financial Calculation Test Cases

| TC ID | Scenario | Inputs | Expected Output | Observed Code Status |
|---|---|---|---|---|
| **TC-CALC-01** | PI Settlement Scenario A | Gross `$100,000`, Fee `30%`, Lien `$7,000` (from `$10k`), Unbilled Expenses `$400 + $600 + $2,000` | Fee `$30,000`, Lien `$7,000`, Costs `$3,000`, Net **`$60,000`** | **PASS** (`settlement-acceptance-scenarios-a-b.test.ts`) |
| **TC-CALC-02** | PI Settlement Scenario B | Same as A, Lien updated to `$6,500` | Net **`$60,500`** | **PASS** (`settlement-acceptance-scenarios-a-b.test.ts`) |
| **TC-CALC-03** | PI Settlement with already-billed expense | Same as A, but `$400` expense has `status = 'Billed'` | Costs `$2,600`, Net **`$60,400`** | **FAIL (`DEF-D5-007`)** — deducts `$400` again (`$60,000`) |
| **TC-CALC-04** | Invoice line item math | `2.5 hrs × $400` + `$300` expense − `$100` adjustment | Subtotal `$1,300`, Adjustment `$100`, Total **`$1,200`** | **PASS** |
| **TC-CALC-05** | Partial payment balance | Invoice `$1,000`, Payment `$400` | `paidAmount = $400`, `balanceDue = $600`, `status = Partially Paid` | **PASS** (`Prisma.Decimal`) |
| **TC-CALC-06** | Zero-rate hourly entry | `1.5 hrs × $0` | Line total `$0.00` | **FAIL (`DEF-D5-001`)** — UI imports at `$350/hr` |

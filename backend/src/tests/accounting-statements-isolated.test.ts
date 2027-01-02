/**
 * Vendor bills, profit and loss, balance sheet and the billing summary, checked against entries made through the API.
 * Run with TEST_DATABASE_URL pointing at a local test database that has the migrations and the seed.
 */
import assert from 'node:assert/strict';
import { startIsolated } from './isolated-harness.js';
import { addDays, firmDay } from '../utils/firm-time.js';

async function main() {
  const { prisma, api, tokens, users, newClient, newMatter, test, finish, run } = await startIsolated();
  const { super_admin: SA, billing: BL, paralegal: PL } = tokens;
  const today = firmDay();
  const year = Number(today.slice(0, 4));
  const thisYear = `from=${year}-01-01&to=${year}-12-31`;
  const lastYear = `from=${year - 1}-01-01&to=${year - 1}-12-31`;
  const cents = (n: number) => Math.round(n * 100) / 100;

  const get = async (path: string, token = BL) => {
    const r = await api('GET', path, token);
    assert.equal(r.status, 200, `${path}: ${r.message}`);
    return r.data;
  };
  const pnl = (period: string) => get(`/ledger/profit-and-loss?${period}`);
  const sheet = (day = today) => get(`/ledger/balance-sheet?asOfDate=${day}`);
  const payable = (s: any) => s.liabilities.find((l: any) => l.accountNumber === 2000)?.amount ?? 0;
  let n = 0;
  const bill = (extra: object = {}) =>
    api('POST', '/payables/bills', BL, {
      vendorName: `Office Supply ${run}`, billNumber: `INV-${++n}`, billDate: today, dueDate: addDays(today, 30),
      expenseAccountNumber: 5000, amount: 500, ...extra,
    });
  const pay = (id: string, amount: number, extra: object = {}) =>
    api('POST', `/payables/bills/${id}/payments`, BL, { amount, paymentDate: today, paymentMethod: 'Check', reference: '1001', ...extra });

  await test('A bill is a cost and a debt at once, and its payment only takes the debt away', async () => {
    const [p0, s0] = [await pnl(thisYear), await sheet()];
    const b = await bill({ amount: 500.1 });
    assert.equal(b.status, 201, b.message);
    const [p1, s1] = [await pnl(thisYear), await sheet()];
    assert.equal(cents(p1.totalExpenses - p0.totalExpenses), 500.1);
    assert.equal(cents(p1.netIncome - p0.netIncome), -500.1);
    assert.equal(cents(payable(s1) - payable(s0)), 500.1);
    assert.equal(s1.totalAssets, s0.totalAssets);

    assert.equal((await pay(b.data.id, 200)).data.status, 'Partially Paid');
    const last = await pay(b.data.id, 300.1);
    assert.equal(last.data.status, 'Paid');
    assert.equal(last.data.balanceDue, 0);
    const [p2, s2] = [await pnl(thisYear), await sheet()];
    assert.equal(p2.netIncome, p1.netIncome);
    assert.equal(cents(payable(s2)), cents(payable(s0)));
    assert.equal(cents(s2.totalAssets - s0.totalAssets), -500.1);
    for (const s of [s0, s1, s2]) assert.ok(s.isBalanced, `difference ${s.difference}`);
  });

  await test('Two payments at the same moment cannot pay a bill twice, nor can one be larger than the debt', async () => {
    const b = (await bill({ amount: 100 })).data;
    assert.equal((await pay(b.id, 100.01)).code, 'PAYMENT_EXCEEDS_BALANCE');
    const both = await Promise.all([pay(b.id, 100), pay(b.id, 100)]);
    assert.deepEqual(both.map((r) => r.status).sort(), [201, 400]);
    assert.equal(await prisma.vendorBillPayment.count({ where: { vendorBillId: b.id } }), 1);
  });

  await test('Voiding a payment and then the bill brings every account back', async () => {
    const [p0, s0] = [await pnl(thisYear), await sheet()];
    const b = (await bill({ amount: 75 })).data;
    const paid = (await pay(b.id, 75)).data;
    const reason = { reason: 'Entered by mistake' };
    assert.equal((await api('POST', `/payables/bills/${b.id}/void`, BL, reason)).code, 'BILL_HAS_PAYMENTS');
    const voidPay = () => api('POST', `/payables/bills/${b.id}/payments/${paid.payments[0].id}/void`, BL, reason);
    const undone = await voidPay();
    assert.equal(undone.data.status, 'Open', undone.message);
    assert.equal(undone.data.balanceDue, 75);
    assert.equal((await voidPay()).code, 'BILL_PAYMENT_VOID');
    assert.equal((await api('POST', `/payables/bills/${b.id}/void`, BL, reason)).data.status, 'Void');
    assert.equal((await pay(b.id, 75)).code, 'BILL_NOT_PAYABLE');
    const [p1, s1] = [await pnl(thisYear), await sheet()];
    assert.equal(p1.netIncome, p0.netIncome);
    assert.equal(s1.totalAssets, s0.totalAssets);
    assert.equal(payable(s1), payable(s0));
  });

  await test('Ten bills saved at once get ten codes, and the same bill is refused the second time', async () => {
    const all = await Promise.all(Array.from({ length: 10 }, () => bill({ amount: 1 })));
    assert.deepEqual(all.map((r) => r.status), Array(10).fill(201));
    assert.equal(new Set(all.map((r) => r.data.billCode)).size, 10);
    const twice = await Promise.all([bill({ billNumber: 'SAME' }), bill({ billNumber: 'SAME' })]);
    assert.deepEqual(twice.map((r) => r.status).sort(), [201, 409]);
  });

  await test('Impossible dates, amounts and accounts are refused', async () => {
    assert.equal((await bill({ billDate: addDays(today, 1) })).code, 'BILL_DATE_IN_FUTURE');
    assert.equal((await bill({ dueDate: addDays(today, -1) })).status, 422);
    assert.equal((await bill({ billDate: '2026-02-30' })).status, 422);
    assert.equal((await bill({ amount: 0 })).status, 422);
    assert.equal((await bill({ amount: 1.005 })).status, 422);
    assert.equal((await bill({ expenseAccountNumber: 1010 })).code, 'EXPENSE_ACCOUNT_REQUIRED');
    const b = (await bill()).data;
    assert.equal((await pay(b.id, 1, { paymentDate: addDays(today, 1) })).code, 'PAYMENT_DATE_IN_FUTURE');
    assert.equal((await pay(b.id, 1, { paymentDate: addDays(today, -1) })).code, 'PAYMENT_BEFORE_BILL');
    assert.equal((await api('GET', '/ledger/profit-and-loss?from=2026-12-31&to=2026-01-01', BL)).status, 422);
  });

  await test('Unpaid bills are aged by due date and agree with account 2000', async () => {
    const a0 = await get('/payables/aging');
    await bill({ amount: 10, billDate: addDays(today, -50), dueDate: today });
    await bill({ amount: 20, billDate: addDays(today, -50), dueDate: addDays(today, -1) });
    await bill({ amount: 30, billDate: addDays(today, -50), dueDate: addDays(today, -31) });
    await bill({ amount: 40, billDate: addDays(today, -120), dueDate: addDays(today, -91) });
    const a1 = await get('/payables/aging');
    const grew = (k: string) => cents(a1[k] - a0[k]);
    assert.deepEqual(['notDue', 'days1to30', 'days31to60', 'days61to90', 'daysOver90', 'total'].map(grew), [10, 20, 30, 0, 40, 100]);
    assert.equal(a1.difference, a0.difference);
    assert.equal(a1.difference, 0);
  });

  await test('Income of last year moves to earlier years on the balance sheet, and both days balance', async () => {
    const day = `${year - 1}-06-15`;
    const end = `${year - 1}-12-31`;
    const [pThis, pLast, now, then] = [await pnl(thisYear), await pnl(lastYear), await sheet(), await sheet(end)];
    const r = await api('POST', '/ledger/journals', BL, {
      transactionDate: day, memo: 'Fee received last year',
      entries: [{ accountNumber: 1010, debit: 1234.56 }, { accountNumber: 4000, credit: 1234.56 }],
    });
    assert.equal(r.status, 201, r.message);
    assert.equal((await pnl(thisYear)).netIncome, pThis.netIncome);
    assert.equal(cents((await pnl(lastYear)).netIncome - pLast.netIncome), 1234.56);
    const [now1, then1] = [await sheet(), await sheet(end)];
    assert.equal(cents(now1.retainedEarnings - now.retainedEarnings), 1234.56);
    assert.equal(now1.currentYearIncome, now.currentYearIncome);
    assert.equal(cents(then1.currentYearIncome - then.currentYearIncome), 1234.56);
    assert.ok(now1.isBalanced && then1.isBalanced);
    assert.equal(now1.currentYearIncome, (await pnl(`from=${year}-01-01&to=${today}`)).netIncome);
  });

  await test('The billing summary puts each amount under its own practice area and year, and its rows add up', async () => {
    const client = await newClient('Billing summary');
    const pi = await newMatter(client.id, 'pa-pi', 'Settled case');
    const app = await newMatter(client.id, 'pa-app', 'Appeal');
    const names = new Map((await prisma.practiceArea.findMany()).map((a) => [a.id, a.name]));
    const row = (s: any, id: string) => s.practiceAreas.find((a: any) => a.name === names.get(id));
    const [t0, l0] = [await get(`/reports/billing-summary?${thisYear}`), await get(`/reports/billing-summary?${lastYear}`)];
    assert.ok(t0.practiceAreas.length >= 9);

    const dep = await api('POST', '/trust/deposits', BL, { matterId: pi.id, amount: 1000, sourceReference: `BS-1-${run}`, purpose: 'Settlement' });
    assert.equal(dep.status, 201, dep.message);
    const fee = await api('POST', '/trust/disbursements', BL, {
      matterId: pi.id, amount: 300, sourceReference: `BS-2-${run}`, purpose: 'Earned fee', destinationAccount: 'Operating Account',
    });
    assert.equal(fee.status, 201, fee.message);
    const invoice = (day: string, totalAmount: number, status: string) =>
      prisma.invoice.create({
        data: {
          invoiceNumber: `BS-${++n}-${run}`, clientId: client.id, matterId: app.id, issueDate: new Date(day), dueDate: new Date(day),
          totalAmount, balanceDue: totalAmount, status,
        },
      });
    const old = await invoice(`${year - 1}-11-20`, 800, 'Issued');
    await invoice(`${year - 1}-11-21`, 999, 'Draft');
    await prisma.paymentRecord.create({
      data: {
        paymentReference: `BS-${run}`, invoiceId: old.id, clientId: client.id, amount: 250, paymentMethod: 'Check',
        destinationAccount: 'Operating', receivedDate: new Date(today), recordedByUserId: users.billing,
      },
    });
    const [t1, l1] = [await get(`/reports/billing-summary?${thisYear}`), await get(`/reports/billing-summary?${lastYear}`)];
    const grew = (a: any, b: any, id: string) => (['billed', 'collected', 'uninvoicedTrustFees'] as const).map((k) => cents(row(b, id)[k] - row(a, id)[k]));
    assert.deepEqual(grew(t0, t1, 'pa-pi'), [300, 300, 300]);
    assert.deepEqual(grew(t0, t1, 'pa-app'), [0, 250, 0]);
    assert.deepEqual(grew(l0, l1, 'pa-app'), [800, 0, 0]);
    for (const s of [t1, l1]) {
      for (const k of ['hours', 'billed', 'collected', 'uninvoicedTrustFees']) {
        assert.equal(cents(s.practiceAreas.reduce((sum: number, a: any) => sum + a[k], 0)), s.totals[k]);
      }
    }
  });

  await test('Staff without accounting permission see and change nothing', async () => {
    const b = (await bill()).data;
    for (const path of ['/payables/bills', '/payables/aging', '/ledger/balance-sheet', `/ledger/profit-and-loss?${thisYear}`, `/reports/billing-summary?${thisYear}`]) {
      assert.equal((await api('GET', path, PL)).status, 403, path);
    }
    assert.equal((await api('POST', `/payables/bills/${b.id}/payments`, PL, { amount: 1, paymentDate: today, paymentMethod: 'Check' })).status, 403);
    assert.equal((await api('GET', '/payables/bills?status=unpaid', SA)).status, 200);
  });

  await finish();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

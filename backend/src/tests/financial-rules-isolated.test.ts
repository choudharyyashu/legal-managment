/** Trust accounting and PI settlement rules, on a real isolated MySQL database over HTTP. */
import assert from 'assert';
import { startIsolated } from './isolated-harness.js';

async function main() {
  const { prisma, api, tokens, users, newClient, newMatter, test, finish, run } = await startIsolated();
  const { attorney: AT, billing: BL, super_admin: SA, paralegal: PL } = tokens;

  const client = await newClient('Finance Client');
  const ledgerBalance = async (matterId: string) =>
    Number((await prisma.trustSubLedger.findUnique({ where: { matterId } }))?.balance ?? 0);
  const gl = async (matterId: string, accountNumber: number) => {
    const rows = await prisma.generalLedgerEntry.findMany({ where: { matterId, accountNumber } });
    return Number(rows.reduce((s, e) => s + Number(e.debit) - Number(e.credit), 0).toFixed(2));
  };
  const deposit = (matterId: string, amount: number, sourceReference: string, extra: object = {}) =>
    api('POST', '/trust/deposits', BL, { matterId, amount, sourceReference, purpose: 'Test deposit', ...extra });
  const disburse = (matterId: string, amount: number, sourceReference: string, extra: object = {}) =>
    api('POST', '/trust/disbursements', BL, { matterId, amount, sourceReference, purpose: 'Refund to client', ...extra });
  const civil = (title: string) => newMatter(client.id, 'pa-civ', title);
  const today = new Date().toISOString().slice(0, 10);

  await test('duplicate deposit is refused, a different reference is accepted', async () => {
    const m = await civil('Dup');
    assert.equal((await deposit(m.id, 500, `CHK-1-${run}`)).status, 201);
    const again = await deposit(m.id, 500, `CHK-1-${run}`);
    assert.equal(again.status, 409);
    assert.equal(again.code, 'DUPLICATE_TRUST_TRANSACTION');
    assert.equal((await deposit(m.id, 500, `CHK-2-${run}`)).status, 201);
    assert.equal(await ledgerBalance(m.id), 1000);
  });

  await test('five identical deposits sent together record once', async () => {
    const m = await civil('Double click');
    await deposit(m.id, 1, `OPEN-1-${run}`);
    const rs = await Promise.all(Array.from({ length: 5 }, () => deposit(m.id, 250, 'Wire Transfer / Client Retainer')));
    assert.equal(rs.filter((r) => r.status === 201).length, 1, rs.map((r) => `${r.status} ${r.code}`).join(', '));
    assert.equal(await ledgerBalance(m.id), 251);
  });

  await test('refund with no destination is not booked as revenue; an earned fee is', async () => {
    const m = await civil('Revenue');
    await deposit(m.id, 1000, `R-1-${run}`);
    assert.equal((await disburse(m.id, 100, `R-2-${run}`)).status, 201);
    assert.equal(await gl(m.id, 4000), 0);
    assert.equal((await disburse(m.id, 200, `R-3-${run}`, { purpose: 'Transfer earned fees to operating account' })).status, 201);
    assert.equal(await gl(m.id, 4000), -200);
    assert.equal(await gl(m.id, 1010), 200);
    assert.equal(await gl(m.id, 1020), 700);
    assert.equal(await gl(m.id, 2100), -700);
  });

  await test('fee already on an open invoice cannot be counted as revenue twice', async () => {
    const m = await civil('Invoice');
    await deposit(m.id, 1000, `I-1-${run}`);
    await prisma.invoice.create({
      data: {
        invoiceNumber: `INV-T-${run}`, clientId: client.id, matterId: m.id, issueDate: new Date(today), dueDate: new Date(today),
        totalAmount: 300, balanceDue: 300, status: 'Issued',
      } as any,
    });
    const fee = { purpose: 'Transfer earned fees to operating account' };
    const r = await disburse(m.id, 300, `I-2-${run}`, fee);
    assert.equal(r.status, 409);
    assert.equal(r.code, 'OPEN_INVOICE_USE_PAYMENT');
    assert.equal(await ledgerBalance(m.id), 1000);
    assert.equal((await disburse(m.id, 50, `I-3-${run}`, { ...fee, confirmNotInvoiced: true })).status, 201);
  });

  await test('reversal restores the balance and every account, keeps the original, and works once', async () => {
    const m = await civil('Reverse');
    await deposit(m.id, 1000, `V-1-${run}`);
    const d = await disburse(m.id, 400, `V-2-${run}`, { purpose: 'Earned fee transfer' });
    const id = d.data.transaction.id;
    const attempts = await Promise.all(
      [1, 2, 3].map(() => api('POST', `/trust/transactions/${id}/reverse`, BL, { reason: 'Entered on the wrong matter' }))
    );
    assert.equal(attempts.filter((r) => r.status === 201).length, 1, attempts.map((r) => `${r.status} ${r.code}`).join(', '));
    assert.equal(await ledgerBalance(m.id), 1000);
    for (const [account, expected] of [[1010, 0], [4000, 0], [1020, 1000], [2100, -1000]]) {
      assert.equal(await gl(m.id, account), expected, `account ${account}`);
    }
    const original = await prisma.trustTransaction.findUnique({ where: { id } });
    assert.equal(Number(original?.amount), 400);
    assert.equal((await disburse(m.id, 400, `V-2-${run}`)).status, 201, 'reversed entry may be recorded again correctly');
  });

  await test('reversing a deposit that was already spent is refused; short reason and paralegal refused', async () => {
    const m = await civil('Spent');
    const dep = await deposit(m.id, 300, `S-1-${run}`);
    await disburse(m.id, 200, `S-2-${run}`);
    const path = `/trust/transactions/${dep.data.transaction.id}/reverse`;
    assert.equal((await api('POST', path, BL, { reason: 'Bank returned the check' })).code, 'INSUFFICIENT_TRUST_FUNDS');
    assert.ok((await api('POST', path, BL, { reason: 'x' })).status >= 400);
    assert.equal((await api('POST', path, PL, { reason: 'Bank returned the check' })).status, 403);
    assert.equal(await ledgerBalance(m.id), 100);
  });

  await test('manual journal cannot move trust accounts; other accounts still can', async () => {
    const entries = (a: number, b: number) => [
      { accountNumber: a, debit: 777, credit: 0 },
      { accountNumber: b, debit: 0, credit: 777 },
    ];
    const post = (token: string, body: object) =>
      api('POST', '/ledger/journals', token, { transactionDate: today, memo: 'Manual test', ...body });
    assert.equal((await post(SA, { entries: entries(1020, 2100) })).code, 'TRUST_JOURNAL_REQUIRES_TRUST_ENTRY');
    const ok = await post(SA, { entries: entries(5000, 1010) });
    assert.equal(ok.status, 201, ok.message);
  });

  await test('reconciliation shows the balance at the end of a past month, not today', async () => {
    const month = '2024-05';
    const read = async () => {
      const r = await api('GET', `/reconciliation/status?reconciliationMonth=${month}`, SA);
      assert.equal(r.status, 200, r.message);
      const value = (r.data.status ?? r.data).clientSubledgersTotalBalance;
      assert.equal(typeof value, 'number');
      return value as number;
    };
    const before = await read();
    const m = await civil('History');
    await deposit(m.id, 900, `H-1-${run}`);
    assert.equal(await read(), before, 'a deposit made today must not change May 2024');
  });

  await test('closed month refuses trust postings and silent re-certification', async () => {
    const month = '2023-01';
    await prisma.threeWayReconciliation.upsert({
      where: { reconciliationMonth: month },
      update: {},
      create: {
        reconciliationMonth: month, bankStatementBalance: 0, depositsInTransit: 0, outstandingChecks: 0, adjustedBankBalance: 0,
        glTrustLiabilityBalance: 0, clientSubledgersTotalBalance: 0, reconciliationVariance: 0, isBalanced: true,
        auditedByUserId: users.super_admin, reconciledAt: new Date('2023-02-03'),
      } as any,
    });
    const post = (transactionDate: string) =>
      api('POST', '/ledger/journals', SA, {
        transactionDate, memo: 'Correction', trustAdjustmentReason: 'Bank fee correction test',
        entries: [{ accountNumber: 1020, debit: 5, credit: 0 }, { accountNumber: 2100, debit: 0, credit: 5 }],
      });
    assert.equal((await post('2023-01-15')).code, 'ACCOUNTING_PERIOD_CLOSED');
    const open = await post('2023-02-15');
    assert.equal(open.status, 201, open.message);
    await prisma.generalLedgerJournal.delete({ where: { id: open.data.journal.id } });
  });

  // ---- PI settlement -------------------------------------------------------------------------------------------
  const piCase = async (title: string, lien: number | null, costs = 3000) => {
    const m = await newMatter(client.id, 'pa-pi', title, { billingType: 'Contingency', hourlyRate: null, contingencyPercentage: 30 });
    if (costs) {
      const e = await api('POST', '/expenses', SA, { matterId: m.id, date: today, category: 'Expert Fee', amount: costs, vendorName: 'Expert' });
      assert.equal(e.status, 201, e.message);
    }
    let lienId = '';
    if (lien !== null) {
      const l = await api('POST', `/pi/matters/${m.id}/liens`, AT, {
        lienholderName: 'IHC', assertedAmount: 10000, verifiedAmount: 10000, negotiatedAmount: lien, finalPayoffAmount: lien, status: 'Written Payoff Confirmed',
      });
      assert.equal(l.status, 201, l.message);
      lienId = (l.data.lien || l.data).id;
    }
    return { m, lienId };
  };
  const save = (matterId: string, body: object) =>
    api('POST', `/pi/matters/${matterId}/settlements`, AT, { grossSettlementAmount: 100000, contingencyFeePercentage: 30, ...body });
  const current = (r: any) => r.data.versions.find((v: any) => v.versionNumber === r.data.currentVersionNumber) || r.data.versions[0];
  const pay = (matterId: string, versionId: string, body: object = {}) =>
    api('POST', `/pi/matters/${matterId}/settlements/${versionId}/execute`, BL, body);

  for (const [lien, net] of [[7000, 60000], [6500, 60500]]) {
    await test(`$100,000 at 30%, $3,000 costs, $${lien} lien pays the client exactly $${net}`, async () => {
      const { m } = await piCase(`Scenario ${net}`, lien);
      const s = await save(m.id, { calculatedAttorneyFee: 30000, totalLitigationCosts: 3000, totalMedicalLiens: lien, netClientRecovery: net });
      assert.ok(s.status < 300, s.message);
      assert.equal(Number(current(s).netClientRecovery), net);
      const x = await pay(m.id, current(s).id);
      assert.equal(x.status, 201, x.message);
      const lines = await prisma.pISettlementExecutionLine.findMany({ where: { settlementExecutionId: x.data.execution.id } });
      assert.equal(Number(lines.find((l) => l.disbursementRole === 'CLIENT_NET')?.amount), net);
      assert.equal(await ledgerBalance(m.id), 0);
      assert.equal(await gl(m.id, 1020), 0);
      assert.equal(await gl(m.id, 2100), 0);
      const parent = await prisma.pISettlementDisbursement.findFirst({ where: { matterId: m.id } });
      assert.equal(parent?.status, 'EXECUTED');
      const again = await pay(m.id, current(s).id);
      assert.equal(again.data.idempotent, true);
      assert.equal(await prisma.pISettlementExecution.count({ where: { settlementVersion: { settlementDisbursement: { matterId: m.id } } } }), 1);
      assert.equal((await save(m.id, { grossSettlementAmount: 90000 })).code, 'SETTLEMENT_ALREADY_EXECUTED');
      const expense = await prisma.expense.findFirst({ where: { matterId: m.id } });
      assert.equal(expense?.status, 'Reimbursed');
    });
  }

  await test('figures from the browser that differ from the records are refused', async () => {
    const { m } = await piCase('Tamper', 7000);
    for (const bad of [{ totalLitigationCosts: 0 }, { totalMedicalLiens: 0 }, { calculatedAttorneyFee: 90000 }, { netClientRecovery: 70000 }]) {
      const r = await save(m.id, bad);
      assert.equal(r.code, 'SETTLEMENT_TOTALS_MISMATCH', JSON.stringify(bad));
    }
    assert.equal((await save(m.id, { contingencyFeePercentage: 90 })).code, 'FEE_EXCEEDS_AGREEMENT');
    assert.equal((await save(m.id, { otherDeductions: -5000 })).code, 'INVALID_SETTLEMENT_AMOUNT');
    assert.equal((await save(m.id, { otherDeductions: 70000 })).code, 'SETTLEMENT_DEDUCTIONS_EXCEED_GROSS');
    assert.equal(await prisma.pISettlementDisbursement.count({ where: { matterId: m.id } }), 0);
  });

  await test('client advances and other deductions are paid out, so trust ends at zero', async () => {
    const { m } = await piCase('Advances', 7000);
    const s = await save(m.id, { totalClientAdvances: 1500, otherDeductions: 500 });
    const x = await pay(m.id, current(s).id, { clientAdvancePayee: 'Advance Lender LLC' });
    assert.equal(x.status, 201, x.message);
    const lines = await prisma.pISettlementExecutionLine.findMany({ where: { settlementExecutionId: x.data.execution.id } });
    const by = (role: string) => lines.find((l) => l.disbursementRole === role);
    assert.equal(Number(by('CLIENT_ADVANCES')?.amount), 1500);
    assert.equal(by('CLIENT_ADVANCES')?.payeeName, 'Advance Lender LLC');
    assert.equal(Number(by('OTHER_DEDUCTIONS')?.amount), 500);
    assert.equal(Number(by('CLIENT_NET')?.amount), 58000);
    assert.equal(await ledgerBalance(m.id), 0);
  });

  await test('changing only the advances creates a new version', async () => {
    const { m } = await piCase('Versions', null, 0);
    await save(m.id, { totalClientAdvances: 1000 });
    const s = await save(m.id, { otherDeductions: 1000 });
    assert.equal(s.data.currentVersionNumber, 2);
  });

  await test('expense added after saving blocks payout; a settlement line cannot be reversed alone', async () => {
    const { m } = await piCase('Stale', 7000);
    const s = await save(m.id, {});
    await api('POST', '/expenses', SA, { matterId: m.id, date: today, category: 'Filing Fee', amount: 100, vendorName: 'Court' });
    assert.equal((await pay(m.id, current(s).id)).code, 'EXPENSE_REGISTER_MISMATCH');
    assert.equal(await ledgerBalance(m.id), 0);
    const s2 = await save(m.id, {});
    const x = await pay(m.id, current(s2).id);
    assert.equal(x.status, 201, x.message);
    const line = x.data.execution.lines.find((l: any) => l.disbursementRole === 'CLIENT_NET');
    const r = await api('POST', `/trust/transactions/${line.trustTransactionId}/reverse`, BL, { reason: 'Attempt to reverse one line' });
    assert.equal(r.code, 'SETTLEMENT_LINE_NOT_REVERSIBLE');
  });

  await test('a settlement check that was already deposited is not deposited again', async () => {
    const { m } = await piCase('Deposited', 7000);
    const s = await save(m.id, {});
    const idOf = (r: any) => { assert.equal(r.status, 201, r.message); return r.data.transaction.id as string; };
    const check = idOf(await deposit(m.id, 100000, `STLCHK-${m.id.slice(0, 8)}`));
    const retainer = idOf(await deposit(m.id, 500, `RET-${m.id.slice(0, 8)}`));
    const asked = await pay(m.id, current(s).id);
    assert.equal(asked.code, 'SETTLEMENT_DEPOSIT_CHOICE_REQUIRED');
    assert.equal(asked.status, 409);
    assert.equal((await pay(m.id, current(s).id, { settlementDepositIds: [retainer] })).code, 'SETTLEMENT_DEPOSIT_MISMATCH');
    assert.equal((await pay(m.id, current(s).id, { settlementDepositIds: [check, retainer] })).code, 'SETTLEMENT_DEPOSIT_MISMATCH');
    assert.equal((await pay(m.id, current(s).id, { settlementDepositIds: ['someone-elses'] })).code, 'INVALID_SETTLEMENT_DEPOSIT');
    assert.equal((await pay(m.id, current(s).id, { settlementDepositIds: check })).code, 'INVALID_SETTLEMENT_DEPOSIT');
    assert.equal(await ledgerBalance(m.id), 100500, 'nothing moved while the answer was missing or wrong');
    const [x, y] = await Promise.all([1, 2].map(() => pay(m.id, current(s).id, { settlementDepositIds: [check] })));
    assert.deepEqual([x.status, y.status], [201, 201], `${x.message} ${y.message}`);
    assert.equal(await ledgerBalance(m.id), 500, 'only the retainer is left');
    assert.equal(await gl(m.id, 1020), 500);
    const line = await prisma.pISettlementExecutionLine.findFirst({ where: { trustTransactionId: check } });
    assert.equal(line?.disbursementRole, 'GROSS_DEPOSIT');
    assert.equal((await api('POST', `/trust/transactions/${check}/reverse`, BL, { reason: 'Deposit used by a settlement' })).code, 'SETTLEMENT_LINE_NOT_REVERSIBLE');
  });

  await test('two part payments, a retainer only, and uncleared or reversed deposits', async () => {
    const two = (await piCase('Parts', 7000)).m;
    const s2 = await save(two.id, {});
    const parts = [];
    for (const [n, a] of [[1, 60000.25], [2, 39999.75]]) parts.push((await deposit(two.id, a, `PART${n}-${two.id.slice(0, 8)}`)).data.transaction.id);
    const x = await pay(two.id, current(s2).id, { settlementDepositIds: parts });
    assert.equal(x.status, 201, x.message);
    assert.equal(await ledgerBalance(two.id), 0);
    assert.equal(x.data.totalDisbursed, 100000);

    const ret = (await piCase('Retainer', 7000)).m;
    const s3 = await save(ret.id, {});
    await deposit(ret.id, 500, `R-${ret.id.slice(0, 8)}`);
    assert.equal((await pay(ret.id, current(s3).id, { settlementDepositIds: [] })).status, 201);
    assert.equal(await ledgerBalance(ret.id), 500);

    const pend = (await piCase('Pending', 7000)).m;
    const s4 = await save(pend.id, {});
    const p = await deposit(pend.id, 100000, `P-${pend.id.slice(0, 8)}`, { clearanceStatus: 'PENDING' });
    assert.equal((await pay(pend.id, current(s4).id, { settlementDepositIds: [p.data.transaction.id] })).code, 'SETTLEMENT_DEPOSIT_NOT_CLEARED');

    const rev = (await piCase('Reversed', 7000)).m;
    const s5 = await save(rev.id, {});
    const r = await deposit(rev.id, 100000, `V-${rev.id.slice(0, 8)}`);
    const undone = await api('POST', `/trust/transactions/${r.data.transaction.id}/reverse`, BL, { reason: 'Entered on the wrong matter' });
    assert.ok(undone.status < 300, undone.message);
    assert.equal((await pay(rev.id, current(s5).id)).status, 201, 'a reversed deposit is not asked about');
    assert.equal(await ledgerBalance(rev.id), 0);
  });

  await test('client approval is stored when supplied, and incomplete approval is refused', async () => {
    const { m } = await piCase('Approval', null, 0);
    const s = await save(m.id, {});
    assert.equal((await pay(m.id, current(s).id, { clientApprovalDate: today })).code, 'MISSING_CLIENT_EVIDENCE');
    const x = await pay(m.id, current(s).id, { clientApprovalDate: today, clientApprovalEvidence: 'Signed in office' });
    assert.equal(x.status, 201, x.message);
    const v = await prisma.pISettlementDisbursementVersion.findUnique({ where: { id: current(s).id } });
    assert.equal(v?.clientApprovalEvidence, 'Signed in office');
  });

  await test('every journal in this database balances', async () => {
    const bad = await prisma.$queryRawUnsafe<any[]>(
      'SELECT journal_id FROM general_ledger_entries GROUP BY journal_id HAVING ABS(SUM(debit)-SUM(credit)) > 0.001'
    );
    assert.equal(bad.length, 0);
  });

  await finish();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

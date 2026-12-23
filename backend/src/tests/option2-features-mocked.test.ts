/**
 * MOCKED unit & service-level tests for Option 2 additions:
 * 1. Matter 'No Charge' & 'Pro Bono' billing types
 * 2. Trust Pending vs Available Funds, Clear Pending Deposit, Returned/NSF Deposit, and Trust Bank Accounts
 * 3. Reconciliation Bank Statement CSV Import, Auto-Match & Duplicate Prevention
 * 4. LegalResearchService citation & chronology building
 */
import assert from 'assert';
import { createMatterSchema, updateMatterSchema } from '../modules/matters/matter.validation.js';
import { TrustService } from '../modules/trust/trust.service.js';
import { ReconciliationService } from '../modules/reconciliation/reconciliation.service.js';
import { LegalResearchService } from '../modules/research/legal-research.service.js';
import { MatterService } from '../modules/matters/matter.service.js';
import { prisma } from '../config/database.js';
import { Prisma } from '@prisma/client';

const results: Array<{ name: string; ok: boolean; err?: string }> = [];
async function t(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS: ${name}`);
  } catch (e: any) {
    results.push({ name, ok: false, err: e?.message || String(e) });
    console.log(`FAIL: ${name} -> ${e?.message || e}`);
  }
}

async function run() {
  const user: any = { id: 'u-att-1', role: 'super_admin', permissions: ['payments:record', 'trust:view'] };

  await t('Matter billing types accept No Charge and Pro Bono without requiring rates', () => {
    const noCharge = createMatterSchema.safeParse({
      title: 'Courtesy Consult Matter',
      clientId: '11111111-1111-4111-8111-111111111111',
      practiceAreaId: 'pa-civ',
      responsibleAttorneyId: '22222222-2222-4222-8222-222222222222',
      billingType: 'No Charge',
    });
    assert.strictEqual(noCharge.success, true);

    const proBono = updateMatterSchema.safeParse({ billingType: 'Pro Bono', hourlyRate: null });
    assert.strictEqual(proBono.success, true);
  });

  await t('Trust pending deposit blocks premature disbursement until cleared, and NSF return reverses safely', async () => {
    const origGetMatter = MatterService.getMatterByIdOrNumber;
    const origTx = prisma.$transaction;
    const origFindTx = prisma.trustTransaction.findUnique;
    const origAudit = prisma.auditLog.create;
    const origFindManyTx = prisma.trustTransaction.findMany;
    const origBankModel = (prisma as any).trustBankAccount;

    let ledgerState: any = {
      id: 'sl-opt2',
      ledgerCode: 'TRU-26-0099',
      clientId: 'c1',
      matterId: 'm-opt2',
      trustBankAccountId: 'ba-1',
      balance: new Prisma.Decimal(0),
      pendingBalance: new Prisma.Decimal(0),
      availableBalance: new Prisma.Decimal(0),
      lastAuditDate: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const txs: any[] = [];
    const journals: any[] = [];
    let seq = 0;

    (MatterService as any).getMatterByIdOrNumber = async () => ({ id: 'm-opt2', clientId: 'c1' });
    (prisma.auditLog as any).create = async () => ({});
    (prisma as any).trustBankAccount = {
      findMany: async () => [{ id: 'ba-1', accountName: 'Zions IOLTA', bankName: 'Zions', accountNumberLast4: '1234', glAccountNumber: 1020, isPrimary: true, isActive: true, createdAt: new Date(), subLedgers: [ledgerState] }],
      findFirst: async () => ({ id: 'ba-1' }),
    };

    const txMock: any = {
      matter: { findUnique: async () => ({ id: 'm-opt2', clientId: 'c1', client: { id: 'c1' } }) },
      trustSubLedger: {
        findUnique: async () => ledgerState,
        update: async ({ data }: any) => {
          ledgerState = { ...ledgerState, ...data };
          return { ...ledgerState, client: { id: 'c1', name: 'Client 1', clientNumber: 'C-1' }, matter: { id: 'm-opt2', matterNumber: '26-CIV-0099', title: 'Opt2 Test' } };
        },
      },
      $queryRaw: async (strings: TemplateStringsArray) => {
        const sql = strings.join(' ');
        if (sql.includes('trust_sub_ledgers')) {
          return [{ id: ledgerState.id, balance: ledgerState.balance, pending_balance: ledgerState.pendingBalance }];
        }
        return [];
      },
      trustTransaction: {
        create: async ({ data }: any) => {
          const rec = { id: `tx-${++seq}`, createdAt: new Date(), ...data };
          txs.push(rec);
          return rec;
        },
        update: async ({ where, data }: any) => {
          const idx = txs.findIndex((x) => x.id === where.id);
          txs[idx] = { ...txs[idx], ...data };
          return txs[idx];
        },
      },
      chartOfAccount: { findMany: async () => [1010, 1020, 2100, 4000, 5000].map((accountNumber) => ({ accountNumber })) },
      generalLedgerJournal: {
        findFirst: async () => (journals.length ? journals[journals.length - 1] : null),
        create: async ({ data }: any) => {
          const rec = { id: `gl-${++seq}`, ...data };
          journals.push(rec);
          return rec;
        },
      },
    };
    (prisma as any).$transaction = async (cb: any) => cb(txMock);
    (prisma.trustTransaction as any).findUnique = async ({ where }: any) => {
      const found = txs.find((x) => x.id === where.id);
      return found ? { ...found, trustSubLedger: { id: ledgerState.id, matterId: 'm-opt2', balance: ledgerState.balance } } : null;
    };
    (prisma.trustTransaction as any).findMany = async () => txs;

    try {
      // 1. Deposit $5,000 as PENDING
      const depRes = await TrustService.depositToTrust(
        {
          matterId: 'm-opt2',
          amount: 5000,
          sourceReference: 'CHK-5000',
          purpose: 'Pending client retainer check',
          clearanceStatus: 'PENDING',
        },
        { userId: user.id, userRole: user.role }
      );
      assert.strictEqual(depRes.ledger.balance, 5000);
      assert.strictEqual(depRes.ledger.pendingBalance, 5000);
      assert.strictEqual(depRes.ledger.availableBalance, 0);

      // 2. Disbursement of $1,000 must fail while funds are pending
      await assert.rejects(
        () =>
          TrustService.executeDisbursementOperation(
            { matterId: 'm-opt2', amount: 1000, sourceReference: 'DISB-1', purpose: 'Premature fee draw' },
            { userId: user.id },
            txMock
          ),
        (err: any) => err?.code === 'INSUFFICIENT_CLEARED_TRUST_FUNDS'
      );

      // 3. Clear deposit -> available becomes 5000
      const cleared = await TrustService.clearPendingDeposit(depRes.transaction.id, user);
      assert.strictEqual(cleared.ledger.pendingBalance, 0);
      assert.strictEqual(cleared.ledger.availableBalance, 5000);

      // 4. Mark deposit returned / NSF -> balance returns to 0 and NSF entry created
      const nsf = await TrustService.markDepositReturned(depRes.transaction.id, { reason: 'NSF Insufficient Funds' }, user);
      assert.strictEqual(nsf.ledger.balance, 0);
      assert.strictEqual(nsf.transaction.transactionType, 'Returned Deposit (NSF)');
      assert.strictEqual(journals.length, 2);

      // 5. Multi-bank list check
      const accounts = await TrustService.listBankAccounts();
      assert.strictEqual(accounts.length, 1);
      assert.strictEqual(accounts[0].accountName, 'Zions IOLTA');
    } finally {
      (MatterService as any).getMatterByIdOrNumber = origGetMatter;
      (prisma as any).$transaction = origTx;
      (prisma.trustTransaction as any).findUnique = origFindTx;
      (prisma.auditLog as any).create = origAudit;
      (prisma.trustTransaction as any).findMany = origFindManyTx;
      (prisma as any).trustBankAccount = origBankModel;
    }
  });

  await t('Reconciliation bank CSV import auto-matches TRUST items and deduplicates repeat lines', async () => {
    const origFindTx = prisma.trustTransaction.findMany;
    const origLineModel = (prisma as any).bankStatementLine;
    const origImportModel = (prisma as any).bankStatementImport;
    const origAudit = prisma.auditLog.create;

    const storedHashes = new Set<string>();
    (prisma.trustTransaction as any).findMany = async () => [
      { id: 'tt-csv-1', transactionType: 'Deposit', amount: new Prisma.Decimal(2500), createdAt: new Date('2026-12-10T10:00:00Z'), sourceReference: 'WIRE-2500' },
    ];
    (prisma as any).bankStatementLine = {
      findMany: async ({ where }: any) => (where?.rowHash?.in || []).filter((h: string) => storedHashes.has(h)).map((rowHash: string) => ({ rowHash })),
    };
    (prisma as any).bankStatementImport = {
      create: async ({ data }: any) => {
        for (const l of data.lines.create) storedHashes.add(l.rowHash);
        return { id: 'imp-1', ...data };
      },
    };
    (prisma.auditLog as any).create = async () => ({});

    try {
      const csv = [
        'Date,Description,Amount,Reference',
        '2026-12-10,Client Wire Retainer,2500.00,WIRE-2500',
        '2026-12-11,Unknown Bank Fee,-35.00,FEE-01',
      ].join('\n');

      const first = await ReconciliationService.importBankStatement(
        { accountScope: 'TRUST', reconciliationMonth: '2026-12', fileName: 'dec.csv', csvText: csv },
        { userId: user.id, userRole: user.role }
      );
      assert.strictEqual(first.matchedCount, 1);
      assert.strictEqual(first.unmatchedCount, 1);
      assert.strictEqual(first.duplicateCount, 0);
      assert.deepStrictEqual(first.matchedItemIds, ['tt-csv-1']);

      // Re-importing same CSV skips duplicates cleanly
      const second = await ReconciliationService.importBankStatement(
        { accountScope: 'TRUST', reconciliationMonth: '2026-12', fileName: 'dec.csv', csvText: csv },
        { userId: user.id, userRole: user.role }
      );
      assert.strictEqual(second.duplicateCount, 2);
      assert.strictEqual(second.matchedCount, 0);
    } finally {
      (prisma.trustTransaction as any).findMany = origFindTx;
      (prisma as any).bankStatementLine = origLineModel;
      (prisma as any).bankStatementImport = origImportModel;
      (prisma.auditLog as any).create = origAudit;
    }
  });

  await t('LegalResearchService verifies Utah statutes and builds sorted source-linked chronology', () => {
    const ok = LegalResearchService.verifyCitation('Utah R. Prof. Cond. 1.15');
    assert.strictEqual(ok.isVerified, true);
    const bad = LegalResearchService.verifyCitation('Fake v. Nonexistent, 999 U.S. 999');
    assert.strictEqual(bad.isVerified, false);

    const chrono = LegalResearchService.buildSourceLinkedChronology([
      { eventDate: '2026-12-15', sourceDocument: 'Doc B', paragraphText: 'Second event', tags: ['DOC'] },
      { eventDate: '2026-12-01', sourceDocument: 'Doc A', paragraphText: 'First event', tags: ['INTAKE'] },
    ]);
    assert.strictEqual(chrono[0].eventDate, '2026-12-01');
    assert.strictEqual(chrono[1].eventDate, '2026-12-15');
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed`);
  if (failed.length) process.exit(1);
}

run();

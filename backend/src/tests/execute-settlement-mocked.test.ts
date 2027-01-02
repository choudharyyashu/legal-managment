/**
 * MOCKED service-level test of PersonalInjuryService.executeSettlement, getSettlements,
 * TrustService.execute*Operation, and LedgerService.executePostJournal.
 * Covers Scenario A ($7,000 lien / $60,000 net), Scenario B ($6,500 lien / $60,500 net),
 * authoritative PILien linking & cross-matter/duplicate protection, transactional rollback,
 * derived totalDisbursed (no schema column), and verified Chart-of-Accounts status for expenses.
 *
 * Mocked: Prisma (in-memory fake DB with snapshot/rollback $transaction & @unique emulation),
 * MatterService.getMatterByIdOrNumber, audit-log persistence.
 * NOT verified here: real MySQL transactions/locks, real foreign keys, HTTP auth, browser UI, deployment.
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/database.js';
import { PersonalInjuryService } from '../modules/personal-injury/pi.service.js';
import { MatterService } from '../modules/matters/matter.service.js';

const user: any = { id: 'u-att', role: 'attorney', permissions: ['payments:record'] };
const D = (n: number) => new Prisma.Decimal(n);

type State = {
  subLedger: any;
  trustTx: any[];
  journals: any[];
  executions: any[];
  executionLines: any[];
  liens: any[];
  version: any;
};
let state: State;
let auditCalls = 0;
let outsideTxWrites: string[] = [];
let failOn: { op: string; nth: number } | null = null;
let opCounts: Record<string, number> = {};
let staleExecutionRead = false;
let executionCreateData: any[] = [];
let seq = 0;

function makeVersion(lienPayoff: number, net: number) {
  return {
    id: 'ver-1', versionNumber: 1, isImmutable: false, versionStatus: 'DRAFT',
    grossSettlementAmount: D(100000), calculatedAttorneyFee: D(30000),
    contingencyFeePercentage: D(30), totalLitigationCosts: D(3000),
    totalMedicalLiens: D(lienPayoff), totalClientAdvances: D(0), otherDeductions: D(0),
    netClientRecovery: D(net), settlementDisbursement: { matterId: 'm1' },
  };
}
function makeLiens(lienPayoff: number) {
  return [
    {
      id: 'lien-ihc-1', matterId: 'm1', lienholderName: 'IHC Medical Lien',
      assertedAmount: D(10000), verifiedAmount: D(10000),
      negotiatedAmount: D(lienPayoff), finalPayoffAmount: D(lienPayoff),
      status: 'APPROVED',
      negotiations: [{ id: 'neg-1', offeredAmount: D(lienPayoff), outcome: 'ACCEPTED' }],
    },
    {
      id: 'lien-other-matter', matterId: 'm-OTHER', lienholderName: 'Foreign Matter Lien',
      assertedAmount: D(5000), verifiedAmount: D(5000),
      negotiatedAmount: D(4000), finalPayoffAmount: D(4000),
      status: 'APPROVED', negotiations: [],
    },
  ];
}
function freshState(lienPayoff: number, net: number): State {
  return {
    subLedger: { id: 'sl-1', ledgerCode: 'TL-1', clientId: 'c1', matterId: 'm1', balance: 0 },
    trustTx: [], journals: [], executions: [], executionLines: [],
    liens: makeLiens(lienPayoff), version: makeVersion(lienPayoff, net),
  };
}
function maybeFail(op: string) {
  opCounts[op] = (opCounts[op] || 0) + 1;
  if (failOn && failOn.op === op && opCounts[op] === failOn.nth) {
    throw new Error(`INJECTED_FAILURE:${op}#${failOn.nth}`);
  }
}

const tx: any = {
  matter: { findUnique: async () => ({ id: 'm1', clientId: 'c1', client: { id: 'c1' } }) },
  trustSubLedger: {
    findUnique: async () => state.subLedger,
    update: async ({ data }: any) => {
      state.subLedger = { ...state.subLedger, balance: data.balance };
      return { ...state.subLedger, client: { id: 'c1' }, matter: { id: 'm1', matterNumber: 'M-SYNTH-1', title: 'Synthetic PI' } };
    },
  },
  // The payout also asks for deposits already on the ledger; there are none here.
  $queryRaw: async (sql: any) => (/FROM trust_transactions/.test([].concat(sql?.strings ?? sql).join('')) ? [] : [{ id: 'sl-1', balance: state.subLedger.balance }]),
  trustTransaction: {
    create: async ({ data }: any) => {
      maybeFail('trustTransaction.create');
      const rec = { id: `tt-${++seq}`, ...data };
      state.trustTx.push(rec);
      return rec;
    },
  },
  chartOfAccount: {
    findMany: async () => [1010, 1020, 1200, 2000, 2100, 4000, 5000].map((accountNumber) => ({ accountNumber })),
  },
  generalLedgerJournal: {
    findFirst: async () => (state.journals.length ? { journalNumber: state.journals[state.journals.length - 1].journalNumber } : null),
    create: async ({ data }: any) => {
      maybeFail('generalLedgerJournal.create');
      const rec = { id: `j-${++seq}`, journalNumber: data.journalNumber, memo: data.memo, entries: data.entries.create };
      state.journals.push(rec);
      return rec;
    },
  },
  pILien: {
    findMany: async ({ where }: any) => {
      if (where?.matterId) return state.liens.filter((l) => l.matterId === where.matterId);
      if (where?.id?.in) return state.liens.filter((l) => where.id.in.includes(l.id));
      return state.liens;
    },
    update: async ({ where, data }: any) => {
      maybeFail('pILien.update');
      const idx = state.liens.findIndex((l) => l.id === where.id);
      if (idx < 0) throw new Error('Lien not found');
      state.liens[idx] = { ...state.liens[idx], ...data };
      return state.liens[idx];
    },
  },
  pISettlementExecutionLine: {
    findFirst: async ({ where }: any) => {
      const ids = where?.lienId?.in || (where?.lienId ? [where.lienId] : []);
      return state.executionLines.find((ln) => ln.lienId && ids.includes(ln.lienId)) || null;
    },
  },
  pISettlementExecution: {
    findUnique: async ({ where }: any) => {
      if (staleExecutionRead) return null;
      return state.executions.find((e) => e.settlementVersionId === where.settlementVersionId) || null;
    },
    // Used for "has any version on this matter been paid out?"
    findFirst: async () => {
      if (staleExecutionRead || !state.executions.length) return null;
      return { ...state.executions[0], settlementVersion: { versionNumber: 1 } };
    },
    create: async ({ data }: any) => {
      maybeFail('pISettlementExecution.create');
      executionCreateData.push(data);
      if (state.executions.some((e) => e.settlementVersionId === data.settlementVersionId || e.idempotencyKey === data.idempotencyKey)) {
        const err: any = new Error('Unique constraint failed'); err.code = 'P2002'; throw err;
      }
      const id = `ex-${++seq}`;
      const lines = data.lines.create.map((l: any, i: number) => ({
        id: `ln-${seq}-${i}`,
        settlementExecutionId: id,
        ...l,
        lien: l.lienId ? state.liens.find((x) => x.id === l.lienId) || null : null,
      }));
      const rec = { id, ...data, lines };
      state.executions.push(rec);
      state.executionLines.push(...lines);
      return rec;
    },
  },
  expense: {
    findMany: async () => [{ id: 'exp-1', amount: D(3000), status: 'Unbilled' }],
    updateMany: async () => ({ count: 1 }),
  },
  // No settlement of this matter has been confirmed as a separate recovery.
  pISettlementDisbursement: { update: async () => ({}), findMany: async () => [{ id: 'sd-1' }] },
  auditLog: { findMany: async () => [] },
  pISettlementDisbursementVersion: {
    update: async ({ data }: any) => { maybeFail('version.update'); state.version = { ...state.version, ...data }; return state.version; },
  },
};

const orig: any = {
  getMatter: (MatterService as any).getMatterByIdOrNumber,
  txFn: (prisma as any).$transaction,
  verFind: (prisma.pISettlementDisbursementVersion as any).findFirst,
  disbFind: (prisma.pISettlementDisbursement as any).findMany,
  audit: (prisma.auditLog as any).create,
  w: {
    ttCreate: (prisma.trustTransaction as any).create,
    glCreate: (prisma.generalLedgerJournal as any).create,
    exCreate: (prisma.pISettlementExecution as any).create,
    slUpdate: (prisma.trustSubLedger as any).update,
    lienUpdate: (prisma.pILien as any).update,
  },
};
let matterImpl: () => Promise<any> = async () => ({ id: 'm1', title: 'Synthetic PI', clientName: 'Synthetic Client' });
let versionWhereSeen: any = null;

(MatterService as any).getMatterByIdOrNumber = async () => matterImpl();
(prisma as any).$transaction = async (cb: any) => {
  const snap = JSON.stringify(state, (_k, v) => (v instanceof Prisma.Decimal ? { __d: v.toString() } : v));
  const revive = (s: string) => JSON.parse(s, (_k, v) => (v && v.__d !== undefined ? new Prisma.Decimal(v.__d) : v));
  try { return await cb(tx); } catch (e) { state = revive(snap); throw e; }
};
(prisma.pISettlementDisbursementVersion as any).findFirst = async ({ where }: any) => {
  versionWhereSeen = where;
  if (where?.settlementDisbursement?.matterId !== 'm1') return null;
  return state.version;
};
(prisma.pISettlementDisbursement as any).findMany = async () => [
  { id: 'sd-1', matterId: 'm1', versions: [{ ...state.version, executionRecord: state.executions[0] || null }] },
];
(prisma.auditLog as any).create = async () => { auditCalls++; return {}; };
for (const [obj, fn, label] of [
  [prisma.trustTransaction, 'create', 'prisma.trustTransaction.create'],
  [prisma.generalLedgerJournal, 'create', 'prisma.generalLedgerJournal.create'],
  [prisma.pISettlementExecution, 'create', 'prisma.pISettlementExecution.create'],
  [prisma.trustSubLedger, 'update', 'prisma.trustSubLedger.update'],
  [prisma.pILien, 'update', 'prisma.pILien.update'],
] as any[]) {
  (obj as any)[fn] = async () => { outsideTxWrites.push(label); return {}; };
}

function reset(lienPayoff: number, net: number) {
  state = freshState(lienPayoff, net);
  auditCalls = 0; outsideTxWrites = []; failOn = null; opCounts = {};
  staleExecutionRead = false; executionCreateData = [];
  matterImpl = async () => ({ id: 'm1', title: 'Synthetic PI', clientName: 'Synthetic Client' });
}

const results: Array<{ name: string; ok: boolean; err?: string }> = [];
async function t(name: string, fn: () => Promise<void>) {
  try { await fn(); results.push({ name, ok: true }); console.log(`PASS: ${name}`); }
  catch (e: any) { results.push({ name, ok: false, err: e?.message }); console.log(`FAIL: ${name} -> ${e?.message}`); }
}
async function rejects(p: Promise<any>, code: string) {
  try { await p; } catch (e: any) {
    assert.ok(e?.code === code || String(e?.message).includes(code), `expected ${code}, got code=${e?.code} message=${e?.message}`);
    return e;
  }
  assert.fail(`expected rejection ${code}`);
}
const sum = (rows: any[], f: (r: any) => number) => rows.reduce((s, r) => s + f(r), 0);
const round = (n: number) => Math.round(n * 100) / 100;
const acct = (n: number, side: 'debit' | 'credit') =>
  round(sum(state.journals.flatMap((j) => j.entries).filter((e: any) => e.accountNumber === n), (e: any) => e[side]));

async function scenario(label: string, lienPayoff: number, net: number) {
  await t(`${label}: execution creates deposit + 4 disbursements, links PILien (LIEN:<id>), preserves original asserted $10k + negotiation history`, async () => {
    reset(lienPayoff, net);
    const res: any = await PersonalInjuryService.executeSettlement('m1', 'ver-1', user);
    assert.equal(res.idempotent, false);
    assert.equal(res.totalDisbursed, 100000);
    assert.equal(state.subLedger.balance, 0);
    assert.deepEqual(state.trustTx.filter((x) => x.transactionType === 'Deposit').map((x) => x.amount), [100000]);
    assert.deepEqual(state.trustTx.filter((x) => x.transactionType === 'Disbursement').map((x) => x.amount), [30000, 3000, lienPayoff, net]);
    const lienLine = state.executions[0].lines.find((l: any) => l.disbursementRole === 'LIEN_PAYOFF');
    assert.equal(lienLine.lienId, 'lien-ihc-1');
    assert.equal(lienLine.lineIdentifier, 'LIEN:lien-ihc-1');
    assert.equal(lienLine.payeeName, 'IHC Medical Lien');
    assert.equal(lienLine.amount, lienPayoff);
    const updatedLien = state.liens.find((l) => l.id === 'lien-ihc-1');
    assert.equal(updatedLien.status, 'Paid & Satisfaction Released');
    assert.equal(Number(updatedLien.assertedAmount), 10000);
    assert.equal(Number(updatedLien.negotiatedAmount), lienPayoff);
    assert.equal(Number(updatedLien.finalPayoffAmount), lienPayoff);
    assert.equal(updatedLien.negotiations.length, 1);
    assert.equal(auditCalls, 1);
  });
  await t(`${label}: getSettlements derives totalDisbursed ($100,000) from authoritative lines without schema column`, async () => {
    const settlements: any[] = await PersonalInjuryService.getSettlements('m1', user);
    assert.equal(settlements[0].versions[0].executionRecord.totalDisbursed, 100000);
    assert.equal(PersonalInjuryService.computeTotalDisbursed(state.executions[0]), 100000);
  });
  await t(`${label}: GL journals balance; trust 1020/2100 net 0; operating 1010 Dr $33k vs Cr 4000 $30k & Cr 5000 $3k`, async () => {
    for (const j of state.journals) {
      assert.equal(round(sum(j.entries, (e) => e.debit)), round(sum(j.entries, (e) => e.credit)));
    }
    assert.equal(state.journals.length, 5);
    assert.equal(acct(1020, 'debit'), 100000); assert.equal(acct(1020, 'credit'), 100000);
    assert.equal(acct(2100, 'debit'), 100000); assert.equal(acct(2100, 'credit'), 100000);
    assert.equal(acct(1010, 'debit'), 33000);
    assert.equal(acct(4000, 'credit'), 30000);
    assert.equal(acct(5000, 'credit'), 3000);
  });
  await t(`${label}: repeat execution returns idempotent:true with derived totalDisbursed and no new records`, async () => {
    const before = { tt: state.trustTx.length, j: state.journals.length, ex: state.executions.length, a: auditCalls };
    const res: any = await PersonalInjuryService.executeSettlement('m1', 'ver-1', user);
    assert.equal(res.idempotent, true);
    assert.equal(res.totalDisbursed, 100000);
    assert.deepEqual({ tt: state.trustTx.length, j: state.journals.length, ex: state.executions.length, a: auditCalls }, before);
  });
}

async function main() {
  await scenario('Scenario A (lien $7,000, net $60,000)', 7000, 60000);
  await scenario('Scenario B (lien $6,500, net $60,500)', 6500, 60500);

  await t('Lien register: cross-matter lien reference rejected (CROSS_MATTER_LIEN_FORBIDDEN) before any write', async () => {
    reset(4000, 63000);
    state.version = makeVersion(4000, 63000);
    await rejects(
      PersonalInjuryService.executeSettlement('m1', 'ver-1', user, {
        lienAllocations: [{ lienId: 'lien-other-matter', payoffAmount: 4000 }],
      }),
      'CROSS_MATTER_LIEN_FORBIDDEN'
    );
    assert.equal(state.trustTx.length, 0); assert.equal(state.journals.length, 0);
  });

  await t('Second version of a paid settlement is refused, with no lien involved (SETTLEMENT_ALREADY_EXECUTED)', async () => {
    reset(0, 67000);
    await PersonalInjuryService.executeSettlement('m1', 'ver-1', user);
    const txCount = state.trustTx.length;
    const journalCount = state.journals.length;
    state.version = { ...makeVersion(0, 67000), id: 'ver-2', versionNumber: 2 };
    await rejects(PersonalInjuryService.executeSettlement('m1', 'ver-2', user), 'SETTLEMENT_ALREADY_EXECUTED');
    assert.equal(state.executions.length, 1);
    assert.equal(state.trustTx.length, txCount);
    assert.equal(state.journals.length, journalCount);
  });

  await t('Lien register: duplicate lien disbursement blocked across versions (DUPLICATE_LIEN_DISBURSEMENT)', async () => {
    reset(7000, 60000);
    await PersonalInjuryService.executeSettlement('m1', 'ver-1', user);
    // Now attempt to execute a second version ver-2 pointing to the same lien.
    // The already-paid check is made to miss, to prove the lien check still stops it on its own.
    staleExecutionRead = true;
    state.version = { ...makeVersion(7000, 60000), id: 'ver-2', versionNumber: 2 };
    await rejects(
      PersonalInjuryService.executeSettlement('m1', 'ver-2', user, {
        lienAllocations: [{ lienId: 'lien-ihc-1', payoffAmount: 7000 }],
      }),
      'DUPLICATE_LIEN_DISBURSEMENT'
    );
    assert.equal(state.executions.length, 1);
  });

  await t('Lien register: mismatch between version totalMedicalLiens and lien register rejected (LIEN_REGISTER_MISMATCH)', async () => {
    reset(7000, 60000);
    state.liens[0].negotiatedAmount = D(5000); state.liens[0].finalPayoffAmount = D(5000);
    await rejects(PersonalInjuryService.executeSettlement('m1', 'ver-1', user), 'LIEN_REGISTER_MISMATCH');
    assert.equal(state.trustTx.length, 0);
  });

  await t('Idempotency backstop (zero-lien race): stale read bypasses findUnique, unique constraint rolls back ALL new trust/GL rows', async () => {
    reset(0, 67000);
    await PersonalInjuryService.executeSettlement('m1', 'ver-1', user);
    const snap = { tt: state.trustTx.length, j: state.journals.length, ex: state.executions.length, bal: state.subLedger.balance };
    staleExecutionRead = true;
    state.version = { ...state.version, isImmutable: false, versionStatus: 'DRAFT' };
    await rejects(PersonalInjuryService.executeSettlement('m1', 'ver-1', user), 'P2002');
    assert.deepEqual({ tt: state.trustTx.length, j: state.journals.length, ex: state.executions.length, bal: state.subLedger.balance }, snap);
  });

  await t('Idempotency backstop (lien race): stale read on executed settlement with lien is ALSO blocked by DUPLICATE_LIEN_DISBURSEMENT & rolls back', async () => {
    reset(7000, 60000);
    await PersonalInjuryService.executeSettlement('m1', 'ver-1', user);
    const snap = { tt: state.trustTx.length, j: state.journals.length, ex: state.executions.length, bal: state.subLedger.balance };
    staleExecutionRead = true;
    state.version = { ...state.version, isImmutable: false, versionStatus: 'DRAFT' };
    await rejects(
      PersonalInjuryService.executeSettlement('m1', 'ver-1', user, {
        lienAllocations: [{ lienId: 'lien-ihc-1', payoffAmount: 7000 }],
      }),
      'DUPLICATE_LIEN_DISBURSEMENT'
    );
    assert.deepEqual({ tt: state.trustTx.length, j: state.journals.length, ex: state.executions.length, bal: state.subLedger.balance }, snap);
  });

  for (const [op, nth, label] of [
    ['trustTransaction.create', 4, 'lien disbursement'],
    ['pILien.update', 1, 'lien register status update'],
    ['trustTransaction.create', 5, 'client-net disbursement'],
    ['pISettlementExecution.create', 1, 'execution record create'],
    ['version.update', 1, 'version immutability update'],
  ] as Array<[string, number, string]>) {
    await t(`Rollback at ${label}: zero trust tx, GL journals, executions, balance 0, lien restored to APPROVED, version DRAFT`, async () => {
      reset(7000, 60000);
      failOn = { op, nth };
      await rejects(PersonalInjuryService.executeSettlement('m1', 'ver-1', user), 'INJECTED_FAILURE');
      assert.equal(state.trustTx.length, 0);
      assert.equal(state.journals.length, 0);
      assert.equal(state.executions.length, 0);
      assert.equal(state.subLedger.balance, 0);
      assert.equal(state.liens[0].status, 'APPROVED');
      assert.equal(state.version.isImmutable, false);
      assert.equal(auditCalls, 0);
      assert.deepEqual(outsideTxWrites, []);
    });
  }

  await t('Authorization & scoping: Ethical Wall blocks before lookup; foreign-matter version rejected', async () => {
    reset(7000, 60000); versionWhereSeen = null;
    matterImpl = async () => { const e: any = new Error('wall'); e.code = 'MATTER_ACCESS_DENIED'; throw e; };
    await rejects(PersonalInjuryService.executeSettlement('m1', 'ver-1', user), 'MATTER_ACCESS_DENIED');
    assert.equal(versionWhereSeen, null);
    reset(7000, 60000);
    matterImpl = async () => ({ id: 'm-OTHER', title: 'Other', clientName: 'Other' });
    await rejects(PersonalInjuryService.executeSettlement('m-OTHER', 'ver-1', user), 'SETTLEMENT_VERSION_NOT_FOUND');
  });

  await t('Persistence & COA audit: schema has no totalDisbursed column; seed COA defines only 1010/1020/1200/2000/2100/4000/5000', async () => {
    const schema = fs.readFileSync(path.resolve(process.cwd(), 'prisma/schema.prisma'), 'utf8');
    const model = schema.split('model PISettlementExecution {')[1].split('\n}')[0];
    assert.ok(!/totalDisbursed/.test(model));
    assert.ok(!('totalDisbursed' in (executionCreateData[0] || {})));
    const seed = fs.readFileSync(path.resolve(process.cwd(), 'prisma/seed.ts'), 'utf8');
    const nums = Array.from(seed.matchAll(/accountNumber:\s*(\d+)/g)).map((m) => Number(m[1])).sort((a, b) => a - b);
    assert.deepEqual(nums, [1010, 1020, 1200, 2000, 2100, 4000, 5000]);
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\nexecuteSettlement MOCKED summary: ${results.length - failed.length} passed, ${failed.length} failed of ${results.length}`);

  (MatterService as any).getMatterByIdOrNumber = orig.getMatter;
  (prisma as any).$transaction = orig.txFn;
  (prisma.pISettlementDisbursementVersion as any).findFirst = orig.verFind;
  (prisma.pISettlementDisbursement as any).findMany = orig.disbFind;
  (prisma.auditLog as any).create = orig.audit;
  (prisma.trustTransaction as any).create = orig.w.ttCreate;
  (prisma.generalLedgerJournal as any).create = orig.w.glCreate;
  (prisma.pISettlementExecution as any).create = orig.w.exCreate;
  (prisma.trustSubLedger as any).update = orig.w.slUpdate;
  (prisma.pILien as any).update = orig.w.lienUpdate;
  process.exit(failed.length ? 1 : 0);
}
main();

/**
 * LEGALPRO — TASK ROLE-BASED VISIBILITY, DELEGATION & OWNERSHIP ISOLATION TESTS (ISOLATED)
 *
 * Uses mocked Prisma only. Zero writes to Railway MySQL.
 */

import assert from 'assert';
import { prisma } from '../config/database.js';
import { TaskController } from '../modules/tasks/task.controller.js';
import { TaskService } from '../modules/tasks/task.service.js';
import { LedgerService } from '../modules/ledger/ledger.service.js';
import { errorHandler } from '../middleware/errorHandler.js';

async function runTests() {
  console.log('================================================================');
  console.log('LEGALPRO — TASK DELEGATION & ROLE ISOLATION TESTS (ISOLATED)');
  console.log('================================================================\n');

  const origFindMany = prisma.task.findMany;
  const origCount = prisma.task.count;
  const origFindFirst = prisma.task.findFirst;
  const origUpdate = prisma.task.update;
  const origMatterFindMany = prisma.matter.findMany;

  let capturedWhere: any = null;
  const seededTasks = [
    {
      id: 'tsk-1',
      taskCode: 'TSK-26-0001',
      matterId: 'mat-1',
      title: 'Paralegal Filing Task',
      description: 'Assigned by Supervisor to Paralegal',
      assignedToUserId: 'usr-paralegal',
      createdByUserId: 'usr-supervisor',
      dueDate: new Date('2026-12-10'),
      priority: 'High',
      status: 'Not Started',
      completedAt: null,
      reminderSetting: '1 day prior',
      urcpRuleReference: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      matter: { id: 'mat-1', matterNumber: '26-PI-0101', title: 'Smith v. Intermountain' },
      assignee: { id: 'usr-paralegal', name: 'Marcus Vance' },
      creator: { id: 'usr-supervisor', name: 'David Sterling, Esq.' },
    },
    {
      id: 'tsk-2',
      taskCode: 'TSK-26-0002',
      matterId: 'mat-1',
      title: 'Attorney Motion Draft',
      description: 'Assigned to Attorney',
      assignedToUserId: 'usr-attorney',
      createdByUserId: 'usr-supervisor',
      dueDate: new Date('2026-12-12'),
      priority: 'Critical',
      status: 'In Progress',
      completedAt: null,
      reminderSetting: '1 day prior',
      urcpRuleReference: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      matter: { id: 'mat-1', matterNumber: '26-PI-0101', title: 'Smith v. Intermountain' },
      assignee: { id: 'usr-attorney', name: 'Thomas Bludworth, Esq.' },
      creator: { id: 'usr-supervisor', name: 'David Sterling, Esq.' },
    },
  ];

  try {
    // No ethical-wall matters in this scenario (task lists look them up to hide them)
    (prisma.matter as any).findMany = async () => [];
    (prisma.task as any).count = async ({ where }: any) => {
      capturedWhere = where;
      return 1;
    };
    (prisma.task as any).findMany = async ({ where }: any) => {
      capturedWhere = where;
      // Emulate Prisma OR restriction when restrictToUserId sets where.AND
      const restrictClause = where?.AND?.find((c: any) => Array.isArray(c.OR));
      if (restrictClause) {
        const uid = restrictClause.OR[0]?.assignedToUserId;
        return seededTasks.filter((t) => t.assignedToUserId === uid || t.createdByUserId === uid);
      }
      return seededTasks;
    };
    (prisma.task as any).findFirst = async ({ where }: any) => {
      const key = where?.OR?.[0]?.id || where?.OR?.[1]?.taskCode;
      return seededTasks.find((t) => t.id === key || t.taskCode === key) || null;
    };
    (prisma.task as any).update = async ({ where, data }: any) => {
      const row = seededTasks.find((t) => t.id === where.id)!;
      return { ...row, ...data };
    };

    const callController = async (fn: any, req: any) => {
      let status = 0;
      let body: any = null;
      let nextErr: any = null;
      const res: any = {
        status(code: number) {
          status = code;
          return this;
        },
        json(payload: any) {
          body = payload;
          return this;
        },
      };
      await fn({ get: () => 'test-agent', ...req }, res, (err: any) => {
        nextErr = err;
      });
      return { status, body, nextErr };
    };

    // 1. Billing / view_own-only role cannot fetch team tasks even by forging ?assignedToUserId=usr-attorney
    const ownOnlyRes = await callController(TaskController.getTasks, {
      user: { id: 'usr-paralegal', role: 'paralegal', permissions: ['tasks:view_own'] },
      query: { assignedToUserId: 'usr-attorney' },
    });
    assert.strictEqual(ownOnlyRes.nextErr, null);
    assert.strictEqual(ownOnlyRes.status, 200);
    assert.strictEqual(ownOnlyRes.body.data.length, 1, 'tasks:view_own user must see only own/created tasks');
    assert.strictEqual(ownOnlyRes.body.data[0].id, 'tsk-1', 'Delegated task assigned to usr-paralegal must appear');
    assert.ok(
      Array.isArray(capturedWhere?.AND) &&
        capturedWhere.AND.some((c: any) => c.OR?.some((o: any) => o.assignedToUserId === 'usr-paralegal')),
      'Server query must enforce restrictToUserId in where.AND'
    );
    console.log('1. Task list isolation for tasks:view_own-only users PASSED.');

    // 2. User with tasks:view_team sees all team tasks
    const teamRes = await callController(TaskController.getTasks, {
      user: { id: 'usr-supervisor', role: 'supervisor', permissions: ['tasks:view_own', 'tasks:view_team'] },
      query: {},
    });
    assert.strictEqual(teamRes.status, 200);
    assert.strictEqual(teamRes.body.data.length, 2, 'Team-scoped user must see all team tasks');
    console.log('2. Team task visibility for tasks:view_team users PASSED.');

    // 3. Direct getTaskById & updateStatus on another user task blocked for tasks:view_own-only user
    const forbiddenView = await callController(TaskController.getTaskById, {
      user: { id: 'usr-paralegal', role: 'paralegal', permissions: ['tasks:view_own'] },
      params: { id: 'tsk-2' },
    });
    assert.ok(forbiddenView.nextErr, `Expected error in nextErr, got status=${forbiddenView.status} body=${JSON.stringify(forbiddenView.body)}`);
    assert.strictEqual(forbiddenView.nextErr?.code, 'TASK_ACCESS_DENIED');
    assert.strictEqual(forbiddenView.nextErr?.statusCode, 403);

    const forbiddenUpdate = await callController(TaskController.updateStatus, {
      user: { id: 'usr-paralegal', role: 'paralegal', permissions: ['tasks:view_own', 'tasks:edit'] },
      params: { id: 'tsk-2' },
      body: { status: 'Completed' },
    });
    assert.strictEqual(forbiddenUpdate.nextErr?.code, 'TASK_ACCESS_DENIED');
    assert.strictEqual(forbiddenUpdate.nextErr?.statusCode, 403);
    console.log('3. Cross-user task read/status tampering blocked (403 TASK_ACCESS_DENIED) PASSED.');

    // 4. Own task accessible & updatable with valid status
    const allowedView = await callController(TaskController.getTaskById, {
      user: { id: 'usr-paralegal', role: 'paralegal', permissions: ['tasks:view_own'] },
      params: { id: 'tsk-1' },
    });
    assert.strictEqual(allowedView.nextErr, null);
    assert.strictEqual(allowedView.status, 200);
    assert.strictEqual(allowedView.body.data.task.assignedToUserId, 'usr-paralegal');
    console.log('4. Assigned user own-task retrieval & delegation continuity PASSED.');

    // 5. Verify LedgerService.executePostJournal uses 1 batched chartOfAccount.findMany & retries P2002,
    //    and errorHandler sanitizes P2028/expired transaction errors without leaking local paths
    let findManyCalls = 0;
    let createCalls = 0;
    const mockTx: any = {
      chartOfAccount: {
        findMany: async ({ where }: any) => {
          findManyCalls++;
          return where.accountNumber.in.map((n: number) => ({ accountNumber: n }));
        },
      },
      generalLedgerJournal: {
        findFirst: async () => ({ journalNumber: 'GLJ-26-00012' }),
        create: async ({ data }: any) => {
          createCalls++;
          if (createCalls === 1) {
            const dupErr: any = new Error('Unique constraint failed');
            dupErr.code = 'P2002';
            throw dupErr;
          }
          return {
            id: 'glj-new',
            ...data,
            createdByUser: { id: 'usr-admin', name: 'Superadmin' },
            entries: data.entries.create.map((e: any, idx: number) => ({
              id: `gle-${idx}`,
              ...e,
              account: { accountName: e.accountNumber === 1010 ? 'Operating Cash' : 'Operating Expense' },
              matter: null,
            })),
          };
        },
      },
    };

    const posted = await LedgerService.executePostJournal(
      {
        transactionDate: '2026-12-05',
        memo: 'Vendor Check Test',
        entries: [
          { accountNumber: 5000, debit: 1100, credit: 0 },
          { accountNumber: 1010, debit: 0, credit: 1100 },
        ],
      },
      { userId: 'usr-admin', userRole: 'super_admin' },
      mockTx
    );
    assert.strictEqual(findManyCalls, 1, 'Must validate Chart of Accounts in 1 batched findMany query');
    assert.strictEqual(createCalls, 2, 'Must retry cleanly on P2002 journalNumber collision');
    assert.strictEqual(posted.journalNumber, 'GLJ-26-00014', 'Retry attempt=1 increments sequence cleanly');

    let errStatus = 0;
    let errPayload: any = null;
    const txTimeoutErr: any = new Error(
      'Invalid `tx.generalLedgerJournal.create()` invocation in C:\\Users\\abc\\secret\\ledger.service.ts:308:51 Transaction already closed: A query cannot be executed on an expired transaction.'
    );
    txTimeoutErr.code = 'P2028';
    errorHandler(
      txTimeoutErr,
      { method: 'POST', originalUrl: '/api/v1/ledger/journals', ip: '127.0.0.1' } as any,
      {
        status(c: number) {
          errStatus = c;
          return this;
        },
        json(p: any) {
          errPayload = p;
          return this;
        },
      } as any,
      (() => {}) as any
    );
    assert.strictEqual(errStatus, 503);
    assert.strictEqual(errPayload?.error?.code, 'DATABASE_TRANSACTION_TIMEOUT');
    assert.strictEqual(
      JSON.stringify(errPayload).includes('C:\\Users'),
      false,
      'Sanitized error response must never leak local file paths'
    );
    console.log('5. Ledger batched CoA check, P2002 retry & sanitized P2028 timeout handling PASSED.');

    console.log('\n✓ ALL TASK DELEGATION & RBAC ISOLATION TESTS PASSED!');
  } finally {
    (prisma.task as any).findMany = origFindMany;
    (prisma.task as any).count = origCount;
    (prisma.task as any).findFirst = origFindFirst;
    (prisma.task as any).update = origUpdate;
    (prisma.matter as any).findMany = origMatterFindMany;
  }
}

runTests().catch((err) => {
  console.error('❌ Task RBAC isolation test failed:', err);
  process.exit(1);
});

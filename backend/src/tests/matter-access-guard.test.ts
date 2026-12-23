/**
 * Ethical-wall coverage test: a screened user must get 403 from every route tied to a walled matter.
 *
 * Routes are read from the routers themselves, so a new matter-linked route added without a guard fails here.
 * Runs the real Express app and middleware over HTTP; token verification and Prisma reads are mocked (no database).
 */
import assert from 'assert';
import { AddressInfo } from 'net';
import { prisma } from '../config/database.js';
import { app } from '../app.js';
import { TokenService } from '../modules/auth/token.service.js';
import { probateRouter } from '../modules/probate/probate.routes.js';
import { appealsRouter } from '../modules/appeals/appeals.routes.js';
import { criminalRouter } from '../modules/criminal/criminal.routes.js';
import { evictionsRouter } from '../modules/evictions/evictions.routes.js';
import { familyLawRouter } from '../modules/family-law/family-law.routes.js';
import { immigrationRouter } from '../modules/immigration/immigration.routes.js';
import { bankruptcyRouter } from '../modules/bankruptcy/bankruptcy.routes.js';
import { litigationRouter } from '../modules/litigation/litigation.routes.js';
import { taskRouter } from '../modules/tasks/task.routes.js';
import { calendarRouter } from '../modules/calendar/calendar.routes.js';
import { expenseRouter } from '../modules/expenses/expense.routes.js';
import { billingRouter } from '../modules/billing/billing.routes.js';
import { timeRouter } from '../modules/time/time.routes.js';
import { intakeRouter } from '../modules/intakes/intake.routes.js';
import { communicationRouter } from '../modules/communications/communication.routes.js';
import { workflowRouter } from '../modules/workflows/workflow.routes.js';
import { integrationsRouter } from '../modules/integrations/integrations.routes.js';

const WALLED = '11111111-1111-4111-8111-111111111111';
const ALL_PERMISSIONS = [
  'matters:view', 'matters:edit', 'matters:create', 'tasks:view_own', 'tasks:view_team', 'tasks:create', 'tasks:edit',
  'tasks:delete', 'calendar:view', 'expenses:view', 'expenses:create', 'expenses:edit', 'time:log', 'time:review_own',
  'time:review_team', 'time:approve', 'time:suggested_view', 'invoices:view', 'invoices:create', 'invoices:manage',
  'payments:view', 'payments:record', 'intake:view', 'intake:create', 'intake:conflict_review', 'clients:create',
  'communications:view', 'communications:manage', 'checklists:view', 'checklists:manage', 'integrations:view',
  'integrations:manage', 'documents:view', 'documents:upload', 'documents:send', 'cosmolex:view', 'cosmolex:export',
];

// Assigned to the matter, but their role is the excluded one: the strictest screened case.
const walledMatter = {
  id: WALLED,
  description: '[ETHICAL_WALL:ENABLED:Excluded=Paralegal Staff]\nWalled',
  responsibleAttorneyId: 'lead-attorney',
  staffAssignments: [{ userId: 'screened-paralegal' }],
};

let currentUser = { id: 'screened-paralegal', role: 'paralegal' };
const p = prisma as any;
(TokenService as any).verifyAccessToken = async () => ({ userId: currentUser.id, role: currentUser.role, tokenVersion: 1 });
p.user.findUnique = async () => ({
  id: currentUser.id, email: 'user@firm.example', status: 'Active', role: currentUser.role, tokenVersion: 1,
  roleRel: { permissions: ALL_PERMISSIONS.map((permissionKey) => ({ permissionKey })) },
});
p.matter.findFirst = async () => walledMatter;
p.matter.findMany = async () => [walledMatter];

const linked = async () => ({ matterId: WALLED, convertedMatterId: WALLED });
for (const model of ['task', 'calendarEvent', 'expense', 'invoice', 'timeEntry', 'suggestedBillingCapture', 'intake', 'communication']) {
  p[model].findFirst = linked;
  p[model].findUnique = linked;
}

const lists: Record<string, any> = {};
for (const model of ['task', 'calendarEvent', 'expense', 'invoice', 'timeEntry', 'suggestedBillingCapture', 'intake', 'communication', 'paymentRecord']) {
  p[model].findMany = async ({ where }: any) => { lists[model] = where; return []; };
  p[model].count = async () => 0;
}

const ROUTERS: Array<[string, any]> = [
  ['probate', probateRouter], ['appeals', appealsRouter], ['criminal', criminalRouter], ['evictions', evictionsRouter],
  ['family-law', familyLawRouter], ['immigration', immigrationRouter], ['bankruptcy', bankruptcyRouter],
  ['litigation', litigationRouter], ['tasks', taskRouter], ['calendar', calendarRouter], ['expenses', expenseRouter],
  ['billing', billingRouter], ['time', timeRouter], ['intakes', intakeRouter], ['communications', communicationRouter],
  ['workflows', workflowRouter], ['integrations', integrationsRouter],
];

// `:id` here is not a matter-linked record.
const NOT_MATTER_LINKED = [
  /^\/workflows\/stages\//, /^\/workflows\/rules\//, /^\/time\/review-slots\//, /^\/time\/review-flags\//,
  /^\/communications\/unmatched\//, /^\/integrations\/:id\//,
];

async function main() {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  let failed = 0;
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void>) => {
    try { await fn(); passed++; } catch (err: any) { failed++; console.log(`FAIL ${name}: ${err.message}`); }
  };
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await fetch(base + url, {
      method,
      headers: { Authorization: 'Bearer test', 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
    const json: any = await res.json().catch(() => ({}));
    return { status: res.status, code: json?.error?.code ?? json?.code };
  };
  const mustBeWalled = async (method: string, url: string, body?: unknown) => {
    const r = await call(method, url, body);
    assert.deepEqual(r, { status: 403, code: 'ETHICAL_WALL_RESTRICTION' });
  };

  let routeCount = 0;
  for (const [prefix, router] of ROUTERS) {
    for (const layer of router.stack) {
      const path: string | undefined = layer.route?.path;
      if (!path || !/:(matterId|matterNumber|id|eventId)\b/.test(path)) continue;
      const full = `/${prefix}${path}`;
      if (NOT_MATTER_LINKED.some((re) => re.test(full))) continue;
      for (const method of Object.keys(layer.route.methods)) {
        routeCount++;
        const url = full.replace(/:(\w+)/g, WALLED);
        await check(`${method.toUpperCase()} ${full}`, () => mustBeWalled(method.toUpperCase(), url));
      }
    }
  }
  assert.ok(routeCount > 50, `expected the routers to expose their routes, found ${routeCount}`);

  for (const url of ['/tasks', '/expenses', '/calendar/events', '/time/entries', '/billing/invoices', '/communications']) {
    await check(`POST ${url} naming a walled matter`, () => mustBeWalled('POST', url, { matterId: WALLED }));
    await check(`GET ${url}?matterId`, () => mustBeWalled('GET', `${url}?matterId=${WALLED}`));
  }
  await check('non-text matterId is refused', async () => {
    assert.equal((await call('POST', '/tasks', { matterId: { not: 'x' } })).status, 400);
  });

  const LISTS: Array<[string, string]> = [
    ['/tasks', 'task'], ['/expenses', 'expense'], ['/calendar/events', 'calendarEvent'], ['/time/entries', 'timeEntry'],
    ['/time/suggested-billing', 'suggestedBillingCapture'], ['/billing/invoices', 'invoice'],
    ['/billing/payments', 'paymentRecord'], ['/communications', 'communication'], ['/intakes', 'intake'],
  ];
  for (const [url, model] of LISTS) {
    await check(`GET ${url} hides walled matters`, async () => {
      assert.equal((await call('GET', url)).status, 200);
      assert.ok(JSON.stringify(lists[model]).includes(`"notIn":["${WALLED}"]`), JSON.stringify(lists[model]));
    });
  }

  currentUser = { id: 'lead-attorney', role: 'attorney' };
  await check('responsible attorney is not blocked or filtered', async () => {
    assert.equal((await call('GET', `/tasks?matterId=${WALLED}`)).status, 200);
    assert.ok(!JSON.stringify(lists.task).includes('notIn'));
  });

  console.log(`\nMatter access guard: ${passed} passed, ${failed} failed (${routeCount} routes)`);
  server.close();
  process.exit(failed ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });

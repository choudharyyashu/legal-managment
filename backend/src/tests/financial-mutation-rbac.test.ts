/**
 * Isolated route-level RBAC check for financial mutation endpoints.
 * No DB, no network, no file writes. Executes the REAL permission middleware
 * attached to each route (everything except the final controller handler and
 * the router-level requireAuth, which needs a DB) with synthetic users.
 */
import { trustRouter } from '../modules/trust/trust.routes.js';
import { reconciliationRouter } from '../modules/reconciliation/reconciliation.routes.js';
import { ledgerRouter } from '../modules/ledger/ledger.routes.js';

type Outcome = 'ALLOW' | 'DENY';

function runChain(router: any, method: string, path: string, user: any): Outcome {
  const layer = router.stack.find(
    (l: any) => l.route && l.route.path === path && l.route.methods[method]
  );
  if (!layer) throw new Error(`Route not found: ${method.toUpperCase()} ${path}`);
  const handlers = layer.route.stack.map((s: any) => s.handle);
  // First route-level handler is always the permission guard; later ones are
  // body/query validators (which would reject our empty synthetic body).
  const guards = handlers.slice(0, 1);
  const req: any = { user, params: {}, body: {}, query: {} };
  const res: any = {};
  for (const g of guards) {
    let nextArg: any = 'NOT_CALLED';
    g(req, res, (e?: any) => { nextArg = e; });
    if (nextArg === 'NOT_CALLED') return 'DENY';
    if (nextArg) return 'DENY';
  }
  return 'ALLOW';
}

const users = {
  viewOnly: { id: 'u1', role: 'paralegal', permissions: ['trust:view', 'billing:view', 'reports:financial_view', 'billing:overview_view', 'operating:view'] },
  recorder: { id: 'u2', role: 'accountant', permissions: ['payments:record'] },
  manager: { id: 'u3', role: 'accountant', permissions: ['invoices:manage'] },
  superAdmin: { id: 'u4', role: 'super_admin', permissions: [] },
  nobody: { id: 'u5', role: 'paralegal', permissions: [] },
};

const mutations: Array<[string, any, string, string]> = [
  ['trust', trustRouter, 'post', '/deposits'],
  ['trust', trustRouter, 'post', '/disbursements'],
  ['recon', reconciliationRouter, 'post', '/'],
  ['recon', reconciliationRouter, 'put', '/clearance'],
  ['recon', reconciliationRouter, 'post', '/operating/draft'],
  ['recon', reconciliationRouter, 'post', '/operating/finalize'],
  ['ledger', ledgerRouter, 'post', '/accounts'],
  ['ledger', ledgerRouter, 'post', '/journals'],
];

let failed = 0;
function check(label: string, actual: Outcome, expected: Outcome) {
  const ok = actual === expected;
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${label} -> ${actual} (expected ${expected})`);
}

for (const [name, router, method, path] of mutations) {
  const id = `${method.toUpperCase()} ${name}${path}`;
  check(`${id} viewOnly`, runChain(router, method, path, users.viewOnly), 'DENY');
  check(`${id} noPermissions`, runChain(router, method, path, users.nobody), 'DENY');
  check(`${id} payments:record`, runChain(router, method, path, users.recorder), 'ALLOW');
  check(`${id} superAdmin`, runChain(router, method, path, users.superAdmin), 'ALLOW');
}
// Read endpoints must remain open to view-only users
check('GET trust/ledgers viewOnly (read stays allowed)', (() => {
  const l = (trustRouter as any).stack.find((x: any) => x.route && x.route.methods.get);
  return runChain(trustRouter, 'get', l.route.path, users.viewOnly);
})(), 'ALLOW');

console.log(`\nRBAC mutation guard summary: ${failed} failed`);
process.exit(failed ? 1 : 0);

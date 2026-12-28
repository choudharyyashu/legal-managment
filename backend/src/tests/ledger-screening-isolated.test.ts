/**
 * A user screened from a matter must not read about it in the ledger or on the reconciliation screens, while every
 * balance stays complete. Run with TEST_DATABASE_URL pointing at a local test database.
 */
import assert from 'node:assert/strict';
import { startIsolated } from './isolated-harness.js';
import { firmDay } from '../utils/firm-time.js';

async function main() {
  const { api, tokens, newClient, newMatter, test, finish, run } = await startIsolated();
  const { super_admin: SA, billing: BL, attorney: AT } = tokens;
  const client = await newClient('Ledger wall');
  const open = await newMatter(client.id, 'pa-civ', 'Open');
  const walled = await newMatter(client.id, 'pa-civ', 'Walled', { isEthicalWallEnabled: true, ethicalWallExcludedRole: 'billing' });
  const month = firmDay().slice(0, 7);
  const SECRET = `SECRET-${run}`;

  const post = (token: string, matterId: string | undefined, memo: string, amount: number) =>
    api('POST', '/ledger/journals', token, {
      transactionDate: firmDay(), memo,
      entries: [{ accountNumber: 5000, debit: amount, credit: 0, matterId }, { accountNumber: 1010, debit: 0, credit: amount, matterId }],
    });
  const deposit = (matterId: string, ref: string, purpose: string) =>
    api('POST', '/trust/deposits', SA, { matterId, amount: 500, sourceReference: `${ref}-${run}`, purpose });
  const made = [
    await post(SA, open.id, `Open cost ${run}`, 10), await post(SA, undefined, `Office rent ${run}`, 20), await post(SA, walled.id, SECRET, 30),
    await deposit(open.id, 'LW-1', 'Open retainer'), await deposit(walled.id, 'LW-2', SECRET),
  ];
  for (const r of made) assert.equal(r.status, 201, r.message);
  const secretId = (made[2].data.journal || made[2].data).id;

  const leaks = (data: any) => JSON.stringify(data).includes(SECRET) || JSON.stringify(data).includes(walled.matterNumber);
  const get = async (path: string, token: string) => {
    const r = await api('GET', path, token);
    assert.equal(r.status, 200, `${path}: ${r.message}`);
    return r.data;
  };

  await test('The wall is on for billing and not for the lead attorney', async () => {
    assert.equal((await api('GET', `/matters/${walled.id}`, BL)).status, 403);
    assert.equal((await api('GET', `/matters/${walled.id}`, AT)).status, 200);
  });

  await test('The journal list hides the walled matter only, also when searched or filtered', async () => {
    const list = await get('/ledger/journals?limit=200', BL);
    assert.equal(leaks(list), false);
    const memos = list.map((j: any) => j.memo);
    assert.ok(memos.includes(`Open cost ${run}`) && memos.includes(`Office rent ${run}`));
    assert.equal((await get(`/ledger/journals?search=${SECRET}`, BL)).length, 0);
    assert.equal(leaks(await get('/ledger/journals?accountNumber=1010&limit=200', BL)), false);
    assert.equal((await api('GET', `/ledger/journals/${secretId}`, BL)).status, 403);
    assert.equal(leaks(await get('/ledger/journals?limit=200', SA)), true);
  });

  await test('A screened user cannot post to the walled matter; others can', async () => {
    assert.equal((await post(BL, walled.id, 'Not allowed', 1)).status, 403);
    assert.equal((await post(BL, open.id, 'Allowed', 1)).status, 201);
    assert.equal((await post(BL, undefined, 'Allowed too', 1)).status, 201);
  });

  await test('Balances stay complete for the screened user', async () => {
    const balance = async (t: string) => (await get('/ledger/accounts', t)).find((a: any) => a.accountNumber === 1010).balance;
    assert.equal(await balance(BL), await balance(SA));
  });

  await test('Reconciliation keeps every line and amount but does not name the walled matter', async () => {
    for (const path of [
      `/reconciliation/status?reconciliationMonth=${month}&bankStatementBalance=1000`,
      `/reconciliation/operating/status?reconciliationPeriod=${month}`,
    ]) {
      const [mine, all] = [await get(path, BL), await get(path, SA)];
      assert.equal(leaks(all), true, path);
      assert.equal(leaks(mine), false, path);
      assert.ok(mine.items.some((i: any) => i.description === 'Restricted matter'));
      const lines = (s: any) => s.items.map((i: any) => `${i.id} ${i.amount}`).sort(); // the order within a day is not fixed
      assert.deepEqual(lines(mine), lines(all));
    }
  });

  await finish();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

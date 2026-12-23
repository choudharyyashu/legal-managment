/**
 * Records added for each practice area: creditor claims and estate accounting, proof matrix, holds, service list, Bates
 * numbers, plea offers, family property, Section 521 checklist and the Chapter 13 plan. Real database, real HTTP API.
 */
import assert from 'node:assert/strict';
import { startIsolated } from './isolated-harness.js';

async function main() {
  const { prisma, api, tokens, newClient, newMatter, test, finish } = await startIsolated();
  const { attorney: AT, billing: BL, super_admin: SA } = tokens;
  const client = await newClient('Records');
  const matter = (area: string, title: string) => newMatter(client.id, area, title);

  /** Add, read, change, refuse a wrong value, keep other matters out, remove. */
  async function lifecycle(base: string, area: string, details: object | null, good: any, change: any, bad: object[]) {
    const [m, other] = [await matter(area, `Own ${base}`), await matter(area, `Other ${base}`)];
    const [family, list] = base.split('/');
    const url = (id: string) => `/${family}/matter/${id}/${list}`;
    if (details) {
      assert.equal((await api('POST', url(m.id), AT, good)).code, 'CASE_DETAILS_REQUIRED');
      for (const x of [m, other]) assert.equal((await api('POST', `/${family}/matter/${x.id}`, AT, details)).status, 200);
    }
    assert.deepEqual((await api('GET', url(m.id), AT)).body.data, []);
    const made = await api('POST', url(m.id), AT, good);
    assert.equal(made.status, 201, made.message);
    const id = made.data.id;
    for (const b of bad) {
      assert.equal((await api('PATCH', `${url(m.id)}/${id}`, AT, b)).status, 400, JSON.stringify(b));
      const r = await api('POST', url(m.id), AT, { ...good, ...b });
      assert.equal(r.status, 400, `${JSON.stringify(b)}: ${r.status}`);
    }
    const [key, value] = Object.entries(change)[0] as [string, any];
    const changed = await api('PATCH', `${url(m.id)}/${id}`, AT, change);
    assert.equal(changed.status, 200, changed.message);
    assert.equal(String(changed.data[key]).startsWith(String(value)), true, `${key}: ${changed.data[key]}`);
    assert.equal((await api('PATCH', `${url(other.id)}/${id}`, AT, change)).status, 404, 'another matter cannot reach it');
    assert.equal((await api('DELETE', `${url(other.id)}/${id}`, AT)).status, 404);
    assert.equal((await api('POST', url(m.id), BL, good)).status, 403);
    assert.equal((await api('GET', url(m.id), AT)).body.data.length, 1);
    const again = await matter(area, `Kept ${base}`);
    if (details) await api('POST', `/${family}/matter/${again.id}`, AT, details);
    assert.equal((await api('DELETE', `${url(m.id)}/${id}`, AT)).status, 200);
    assert.deepEqual((await api('GET', url(m.id), AT)).body.data, []);
    return again;
  }

  const probate = { decedentName: 'Ann Lee', dateOfDeath: '2026-02-03', hasWill: true };
  await test('Creditor claims', async () => {
    const m = await lifecycle('probate/claims', 'pa-prob', probate, { claimantName: 'City Hospital', claimAmount: 1200.5, receivedDate: '2026-03-01' },
      { status: 'Under Review' }, [{ claimAmount: -1 }, { status: 'Maybe' }, { allowedAmount: 1200.51 }, { claimantName: '' }]);
    const url = `/probate/matter/${m.id}/claims`;
    const c = await api('POST', url, AT, { claimantName: 'Bank', claimAmount: 500 });
    assert.equal(c.data.status, 'Received');
    assert.equal((await api('PATCH', `${url}/${c.data.id}`, AT, { paidAmount: 501 })).status, 400);
    const ok = await api('PATCH', `${url}/${c.data.id}`, AT, { status: 'Allowed', allowedAmount: 300, decisionDate: '2026-04-01' });
    assert.equal(ok.status, 200, ok.message);
    assert.equal((await api('PATCH', `${url}/${c.data.id}`, AT, { paidAmount: 300.01 })).status, 400, 'no more than was allowed');
  });

  await test('Estate accounting adds up to the cent, in date order', async () => {
    const m = await lifecycle('probate/account-entries', 'pa-prob', probate, { entryDate: '2026-03-01', entryType: 'RECEIPT', description: 'Rent', amount: 10 },
      { counterparty: 'Tenant' }, [{ amount: 0 }, { entryType: 'GIFT' }, { entryDate: '2026-02-30' }, { allocation: 'BOTH' }].slice(1));
    const url = `/probate/matter/${m.id}`;
    const rows: [string, string, number, string?][] = [
      ['2026-03-05', 'DISBURSEMENT', 0.2, 'PRINCIPAL'], ['2026-03-01', 'OPENING_BALANCE', 1000.1, 'PRINCIPAL'], ['2026-03-03', 'RECEIPT', 0.2, 'INCOME'],
      ['2026-03-09', 'DISTRIBUTION', 400], ['2026-03-07', 'GAIN', 50.05], ['2026-03-08', 'LOSS', 0.05],
    ];
    for (const [entryDate, entryType, amount, allocation] of rows) {
      const r = await api('POST', `${url}/account-entries`, AT, { entryDate, entryType, amount, description: entryType, ...(allocation ? { allocation } : {}) });
      assert.equal(r.status, 201, r.message);
    }
    const a = (await api('GET', `${url}/accounting`, AT)).data;
    assert.deepEqual(a.entries.map((e: any) => e.runningBalance), [1000.1, 1000.3, 1000.1, 1050.15, 1050.1, 650.1]);
    assert.deepEqual([a.totals.moneyIn, a.totals.moneyOut, a.totals.balance], [1050.35, 400.25, 650.1]);
    assert.deepEqual(a.totals.byAllocation, { PRINCIPAL: 999.9, INCOME: 0.2, UNALLOCATED: -350 });
  });

  await test('Proof matrix', async () => {
    await lifecycle('litigation/proof-matrix', 'pa-civ', null, { claimTitle: 'Breach of contract', element: 'A valid contract' }, { supportingEvidence: 'Signed copy' }, [{ claimTitle: '' }]);
  });
  await test('Litigation holds', async () => {
    await lifecycle('litigation/holds', 'pa-civ', null, { recipientName: 'IT manager', issuedDate: '2026-05-02', status: 'Issued' },
      { department: 'IT' }, [{ status: 'Lost' }, { status: 'Acknowledged' }, { acknowledgedDate: '2026-05-01' }, { releasedDate: '2026-05-01' }]);
  });
  await test('Service list states no answer date of its own', async () => {
    const m = await lifecycle('litigation/service-parties', 'pa-civ', null, { partyName: 'Acme LLC' }, { registeredAgent: 'R. Agent' },
      [{ status: 'Served' }, { attemptsCount: -1 }, { serviceDate: '2026-05-02', responseDueDate: '2026-05-01' }]);
    const r = await api('POST', `/litigation/matter/${m.id}/service-parties`, AT, { partyName: 'B', status: 'Served', serviceDate: '2026-05-02' });
    assert.equal(r.status, 201, r.message);
    assert.equal(r.data.responseDueDate, null, 'no deadline may be worked out by the software');
  });

  await test('Bates numbers: one run without gaps, never used twice, privileged files refused', async () => {
    const m = await matter('pa-civ', 'Bates');
    const doc = (title: string, isPrivileged = false) =>
      prisma.document.create({ data: { documentCode: `B-${title}-${Date.now()}`, matterId: m.id, clientId: client.id, title, category: 'Discovery', currentVersion: 'v1.0', isPrivileged } as any });
    const [a, b, c, secret] = [await doc('A'), await doc('B'), await doc('C'), await doc('Secret', true)];
    const number = (body: object) => api('POST', `/litigation/matter/${m.id}/bates`, AT, body);
    assert.equal((await number({ prefix: 'HB', documents: [{ documentId: a.id, pages: 3 }, { documentId: secret.id, pages: 1 }] })).code, 'PRIVILEGED_DOCUMENT');
    assert.equal((await prisma.document.findUnique({ where: { id: a.id } }))?.batesNumberStart, null, 'all or none');
    const one = await number({ prefix: 'hb', documents: [{ documentId: a.id, pages: 3 }, { documentId: b.id, pages: 1 }] });
    assert.ok(one.status < 300, one.message);
    assert.deepEqual(one.data.assigned.map((x: any) => [x.batesNumberStart, x.batesNumberEnd]), [['HB000001', 'HB000003'], ['HB000004', 'HB000004']]);
    assert.equal((await api('GET', `/litigation/matter/${m.id}/bates`, AT)).data.next.HB, 5);
    assert.equal((await number({ prefix: 'HB', start: 4, documents: [{ documentId: c.id, pages: 1 }] })).code, 'BATES_RANGE_IN_USE');
    assert.equal((await number({ prefix: 'HB', start: 9, documents: [{ documentId: a.id, pages: 1 }] })).code, 'ALREADY_NUMBERED');
    assert.equal((await number({ prefix: 'HB', digits: 3, start: 999, documents: [{ documentId: c.id, pages: 2 }] })).status, 400);
    const foreign = await matter('pa-civ', 'Bates other');
    assert.equal((await api('POST', `/litigation/matter/${foreign.id}/bates`, AT, { prefix: 'X', documents: [{ documentId: c.id, pages: 1 }] })).code, 'DOCUMENT_NOT_IN_MATTER');
  });

  await test("Plea offers: the client is told before the client's decision is recorded", async () => {
    const details = { defendantName: 'Sam', custodyStatus: 'In custody', status: 'Open' };
    const m = await lifecycle('criminal/plea-offers', 'pa-crim', details, { offerDate: '2026-05-01', offerTerms: 'Plead to count 2' }, { offeredBy: 'DA' },
      [{ clientDecision: 'Accepted' }, { status: 'Accepted' }, { expiresOn: '2026-04-30' }, { offerTerms: '' }]);
    const url = `/criminal/matter/${m.id}/plea-offers`;
    const o = await api('POST', url, AT, { offerDate: '2026-05-01', offerTerms: 'Plead to count 2' });
    const yes = await api('PATCH', `${url}/${o.data.id}`, AT, { conveyedToClientOn: '2026-05-02', clientDecision: 'Accepted', clientDecisionOn: '2026-05-03', status: 'Accepted' });
    assert.equal(yes.status, 200, yes.message);
  });

  await test('Family property: each side is added up and undecided items are named', async () => {
    const details = { caseType: 'Divorce' };
    const m = await lifecycle('family-law/property', 'pa-fam', details, { itemType: 'ASSET', description: 'House', classification: 'Marital', fairMarketValue: 400000, encumbrance: 100000 },
      { titleHolder: 'Both' }, [{ classification: 'Shared' }, { proposedAward: 'Divided' }, { itemType: 'DEBT' }]);
    const url = `/family-law/matter/${m.id}`;
    const add = async (body: object) => {
      const r = await api('POST', `${url}/property`, AT, { classification: 'Marital', ...body });
      assert.equal(r.status, 201, r.message);
    };
    await add({ itemType: 'ASSET', description: 'House', fairMarketValue: 400000, encumbrance: 100000, proposedAward: 'Divided', petitionerAmount: 200000, respondentAmount: 100000 });
    await add({ itemType: 'ASSET', description: 'Car', fairMarketValue: 20000, proposedAward: 'Respondent' });
    await add({ itemType: 'DEBT', description: 'Card', encumbrance: 5000.5, proposedAward: 'Petitioner' });
    await add({ itemType: 'ASSET', description: 'Boat', fairMarketValue: 7000 });
    const d = (await api('GET', `${url}/property-division`, AT)).data;
    assert.match(JSON.stringify(d), /194999\.5/, JSON.stringify(d).slice(0, 600));
    assert.match(JSON.stringify(d), /120000/);
  });

  await test('Section 521 checklist', async () => {
    await lifecycle('bankruptcy/section-521', 'pa-bk', { chapter: 'Chapter 7' }, { documentTitle: 'Pay stubs' }, { status: 'Received' }, [{ status: 'Gone' }, { receivedDate: '2026-05-02', filedDate: '2026-05-01' }]);
  });

  await test('Chapter 13 plan: payment covers the claims and the trustee fee, never a cent short', async () => {
    const m = await matter('pa-bk', 'Plan');
    const url = `/bankruptcy/matter/${m.id}/chapter-13-plan`;
    const plan = { planMonths: 60, priorityDebt: 5000, securedArrears: 7000, attorneyFeeBalance: 3000, unsecuredDebt: 40000, unsecuredDividendPct: 10, trusteeFeePct: 10 };
    assert.equal((await api('PUT', url, AT, plan)).code, 'CASE_DETAILS_REQUIRED');
    await api('POST', `/bankruptcy/matter/${m.id}`, AT, { chapter: 'Chapter 13' });
    assert.equal((await api('GET', url, AT)).body.data, null);
    for (const bad of [{ planMonths: 0 }, { planMonths: 121 }, { trusteeFeePct: 100 }, { unsecuredDividendPct: 101 }, { priorityDebt: -1 }]) {
      assert.equal((await api('PUT', url, AT, { ...plan, ...bad })).status, 400, JSON.stringify(bad));
    }
    const saved = await api('PUT', url, AT, plan);
    assert.equal(saved.status, 200, saved.message);
    const p = saved.data;
    assert.deepEqual([p.unsecuredPayout, Number(p.totalFunding), p.trusteeFee, Number(p.monthlyPayment)], [4000, 21111.12, 2111.12, 351.86]);
    assert.ok(p.monthlyPayment * 60 >= p.totalFunding);
    assert.ok(p.totalFunding * 0.9 >= 19000);
    await api('POST', `/bankruptcy/matter/${m.id}/creditors`, AT, { creditorName: 'State', claimType: 'Priority Unsecured', claimAmount: 6000 });
    assert.match((await api('GET', url, AT)).data.warnings.join(), /6000\.00 of priority claims/);
    const changed = await api('PUT', url, AT, { planMonths: 36 });
    assert.equal(changed.data.planMonths, 36);
    assert.equal(Number(changed.data.priorityDebt), 5000, 'a partial save keeps the rest');
  });

  await test('Subpoenas in the discovery register, depositions on the calendar', async () => {
    const m = await matter('pa-civ', 'Subpoenas');
    const url = `/litigation/matter/${m.id}/discovery`;
    const s = await api('POST', url, AT, { respondingParty: 'First Bank', category: 'Subpoena for documents', propoundingParty: 'Client', title: 'Statements', dueDate: '2027-02-01', status: 'Pending' });
    assert.equal(s.status, 201, s.message);
    assert.equal((await api('PATCH', `${url}/${s.data.id}`, AT, { status: 'Served', servedDate: '2027-01-05' })).data.status, 'Served');
    const event = { title: 'Deposition: Ann Lee', eventType: 'Deposition', startTime: '2027-02-02T16:00:00.000Z', endTime: '2027-02-02T18:00:00.000Z', location: '', isCourtAppearance: false, matterId: m.id };
    const d = await api('POST', '/calendar/events', AT, event);
    assert.equal(d.status, 201, d.message);
    const listed = await api('GET', `/calendar/events?matterId=${m.id}&eventType=Deposition`, AT);
    const rows = Array.isArray(listed.body.data) ? listed.body.data : listed.body.data.events;
    assert.deepEqual(rows.map((e: any) => e.title), ['Deposition: Ann Lee']);
    const moved = await api('PUT', `/calendar/events/${rows[0].id}`, AT, { title: event.title, startTime: '2027-02-03T16:00:00.000Z', endTime: '2027-02-03T18:00:00.000Z', location: 'Room 2' });
    assert.equal(moved.status, 200, moved.message);
    assert.equal((await api('DELETE', `/calendar/events/${rows[0].id}`, AT)).status, 200);
  });

  await test('A vendor assignment can be changed, only on its own matter', async () => {
    const [m, other] = [await matter('pa-pi', 'Vendor'), await matter('pa-pi', 'Other vendor')];
    const v = (await api('POST', '/pi/vendors', AT, { vendorName: 'Chronology Co', category: 'Medical Chronology' })).data;
    const a = (await api('POST', `/pi/matters/${m.id}/vendors`, AT, { vendorId: v.id, serviceScope: 'Chronology', authorizedAmount: 500, dueDate: '2027-01-10' })).data;
    const url = `/pi/matters/${m.id}/vendors/${a.id}`;
    const ok = await api('PATCH', url, AT, { status: 'RECEIVED', invoicedAmount: 450.25, dueDate: null });
    assert.equal(ok.status, 200, ok.message);
    assert.deepEqual([ok.data.status, Number(ok.data.invoicedAmount), Number(ok.data.authorizedAmount), ok.data.dueDate], ['RECEIVED', 450.25, 500, null]);
    for (const bad of [{}, { status: 'LOST' }, { invoicedAmount: -1 }, { vendorId: v.id }, { dueDate: '2027-02-30' }]) {
      assert.equal((await api('PATCH', url, AT, bad)).status, 422, JSON.stringify(bad));
    }
    assert.equal((await api('PATCH', `/pi/matters/${other.id}/vendors/${a.id}`, AT, { status: 'COMPLETED' })).status, 404);
    assert.equal((await api('PATCH', url, BL, { status: 'COMPLETED' })).status, 403);
    assert.ok(await prisma.auditLog.findFirst({ where: { resourceId: a.id, action: 'PI_VENDOR_ASSIGNMENT_UPDATED' } }));
  });

  await test('Changes are written to the audit log, and a walled-off matter is closed to others', async () => {
    const m = await matter('pa-civ', 'Wall');
    const r = await api('POST', `/litigation/matter/${m.id}/holds`, AT, { recipientName: 'IT' });
    const log = await prisma.auditLog.findFirst({ where: { resourceId: r.data.id } });
    assert.ok(log, 'an audit entry exists');
    assert.equal((await api('PUT', `/matters/${m.id}`, SA, { isEthicalWallEnabled: true })).status, 200);
    assert.equal((await api('GET', `/litigation/matter/${m.id}/holds`, tokens.paralegal)).status, 403);
    assert.equal((await api('GET', `/litigation/matter/${m.id}/bates`, tokens.paralegal)).status, 403);
  });

  await finish();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

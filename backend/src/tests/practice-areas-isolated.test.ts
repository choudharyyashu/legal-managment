/**
 * Practice-area records, workflow stages and matter checklists on a real database and the real HTTP API.
 * Run with TEST_DATABASE_URL pointing at a local test database.
 */
import assert from 'node:assert/strict';
import { startIsolated } from './isolated-harness.js';

async function main() {
  const { prisma, api, tokens, users, newClient, newMatter, test, finish, run } = await startIsolated();
  const AT = tokens.attorney;
  const client = await newClient('Practice');
  const matter = (area: string, title: string) => newMatter(client.id, area, title);

  await test('Opening a practice screen saves nothing and invents nothing', async () => {
    const areas: [string, string, string, string[]][] = [
      ['pa-prob', 'probate', 'probateCase', ['beneficiaries', 'assets']],
      ['pa-civ', 'litigation', 'litigationCase', ['hearings', 'discovery', 'pleadings', 'trial-notebook']],
      ['pa-bk', 'bankruptcy', 'bankruptcyCase', ['creditors', 'schedules']],
      ['pa-imm', 'immigration', 'immigrationCase', ['receipts', 'parties']],
      ['pa-fam', 'family-law', 'familyLawCase', ['orders']],
      ['pa-crim', 'criminal', 'criminalCase', ['charges']],
      ['pa-app', 'appeals', 'appealsCase', []],
      ['pa-evict', 'evictions', 'evictionsCase', []],
    ];
    const known = new Set((await prisma.practiceArea.findMany()).map((a: any) => a.id));
    for (const [area, path, model, lists] of areas) {
      const m = await matter(known.has(area) ? area : 'pa-civ', `Empty ${path}`);
      const r = await api('GET', `/${path}/matter/${m.id}`, AT);
      assert.equal(r.status, 200, `${path}: ${r.message}`);
      assert.equal(r.body.data, null, path);
      for (const list of lists) assert.deepEqual((await api('GET', `/${path}/matter/${m.id}/${list}`, AT)).body.data, [], `${path}/${list}`);
      assert.equal(await (prisma as any)[model].count({ where: { matterId: m.id } }), 0, path);
    }
  });

  await test('Required facts are named, and wrong values are refused', async () => {
    const m = await matter('pa-prob', 'Required');
    const none = await api('POST', `/probate/matter/${m.id}`, AT, { status: 'Opened' });
    assert.equal(none.status, 400);
    assert.equal(none.code, 'REQUIRED_FIELDS_MISSING');
    for (const field of ['decedentName', 'dateOfDeath', 'hasWill']) assert.ok(none.message.includes(field), none.message);
    const good = { decedentName: 'Ann Lee', dateOfDeath: '2026-02-03', hasWill: false };
    for (const bad of [{ dateOfDeath: '2026-02-31' }, { dateOfDeath: '2999-01-01' }, { dateOfDeath: 'soon' }, { inventoryValue: -1 }, { inventoryValue: 'abc' }, { hasWill: 'maybe' }]) {
      const r = await api('POST', `/probate/matter/${m.id}`, AT, { ...good, ...bad });
      assert.equal(r.status, 400, JSON.stringify(bad));
    }
    assert.equal(await prisma.probateCase.count({ where: { matterId: m.id } }), 0);
    const early = await api('POST', `/probate/matter/${m.id}/beneficiaries`, AT, { name: 'Kim', relationship: 'Child' });
    assert.equal(early.status, 409);
    assert.equal(early.code, 'CASE_DETAILS_REQUIRED');

    assert.equal((await api('POST', `/probate/matter/${m.id}`, AT, good)).status, 200);
    const saved = await prisma.probateCase.findUniqueOrThrow({ where: { matterId: m.id } });
    assert.equal(saved.dateOfDeath.toISOString().slice(0, 10), '2026-02-03');
    assert.equal(saved.hasWill, false);
    assert.equal(saved.countyJurisdiction, null, 'no county may be filled in');
    assert.equal(saved.personalRepRole, null, 'no role may be filled in');
    assert.equal(saved.inventoryValue, null);
    assert.equal((await api('POST', `/probate/matter/${m.id}`, AT, { decedentName: '' })).status, 400, 'a required fact cannot be cleared');
    assert.equal((await api('POST', `/probate/matter/${m.id}`, AT, { notes: 'x' })).status, 200, 'later saves may be partial');
  });

  await test('Beneficiaries: correct, remove, shares over 100% are flagged, other matters are out of reach', async () => {
    const [a, b] = [await matter('pa-prob', 'Shares A'), await matter('pa-prob', 'Shares B')];
    for (const m of [a, b]) await api('POST', `/probate/matter/${m.id}`, AT, { decedentName: 'D', dateOfDeath: '2026-01-02', hasWill: true });
    const path = `/probate/matter/${a.id}/beneficiaries`;
    const one = await api('POST', path, AT, { name: 'Kim', relationship: 'Child', sharePercent: 60 });
    assert.equal(one.status, 201);
    assert.deepEqual(one.body.warnings, []);
    const two = await api('POST', path, AT, { name: 'Lou', relationship: 'Child', sharePercent: 50 });
    assert.equal(two.body.warnings[0].code, 'SHARES_EXCEED_100');
    assert.equal((await api('POST', path, AT, { name: 'Max', relationship: 'Child', sharePercent: 101 })).status, 400);
    assert.equal((await api('PATCH', `${path}/${two.data.id}`, AT, { sharePercent: 40 })).status, 200);
    assert.deepEqual((await api('GET', path, AT)).body.warnings, []);
    const cross = `/probate/matter/${b.id}/beneficiaries/${two.data.id}`;
    assert.equal((await api('PATCH', cross, AT, { sharePercent: 1 })).status, 404);
    assert.equal((await api('DELETE', cross, AT)).status, 404);
    assert.equal((await api('DELETE', `${path}/${two.data.id}`, tokens.billing)).status, 403);
    assert.equal((await api('DELETE', `${path}/${two.data.id}`, AT)).status, 200);
    const log: any = await prisma.auditLog.findFirstOrThrow({ where: { action: 'PROBATE_BENEFICIARY_DELETED', resourceId: two.data.id } });
    const details = typeof log.details === 'string' ? JSON.parse(log.details) : log.details;
    assert.equal(details.removed.name, 'Lou');
  });

  await test('Litigation: hearings, discovery, pleadings and notebook can be added, corrected and removed', async () => {
    const m = await matter('pa-civ', 'Lit');
    const bodies: Record<string, [any, any]> = {
      hearings: [{ hearingType: 'Motion', hearingDate: '2027-01-05T16:00:00Z' }, { status: 'Continued' }],
      discovery: [{ title: 'Set 1', category: 'Production', propoundingParty: 'Reyes', respondingParty: 'Hall', dueDate: '2027-02-01' }, { completedDate: '2027-01-20' }],
      pleadings: [{ title: 'Answer', pleadingType: 'Answer', filingParty: 'Hall' }, { filedDate: '2027-01-09' }],
      'trial-notebook': [{ section: 'Exhibits', title: 'Ex. 1' }, { orderIndex: 3 }],
    };
    for (const [path, [body, change]] of Object.entries(bodies)) {
      const base = `/litigation/matter/${m.id}/${path}`;
      const made = await api('POST', base, AT, body);
      assert.equal(made.status, 201, `${path}: ${made.message}`);
      const fixed = await api('PATCH', `${base}/${made.data.id}`, AT, change);
      assert.equal(fixed.status, 200, `${path}: ${fixed.message}`);
      const [key, value] = Object.entries(change)[0];
      assert.ok(String(fixed.data[key]).startsWith(String(value)), path);
      assert.equal((await api('DELETE', `${base}/${made.data.id}`, AT)).status, 200);
      assert.equal((await api('GET', base, AT)).data.length, 0);
    }
    const lit = await prisma.litigationCase.findUniqueOrThrow({ where: { matterId: m.id } });
    assert.equal(lit.courtName, null, 'no court may be filled in');
    assert.equal((await api('POST', `/litigation/matter/${m.id}/discovery`, AT, { title: 'x', category: 'y', dueDate: '2027-01-01' })).code, 'REQUIRED_FIELDS_MISSING');
  });

  await test('Bankruptcy: creditors map to schedules and the totals are added up from the entries', async () => {
    const m = await matter('pa-bk', 'Debtor');
    assert.equal((await api('POST', `/bankruptcy/matter/${m.id}/creditors`, AT, { creditorName: 'X', claimType: 'Secured', claimAmount: 1 })).code, 'CASE_DETAILS_REQUIRED');
    assert.equal((await api('POST', `/bankruptcy/matter/${m.id}`, AT, { chapter: 'Chapter 7' })).status, 200);
    const add = (claimType: string, claimAmount: number, more = {}) =>
      api('POST', `/bankruptcy/matter/${m.id}/creditors`, AT, { creditorName: `${claimType} ${claimAmount}`, claimType, claimAmount, ...more });
    await add('Secured', 1000.1);
    await add('Priority', 200.2);
    await add('Non-Priority General Unsecured', 30.3);
    await add('Unsecured Nonpriority', 3);
    await add('Secured', 9999, { isNoticeOnly: true });
    const s = (body: any) => api('POST', `/bankruptcy/matter/${m.id}/schedules`, AT, body);
    assert.equal((await s({ scheduleCode: 'A/B', description: 'Car', valueAmount: 5000, exemptAmount: 3000 })).status, 201);
    assert.equal((await s({ scheduleCode: 'A/B', description: 'Car', valueAmount: 50, exemptAmount: 51 })).status, 400);
    assert.equal((await s({ scheduleCode: 'Z', description: 'Car', valueAmount: 50 })).status, 400);
    const c = (await api('GET', `/bankruptcy/matter/${m.id}`, AT)).data;
    assert.deepEqual(c.recordedTotals, { secured: 1000.1, priority: 200.2, unsecured: 33.3, assets: 5000, exempt: 3000 });
    assert.equal(c.creditors.find((x: any) => x.claimType === 'Secured').scheduleCode, 'D');
    assert.equal(c.creditors.find((x: any) => x.claimType === 'Priority').scheduleCode, 'E/F');
    assert.equal(c.courtDistrict, null);
  });

  await test('Family, criminal, appeals, evictions and immigration store what is sent and nothing else', async () => {
    const m = await matter('pa-civ', 'Mixed');
    const url = (p: string) => `/${p}/matter/${m.id}`;
    assert.equal((await api('POST', url('criminal'), AT, { defendantName: 'Sam Hill' })).code, 'REQUIRED_FIELDS_MISSING');
    const crim = await api('POST', url('criminal'), AT, { defendantName: 'Sam Hill', custodyStatus: 'In Custody', status: 'Charged' });
    assert.equal(crim.data.courtJurisdiction, null);
    const charge = await api('POST', `${url('criminal')}/charges`, AT, { countNumber: 1, statuteCode: '76-6-404', chargeTitle: 'Theft', severityClass: 'Class A' });
    assert.equal(charge.data.plea, null, 'no plea may be filled in');
    assert.equal((await api('PATCH', `${url('criminal')}/charges/${charge.data.id}`, AT, { plea: 'No Contest' })).data.plea, 'No Contest');

    assert.equal((await api('POST', url('appeals'), AT, { notes: 'x' })).status, 400);
    assert.equal((await api('POST', url('appeals'), AT, { appellateCourt: 'Utah Supreme Court', status: 'Briefing', appellantRole: 'Appellee' })).status, 200);

    assert.equal((await api('POST', url('evictions'), AT, { outstandingBalance: 5 })).status, 400);
    assert.equal((await api('POST', `${url('evictions')}/closure-review`, AT, { judgmentAmount: 1, totalCollected: 1 })).code, 'CASE_DETAILS_REQUIRED');
    const ev = await api('POST', url('evictions'), AT, { propertyAddress: '9 Oak', tenantName: 'T', landlordName: 'L', monthlyRent: 900 });
    assert.equal(ev.data.noticeType, null);
    assert.equal(Number(ev.data.outstandingBalance), 0);

    assert.equal((await api('POST', url('family-law'), AT, { caseType: 'Adoption', monthlyAlimony: null })).status, 200);
    const order = await api('POST', `${url('family-law')}/orders`, AT, { orderTitle: 'Temp', orderType: 'Temporary Order' });
    assert.equal((await api('DELETE', `${url('family-law')}/orders/${order.data.id}`, AT)).status, 200);

    const number = `IOE${run}`;
    const receipt = { receiptNumber: number, formType: 'I-130', filingDate: '2026-05-01' };
    assert.equal((await api('POST', `${url('immigration')}/receipts`, AT, receipt)).status, 201);
    assert.equal((await api('POST', `${url('immigration')}/receipts`, AT, receipt)).code, 'DUPLICATE_RECORD');
    const party = await api('POST', `${url('immigration')}/parties`, AT, { name: 'P', relationshipRole: 'Petitioner' });
    assert.equal((await api('PATCH', `${url('immigration')}/parties/${party.data.id}`, AT, { phone: '801-555-0111' })).data.phone, '801-555-0111');
  });

  await test('Two first saves at once leave one case', async () => {
    const m = await matter('pa-fam', 'Race');
    const all = await Promise.all([1, 2, 3, 4].map((n) => api('POST', `/family-law/matter/${m.id}`, AT, { caseType: `Type ${n}` })));
    assert.ok(all.every((r) => r.status === 200), all.map((r) => r.message).join());
    assert.equal(await prisma.familyLawCase.count({ where: { matterId: m.id } }), 1);
  });

  // ---- Stages ----
  const stage = (area: string, order: number, items: string[], isActive = true) =>
    prisma.workflowStage.create({
      data: { id: `st-${run}-${area}-${order}`, practiceAreaId: area, stageName: `Stage ${order}`, stageCode: `T${order}`, stageOrder: 900 + order, requiredFields: items, autoTasks: [], isActive },
    });
  const s1 = await stage('pa-prob', 1, ['Will located', 'Heirs listed']);
  const s2 = await stage('pa-prob', 2, ['Notice sent']);
  const s3 = await stage('pa-prob', 3, []);
  const foreign = await stage('pa-fam', 1, []);
  const move = (id: string, currentStageId: string | null | undefined, status = 'Active') =>
    api('PATCH', `/matters/${id}/status`, AT, { status, ...(currentStageId === undefined ? {} : { currentStageId }) });
  const tick = (id: string, stageId: string, itemText: string, completed = true) =>
    api('POST', `/workflows/matters/${id}/checklist/toggle`, AT, { stageId, itemText, completed });
  const staged = async (title: string) => {
    const m = await matter('pa-prob', title);
    await prisma.matter.update({ where: { id: m.id }, data: { currentStageId: s1.id } });
    return m;
  };
  const stageOf = async (id: string) => (await prisma.matter.findUniqueOrThrow({ where: { id } })).currentStageId;

  await test('A stage is left only when its checklist is done, and every move is recorded', async () => {
    const m = await staged('Stages');
    const early = await move(m.id, s2.id);
    assert.equal(early.status, 409);
    assert.equal(early.code, 'STAGE_REQUIREMENTS_INCOMPLETE');
    assert.ok(early.message.includes('Will located') && early.message.includes('Heirs listed'));
    assert.equal(await stageOf(m.id), s1.id);

    const both = await Promise.all([tick(m.id, s1.id, 'Will located'), tick(m.id, s1.id, 'Heirs listed')]);
    assert.ok(both.every((r) => r.status === 200), both.map((r) => r.message).join());
    assert.equal((await move(m.id, s3.id)).code, 'STAGE_REQUIREMENTS_INCOMPLETE', 'a skipped stage still counts');
    assert.equal((await move(m.id, s2.id)).status, 200);
    const last = await prisma.matterStageHistory.findFirstOrThrow({ where: { matterId: m.id, toStageId: s2.id } });
    assert.equal(last.fromStageId, s1.id);
    assert.equal(last.transitionedByUserId, users.attorney);

    assert.equal((await move(m.id, s1.id)).status, 200, 'going back is a correction');
    assert.equal((await tick(m.id, s1.id, 'Will located', false)).status, 200);
    assert.equal((await move(m.id, s2.id)).status, 409, 'an item unticked after coming back counts as open again');
  });

  await test('Changing only the status keeps the stage', async () => {
    const m = await staged('Status only');
    assert.equal((await move(m.id, null, 'Trial Prep')).status, 200);
    assert.equal((await move(m.id, undefined, 'Active')).status, 200);
    assert.equal(await stageOf(m.id), s1.id);
  });

  await test('Unknown stages, other areas and unknown checklist items are refused', async () => {
    const m = await staged('Wrong');
    assert.equal((await move(m.id, foreign.id)).code, 'INVALID_STAGE');
    assert.equal((await move(m.id, 'nope')).code, 'INVALID_STAGE');
    assert.equal((await tick(m.id, foreign.id, 'x')).code, 'INVALID_STAGE');
    assert.equal((await tick(m.id, s1.id, 'Made up')).code, 'UNKNOWN_CHECKLIST_ITEM');
  });

  await test('A matter moved to another practice area starts that area\'s workflow', async () => {
    const m = await staged('Area change');
    const r = await api('PUT', `/matters/${m.id}`, AT, { practiceAreaId: 'pa-fam' });
    assert.equal(r.status, 200, r.message);
    const now = await prisma.matter.findUniqueOrThrow({ where: { id: m.id }, include: { currentStage: true } });
    assert.equal(now.currentStage?.practiceAreaId, 'pa-fam');
    assert.equal(await prisma.matterStageHistory.count({ where: { matterId: m.id, fromStageId: s1.id } }), 1);
  });

  await finish();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

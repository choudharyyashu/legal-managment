/** Intake parsing, conflict clearance and conversion rules, on a real isolated MySQL database over HTTP. */
import assert from 'assert';
import { startIsolated } from './isolated-harness.js';

async function main() {
  const { prisma, api, tokens, users, test, finish, run } = await startIsolated({ backgroundDrafts: true });
  const { attorney: AT, super_admin: SA, paralegal: PL } = tokens;

  let n = 0;
  const phone = () => `(801) 7${run.replace(/\D/g, '0').slice(0, 2).padEnd(2, '3')}-${String(1000 + ++n * 37)}`;
  const PI = {
    accidentDate: '2026-03-04',
    accidentType: 'Motor Vehicle Collision',
    accidentLocation: 'I-15 [exit 289], Lehi',
    incidentDescription: 'Rear-ended at a light [see photo 3]. Driver said "sorry {twice}".',
    insuranceCompany: 'Beehive Mutual',
    insuredName: 'Ronald Miller',
    claimNumber: 'BM-7781',
    policyNumber: 'P-100',
    adjusterName: 'Dana Holt',
    adjusterPhone: '(801) 555-0142',
    adjusterEmail: 'dana.holt@beehive.example',
    additionalNotes: 'Prefers text messages.',
  };
  const piText = (extra: object = {}) => `Client was hurt in a crash.\n\n[PI_INTAKE_DATA: ${JSON.stringify({ ...PI, ...extra })}]`;
  const intake = async (name: string, extra: any = {}) => {
    const r = await api('POST', '/intakes', AT, {
      prospectiveClient: `${name} ${run}`,
      email: `${name.toLowerCase().replace(/\W+/g, '.')}.${run}@iso-firm.example`,
      phone: phone(),
      practiceAreaId: 'pa-pi',
      adverseParties: `Adverse${++n} Party${run}, Pioneer${n} Logistics${run}, Inc.`,
      matterSummary: piText(),
      ...extra,
    });
    assert.equal(r.status, 201, r.message);
    return r.data.intake || r.data;
  };
  /** INT-27-0001 gets the stand-in matter INTAKE-27-0001. */
  const standIn = (i: { intakeNumber: string }) => i.intakeNumber.replace(/^INT-/, 'INTAKE-');
  const clear = (id: string, status = 'Review Completed') =>
    api('POST', `/intakes/${id}/clear-conflict`, AT, { status, notes: 'Reviewed every listed match.' });
  const convert = (id: string, extra: object = {}) =>
    api('POST', `/intakes/${id}/convert-matter`, AT, {
      responsibleAttorneyId: users.attorney,
      billingType: 'Contingency',
      contingencyPercentage: 33.33,
      ...extra,
    });
  const cleared = async (name: string, extra: any = {}) => {
    const i = await intake(name, extra);
    const r = await clear(i.id);
    assert.equal(r.status, 200, `${r.code} ${r.message}`);
    return i;
  };
  const row = (id: string) => prisma.intake.findUniqueOrThrow({ where: { id } });
  const waitFor = async <T>(read: () => Promise<T | null>, ms = 15000): Promise<T> => {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 150))) {
      const v = await read();
      if (v) return v;
    }
    throw new Error('Timed out waiting for a background record');
  };

  await test('questionnaire with brackets and quotes is read in full, and no raw JSON reaches client or matter', async () => {
    const i = await cleared('Parser Case');
    const r = await convert(i.id, { statuteOfLimitations: '2030-03-04' });
    assert.equal(r.status, 201, r.message);
    const m = await prisma.matter.findUniqueOrThrow({ where: { id: r.data.matter.id }, include: { client: true } });
    assert.equal(m.description, 'Client was hurt in a crash.');
    assert.ok(!/PI_INTAKE_DATA|\{/.test(m.client.notes || ''), m.client.notes || '');
    const inc = await prisma.incident.findFirstOrThrow({ where: { matterId: m.id } });
    assert.equal(inc.description, PI.incidentDescription);
    assert.equal(inc.incidentLocation, PI.accidentLocation);
    assert.equal(inc.incidentDate?.toISOString().slice(0, 10), '2026-03-04');
    const pol = await prisma.insurancePolicy.findMany({ where: { matterId: m.id } });
    assert.equal(pol.length, 1);
    assert.equal(pol[0].claimNumber, 'BM-7781');
    const parties = await prisma.relatedParty.findMany({ where: { matterId: m.id } });
    const insurer = parties.find((p) => p.name === 'Beehive Mutual');
    assert.equal(insurer?.roleId, 'insurer');
    assert.equal(insurer?.contactPerson, 'Dana Holt');
    assert.ok(parties.some((p) => /^Pioneer\d+ Logistics\w+ Inc\.$/.test(p.name)), parties.map((p) => p.name).join(' | '));
    assert.ok(!parties.some((p) => /^inc\.?$/i.test(p.name)));
    assert.equal(parties.length, 3);
  });

  await test('saving the incident again updates the policy instead of adding a second one', async () => {
    const i = await cleared('Policy Case');
    const m = (await convert(i.id)).data.matter;
    const r = await api('POST', `/pi/matters/${m.id}/incident`, AT, {
      accidentType: 'Motor Vehicle Collision',
      insurancePolicy: { coverageType: 'Liability', insuranceCompany: 'Beehive Mutual', policyLimits: '100/300' },
    });
    assert.ok(r.status < 300, `${r.status} ${r.message}`);
    const pol = await prisma.insurancePolicy.findMany({ where: { matterId: m.id } });
    assert.equal(pol.length, 1);
    assert.equal(pol[0].policyLimits, '100/300');
    assert.equal(pol[0].claimNumber, 'BM-7781', 'a blank answer must not erase the claim number');
  });

  await test('damaged questionnaire: text stays clean and the user is told', async () => {
    const i = await cleared('Damaged Case', { matterSummary: 'Fell on ice.\n\n[PI_INTAKE_DATA: {"accidentDate":"2026-0' });
    const r = await convert(i.id);
    assert.equal(r.status, 201, r.message);
    assert.equal(r.data.matter.description, 'Fell on ice.');
    assert.ok(r.data.warnings.some((w: any) => w.code === 'PI_QUESTIONNAIRE_UNREADABLE'));
  });

  await test('drafts made before conversion stay with the matter; no stand-in client or matter is left', async () => {
    const i = await intake('Placeholder Case');
    const stand = await waitFor(() => prisma.matter.findFirst({ where: { matterNumber: standIn(i) } }));
    await waitFor(() => prisma.documentDraft.findFirst({ where: { matterId: stand.id } }));
    assert.equal((await clear(i.id)).status, 200, 'the stand-in client must not count as a conflict with itself');
    const r = await convert(i.id);
    assert.equal(r.status, 201, r.message);
    assert.equal(r.data.matter.id, stand.id);
    assert.match(r.data.matter.matterNumber, /^\d\d-PI-\d+$/);
    const clients = await prisma.client.findMany({ where: { email: i.email } });
    assert.equal(clients.length, 1);
    assert.match(clients[0].clientNumber, /^CLI-\d+$/);
    assert.ok((await prisma.documentDraft.count({ where: { matterId: r.data.matter.id } })) > 0);
  });

  await test('converting under another client moves the drafts and retires the stand-in client', async () => {
    const other = await api('POST', '/clients', SA, { name: `Parent Co ${run}`, type: 'Organization', email: `parent.${run}@iso-firm.example`, phone: '801-444-9911', primaryContact: 'P' });
    const otherId = (other.data.client || other.data).id;
    const i = await intake('Other Client Case');
    const stand = await waitFor(() => prisma.matter.findFirst({ where: { matterNumber: standIn(i) } }));
    await waitFor(() => prisma.documentDraft.findFirst({ where: { matterId: stand.id } }));
    await clear(i.id);
    const r = await convert(i.id, { clientId: otherId });
    assert.equal(r.status, 201, r.message);
    assert.equal(await prisma.documentDraft.count({ where: { matterId: stand.id, NOT: { clientId: otherId } } }), 0);
    assert.equal((await prisma.client.findUniqueOrThrow({ where: { id: stand.clientId } })).status, 'Inactive');
  });

  await test('four conversions sent together open one client and one matter', async () => {
    const i = await cleared('Race Case');
    const rs = await Promise.all([1, 2, 3, 4].map(() => convert(i.id)));
    assert.equal(rs.filter((r) => r.status === 201).length, 1, rs.map((r) => `${r.status} ${r.code}`).join(', '));
    assert.ok(rs.filter((r) => r.status !== 201).every((r) => r.code === 'ALREADY_CONVERTED'));
    const ids = (await prisma.client.findMany({ where: { email: i.email }, select: { id: true } })).map((c) => c.id);
    assert.equal(ids.length, 1);
    assert.equal(await prisma.matter.count({ where: { clientId: ids[0] } }), 1);
  });

  await test('a failure half way leaves nothing behind, and the retry works', async () => {
    const i = await cleared('Rollback Case', { matterSummary: piText({ insuranceCompany: 'Blocked Mutual' }) });
    await waitFor(() => prisma.documentDraft.findFirst({ where: { matter: { matterNumber: standIn(i) } } }));
    const count = async () => [
      await prisma.client.count(),
      await prisma.matter.count(),
      await prisma.relatedParty.count({ where: { intakeId: i.id } }),
      await prisma.auditLog.count({ where: { resourceId: i.id, action: { startsWith: 'INTAKE_CONVERTED' } } }),
    ];
    const before = await count();
    // The policy is one of the last rows written, so this stops the conversion near its end.
    await prisma.$executeRawUnsafe("ALTER TABLE pi_insurance_policies ADD CONSTRAINT iso_block CHECK (insurance_company <> 'Blocked Mutual')");
    let failed;
    try {
      failed = await convert(i.id);
    } finally {
      await prisma.$executeRawUnsafe('ALTER TABLE pi_insurance_policies DROP CONSTRAINT iso_block');
    }
    assert.ok(failed.status >= 400, String(failed.status));
    assert.deepEqual(await count(), before);
    const r = await row(i.id);
    assert.deepEqual([r.convertedToClient, r.convertedClientId, r.convertedMatterId], [false, null, null]);
    assert.ok(await prisma.matter.findFirst({ where: { matterNumber: standIn(i) } }), 'stand-in matter must be unchanged');
    assert.equal((await convert(i.id)).status, 201);
  });

  await test('invalid lead attorney rolls the client back too', async () => {
    const i = await cleared('Bad Attorney Case');
    const r = await convert(i.id, { responsibleAttorneyId: users.paralegal });
    assert.equal(r.code, 'INVALID_ATTORNEY_ROLE');
    assert.equal((await row(i.id)).convertedClientId, null);
    assert.equal(await prisma.client.count({ where: { email: i.email, clientNumber: { startsWith: 'CLI-' } } }), 0);
  });

  await test('returning client is reused; a different person on the same email is never joined to that client', async () => {
    const first = await cleared('Return Case');
    const a = (await convert(first.id)).data.matter;
    const second = await intake('Return Case', { email: first.email, phone: first.phone, matterSummary: piText({ accidentDate: '2026-05-05' }) });
    assert.equal(second.conflictStatus, 'Conflict Identified');
    assert.equal((await clear(second.id)).status, 200);
    const b = await convert(second.id);
    assert.equal(b.status, 201, b.message);
    assert.equal(b.data.matter.clientId, a.clientId);
    assert.notEqual(b.data.matter.id, a.id, 'a new intake is a new matter even when the title is the same');
    const spouse = await intake('Spouse Case', { email: first.email });
    await clear(spouse.id);
    const refused = await convert(spouse.id);
    assert.deepEqual([refused.status, refused.code], [409, 'DUPLICATE_CLIENT_EMAIL']);
    assert.match(refused.message, /Return Case .*link the intake/);
    assert.equal((await row(spouse.id)).convertedToClient, false);
    // The open intake of the spouse does not stop staff from saving the client.
    const saved = await api('PUT', `/clients/${a.clientId}`, SA, { email: first.email });
    assert.ok(saved.status < 300, `${saved.status} ${saved.message}`);
    // With an email of their own they become a client of their own.
    assert.equal((await api('PUT', `/intakes/${spouse.id}`, AT, { email: `spouse.own.${run}@iso-firm.example` })).status, 200);
    await clear(spouse.id);
    const c = await convert(spouse.id);
    assert.equal(c.status, 201, c.message);
    assert.notEqual(c.data.matter.clientId, a.clientId);
    // Staff may still say that it is the same client.
    const third = await cleared('Return Case Jr', { email: first.email });
    const joined = await convert(third.id, { clientId: a.clientId });
    assert.equal(joined.data.matter?.clientId, a.clientId, joined.message);
  });

  await test('the drafts of someone who shares a client\'s email are not put under that client', async () => {
    const first = await cleared('Shared Mail');
    const a = (await convert(first.id)).data.matter;
    const other = await intake('Shared Mail Partner', { email: first.email });
    const stand = await waitFor(() => prisma.matter.findFirst({ where: { matterNumber: standIn(other) } }));
    assert.notEqual(stand.clientId, a.clientId);
  });

  await test('the same form sent twice is saved once; a new case of the same person is saved', async () => {
    const i = await intake('Sent Twice');
    const again = { prospectiveClient: i.prospectiveClient, email: i.email.toUpperCase(), phone: i.phone, practiceAreaId: 'pa-pi', adverseParties: i.adverseParties };
    const r = await api('POST', '/intakes', AT, { ...again, matterSummary: piText() });
    assert.deepEqual([r.status, r.code], [409, 'DUPLICATE_INTAKE']);
    assert.equal((await api('POST', '/intakes', AT, { ...again, matterSummary: piText({ accidentDate: '2026-06-06' }) })).status, 201);
  });

  await test('changing email, phone, contact or opposing party resets the clearance; other edits do not', async () => {
    const i = await cleared('Reset Case');
    const put = (body: object) => api('PUT', `/intakes/${i.id}`, AT, body);
    assert.equal((await put({ jurisdictionVenue: 'Utah Third District', phone: i.phone.replace(/\D/g, '') })).status, 200);
    assert.equal((await row(i.id)).conflictStatus, 'Review Completed', 'reformatting a phone number is not a change');
    for (const change of [
      { email: `new.${run}@iso-firm.example` },
      { phone: '(385) 222-7788' },
      { contactPerson: `Contact ${run}` },
      { adverseParties: `Someone Else ${run}` },
      { matterSummary: piText({ opposingParties: `Hidden Defendant ${run}` }) },
    ]) {
      assert.equal((await put(change)).status, 200);
      const r = await row(i.id);
      assert.deepEqual([r.conflictStatus, r.reviewedByUserId, r.reviewedAt], ['Not Started', null, null], JSON.stringify(change).slice(0, 60));
      assert.equal((await convert(i.id)).code, 'CONFLICT_NOT_CLEARED');
      const ok = await clear(i.id);
      assert.equal(ok.status, 200, `${ok.code} ${ok.message}`);
    }
  });

  await test('a source that cannot be read blocks the clearance and is named', async () => {
    const i = await intake('Unreadable Case');
    await prisma.$executeRawUnsafe('RENAME TABLE immigration_parties TO immigration_parties_away');
    let scan, blocked;
    try {
      scan = await api('POST', `/intakes/${i.id}/conflict-check`, AT, {});
      blocked = await clear(i.id);
    } finally {
      await prisma.$executeRawUnsafe('RENAME TABLE immigration_parties_away TO immigration_parties');
    }
    assert.equal(scan.data.scanComplete, false);
    assert.deepEqual(scan.data.incompleteCategories, ['ImmigrationParties']);
    assert.equal(blocked.code, 'CONFLICT_SCAN_INCOMPLETE');
    assert.equal((await clear(i.id)).status, 200);
  });

  await test('a match that appeared after the last search must be reviewed before clearing', async () => {
    const i = await intake('Late Match Case');
    const late = await intake('Late Rival Case', { adverseParties: `Late Match Case ${run}` });
    const first = await clear(i.id);
    assert.equal(first.code, 'CONFLICT_REVIEW_OUTDATED');
    assert.equal((await row(i.id)).conflictStatus, 'Conflict Identified');
    assert.ok(await prisma.conflictSearchLog.findFirst({ where: { intakeId: i.id, matchedRecordId: late.id } }));
    assert.equal((await clear(i.id)).status, 200);
  });

  await test('search finds a match beyond the first 500 rows', async () => {
    await prisma.client.createMany({
      data: Array.from({ length: 620 }, (_, k) => ({
        id: `0000${String(k).padStart(4, '0')}-0000-4000-8000-${run}000000`,
        clientNumber: `BULK-${run}-${k}`,
        name: `Bulk ${run} ${k}`,
        email: `bulk${k}.${run}@iso-firm.example`,
        phone: `(385) 9${String(k).padStart(2, '0').slice(-2)}-4321`,
        clientType: 'Individual',
      })),
    });
    await prisma.client.create({
      data: { id: `ffffffff-0000-4000-8000-${run}000000`, clientNumber: `LAST-${run}`, name: `Last ${run}`, email: `last.${run}@iso-firm.example`, phone: '+1 (435) 616-4321', clientType: 'Individual' },
    });
    const i = await intake('Far Row Case', { phone: '1.435.616.4321' });
    const scan = await api('POST', `/intakes/${i.id}/conflict-check`, AT, {});
    assert.ok(scan.data.matches.some((m: any) => m.recordCode === `LAST-${run}`), 'phone match on the last row');
    assert.equal(scan.data.scanComplete, true);
  });

  await test('searching again after conversion keeps the recorded review', async () => {
    const i = await cleared('Rescan Case');
    await convert(i.id);
    const scan = await api('POST', `/intakes/${i.id}/conflict-check`, AT, {});
    assert.equal(scan.status, 200);
    assert.ok(!scan.data.matches.some((m: any) => ['Client', 'Matter'].includes(m.entityType)), 'its own client and matter are not conflicts');
    const r = await row(i.id);
    assert.deepEqual([r.conflictStatus, r.reviewedByUserId], ['Review Completed', users.attorney]);
  });

  await test('paralegal cannot clear; deactivated reviewer cannot clear', async () => {
    const i = await intake('Reviewer Case');
    assert.equal((await api('POST', `/intakes/${i.id}/clear-conflict`, PL, { status: 'Cleared', notes: 'ok ok' })).status, 403);
    await prisma.user.update({ where: { id: users.attorney }, data: { status: 'Inactive' } });
    let r;
    try {
      r = await clear(i.id);
    } finally {
      await prisma.user.update({ where: { id: users.attorney }, data: { status: 'Active' } });
    }
    assert.ok([401, 403].includes(r.status), String(r.status));
    assert.equal((await row(i.id)).reviewedByUserId, null);
  });

  await test('dates and fee terms are checked', async () => {
    const i = await cleared('Validation Case');
    assert.equal((await convert(i.id, { statuteOfLimitations: 'next spring' })).status, 422);
    assert.equal((await convert(i.id, { contingencyPercentage: null })).status, 422);
    assert.equal((await convert(i.id, { billingType: 'Hourly' })).status, 422);
    assert.equal((await convert(i.id, { statuteOfLimitations: '2026-03-01' })).code, 'INVALID_STATUTE_OF_LIMITATIONS');
    const r = await convert(i.id, { statuteOfLimitations: '' });
    assert.equal(r.status, 201, r.message);
    assert.ok(r.data.warnings.some((w: any) => w.code === 'STATUTE_OF_LIMITATIONS_MISSING'));
  });

  await finish();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

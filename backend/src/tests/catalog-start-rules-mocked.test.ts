/** MOCKED: what starts each of the 300 documents. No database and no files: drafting itself is replaced by a recorder. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

delete process.env.DOCUMENT_DATE_TRIGGERS;

async function main() {
  const { prisma } = await import('../config/database.js');
  const { AutomationCatalogService: Catalog } = await import('../modules/documents/catalog/automation-catalog.service.js');
  const { AutoDraftService } = await import('../modules/documents/events/auto-draft.service.js');
  const { CatalogEventRegistry, toCatalogEventKey } = await import('../modules/documents/events/catalog-event-registry.js');
  const rules = await import('../modules/documents/events/catalog-start-rules.js');
  const { RecordTriggers } = await import('../modules/documents/events/catalog-record-triggers.js');
  const { CatalogDateTriggers, readDateSettings } = await import('../modules/documents/events/catalog-date-triggers.js');
  const { MatterStepsService } = await import('../modules/documents/events/matter-steps.service.js');
  const { MatterService } = await import('../modules/matters/matter.service.js');
  const { hearings, serviceParties, litigationCases } = await import('../modules/litigation/litigation.service.js');
  const db = prisma as any;
  const items = Catalog.loadCatalog().items;
  let passed = 0;
  const test = async (name: string, run: () => Promise<void> | void) => {
    await run();
    console.log(`PASS ${++passed}: ${name}`);
  };
  const settle = () => new Promise((done) => setTimeout(done, 40));

  // ---- Stand-ins ----
  let area = 'pa-civ';
  let drafts: any[] = [];
  let audits: any[] = [];
  let started: string[] = [];
  const attorney: any = { id: 'a1', role: 'attorney', email: 'a@example.com', permissions: ['documents:upload', 'documents:approve'] };
  const paralegal: any = { id: 'p1', role: 'paralegal', email: 'p@example.com', permissions: ['documents:upload'] };
  const reset = (practiceArea = 'pa-civ') => { area = practiceArea; drafts = []; audits = []; started = []; };
  (MatterService as any).getMatterByIdOrNumber = async (id: string) => ({ id, practiceAreaId: area });
  (Catalog as any).triggerAutomation = async (catalogId: string, matterId: string) => {
    started.push(catalogId);
    const draft = { id: `d${started.length}`, draftCode: `DRF-${started.length}`, title: catalogId, matterId, templateCode: catalogId, status: 'Draft', createdAt: new Date() };
    drafts.push(draft);
    return { draft, isDuplicate: false };
  };
  db.documentDraft.findFirst = async ({ where }: any) =>
    drafts.find((d) => {
      if (d.matterId !== where.matterId || d.templateCode !== where.template.templateCode) return false;
      if (where.status && !where.status.in.includes(d.status)) return false;
      return !where.OR || where.OR.some((o: any) => (o.createdAt ? d.createdAt >= o.createdAt.gte : o.status.in.includes(d.status)));
    }) || null;
  db.documentDraft.findMany = async () => drafts.map((d) => ({ ...d, template: { templateCode: d.templateCode } }));
  db.auditLog.create = async ({ data }: any) => { audits.push(data); return data; };
  db.matter.findUnique = async () => ({ client: { name: 'Jane Doe' }, responsibleAttorney: { ...attorney, status: 'Active' } });
  db.matter.findFirst = async () => ({ id: 'm1' });
  db.relatedParty.findMany = async () => [{ name: 'Acme Freight LLC' }];
  AutoDraftService.initSubscriptions();

  const src = path.resolve(process.cwd(), 'src', 'modules');
  const files = (fs.readdirSync(src, { recursive: true }) as string[]).filter((f) => f.endsWith('.ts'));
  const source = files.filter((f) => !/catalog-(start-rules|event-registry)|event\.(types|controller)/.test(f)).map((f) => fs.readFileSync(path.join(src, f), 'utf8')).join('\n');

  await test('all 300 documents have exactly one kind of start, and every rule names a real document', () => {
    assert.equal(items.length, 300);
    const known = new Set(items.map((i) => i.catalogId));
    const count: Record<string, number> = { BUILT_IN: 0, RECORD: 0, DATE: 0, STEP: 0 };
    for (const i of items) count[rules.startKind(i.catalogId)]++;
    for (const id of [...rules.BUILT_IN_IDS, ...Object.keys(rules.DATE_RULES), ...rules.RECORD_RULES.map((r) => r.id)]) assert.ok(known.has(id), id);
    const both = [...new Set(rules.RECORD_RULES.map((r) => r.id))].filter((id) => rules.BUILT_IN_IDS.has(id) || rules.DATE_RULES[id]);
    assert.deepEqual(both, []);
    const attorneySteps = items.filter((i) => rules.needsAttorney(i.catalogId)).length;
    console.log('   kinds:', JSON.stringify({ ...count, attorneyDecisions: attorneySteps }));
  });

  await test('every record the rules listen to is reported by a service, and every built-in event is sent by one', async () => {
    const stores = [...source.matchAll(/new (?:Case|Entry)Store\([\s\S]{0,60}?model: '(\w+)'/g)].map((m) => m[1]);
    const direct = [...source.matchAll(/RecordTriggers\.saved\(\s*'(\w+)'/g)].map((m) => m[1]);
    const renamed = [...source.matchAll(/this\.correct\('(\w+)'/g)].map((m) => m[1]);
    const reported = new Set([...stores, ...direct, ...renamed, 'task']);
    for (const r of rules.RECORD_RULES) assert.ok(reported.has(r.model) || source.includes(`saved('${r.model}'`), `${r.id}: nobody reports ${r.model}`);
    const { DOCUMENT_EVENT } = await import('../modules/documents/events/event.types.js');
    const sent = (id: string) => {
      const item = items.find((i) => i.catalogId === id)!;
      if (source.includes(`'${toCatalogEventKey(item.trigger)}'`)) return true;
      return Object.entries(DOCUMENT_EVENT).some(
        ([key, value]) => source.includes(`DOCUMENT_EVENT.${key}`) && CatalogEventRegistry.findMatchingCatalogItems(value as string).some((i) => i.catalogId === id)
      );
    };
    // Drafted inside the accident, provider and lien payment handlers, not by a catalog event.
    const handledDirectly = new Set(['CAT-096', 'CAT-112', 'CAT-146']);
    for (const id of handledDirectly) assert.ok(source.includes(`'${id}'`), id);
    for (const key of ['PI_PROVIDER_ADDED', 'PI_LIEN_PAID']) assert.ok(new RegExp(`emitAsync\\(\\s*DOCUMENT_EVENT\\.${key}`).test(source), key);
    for (const id of rules.BUILT_IN_IDS) assert.ok(handledDirectly.has(id) || sent(id), `${id} is never sent`);
  });

  await test('a real save goes through the bus to one draft; saving again or another value adds none', async () => {
    reset();
    const parent = { id: 'c1', matterId: 'm1' };
    (litigationCases as any).get = async () => parent;
    (litigationCases as any).forEntry = async () => parent;
    let row: any;
    db.litigationServiceParty.create = async ({ data }: any) => (row = { id: 's1', status: 'Pending', ...data });
    db.litigationServiceParty.findFirst = async () => row;
    db.litigationServiceParty.update = async ({ data }: any) => (row = { ...row, ...data });
    await serviceParties.create('m1', { partyName: 'Acme Freight LLC' }, attorney);
    await settle();
    assert.deepEqual(started, ['CAT-043']);
    await serviceParties.update('m1', 's1', { attemptsCount: 1, status: 'Attempted' }, attorney);
    await settle();
    assert.deepEqual(started, ['CAT-043', 'CAT-045']);
    await serviceParties.update('m1', 's1', { notes: 'gate locked' }, attorney);
    await settle();
    assert.deepEqual(started, ['CAT-043', 'CAT-045']);
    void hearings;
  });

  await test('a document of another practice area is never started', async () => {
    reset('pa-fam');
    const soon = new Date(Date.now() + 9e8);
    RecordTriggers.saved('calendarEvent', { matterId: 'm1', before: null, after: { eventType: 'Mediation', title: 'Mediation', startTime: soon } }, attorney);
    await settle();
    assert.deepEqual(started.sort(), ['CAT-014', 'CAT-258']); // not CAT-089 of civil litigation
    const terms = (pa: string) => CatalogEventRegistry.findMatchingCatalogItems('Settlement terms authorized', pa).map((i) => i.catalogId);
    assert.deepEqual([terms('pa-fam'), terms('pa-civ'), terms('pa-crim')], [['CAT-259'], ['CAT-090'], []]);
    assert.deepEqual(CatalogEventRegistry.findMatchingCatalogItems('Matter opened', 'pa-evict').map((i) => i.catalogId), ['CAT-010', 'CAT-291']);
    reset('pa-fam');
    RecordTriggers.saved('calendarEvent', { matterId: 'm1', before: null, after: { eventType: 'Hearing', title: 'x', startTime: new Date('2020-01-01') } }, attorney);
    await settle();
    assert.deepEqual(started, []); // a past event needs no preparation
  });

  await test('finished drafts: once-only documents stay single, repeatable ones may start again', async () => {
    reset('pa-crim');
    const offer = () => RecordTriggers.saved('criminalPleaOffer', { matterId: 'm1', before: null, after: { offerTerms: 'x' } }, attorney);
    const opened = () => AutoDraftService.handleCatalogEvent('catalog.criminal_matter_opened', { matterId: 'm1' }, attorney);
    offer(); await settle(); offer(); await settle();
    await opened(); await opened();
    assert.deepEqual(started, ['CAT-274', 'CAT-266']);
    drafts.forEach((d) => (d.status = 'Approved'));
    offer(); await settle(); await opened();
    assert.deepEqual(started, ['CAT-274', 'CAT-266', 'CAT-274']);
  });

  await test('incoming discovery and motions need a known party; the side is never guessed', async () => {
    const off = (r: any) => rules.rulesSetOff('discoveryRequest', null, r, { clientName: 'Jane Doe', opposingNames: ['Acme Freight LLC'] }).map((x) => x.id);
    assert.deepEqual(off({ category: 'Interrogatories', propoundingParty: 'Acme Freight LLC', respondingParty: 'Plaintiff' }), ['CAT-061']);
    assert.deepEqual(off({ category: 'Production', propoundingParty: 'Defendant', respondingParty: 'Jane Doe (Plaintiff)' }), ['CAT-062']);
    assert.deepEqual(off({ category: 'Interrogatories', propoundingParty: 'Jane Doe', respondingParty: 'Acme Freight LLC' }), []);
    assert.deepEqual(off({ category: 'Interrogatories', propoundingParty: 'Defendant', respondingParty: 'Plaintiff' }), []);
    reset();
    RecordTriggers.saved('pleadingRecord', { matterId: 'm1', before: null, after: { pleadingType: 'Motion', filingParty: 'Acme Freight LLC', status: 'Filed' } }, attorney);
    await settle();
    assert.deepEqual(started, ['CAT-084']);
  });

  await test('field rules: first true value, real changes, look-alikes', () => {
    const off = (model: string, before: any, after: any, ctx?: any) => rules.rulesSetOff(model, before, after, ctx).map((r) => r.id);
    assert.deepEqual(off('bankruptcyCase', { chapter: 'Chapter 7' }, { chapter: 'Chapter 7', meeting341Date: new Date() }), ['CAT-179']);
    assert.deepEqual(off('immigrationCase', null, { visaCategory: 'Non-Immigrant Employment' }), ['CAT-190', 'CAT-191', 'CAT-202']);
    assert.deepEqual(off('immigrationCase', null, { visaCategory: 'Employment-Based' }), ['CAT-190', 'CAT-191', 'CAT-203']);
    assert.deepEqual(off('immigrationCase', null, { visaCategory: 'Humanitarian / Asylum' }), ['CAT-191']);
    const { Prisma } = require('@prisma/client');
    const plan = { planMonths: 60, priorityDebt: new Prisma.Decimal('10.00') };
    assert.deepEqual(off('bankruptcyChapter13Plan', plan, { ...plan, priorityDebt: new Prisma.Decimal(10), notes: 'x' }), []);
    assert.deepEqual(off('bankruptcyChapter13Plan', plan, { ...plan, planMonths: 48 }), ['CAT-172']);
    assert.deepEqual(off('insurancePolicy', null, { coverageType: '3rd Party Bodily Injury Liability (Defendant)', policyNumber: '1', policyLimits: '2' }), ['CAT-102']);
    assert.ok(off('insurancePolicy', null, { coverageType: '1st Party Underinsured Motorist (UIM)' }).includes('CAT-097'));
    assert.deepEqual(off('relatedParty', null, { roleId: 'expert_witness', roleLabel: 'Expert Witness' }), []);
    assert.deepEqual(off('matter', { status: 'Active', billingType: 'Hourly' }, { status: 'Concluded', billingType: 'Hourly' }), ['CAT-185', 'CAT-265']);
    assert.deepEqual(off('pleadingRecord', null, { pleadingType: 'Complaint', status: 'Draft', filingParty: 'Acme Freight LLC' }, { opposingNames: ['Acme Freight LLC'] }), []);
  });

  await test('tasks: office work starts by name or number, review tasks and legal decisions do not', async () => {
    reset();
    const add = async (title: string) => { RecordTriggers.taskAdded({ matterId: 'm1', title }, paralegal); await settle(); };
    await add('Evidence collection instructions');
    await add('Prepare deposition topics, see CAT-055');
    await add('Complaint');
    await add('File it: CAT-040');
    await add('Review Document Draft: Witness interview questionnaire (CAT-036)');
    await add('Call the client');
    assert.deepEqual(started, ['CAT-035', 'CAT-055']);
  });

  await test('steps: listed for the area, recorded in the audit log, legal decisions by attorneys only', async () => {
    reset('pa-app');
    const list = await MatterStepsService.list('m1', paralegal);
    assert.equal(list.length, 40);
    const notice = list.find((s) => s.catalogId === 'CAT-282')!;
    assert.deepEqual([notice.kind, notice.needsAttorney, notice.canRecord], ['STEP', true, false]);
    assert.equal(list.find((s) => s.catalogId === 'CAT-013')!.switchedOn, false);
    await assert.rejects(MatterStepsService.record({ matterId: 'm1', catalogId: 'CAT-282' }, paralegal), /attorney must record/);
    await assert.rejects(MatterStepsService.record({ matterId: 'm1', catalogId: 'CAT-040' }, attorney), /practice area/);
    assert.deepEqual([started.length, audits.length], [0, 0]);
    const done = await MatterStepsService.record({ matterId: 'm1', catalogId: 'CAT-282', note: 'Client agreed' }, attorney);
    assert.equal(done.created?.templateCode, 'CAT-282');
    assert.equal(audits.find((a) => a.action === 'DOCUMENT_STEP_RECORDED')?.userId, 'a1');
  });

  await test('dates: off by default, wrong settings left off, one draft per due date', async () => {
    assert.equal(readDateSettings('').size, 0);
    assert.deepEqual([...readDateSettings('CAT-117, cat-219:90, CAT-013, CAT-040, x')], [['CAT-117', 0], ['CAT-219', 90]]);
    reset('pa-pi');
    const due = new Date(Date.now() - 5 * 86_400_000);
    db.medicalRecordRequest.findMany = async () => [{ matterId: 'm1', requestDueDate: due }, { matterId: 'm1', requestDueDate: due }];
    const run = () => CatalogDateTriggers.run(new Date(), readDateSettings('CAT-117'));
    assert.deepEqual(await run(), { created: 1, failed: 0 });
    drafts[0].status = 'Sent';
    assert.deepEqual(await run(), { created: 0, failed: 0 });
    drafts[0].createdAt = new Date(due.getTime() - 1e9); // that reminder answered an older date
    assert.deepEqual(await run(), { created: 1, failed: 0 });
    reset('pa-pi');
    db.medicalRecordRequest.findMany = async () => Array.from({ length: 30 }, (_, i) => ({ matterId: `m${i}`, requestDueDate: due }));
    assert.equal((await run()).created, 10);
  });

  await test('a failing lookup never breaks the save', async () => {
    reset();
    db.relatedParty.findMany = async () => { throw new Error('table missing'); };
    RecordTriggers.saved('pleadingRecord', { matterId: 'm1', before: null, after: { pleadingType: 'Motion' } }, attorney);
    await settle();
    assert.deepEqual(started, []);
  });

  console.log(`ALL ${passed} PASS`);
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });

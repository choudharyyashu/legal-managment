/**
 * Comparing two drafts shows every difference between the two documents, for templates that list few fields as well.
 * No database: the records are held in memory and the address leads nowhere.
 * Run: npx tsx src/tests/draft-comparison.test.ts
 */
import assert from 'assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

const templateFile = path.resolve('storage/templates/CAT-143/template_CAT-143_v1.0.docx');
const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'legalpro-compare-'));
process.env.DATABASE_URL = 'mysql://none:none@127.0.0.1:1/none';
process.env.STORAGE_ROOT = storage;
process.env.NODE_ENV = 'test';

async function main() {
  const { prisma } = await import('../config/database.js');
  const { DraftService } = await import('../modules/documents/drafts/draft.service.js');
  const { RegenerationService } = await import('../modules/documents/regeneration/regeneration.service.js');
  const { diffDrafts } = await import('../modules/documents/regeneration/draft-diff.js');
  const db = prisma as any;
  const user: any = { id: 'u1', name: 'Test Admin', email: 'admin@example.com', role: 'super_admin', permissions: [] };

  const templateKey = 'templates/CAT-143/template_CAT-143_v1.0.docx';
  fs.mkdirSync(path.dirname(path.join(storage, templateKey)), { recursive: true });
  fs.copyFileSync(templateFile, path.join(storage, templateKey));

  // As on the live site: the template lists only general fields, none of the amounts.
  const fieldMappings = [['Client', 'Name'], ['Matter', 'Title'], ['Matter', 'MatterNumber'], ['Attorney', 'Name']].map(([entity, field]) => ({
    placeholderTag: `{{${entity}.${field}}}`, sourceEntity: entity, sourceField: field[0].toLowerCase() + field.slice(1), formattingRule: 'NONE', isRequired: false,
  }));
  const version = { id: 'v1', versionNumber: 'v1.0', status: 'Published', docxStorageKey: templateKey, fieldMappings };
  const template = { id: 't1', templateCode: 'CAT-143', templateName: 'Settlement disbursement statement', isActive: true, practiceAreaId: 'pa-pi', versions: [version] };
  const settlement = (n: number, liens: number) => ({
    id: `sv${n}`, versionNumber: n, grossSettlementAmount: 100000, contingencyFeePercentage: 30, calculatedAttorneyFee: 30000,
    totalLitigationCosts: 3000, totalMedicalLiens: liens, totalClientAdvances: 0, otherDeductions: 0,
    netClientRecovery: 67000 - liens, versionStatus: 'DRAFT', notes: '',
  });
  const lien = (payoff: number, name = 'TEST Health Plan') => ({ lienholderName: name, assertedAmount: 10000, negotiatedAmount: payoff, finalPayoffAmount: payoff, status: 'WRITTEN_PAYOFF_CONFIRMED' });
  const matter: any = {
    id: 'm1', matterNumber: '26-PI-9999', title: 'TEST Client v. TEST Driver', status: 'Active', clientId: 'c1', practiceAreaId: 'pa-pi',
    billingType: 'Contingency', contingencyPercentage: 30, staffAssignments: [], relatedParties: [], tasks: [], invoices: [],
    client: { id: 'c1', clientNumber: 'CLI-9999', name: 'TEST Client', email: 'client@example.com' },
    practiceArea: { id: 'pa-pi', name: 'Personal Injury', code: 'PI' },
    responsibleAttorneyId: 'a1', responsibleAttorney: { id: 'a1', name: 'TEST Attorney', email: 'attorney@example.com' },
    expenses: [
      { expenseCode: 'E1', description: 'TEST Court Clerk', category: 'Court Filing Fee', amount: 400, status: 'Unbilled' },
      { expenseCode: 'E2', description: 'TEST Records Service', category: 'Medical Records Retrieval', amount: 600, status: 'Unbilled' },
      { expenseCode: 'E3', description: 'TEST Expert', category: 'Expert Witness Fee', amount: 2000, status: 'Unbilled' },
    ],
    liens: [lien(7000)],
    settlementDisbursements: [{ id: 'd1', settlementTitle: 'TEST settlement', status: 'DRAFT', versions: [settlement(1, 7000)] }],
  };

  // The records in memory. JSON is copied on the way in and out, as a database would.
  const drafts = new Map<string, any>();
  const copy = (x: any) => (x ? { ...x, missingFieldsFlags: JSON.parse(JSON.stringify(x.missingFieldsFlags)), template, templateVersion: version, matter, client: matter.client } : null);
  const change = (id: string, data: any) => copy(drafts.set(id, { ...drafts.get(id), ...data, updatedAt: new Date() }).get(id));
  db.matter.findFirst = db.matter.findUnique = async () => matter;
  db.documentTemplate.findFirst = async () => template;
  db.auditLog.create = async () => ({});
  Object.assign(db.documentDraft, {
    findMany: async () => [...drafts.values()].map(copy),
    findFirst: async ({ where }: any) => (where.id ? copy(drafts.get(where.id)) : null),
    findUnique: async ({ where }: any) => copy(drafts.get(where.id)),
    create: async ({ data }: any) => {
      const id = `draft-${drafts.size + 1}`;
      drafts.set(id, { id, createdAt: new Date(), updatedAt: new Date(), finalDocumentId: null, ...data });
      return copy(drafts.get(id));
    },
    update: async ({ where, data }: any) => change(where.id, data),
    updateMany: async ({ where, data }: any) => (change(where.id, data), { count: 1 }),
  });
  db.$queryRaw = async () => [{ client_id: 'c1' }];
  db.$transaction = async (work: any) => work(db);

  const make = async (n: number) => (await DraftService.generateDraft(
    { matterId: 'm1', templateId: 't1', allowIncomplete: true, initialStatus: 'Draft', customOverrides: { settlementVersionNumber: n } } as any, user, {}, true)).id;
  const compare = (a: string, b: string) => RegenerationService.compareVersions(a, b, user);
  const change2 = (c: any, field: string) => { const x = c.changedFields.find((f: any) => f.field === `{{${field}}}`); return x && [x.previousValue, x.currentValue]; };
  const texts = (c: any) => c.changedFields.filter((f: any) => f.field === 'Document text').map((f: any) => f.previousValue ?? f.currentValue);
  const files = () => fs.readdirSync(storage, { recursive: true }).map(String).sort();
  const keepOnly = (id: string, types: string[]) => change(id, { missingFieldsFlags: drafts.get(id).missingFieldsFlags.filter((f: any) => types.includes(f.type)) });
  const loseFile = (id: string) => fs.rmSync(path.join(storage, drafts.get(id).docxStorageKey));

  let passed = 0;
  const test = async (name: string, run: () => unknown) => { await run(); passed += 1; console.log(`ok   ${name}`); };

  const first = await make(1);
  matter.liens = [lien(6500)];
  matter.settlementDisbursements[0].versions = [settlement(2, 6500), settlement(1, 7000)];
  const second = await make(2);

  await test('Statements of $60,000 and $60,500 differ in the lien and in the client\'s net amount', async () => {
    const c = await compare(first, second);
    assert.deepEqual(change2(c, 'Settlement.NetClientRecoveryFormatted'), ['$60,000.00', '$60,500.00']);
    assert.deepEqual(change2(c, 'Settlement.TotalLiensFormatted'), ['$7,000.00', '$6,500.00']);
    assert.equal(change2(c, 'Settlement.GrossRecoveryFormatted'), undefined, 'what did not change is not listed');
    assert.equal(c.recommendation, 'SAFE_TO_ACCEPT');
    assert.deepEqual(change2(c, 'Settlement.VersionNumber'), [1, 2]);
    assert.deepEqual([c.changedFieldsCount, texts(c)], [3, []], 'the three values account for every changed line');
  });

  await test('The same is found for older drafts that kept neither their values nor their file, and nothing is written', async () => {
    const [a, b] = [await make(1), await make(2)];
    for (const id of [a, b]) { keepOnly(id, ['DRAFT_INPUTS']); loseFile(id); }
    const before = files();
    const c = await compare(a, b);
    assert.deepEqual(change2(c, 'Settlement.NetClientRecoveryFormatted'), ['$60,000.00', '$60,500.00']);
    assert.deepEqual(files(), before);
  });

  await test('The same document made on another day has no changes', async () => {
    const [a, b] = [await make(2), await make(2)];
    const c0 = await compare(a, b);
    assert.deepEqual([c0.changedFields, c0.recommendation], [[], 'NO_CHANGES_DETECTED']);
    for (const id of [a, b]) { keepOnly(id, ['DRAFT_INPUTS']); loseFile(id); }
    change(a, { createdAt: new Date('2026-12-01T12:00:00Z') });
    change(b, { createdAt: new Date('2026-12-20T12:00:00Z') });
    const c = await compare(a, b);
    assert.deepEqual([c.changedFields, c.recommendation], [[], 'NO_CHANGES_DETECTED']);
  });

  await test('A changed row of a list is shown even when every total stays the same', async () => {
    const a = await make(2);
    matter.liens = [lien(6500, 'TEST Other Plan')];
    const c = await compare(a, await make(2));
    matter.liens = [lien(6500)];
    const found = texts(c);
    assert.ok(found.some((t: string) => t.includes('TEST Health Plan')) && found.some((t: string) => t.includes('TEST Other Plan')), JSON.stringify(c.changedFields));
    assert.equal(c.recommendation, 'SAFE_TO_ACCEPT');
  });

  await test('A record changed after the draft was made is shown with the value the draft printed', async () => {
    const a = await make(2);
    matter.responsibleAttorney.name = 'TEST New Attorney';
    const b = await make(2);
    assert.deepEqual(change2(await compare(a, b), 'Attorney.Name'), ['TEST Attorney', 'TEST New Attorney']);
    // A draft that kept its file but not this value.
    for (const id of [a, b]) keepOnly(id, ['DRAFT_INPUTS', 'KEPT_FILE']);
    assert.ok(texts(await compare(a, b)).some((t: string) => t.includes('TEST New Attorney')));
    matter.responsibleAttorney.name = 'TEST Attorney';
  });

  await test('A line is left out only when the listed values account for it exactly', () => {
    const side = (values: Record<string, any>, text: string[] | null) => ({ value: (t: string) => values[t], text });
    const tags = ['N', 'Net', 'Gone'].map((tag) => ({ tag, sourceEntity: 'T' }));
    const run = (a: any, at: any, b: any, bt: any) => diffDrafts(tags, side(a, at), side(b, bt)).map((x) => [x.field, x.previousValue, x.currentValue]);
    // 1 -> 2 must not touch the 1 inside $1,100.00 or 21.
    assert.deepEqual(run({ N: 1 }, ['Version v1, fee $1,100.00 of 21'], { N: 2 }, ['Version v2, fee $1,100.00 of 21']), [['{{N}}', 1, 2]]);
    assert.deepEqual(run({ N: 'Ann' }, ['Ann Hannah'], { N: 'Eve' }, ['Eve Hannah']), [['{{N}}', 'Ann', 'Eve']]);
    assert.deepEqual(run({ N: 1 }, ['Version 1', 'Fee $1,100.00'], { N: 2 }, ['Version 2', 'Fee $2,100.00']),
      [['{{N}}', 1, 2], ['Document text', 'Fee $1,100.00', null], ['Document text', null, 'Fee $2,100.00']]);
    // Two values that trade places.
    assert.deepEqual(run({ N: 'A1', Net: 'B2' }, ['A1 and B2'], { N: 'B2', Net: 'A1' }, ['B2 and A1']), [['{{N}}', 'A1', 'B2'], ['{{Net}}', 'B2', 'A1']]);
    // A line that stood twice and now once; blanks of any kind are equal; a missing file still compares the values.
    assert.deepEqual(run({ Gone: '' }, ['Row', 'Row'], { Gone: null }, ['Row']), [['Document text', 'Row', null]]);
    assert.deepEqual(run({ Net: '$1.00' }, null, { Net: '$2.00' }, ['x']), [['{{Net}}', '$1.00', '$2.00']]);
    // Characters with a meaning in search patterns.
    assert.deepEqual(run({ Net: '$5.00 (est.)*/a-b' }, ['Net: $5.00 (est.)*/a-b'], { Net: '$6.00' }, ['Net: $6.00']), [['{{Net}}', '$5.00 (est.)*/a-b', '$6.00']]);
  });

  console.log(`\n${passed} of 6 passed`);
}

main()
  .then(() => 0, (e) => (console.error(e), 1))
  .then((code) => {
    fs.rmSync(storage, { recursive: true, force: true });
    process.exit(code);
  });

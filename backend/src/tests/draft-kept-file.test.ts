/**
 * A draft whose stored file is lost (a server update can empty the disk) gives back the document that was drafted, not
 * one made again from today's records. No database: the records are held in memory and the address leads nowhere.
 * Run: npx tsx src/tests/draft-kept-file.test.ts
 */
import assert from 'assert/strict';
import { createHash } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

const templateFile = path.resolve('storage/templates/CAT-143/template_CAT-143_v1.0.docx');
const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'legalpro-kept-file-'));
process.env.DATABASE_URL = 'mysql://none:none@127.0.0.1:1/none';
process.env.STORAGE_ROOT = storage;
process.env.NODE_ENV = 'test';

async function main() {
  const { prisma } = await import('../config/database.js');
  const { DraftService } = await import('../modules/documents/drafts/draft.service.js');
  const { DraftEngine, DRAFT_MARK, AI_NOTE } = await import('../modules/documents/drafts/draft.engine.js');
  const { RegenerationService } = await import('../modules/documents/regeneration/regeneration.service.js');
  const db = prisma as any;
  const service = DraftService as any;
  const user: any = { id: 'u1', name: 'Test Admin', email: 'admin@example.com', role: 'super_admin', permissions: [] };

  const templateKey = 'templates/CAT-143/template_CAT-143_v1.0.docx';
  fs.mkdirSync(path.dirname(path.join(storage, templateKey)), { recursive: true });
  fs.copyFileSync(templateFile, path.join(storage, templateKey));

  const version = { id: 'v1', versionNumber: '1.0', status: 'Published', docxStorageKey: templateKey, fieldMappings: [] };
  const template = { id: 't1', templateCode: 'CAT-143', templateName: 'Settlement disbursement statement', isActive: true, practiceAreaId: 'pa-pi', versions: [version] };
  const settlement = (n: number, liens: number, versionStatus: string) => ({
    id: `sv${n}`, versionNumber: n, grossSettlementAmount: 100000, contingencyFeePercentage: 30, calculatedAttorneyFee: 30000,
    totalLitigationCosts: 3000, totalMedicalLiens: liens, totalClientAdvances: 0, otherDeductions: 0,
    netClientRecovery: 67000 - liens, versionStatus, notes: '',
  });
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
    liens: [{ lienholderName: 'TEST Health Plan', assertedAmount: 10000, negotiatedAmount: 7000, finalPayoffAmount: 7000, status: 'WRITTEN_PAYOFF_CONFIRMED' }],
    settlementDisbursements: [{ id: 'd1', settlementTitle: 'TEST settlement', status: 'DRAFT', versions: [settlement(1, 7000, 'DRAFT')] }],
  };

  // The records in memory. JSON is copied on the way in and out, as a database would.
  const drafts = new Map<string, any>();
  const approvedFiles: any[] = [];
  const copy = (x: any) => (x ? { ...x, missingFieldsFlags: JSON.parse(JSON.stringify(x.missingFieldsFlags)), template, templateVersion: version, matter, client: matter.client } : null);
  const change = (id: string, data: any) => copy(drafts.set(id, { ...drafts.get(id), ...data, updatedAt: new Date() }).get(id));
  db.matter.findFirst = db.matter.findUnique = async () => matter;
  db.documentTemplate.findFirst = async () => template;
  db.auditLog.create = async () => ({});
  db.documentVersion.findFirst = async ({ where }: any) => approvedFiles.find((f) => f.documentId === where.documentId && f.sha256Checksum === where.sha256Checksum) || null;
  Object.assign(db.documentDraft, {
    findMany: async () => [...drafts.values()].map(copy),
    findFirst: async ({ where }: any) => (where.id ? copy(drafts.get(where.id)) : where.OR ? copy([...drafts.values()].find((d) => where.OR.some((o: any) => o.id === d.id || o.draftCode === d.draftCode))) : null),
    findUnique: async ({ where }: any) => copy(drafts.get(where.id)),
    create: async ({ data }: any) => {
      const id = `draft-${drafts.size + 1}`;
      drafts.set(id, { id, createdAt: new Date(), updatedAt: new Date(), finalDocumentId: null, ...data });
      return copy(drafts.get(id));
    },
    update: async ({ where, data }: any) => change(where.id, data),
    updateMany: async ({ where, data }: any) => (drafts.get(where.id)?.status === where.status ? (change(where.id, data), { count: 1 }) : { count: 0 }),
  });
  db.$queryRaw = async () => [{ client_id: 'c1' }];
  db.$transaction = async (work: any) => work(db);

  const text = (docx: Buffer) => DraftEngine.extractTextFromDocx(docx).filter((line) => ![DRAFT_MARK, AI_NOTE].includes(line)).join('\n');
  const stored = (id: string) => path.join(storage, drafts.get(id).docxStorageKey);
  const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
  const make = (n: number, status?: any) =>
    DraftService.generateDraft({ matterId: 'm1', templateId: 't1', allowIncomplete: true, initialStatus: status, customOverrides: { settlementVersionNumber: n } } as any, user, {});
  let passed = 0;
  const test = async (name: string, run: () => Promise<void>) => {
    await run();
    passed++;
    console.log(`PASS ${name}`);
  };

  const first = await make(1);
  const original = fs.readFileSync(stored(first.id));
  const originalText = text(original);

  await test('The first statement lists every expense and the lien', async () => {
    for (const part of ['TEST Court Clerk', 'TEST Records Service', 'TEST Expert', 'TEST Health Plan', '$7,000.00', '$60,000.00']) assert.ok(originalText.includes(part), part);
  });

  // The matter moves on: the lien is renegotiated and paid, and a second version is approved.
  matter.liens = [{ ...matter.liens[0], negotiatedAmount: 6500, finalPayoffAmount: 6500, status: 'PAID' }];
  matter.settlementDisbursements[0].versions.unshift(settlement(2, 6500, 'APPROVED'));

  await test('After the stored file is lost, Word and PDF still give the document that was drafted', async () => {
    fs.rmSync(stored(first.id));
    const word = await DraftService.downloadDraft(first.id, 'docx', user);
    assert.equal(text(word.buffer), originalText);
    assert.ok(DraftEngine.extractTextFromDocx(word.buffer).includes(DRAFT_MARK), 'the download carries the draft mark');
    assert.ok(DraftEngine.extractTextFromDocx(word.buffer).includes(AI_NOTE), 'this old template has no footer, so the AI note is its last line');
    assert.deepEqual(fs.readFileSync(stored(first.id)), original, 'the stored file is back, byte for byte');
    fs.rmSync(stored(first.id));
    const pdf = await DraftService.downloadDraft(first.id, 'pdf', user);
    assert.equal(pdf.buffer.subarray(0, 5).toString(), '%PDF-');
    assert.deepEqual(fs.readFileSync(stored(first.id)), original);
  });

  await test('A draft from before the kept copies is still made again from the records, as before', async () => {
    const old = await make(1);
    drafts.get(old.id).missingFieldsFlags = drafts.get(old.id).missingFieldsFlags.filter((f: any) => f.type !== 'KEPT_FILE');
    fs.rmSync(stored(old.id));
    const again = text((await DraftService.downloadDraft(old.id, 'docx', user)).buffer);
    assert.ok(again.includes('$60,000.00'));
    assert.notEqual(again, originalText, 'this is the fault seen on the live site');
  });

  await test('An approved draft comes back only if it is exactly the approved file', async () => {
    const d = await make(2);
    const approved = fs.readFileSync(stored(d.id));
    change(d.id, { status: 'Approved', finalDocumentId: 'doc-1' });
    approvedFiles.push({ documentId: 'doc-1', sha256Checksum: sha(approved) });
    matter.client.name = 'TEST Client Renamed';
    fs.rmSync(stored(d.id));
    assert.deepEqual((await DraftService.downloadDraft(d.id, 'docx', user)).buffer, approved);
    approvedFiles[0].sha256Checksum = 'another file';
    fs.rmSync(stored(d.id));
    await assert.rejects(DraftService.downloadDraft(d.id, 'docx', user), (e: any) => e.code === 'APPROVED_FILE_MISSING' || e.errorCode === 'APPROVED_FILE_MISSING');
    matter.client.name = 'TEST Client';
  });

  await test('The kept copy, which has no draft mark, never leaves the server and never blocks approval', async () => {
    const clean = (x: unknown) => assert.ok(!JSON.stringify(x).includes('KEPT_FILE'));
    assert.ok(JSON.stringify(drafts.get(first.id)).includes('KEPT_FILE'));
    clean(first);
    clean(await DraftService.getDraftById(first.id, user));
    clean(service.getBlockingDraftFlags(drafts.get(first.id).missingFieldsFlags));
    const [a, b] = [await make(1, 'Candidate'), await make(1, 'Candidate')];
    clean(await RegenerationService.rejectCandidateVersion(first.id, a.id, 'test', user, {}));
    clean(await RegenerationService.markManualEdits(first.id, true, user, {}));
    clean(await RegenerationService.acceptCandidateVersion(first.id, b.id, user, {}));
    assert.ok(service.getKeptFile(drafts.get(b.id).missingFieldsFlags), 'the record itself keeps its copy');
    assert.equal(DraftService.withoutKeptFile(null), null);
  });

  await test('A file too large for the record is left to the disk, and other notes stay', async () => {
    const notes = [{ type: 'DRAFT_INPUTS', inputs: { a: 1 } }];
    assert.deepEqual(service.withKeptFile(notes, Buffer.alloc(8 * 1024 + 1)), notes);
    const kept = service.withKeptFile(service.withKeptFile(notes, Buffer.from('one')), Buffer.from('two'));
    assert.equal(kept.length, 2);
    assert.equal(service.getKeptFile(JSON.stringify(kept)).toString(), 'two');
    assert.equal(service.getKeptFile(null), null);
  });

  console.log(`\n${passed} of 6 passed`);
}

main()
  .then(() => 0, (e) => (console.error(e), 1))
  .then((code) => {
    fs.rmSync(storage, { recursive: true, force: true });
    process.exit(code);
  });

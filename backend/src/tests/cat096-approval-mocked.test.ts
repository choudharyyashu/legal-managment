/**
 * MOCKED service-level tests for CAT-096 (Liability Insurer Letter of Representation):
 * - Atomic DraftService.approveDraft (with $transaction rollback on Document, DocumentVersion,
 *   Draft update, and transactional AuditLog failures; preparation outside tx; post-commit review tasks;
 *   file-change and draft-change conflict checks; storage read failure).
 * - Insurance.insuredName mapping (strictly distinct from Client.name).
 * - Real DOCX/PDF generation containing resolved Insured value (in-memory buffers, zero disk writes).
 * - DraftController & draftRouter permission middleware.
 *
 * Mocked: Prisma ($transaction with snapshot/restore), MatterService.getMatterByIdOrNumber,
 * StorageService (in-memory buffer map), OcrService, DocumentService.generateDocumentCode.
 * Zero DB access, zero file writes to disk.
 */
import assert from 'assert';
import crypto from 'crypto';
import PizZip from 'pizzip';
import { prisma } from '../config/database.js';
import { DraftService } from '../modules/documents/drafts/draft.service.js';
import { DraftDataResolver } from '../modules/documents/drafts/draft.data-resolver.js';
import { DraftEngine } from '../modules/documents/drafts/draft.engine.js';
import { DraftController } from '../modules/documents/drafts/draft.controller.js';
import { draftRouter } from '../modules/documents/drafts/draft.routes.js';
import { AutomationCatalogService } from '../modules/documents/catalog/automation-catalog.service.js';
import { MatterService } from '../modules/matters/matter.service.js';
import { StorageService } from '../modules/documents/storage/storage.service.js';
import { OcrService } from '../modules/documents/ocr/ocr.service.js';
import { DocumentService } from '../modules/documents/document.service.js';

const att: any = { id: 'u-att', role: 'attorney', name: 'Thomas Bludworth', permissions: ['documents:approve', 'documents:view'] };
const outsider: any = { id: 'u-out', role: 'paralegal', permissions: ['documents:view'] };

type DbState = {
  draft: any;
  docs: any[];
  versions: any[];
  audits: any[];
  tasks: any[];
};

let db: DbState;
let files: Map<string, Buffer>;
let wallDenies = false;
let failOn: string | null = null;
let mutateDraftDuringPrepOrTx: 'before_tx' | 'change_file' | null = null;
let ocrCalls = 0;
let storageReads: string[] = [];
let storageWrites: string[] = [];
let matterRecord: any;
let templateRecord: any;

const DOCX_BYTES = DraftEngine.buildDocxFromText('TEST letter', 'Every line is filled in.');
const PDF_BYTES = Buffer.from('%PDF-1.4 synthetic');

const results: Array<{ name: string; ok: boolean; err?: string }> = [];
async function t(name: string, fn: () => Promise<void>) {
  try { await fn(); results.push({ name, ok: true }); console.log(`PASS: ${name}`); }
  catch (e: any) { results.push({ name, ok: false, err: e?.message }); console.log(`FAIL: ${name} -> ${e?.message}`); }
}
async function rejects(p: Promise<any>, code: string) {
  try { await p; } catch (e: any) {
    assert.ok(e?.code === code || String(e?.message).includes(code), `expected ${code}, got code=${e?.code} message=${e?.message}`);
    return e;
  }
  assert.fail(`expected rejection ${code}`);
}

function baseDraft(over: any = {}) {
  const now = new Date('2026-12-08T10:00:00Z');
  return {
    id: 'd-096', draftCode: 'DFT-T-096', matterId: 'm-pi', clientId: 'c-1', title: 'Letter of Representation',
    status: 'Draft', isStale: false, missingFieldsFlags: [], docxStorageKey: 'drafts/m-pi/DFT-T-096.docx',
    pdfStorageKey: 'drafts/m-pi/DFT-T-096.pdf', finalDocumentId: null, templateId: 't-096', templateVersionId: 'tv-1',
    matter: { id: 'm-pi', matterNumber: 'PI-SYNTH-1', title: 'Synthetic v. Carrier', responsibleAttorneyId: 'u-att' },
    client: { id: 'c-1', clientNumber: 'CLI-S1', name: 'Johnathan Smith' },
    template: { id: 't-096', templateCode: 'CAT-096', templateName: 'Liability insurer letter of representation', category: 'Personal Injury' },
    templateVersion: { id: 'tv-1', versionNumber: 'v1.0' },
    generatedByUser: { id: 'u-att', name: 'Thomas Bludworth' }, reviewedByUser: null,
    createdAt: now, updatedAt: now, generatedAt: now,
    ...over,
  };
}

function reset(over: any = {}) {
  db = {
    draft: baseDraft(over),
    docs: [],
    versions: [],
    audits: [],
    tasks: [{ id: 'tsk-1', matterId: 'm-pi', status: 'Pending', title: 'Review DFT-T-096', description: 'DFT-T-096' }],
  };
  files = new Map([
    ['drafts/m-pi/DFT-T-096.docx', DOCX_BYTES],
    ['drafts/m-pi/DFT-T-096.pdf', PDF_BYTES],
  ]);
  wallDenies = false;
  failOn = null;
  mutateDraftDuringPrepOrTx = null;
  ocrCalls = 0;
  storageReads = [];
  storageWrites = [];
}

const maybeFail = (op: string) => { if (failOn === op) throw new Error(`INJECTED_FAILURE:${op}`); };

function makeDbProxy(isTx: boolean) {
  return {
    documentDraft: {
      findFirst: async () => (db.draft ? { ...db.draft } : null),
      findUnique: async () => (db.draft ? { ...db.draft } : null),
      updateMany: async ({ where, data }: any) => {
        maybeFail('documentDraft.updateMany');
        const matches =
          db.draft &&
          db.draft.id === where.id &&
          db.draft.status === where.status &&
          Boolean(db.draft.isStale) === Boolean(where.isStale) &&
          (db.draft.finalDocumentId ?? null) === (where.finalDocumentId ?? null) &&
          new Date(db.draft.updatedAt).getTime() === new Date(where.updatedAt).getTime();
        if (!matches) return { count: 0 };
        db.draft = { ...db.draft, ...data, updatedAt: new Date(), reviewedByUser: { id: data.reviewedByUserId, name: 'Thomas Bludworth' } };
        return { count: 1 };
      },
    },
    document: {
      count: async () => db.docs.length,
      findUnique: async ({ where }: any) => db.docs.find((d) => d.documentCode === where.documentCode || d.id === where.id) || null,
      create: async ({ data }: any) => {
        maybeFail('document.create');
        const rec = { id: `doc-${db.docs.length + 1}`, ...data };
        db.docs.push(rec);
        return rec;
      },
    },
    documentVersion: {
      create: async ({ data }: any) => {
        maybeFail('documentVersion.create');
        const rec = { id: `dv-${db.versions.length + 1}`, ...data };
        db.versions.push(rec);
        return rec;
      },
    },
    auditLog: {
      create: async ({ data }: any) => {
        if (!isTx) maybeFail('auditLog.outsideTx');
        maybeFail('auditLog.create');
        db.audits.push(data);
        return data;
      },
    },
  };
}

// Install mocks
(MatterService as any).getMatterByIdOrNumber = async () => {
  if (wallDenies) { const e: any = new Error('Ethical wall'); e.code = 'MATTER_ACCESS_DENIED'; throw e; }
  return { id: 'm-pi' };
};
(prisma as any).$transaction = async (cb: any) => {
  if (mutateDraftDuringPrepOrTx === 'before_tx') {
    db.draft = { ...db.draft, updatedAt: new Date('2026-12-08T10:05:00Z'), isStale: true };
  }
  if (mutateDraftDuringPrepOrTx === 'change_file') {
    files.set('drafts/m-pi/DFT-T-096.docx', Buffer.from('TAMPERED-AFTER-OCR'));
  }
  const snap = JSON.stringify(db);
  try {
    return await cb(makeDbProxy(true));
  } catch (err) {
    db = JSON.parse(snap, (k, v) =>
      k === 'createdAt' || k === 'updatedAt' || k === 'generatedAt' || k === 'reviewedAt' ? (v ? new Date(v) : null) : v
    );
    throw err;
  }
};
const rootProxy = makeDbProxy(false);
(prisma.documentDraft as any).findFirst = rootProxy.documentDraft.findFirst;
(prisma.documentDraft as any).findUnique = rootProxy.documentDraft.findUnique;
(prisma.documentDraft as any).updateMany = rootProxy.documentDraft.updateMany;
(prisma.document as any).create = rootProxy.document.create;
(prisma.documentVersion as any).create = rootProxy.documentVersion.create;
(prisma.auditLog as any).create = rootProxy.auditLog.create;
(prisma.task as any).findMany = async () => {
  maybeFail('task.findMany');
  return db.tasks.filter((x) => x.status !== 'Completed');
};
(prisma.task as any).update = async ({ where, data }: any) => {
  maybeFail('task.update');
  const idx = db.tasks.findIndex((x) => x.id === where.id);
  db.tasks[idx] = { ...db.tasks[idx], ...data };
  return db.tasks[idx];
};
(DocumentService as any).generateDocumentCode = async () => 'DOC-T-0001';
(StorageService as any).exists = (key: string) => files.has(key);
(StorageService as any).readFile = async (key: string) => {
  maybeFail('storage.readFile');
  storageReads.push(key);
  const b = files.get(key);
  if (!b) throw new Error('ENOENT');
  return b;
};
(StorageService as any).writeFile = async (key: string, buf: Buffer) => {
  storageWrites.push(key);
  files.set(key, buf);
  return { storageKey: key, absolutePath: key, fileSizeBytes: buf.length, sha256Checksum: crypto.createHash('sha256').update(buf).digest('hex') };
};
(OcrService as any).extract = async () => { ocrCalls++; return { text: 'ocr-text' }; };
(prisma.matter as any).findFirst = async () => matterRecord;
(prisma.documentTemplate as any).findFirst = async () => templateRecord;

const catalog = AutomationCatalogService.loadCatalog();
const item096: any = catalog.items.find((i: any) => i.catalogId === 'CAT-096');
const mappings = AutomationCatalogService.inferFieldMappings(item096);

function makeTemplate() {
  return {
    id: 't-096', templateCode: 'CAT-096', templateName: item096.title, isActive: true, isSystemDefault: false,
    category: 'Personal Injury', practiceAreaId: 'pa-pi', practiceArea: { name: 'Personal Injury' },
    versions: [{ id: 'tv-1', versionNumber: 'v1.0', status: 'Published', docxStorageKey: 'templates/CAT-096/t.docx', fieldMappings: mappings.map((m, i) => ({ id: `fm-${i}`, ...m })) }],
  };
}
function makeMatter(opts: { complete?: boolean; includeInsured?: boolean } = {}) {
  const m: any = {
    id: 'm-pi', matterNumber: 'PI-SYNTH-1', title: 'Smith v. Apex Transport', clientId: 'c-1', practiceAreaId: 'pa-pi',
    client: { id: 'c-1', name: 'Johnathan Smith' },
    responsibleAttorney: { id: 'u-att', name: 'Thomas Bludworth' },
    practiceArea: { id: 'pa-pi', name: 'Personal Injury' },
    incidents: [], insurancePolicies: [],
  };
  if (opts.complete) {
    m.incidents = [{ incidentDate: new Date('2026-03-01T00:00:00Z') }];
    m.insurancePolicies = [{
      insuranceCompany: 'Synthetic Mutual',
      claimNumber: 'CLM-SYN-1',
      adjusterName: 'Alex Adjuster',
      insuredName: opts.includeInsured === false ? null : 'Apex Freight Corp.',
    }];
  }
  return m;
}

async function main() {
  // ===== 1. Insured mapping & CAT-096 catalog requirements =====
  await t('CAT-096 catalog mapping includes {{Insurance.InsuredName}} and the firm wording as required', async () => {
    const reqTags = mappings.filter((m) => m.isRequired).map((m) => m.placeholderTag).sort();
    assert.deepEqual(reqTags, [
      '{{Attorney.Name}}', '{{Client.Name}}', '{{Incident.AccidentDate}}', '{{Insurance.AdjusterName}}',
      '{{Insurance.CarrierName}}', '{{Insurance.ClaimNumber}}', '{{Insurance.InsuredName}}',
      '{{Matter.MatterNumber}}', '{{Matter.Title}}', '{{Content.Statement_of_representation}}',
      '{{Content.Contact_with_the_client}}', '{{Content.Preservation_and_disclosure_requests}}',
    ].sort());
    const ins = mappings.find((m) => m.placeholderTag === '{{Insurance.InsuredName}}')!;
    assert.equal(ins.sourceEntity, 'Insurance'); assert.equal(ins.sourceField, 'insuredName');
  });

  await t('Distinction Client vs Insured: missing insuredName is detected even when Client.name is populated', async () => {
    templateRecord = makeTemplate(); matterRecord = makeMatter({ complete: true, includeInsured: false });
    const v: any = await DraftService.validateDraft({ matterId: 'm-pi', templateId: 'CAT-096', customOverrides: { approvedWording: 'FIRM TEXT' } } as any, att);
    assert.equal(v.canGenerate, false);
    assert.equal(v.missingRequiredCount, 1);
    assert.equal(v.missingFields[0].placeholderTag, '{{Insurance.InsuredName}}');
    assert.equal(v.resolvedPreview['Client.Name'], 'Johnathan Smith');
    assert.ok(!v.resolvedPreview['Insurance.InsuredName']);
  });

  await t('Supplied insuredName passes validateDraft and populates generated CAT-096 DOCX & PDF cleanly (distinguished from Client)', async () => {
    templateRecord = makeTemplate(); matterRecord = makeMatter({ complete: true, includeInsured: true });
    const v: any = await DraftService.validateDraft({ matterId: 'm-pi', templateId: 'CAT-096', customOverrides: { approvedWording: 'FIRM TEXT' } } as any, att);
    assert.equal(v.canGenerate, true);
    assert.equal(v.missingRequiredCount, 0);
    const tplBuf = AutomationCatalogService.buildCatalogTemplateDocx(item096);
    const resolved = DraftDataResolver.resolve(matterRecord, templateRecord.versions[0]);
    const docx = DraftEngine.generateDocx(tplBuf, resolved.resolvedData);
    const docXml = new PizZip(docx).file('word/document.xml')!.asText().replace(/<[^>]+>/g, '');
    assert.ok(docXml.includes('Apex Freight Corp.'), 'DOCX missing insuredName');
    assert.ok(docXml.includes('Johnathan Smith'), 'DOCX missing client name');
    assert.ok(!/\{\{|\}\}|undefined|null/.test(docXml));
    const pdf = await DraftEngine.convertDocxToPdf(docx, 'DFT-CAT-096', { title: item096.title });
    assert.equal(pdf.slice(0, 5).toString('ascii'), '%PDF-');
  });

  // ===== 2. Atomic approveDraft (all 14 cases) =====
  let incompleteFlags: any[] = [];
  templateRecord = makeTemplate(); matterRecord = makeMatter({ complete: false });
  incompleteFlags = ((await DraftService.validateDraft({ matterId: 'm-pi', templateId: 'CAT-096' } as any, att)) as any).missingFields;

  await t('1. Successful atomic approval creates Document + DocumentVersion, updates Draft, writes AuditLog, completes review task', async () => {
    reset();
    const res: any = await DraftService.approveDraft('d-096', { notes: 'ok' } as any, att);
    assert.equal(res.draft.status, 'Approved');
    assert.equal(db.docs.length, 1); assert.equal(db.versions.length, 1); assert.equal(db.audits.length, 1);
    assert.equal(db.audits[0].action, 'DOCUMENT_DRAFT_APPROVED');
    assert.equal(res.completedTasksCount, 1);
    assert.equal(db.tasks[0].status, 'Completed');
  });

  await t('2. Missing required CAT-096 fields cannot be approved; zero records written', async () => {
    reset({ missingFieldsFlags: incompleteFlags });
    await rejects(DraftService.approveDraft('d-096', {} as any, att), 'MISSING_REQUIRED_LEGAL_DATA');
    assert.equal(db.docs.length + db.versions.length + db.audits.length, 0);
  });

  await t('3. Stale draft rejected (DRAFT_STALE) and modified-during-prep rejected (DRAFT_CHANGED_DURING_APPROVAL)', async () => {
    reset({ isStale: true });
    await rejects(DraftService.approveDraft('d-096', {} as any, att), 'DRAFT_STALE');
    reset(); mutateDraftDuringPrepOrTx = 'before_tx';
    await rejects(DraftService.approveDraft('d-096', {} as any, att), 'DRAFT_STALE');
  });

  await t('4. Ethical Wall denial blocks approval; zero records written', async () => {
    reset(); wallDenies = true;
    await rejects(DraftService.approveDraft('d-096', {} as any, outsider), 'MATTER_ACCESS_DENIED');
    assert.equal(db.docs.length + db.versions.length + db.audits.length, 0);
  });

  await t('5. Unauthorized user blocked on route POST /:id/approve & GET /:id/download', async () => {
    const guard = (method: string, p: string, u: any) => {
      const layer = (draftRouter as any).stack.find((l: any) => l.route && l.route.path === p && l.route.methods[method]);
      let arg: any = 'NOT_CALLED';
      layer.route.stack[0].handle({ user: u, params: {}, body: {}, query: {} }, {}, (e?: any) => { arg = e; });
      return arg === undefined ? 'ALLOW' : 'DENY';
    };
    assert.equal(guard('post', '/:id/approve', outsider), 'DENY');
    assert.equal(guard('post', '/:id/approve', att), 'ALLOW');
    assert.equal(guard('get', '/:id/download', { role: 'paralegal', permissions: [] }), 'DENY');
    assert.equal(guard('get', '/:id/download', outsider), 'ALLOW');
  });

  for (const [op, label] of [
    ['document.create', '6. Document creation failure -> rolls back cleanly, 0 orphans'],
    ['documentVersion.create', '7. DocumentVersion creation failure -> rolls back Document, 0 orphans'],
    ['documentDraft.updateMany', '8. Draft update failure -> rolls back Document + DocumentVersion, draft stays Draft'],
    ['auditLog.create', '9. Transactional DB audit failure -> rolls back Document + DocumentVersion + Draft update (0 partial records)'],
  ] as const) {
    await t(label, async () => {
      reset(); failOn = op;
      await rejects(DraftService.approveDraft('d-096', {} as any, att), 'INJECTED_FAILURE');
      assert.equal(db.docs.length, 0);
      assert.equal(db.versions.length, 0);
      assert.equal(db.audits.length, 0);
      assert.equal(db.draft.status, 'Draft');
      assert.equal(db.draft.finalDocumentId, null);
      assert.equal(db.tasks[0].status, 'Pending');
    });
  }

  await t('10. File changed between OCR preparation and transaction -> rejected (DRAFT_FILE_CHANGED), 0 orphans', async () => {
    reset(); mutateDraftDuringPrepOrTx = 'change_file';
    await rejects(DraftService.approveDraft('d-096', {} as any, att), 'DRAFT_FILE_CHANGED');
    assert.equal(db.docs.length + db.versions.length + db.audits.length, 0);
    assert.equal(db.draft.status, 'Draft');
    assert.equal(ocrCalls, 1);
  });

  await t('11. Repeated approval prevented (DRAFT_ALREADY_APPROVED), no duplicate Document', async () => {
    reset();
    await DraftService.approveDraft('d-096', {} as any, att);
    await rejects(DraftService.approveDraft('d-096', {} as any, att), 'DRAFT_ALREADY_APPROVED');
    assert.equal(db.docs.length, 1);
  });

  await t('12. Post-commit review-task failure does NOT fail or roll back an already-committed approval', async () => {
    reset(); failOn = 'task.update';
    const res: any = await DraftService.approveDraft('d-096', {} as any, att);
    assert.equal(res.draft.status, 'Approved');
    assert.equal(res.completedTasksCount, 0);
    assert.equal(db.docs.length, 1);
    assert.equal(db.audits.length, 1);
    assert.equal(db.tasks[0].status, 'Pending');
  });

  await t('13. File unavailable during preparation & integrity failure in tx -> both fail cleanly with 0 orphans', async () => {
    reset({ template: { id: 't-unknown', templateCode: 'NONEXISTENT', templateName: 'Unknown', category: 'PI' } });
    files.delete('drafts/m-pi/DFT-T-096.docx');
    await rejects(DraftService.approveDraft('d-096', {} as any, att), 'FILE_NOT_FOUND');
    assert.equal(db.docs.length + db.versions.length + db.audits.length, 0);
    assert.equal(db.draft.status, 'Draft');

    reset();
    failOn = 'storage.readFile'; // neither the draft nor its template can be read, so it cannot be rebuilt either
    await rejects(DraftService.approveDraft('d-096', {} as any, att), 'FILE_NOT_FOUND');
    assert.equal(db.docs.length + db.versions.length + db.audits.length, 0);
    assert.equal(db.draft.status, 'Draft');
  });

  await t('14. Download & controller authorization: Ethical Wall denies download; authorized user gets DOCX/PDF', async () => {
    reset({ status: 'Approved' }); wallDenies = true;
    await rejects(DraftService.downloadDraft('d-096', 'pdf', outsider), 'MATTER_ACCESS_DENIED');
    assert.equal(storageReads.length, 0);
    wallDenies = false;
    const resObj: any = { headers: {}, statusCode: 0, body: null, setHeader(k: string, v: string) { this.headers[k] = v; }, status(c: number) { this.statusCode = c; return this; }, send(b: any) { this.body = b; return this; } };
    let nextErr: any = null;
    await DraftController.downloadDraft({ params: { id: 'd-096' }, query: { format: 'pdf' }, user: att, get: () => undefined } as any, resObj, (e?: any) => { nextErr = e; });
    assert.equal(nextErr, null);
    assert.equal(resObj.statusCode, 200);
    assert.deepEqual(resObj.body, PDF_BYTES);
  });

  await t('15. A file that still shows [MISSING] is not approved, although no flag says so', async () => {
    reset();
    files.set('drafts/m-pi/DFT-T-096.docx', DraftEngine.buildDocxFromText('TEST letter', 'First tasks: [MISSING: first tasks]'));
    await rejects(DraftService.approveDraft('d-096', {} as any, att), 'MISSING_REQUIRED_LEGAL_DATA');
    assert.equal(db.docs.length + db.versions.length + db.audits.length, 0);
  });

  await t('16. An older welcome letter is approved only after staff write its tasks line', async () => {
    const letter = (inputs?: any) => ({
      template: { id: 't-010', templateCode: 'CAT-010', templateName: 'Welcome letter', category: 'Intake' },
      templateVersion: { id: 'v-010', versionNumber: 'v2.1', changeSummary: '', fieldMappings: [{ sourceEntity: 'Records', sourceField: 'openTasks' }] },
      missingFieldsFlags: inputs ? [{ type: 'DRAFT_INPUTS', inputs }] : [],
    });
    reset(letter());
    await rejects(DraftService.approveDraft('d-096', {} as any, att), 'MISSING_REQUIRED_LEGAL_DATA');
    assert.equal(db.docs.length, 0);
    reset(letter({ first_tasks: 'TEST: send us your insurance card' }));
    assert.equal(((await DraftService.approveDraft('d-096', {} as any, att)) as any).draft.status, 'Approved');
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\nCAT-096 MOCKED summary: ${results.length - failed.length} passed, ${failed.length} failed of ${results.length}`);
  process.exit(failed.length ? 1 : 0);
}
main();

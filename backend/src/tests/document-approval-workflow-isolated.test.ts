/**
 * Firm wording, attorney review, approval, versions and access to documents, on a real database through the real API.
 * All people and facts are fictional, and "TEST WORDING" stands where a firm's legal text would be.
 * Run: TEST_DATABASE_URL=... tsx <this file>
 */
import assert from 'assert/strict';
import crypto from 'crypto';
import { rm } from 'fs/promises';
import path from 'path';
import { startIsolated, ApiResult } from './isolated-harness.js';

async function main() {
  const t = await startIsolated();
  const { prisma, api, tokens, users, newClient, newMatter, test, finish } = t;
  const { DraftEngine, DRAFT_MARK, AI_NOTE } = await import('../modules/documents/drafts/draft.engine.js');
  const { StorageService } = await import('../modules/documents/storage/storage.service.js');
  const [atty, para, bill, admin] = [tokens.attorney, tokens.paralegal, tokens.billing, tokens.super_admin];
  const attorneyName = `Isolated attorney ${t.run}`;
  /** What a redeployment does to a server's disk. Only files of this test's own records are removed. */
  const lose = (key: string) => rm(path.resolve(process.cwd(), 'storage', key));

  await api('POST', '/documents/automations/publish-content', admin, { dryRun: false });
  const client = await newClient('Dana Reyes');
  const open = await newMatter(client.id, 'pa-civ', 'Reyes v. Finch');
  const walled = await newMatter(client.id, 'pa-civ', 'Walled matter', { isEthicalWallEnabled: true });

  const textOf = (r: ApiResult) => DraftEngine.extractTextFromDocx(r.body).join('\n');
  const ok = (r: ApiResult) => {
    assert.ok([200, 201].includes(r.status), `${r.status} ${r.code} ${r.message}`);
    return r.data;
  };
  const refused = (r: ApiResult, status: number, code?: string) => {
    assert.equal(r.status, status, `${r.status} ${r.code} ${r.message}`);
    if (code) assert.equal(r.code, code);
  };
  /** The facts of a document that staff type in, from the API's own list of requirements. */
  const factsFor = async (code: string) => {
    const d = ok(await api('GET', `/documents/automations/${code}`, para));
    return Object.fromEntries(
      d.requirements.filter((r: any) => r.source === 'input').map((r: any) => [r.key, r.type === 'date' ? '2026-10-09' : r.type === 'currency' ? 50 : `Fact ${r.key}`])
    );
  };
  const make = (token: string, code: string, matterId: string, customOverrides: object = {}) =>
    api('POST', '/documents/drafts/generate', token, { matterId, templateId: code, allowIncomplete: true, customOverrides });
  const draftOf = async (r: Promise<ApiResult>) => {
    const data = ok(await r);
    return data.draft || data;
  };
  const wordingUrl = (code: string) => `/documents/automations/${code}/wording`;

  // A document with shared sections only, and one with a section that differs in every matter.
  const all = ok(await api('GET', '/documents/automations/review-package', atty)).documents;
  const inArea = all.filter((d: any) => d.practiceArea === all.find((x: any) => x.code === 'CAT-004').practiceArea);
  const SHARED = inArea.find((d: any) => d.sections.length > 1 && d.sections.every((s: any) => !s.perMatter))!.code;
  const MIXED = inArea.find((d: any) => d.sections.some((s: any) => s.perMatter) && d.sections.some((s: any) => !s.perMatter))!.code;
  const OTHER = inArea.find((d: any) => ![SHARED, MIXED].includes(d.code) && d.code !== 'CAT-004')!.code;
  const keysOf = (code: string, perMatter: boolean): string[] => all.find((d: any) => d.code === code).sections.filter((s: any) => s.perMatter === perMatter).map((s: any) => s.key);
  const wordsFor = (keys: string[], mark = 'TEST WORDING') => Object.fromEntries(keys.map((k) => [k, `${mark} ${k} for {{Client.Name}}`]));

  await test('Firm wording: only an attorney may save or decide, and text with unknown fields is refused', async () => {
    const keys = keysOf(SHARED, false);
    for (const token of [para, bill]) refused(await api('POST', wordingUrl(SHARED), token, { sections: wordsFor(keys) }), 403);
    refused(await api('POST', wordingUrl(SHARED), atty, { sections: { no_such_section: 'x' } }), 400, 'UNKNOWN_WORDING_SECTION');
    refused(await api('POST', wordingUrl(SHARED), atty, { sections: { [keys[0]]: 'Pay {{Client.Secret}}' } }), 400, 'UNKNOWN_FIELD_IN_WORDING');
    refused(await api('POST', wordingUrl(SHARED), atty, { sections: { [keys[0]]: 'Pay {{#if}' } }), 400, 'INVALID_FIELD_VALUE');
    refused(await api('POST', wordingUrl(SHARED), null, { sections: wordsFor(keys) }), 401);
  });

  let approvedVersion = '';
  await test('Firm wording: incomplete, waiting and rejected text is never used; approval records the real person and time', async () => {
    const keys = keysOf(SHARED, false);
    let w = ok(await api('POST', wordingUrl(SHARED), atty, { sections: wordsFor(keys.slice(0, 1)) }));
    assert.equal(w.review.status, 'INCOMPLETE');
    refused(await api('POST', `${wordingUrl(SHARED)}/${w.versions[0].id}/approve`, atty, { confirm: true }), 409, 'NOT_UNDER_REVIEW');

    w = ok(await api('POST', wordingUrl(SHARED), atty, { sections: wordsFor(keys.slice(1)) }));
    assert.equal(w.review.status, 'AWAITING_REVIEW');
    assert.ok(w.sections.every((s: any) => s.text), 'text saved earlier is kept');
    const waiting = w.versions[0].id;
    let d = await draftOf(make(para, SHARED, open.id, await factsFor(SHARED)));
    assert.equal(d.pendingWording.length, keys.length, 'waiting text is not in use');
    refused(await api('POST', '/documents/drafts/generate', atty, { matterId: open.id, templateId: SHARED, templateVersionId: waiting, allowIncomplete: true }), 400, 'TEMPLATE_VERSION_NOT_PUBLISHED');

    refused(await api('POST', `${wordingUrl(SHARED)}/${waiting}/reject`, atty, {}), 400);
    w = ok(await api('POST', `${wordingUrl(SHARED)}/${waiting}/reject`, atty, { notes: 'Not our style' }));
    assert.equal(w.review.status, 'REJECTED');
    assert.equal(w.review.approvedAt, null);

    w = ok(await api('POST', wordingUrl(SHARED), atty, { sections: wordsFor(keys, 'TEST WORDING B') }));
    const id = w.versions[0].id;
    refused(await api('POST', `${wordingUrl(SHARED)}/${id}/approve`, para, { confirm: true }), 403);
    refused(await api('POST', `${wordingUrl(SHARED)}/${id}/approve`, atty, {}), 400);
    const before = Date.now() - 2000;
    w = ok(await api('POST', `${wordingUrl(SHARED)}/${id}/approve`, atty, { confirm: true, reviewerName: 'Somebody Else', approvedAt: '2020-01-01' }));
    assert.equal(w.review.status, 'APPROVED');
    assert.equal(w.review.reviewerName, attorneyName);
    assert.ok(Date.parse(w.review.approvedAt) >= before);
    refused(await api('POST', `${wordingUrl(SHARED)}/${id}/approve`, atty, { confirm: true }), 409, 'NOT_UNDER_REVIEW');
    approvedVersion = id;

    d = await draftOf(make(para, SHARED, open.id, await factsFor(SHARED)));
    assert.deepEqual(d.pendingWording, []);
    assert.equal(d.reviewState, 'TECHNICALLY_GENERATED', 'approved wording does not approve a document');
    const text = textOf(await api('GET', `/documents/drafts/${d.id}/download?format=docx`, para));
    for (const k of keys) assert.ok(text.includes(`TEST WORDING B ${k} for Dana Reyes ${t.run}`), k);
    const row = ok(await api('GET', '/documents/automations/review-package', atty)).documents.find((x: any) => x.code === SHARED);
    assert.equal(row.attorneyReviewStatus, 'APPROVED');
    assert.equal(row.reviewer, attorneyName);
  });

  await test('Firm wording: a newer proposal and a content publish leave the approved version in use and every version on record', async () => {
    const keys = keysOf(SHARED, false);
    const versions = () => prisma.templateVersion.findMany({ where: { template: { templateCode: SHARED } }, orderBy: { createdAt: 'asc' } });
    const had = await versions();
    ok(await api('POST', wordingUrl(SHARED), atty, { sections: wordsFor(keys, 'TEST WORDING C') }));
    await api('POST', '/documents/automations/publish-content', admin, { dryRun: false });
    const now = await versions();
    assert.equal(now.length, had.length + 1);
    for (const v of had) assert.equal(now.find((n) => n.id === v.id)!.sha256Checksum, v.sha256Checksum);
    const d = await draftOf(make(para, SHARED, open.id, await factsFor(SHARED)));
    assert.match(textOf(await api('GET', `/documents/drafts/${d.id}/download?format=docx`, para)), /TEST WORDING B/);
    // The server's disk may be emptied by a deployment: the file is made again only as it was approved.
    const file = now.find((v) => v.id === approvedVersion)!;
    await lose(file.docxStorageKey);
    const again = await draftOf(make(para, SHARED, open.id, await factsFor(SHARED)));
    assert.match(textOf(await api('GET', `/documents/drafts/${again.id}/download?format=docx`, para)), /TEST WORDING B/);
  });

  await test('Text that differs per matter is supplied by the attorney in the draft, never by staff', async () => {
    const [shared, own] = [keysOf(MIXED, false), keysOf(MIXED, true)];
    const w = ok(await api('POST', wordingUrl(MIXED), atty, { sections: wordsFor(shared) }));
    refused(await api('POST', wordingUrl(MIXED), atty, { sections: wordsFor(own) }), 400, 'UNKNOWN_WORDING_SECTION');
    ok(await api('POST', `${wordingUrl(MIXED)}/${w.versions[0].id}/approve`, atty, { confirm: true }));
    const facts = await factsFor(MIXED);
    const d = await draftOf(make(para, MIXED, open.id, facts));
    assert.deepEqual(d.pendingWording.map((x: any) => x.key).sort(), [...own].sort());
    const words = Object.fromEntries(own.map((k) => [k, `TEST MATTER TEXT ${k}`]));
    refused(await make(para, MIXED, open.id, { ...facts, approvedWording: words }), 403, 'ATTORNEY_WORDING_ONLY');
    refused(await make(para, MIXED, open.id, { ...facts, [`Content.${own[0]}`]: 'slipped in', approvedWording: '' }).then(async (r) => {
      const x = r.data.draft || r.data;
      return { ...r, status: x.pendingWording?.length === own.length ? 422 : r.status };
    }), 422);
    refused(await make(atty, MIXED, open.id, { ...facts, approvedWording: { nothing: 'x' } }), 400, 'UNKNOWN_WORDING_SECTION');
    refused(await make(para, MIXED, open.id, { ...facts, [Object.keys(facts)[0] || 'note']: '{{Client.Name}}' }), 400, 'INVALID_FIELD_VALUE');

    // Adding text to an existing draft makes a new one next to it.
    const c = ok(await api('POST', `/documents/drafts/${d.id}/regenerate`, atty, { customOverrides: { approvedWording: words } }));
    ok(await api('POST', `/documents/drafts/${d.id}/accept/${c.candidateDraftId}`, atty, {}));
    const done = ok(await api('GET', `/documents/drafts/${c.candidateDraftId}`, para));
    const full = done.draft || done;
    assert.equal(full.reviewState, 'TECHNICALLY_GENERATED');
    assert.deepEqual(full.inputs.approvedWording, words);
    // Staff may make it again: the attorney's text stays, and staff cannot change it.
    refused(await api('POST', `/documents/drafts/${full.id}/regenerate`, para, { customOverrides: { approvedWording: { [own[0]]: 'changed' } } }), 403, 'ATTORNEY_WORDING_ONLY');
    const kept = ok(await api('POST', `/documents/drafts/${full.id}/regenerate`, para, {}));
    assert.match(textOf(await api('GET', `/documents/drafts/${kept.candidateDraftId}/download?format=docx`, para)), /TEST MATTER TEXT/);
  });

  await test('An early catalog template with no place for wording: its documents cannot be approved', async () => {
    const { DraftEngine } = await import('../modules/documents/drafts/draft.engine.js');
    const { StorageService } = await import('../modules/documents/storage/storage.service.js');
    const template = await prisma.documentTemplate.findUniqueOrThrow({ where: { templateCode: 'CAT-006' }, include: { versions: true } });
    const file = await StorageService.writeFile(`templates/CAT-006/early_${t.run}.docx`, DraftEngine.buildDocxFromText('Early layout', 'Client: {{Client.Name}}'));
    await prisma.templateVersion.updateMany({ where: { templateId: template.id, status: 'Published' }, data: { status: 'Superseded' } });
    const early = await prisma.templateVersion.create({
      data: {
        templateId: template.id, versionNumber: 'v0.9', docxStorageKey: file.storageKey, sha256Checksum: file.sha256Checksum, status: 'Published', createdById: users.super_admin,
        changeSummary: 'Initial automated catalog materialization',
        fieldMappings: { create: [{ placeholderTag: '{{Client.Name}}', sourceEntity: 'Client', sourceField: 'name', isRequired: true }] },
      },
    });
    const own = await newMatter(client.id, 'pa-civ', 'Early template');
    const d = await draftOf(make(para, 'CAT-006', own.id));
    assert.equal(d.reviewState, 'DRAFT');
    assert.equal(d.pendingWording.length, 6);
    // The same draft as the older code stored it: without a flag.
    await prisma.documentDraft.update({ where: { id: d.id }, data: { missingFieldsFlags: '[]' } });
    const refused = await api('POST', `/documents/drafts/${d.id}/approve`, atty, {});
    assert.equal(refused.status, 422);
    assert.equal(refused.code, 'MISSING_REQUIRED_LEGAL_DATA');
    assert.equal((await prisma.documentDraft.findUniqueOrThrow({ where: { id: d.id } })).finalDocumentId, null);
    // A version the firm made itself is the firm's text.
    await prisma.templateVersion.update({ where: { id: early.id }, data: { changeSummary: 'Uploaded by the firm' } });
    assert.equal((await api('POST', `/documents/drafts/${d.id}/approve`, atty, {})).status, 200);
  });

  await test('Names come from the records: a request cannot put another client, attorney or matter into a document', async () => {
    const d = await draftOf(make(para, 'CAT-002', open.id, {
      ...(await factsFor('CAT-002')), 'Attorney.Name': 'Assigned Counsel', 'Attorney.name': 'Assigned Counsel', name: 'Someone Else',
      'Client.Name': 'Someone Else', 'Client.name': 'Someone Else', 'Matter.Title': 'Other v. Other', title: 'Other v. Other',
    }));
    const text = textOf(await api('GET', `/documents/drafts/${d.id}/download?format=docx`, para));
    for (const real of [attorneyName, `Dana Reyes ${t.run}`]) assert.ok(text.includes(real), real);
    assert.deepEqual(text.split('\n').filter((l) => /Assigned Counsel|Someone Else|Other v\. Other/.test(l)), []);
  });

  await test('Review: facts first, then the attorney is asked once, and each decision shows as what it is', async () => {
    const facts = await factsFor(OTHER);
    const bare = await draftOf(make(para, OTHER, open.id));
    if (Object.keys(facts).length) {
      assert.equal(bare.reviewState, 'DRAFT');
      refused(await api('POST', `/documents/drafts/${bare.id}/submit-review`, para, {}), 422, 'MISSING_REQUIRED_LEGAL_DATA');
    }
    const d = await draftOf(make(para, OTHER, open.id, facts));
    assert.equal(d.missingDataCount, 0);
    refused(await api('POST', `/documents/drafts/${d.id}/submit-review`, bill, {}), 403);
    const sent = ok(await api('POST', `/documents/drafts/${d.id}/submit-review`, para, { notes: 'Please read' })).draft;
    assert.equal(sent.reviewState, 'AWAITING_ATTORNEY_REVIEW');
    assert.equal(sent.submittedForReview.byName, `Isolated paralegal ${t.run}`);
    assert.ok(sent.pendingWording.length > 0);
    refused(await api('POST', `/documents/drafts/${d.id}/submit-review`, para, {}), 409, 'ALREADY_SUBMITTED');
    assert.ok((await prisma.task.count({ where: { matterId: open.id, assignedToUserId: users.attorney, title: { contains: 'eview' } } })) > 0);

    refused(await api('POST', `/documents/drafts/${d.id}/approve`, para, {}), 403);
    refused(await api('POST', `/documents/drafts/${d.id}/approve`, atty, {}), 422, 'MISSING_REQUIRED_LEGAL_DATA');
    assert.equal(await prisma.document.count({ where: { matterId: open.id } }), 0, 'a refused approval leaves nothing behind');

    ok(await api('POST', `/documents/drafts/${d.id}/reject`, atty, { rejectionReason: 'Wrong date', needsCorrection: true }));
    const back = ok(await api('GET', `/documents/drafts/${d.id}`, para));
    assert.equal((back.draft || back).reviewState, 'NEEDS_CORRECTION');
    const e = await draftOf(make(para, OTHER, open.id, facts));
    ok(await api('POST', `/documents/drafts/${e.id}/reject`, atty, { rejectionReason: 'Not needed' }));
    const no = ok(await api('GET', `/documents/drafts/${e.id}`, para));
    assert.equal((no.draft || no).reviewState, 'REJECTED');
    refused(await api('POST', `/documents/drafts/${e.id}/approve`, atty, {}), 400);
  });

  let approved: any;
  await test('Approval: the draft mark is on every copy before it and on none after it, and the record says who, when and what', async () => {
    const d = await draftOf(make(para, SHARED, open.id, await factsFor(SHARED)));
    const get = (f: string, token = para) => api('GET', `/documents/drafts/${d.id}/download?format=${f}`, token);
    const pdfText = async (r: ApiResult) => {
      const { PDFParse } = await import('pdf-parse');
      const p = new PDFParse({ data: new Uint8Array(r.body) });
      const x = (await p.getText()).text;
      await p.destroy();
      return x;
    };
    assert.ok(textOf(await get('docx')).startsWith(DRAFT_MARK));
    const draftPdf = await pdfText(await get('pdf'));
    assert.ok(draftPdf.includes(DRAFT_MARK) && draftPdf.includes(AI_NOTE));
    ok(await api('POST', `/documents/drafts/${d.id}/approve`, atty, { notes: 'Read and approved' }));
    const row = await prisma.documentDraft.findUniqueOrThrow({ where: { id: d.id }, include: { reviewedByUser: true } });
    assert.equal(row.reviewedByUser!.name, attorneyName);
    assert.ok(row.reviewedAt && row.finalDocumentId);
    assert.ok(!textOf(await get('docx')).includes(DRAFT_MARK));
    const pdf = await pdfText(await get('pdf'));
    for (const own of [DRAFT_MARK, AI_NOTE, d.draftCode, 'CONFIDENTIAL LEGAL INSTRUMENT']) assert.ok(!pdf.includes(own), own);
    const version = await prisma.documentVersion.findFirstOrThrow({ where: { documentId: row.finalDocumentId! } });
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'DOCUMENT_DRAFT_APPROVED', resourceId: d.id } });
    assert.equal((log.details as any).sha256Checksum, version.sha256Checksum);
    assert.equal((log.details as any).templateCode, SHARED);
    assert.equal(await prisma.auditLog.count({ where: { action: 'DOCUMENT_DRAFT_DOWNLOADED', resourceId: d.id } }), 4);
    assert.ok((await api('POST', `/documents/drafts/${d.id}/approve`, atty, {})).status >= 400, 'approved once');
    assert.equal(await prisma.document.count({ where: { matterId: open.id } }), 1);
    approved = { ...d, documentId: row.finalDocumentId, checksum: version.sha256Checksum, docxKey: row.docxStorageKey, pdfKey: row.pdfStorageKey };
  });

  await test('Versions: a changed source makes a new draft and leaves the approved document exactly as it was', async () => {
    const bytes = await StorageService.readFile(approved.docxKey);
    await prisma.documentDraft.update({ where: { id: approved.id }, data: { isStale: true } });
    const made = ok(await api('POST', `/documents/drafts/${approved.id}/regenerate`, para, {}));
    refused(await api('POST', `/documents/drafts/${made.candidateDraftId}/approve`, atty, {}), 400, 'INVALID_STATE_TRANSITION');
    refused(await api('POST', `/documents/drafts/${approved.id}/accept/${made.candidateDraftId}`, para, {}), 403);
    const both = await Promise.all([1, 2].map(() => api('POST', `/documents/drafts/${approved.id}/accept/${made.candidateDraftId}`, atty, {})));
    assert.equal(both.filter((r) => r.status === 200).length, 1, 'accepted once');
    const old = await prisma.documentDraft.findUniqueOrThrow({ where: { id: approved.id } });
    assert.equal(old.status, 'Approved');
    assert.ok((await StorageService.readFile(old.docxStorageKey!)).equals(bytes));
    const next = await prisma.documentDraft.findUniqueOrThrow({ where: { id: made.candidateDraftId } });
    assert.equal(next.status, 'Draft');
    assert.notEqual(next.docxStorageKey, old.docxStorageKey);
    assert.equal((await prisma.documentVersion.findFirstOrThrow({ where: { documentId: approved.documentId } })).sha256Checksum, approved.checksum);
  });

  await test('Files: a lost approved file comes back only if identical, and a failed save leaves no draft behind', async () => {
    const url = `/documents/drafts/${approved.id}/download?format=docx`;
    await lose(approved.docxKey);
    ok(await api('GET', url, para));
    await lose(approved.docxKey);
    await prisma.matter.update({ where: { id: open.id }, data: { title: 'Another title' } });
    ok(await api('GET', url, para)); // the copy kept with the draft, not one made from the changed matter
    const back = crypto.createHash('sha256').update(await StorageService.readFile(approved.docxKey)).digest('hex');
    assert.equal(await prisma.documentVersion.count({ where: { documentId: approved.documentId, sha256Checksum: back } }), 1);

    // Without a kept copy it could only be made from the changed matter, so it is refused
    const { missingFieldsFlags: flags } = await prisma.documentDraft.findUniqueOrThrow({ where: { id: approved.id } });
    const setFlags = (value: any) => prisma.documentDraft.update({ where: { id: approved.id }, data: { missingFieldsFlags: value } });
    await setFlags((flags as any[]).filter((f) => f?.type !== 'KEPT_FILE'));
    await lose(approved.docxKey);
    refused(await api('GET', url, para), 409, 'APPROVED_FILE_MISSING');
    await setFlags(flags);
    await prisma.matter.update({ where: { id: open.id }, data: { title: open.title } });

    const doc = await prisma.documentVersion.findFirstOrThrow({ where: { documentId: approved.documentId } });
    if (StorageService.exists(doc.s3StorageKey)) await lose(doc.s3StorageKey);
    refused(await api('GET', `/documents/${approved.documentId}/download`, para), 404, 'DOCUMENT_FILE_MISSING');

    const facts = await factsFor(OTHER);
    const count = await prisma.documentDraft.count();
    const write = StorageService.writeFile;
    (StorageService as any).writeFile = async (key: string, ...rest: any[]) => {
      if (key.startsWith('drafts/')) throw new Error('disk full (test)');
      return (write as any).call(StorageService, key, ...rest);
    };
    const failed = await make(para, OTHER, open.id, facts).finally(() => ((StorageService as any).writeFile = write));
    refused(failed, 500);
    assert.equal(await prisma.documentDraft.count(), count);
  });

  await test('Ethical wall: a person outside it cannot list, read, download, submit or make its documents', async () => {
    const d = await draftOf(make(admin, SHARED, walled.id, await factsFor(SHARED)));
    await prisma.documentDraft.update({ where: { id: d.id }, data: { isStale: true } });
    const calls: [string, string, object?][] = [
      ['GET', `/documents/drafts/${d.id}`],
      ['GET', `/documents/drafts/${d.id}/download?format=docx`],
      ['GET', `/documents/drafts/${d.id}/download?format=pdf`],
      ['POST', `/documents/drafts/${d.id}/submit-review`, {}],
      ['POST', `/documents/drafts/${d.id}/regenerate`, {}],
      ['GET', `/documents/drafts/outdated?matterId=${walled.id}`],
    ];
    for (const [method, url, body] of calls) refused(await api(method, url, para, body), 403);
    refused(await make(para, SHARED, walled.id), 403);
    const listed = async (token: string) => {
      const [a, b] = await Promise.all(['/documents/drafts/outdated', '/documents/drafts?limit=100'].map((u) => api('GET', u, token)));
      return [a, b].map((r) => JSON.stringify(ok(r)).includes(d.id));
    };
    assert.deepEqual(await listed(para), [false, false]);
    assert.deepEqual(await listed(admin), [true, true]);

    await prisma.documentDraft.update({ where: { id: d.id }, data: { isStale: false } });
    ok(await api('POST', `/documents/drafts/${d.id}/approve`, admin, {}));
    const docId = (await prisma.documentDraft.findUniqueOrThrow({ where: { id: d.id } })).finalDocumentId;
    const code = (await prisma.document.findUniqueOrThrow({ where: { id: docId! } })).documentCode;
    for (const id of [docId, code]) for (const path of ['', '/download', '/versions']) refused(await api('GET', `/documents/${id}${path}`, para), 403);
    ok(await api('GET', `/documents/${docId}/download`, admin));
    refused(await api('GET', `/documents/drafts/${d.id}/download?format=docx`, null), 401);
  });

  await test('A template file uploaded for a document that needs wording waits for the attorney', async () => {
    const code = inArea.find((d: any) => ![SHARED, MIXED, OTHER].includes(d.code))!.code;
    const template = await prisma.documentTemplate.findFirstOrThrow({ where: { templateCode: code } });
    const file = DraftEngine.buildDocxFromText('Uploaded', 'Client: {{Client.Name}}\nTEST WORDING FROM A FILE');
    const { TemplateService } = await import('../modules/templates/template.service.js');
    await TemplateService.uploadVersion(template.id, { versionNumber: 'v9.0', changeSummary: 'From the firm' } as any, { userId: users.super_admin, userRole: 'super_admin' }, file);
    const row = await prisma.templateVersion.findFirstOrThrow({ where: { templateId: template.id, versionNumber: { contains: '9.0' } } });
    assert.equal(row.status, 'Under Review');
    assert.equal((await prisma.documentTemplate.findUniqueOrThrow({ where: { id: template.id } })).currentVersion, template.currentVersion);
    const w = ok(await api('POST', `${wordingUrl(code)}/${row.id}/approve`, atty, { confirm: true }));
    assert.equal(w.review.status, 'APPROVED');
    const d = await draftOf(make(para, code, open.id));
    assert.match(textOf(await api('GET', `/documents/drafts/${d.id}/download?format=docx`, para)), /TEST WORDING FROM A FILE/);
  });

  await finish();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

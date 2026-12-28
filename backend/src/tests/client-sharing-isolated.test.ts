/**
 * What the client sees in the portal, portal passwords in the database, the contested-litigation mark, intake warnings
 * and questionnaires, a second injury recovery, and files sent with a letter. Real database, real HTTP API.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import PizZip from 'pizzip';
import { startIsolated } from './isolated-harness.js';

async function main() {
  // The old password file of this run lives in its own folder.
  const { prisma, api, tokens, users, newClient, newMatter, test, finish, run } = await startIsolated();
  const { super_admin: SA, attorney: AT, paralegal: PL, billing: BL } = tokens;
  const { ClientPortalService } = await import('../modules/portal/portal.service.js');
  const { PortalCredentialService } = await import('../modules/portal/portal-credential.service.js');
  const secret = () => `Aa1!${randomBytes(9).toString('hex')}`;
  const today = new Date().toISOString().slice(0, 10);

  const file = async (m: any, title: string, text: string, extra: object = {}) => {
    const d = await api('POST', '/documents', AT, { matterId: m.id, clientId: m.clientId, title, category: 'Correspondence', ...extra });
    assert.equal(d.status, 201, d.message);
    const doc = d.data.document || d.data;
    const up = await api('POST', `/documents/${doc.id}/upload`, AT, { fileName: `${title}.txt`, fileType: 'text/plain', fileContentBase64: Buffer.from(text).toString('base64') });
    assert.ok(up.status < 300, `${up.status} ${up.message}`);
    return doc;
  };

  await test('A document hidden from the client cannot be listed, downloaded or signed in the portal', async () => {
    const client = await newClient('Shown');
    await prisma.client.update({ where: { id: client.id }, data: { portalAccessEnabled: true } });
    const m = await newMatter(client.id, 'pa-civ', 'Shown');
    const doc = await file(m, 'Fee agreement', 'hello');
    const code = secret();
    await ClientPortalService.setClientCredential(client.id, code);
    const { token } = await ClientPortalService.authenticateClient(client.email, code);
    const listed = async () => (await api('GET', `/portal/matters/${m.id}/documents`, token)).data.map((d: any) => d.id);
    const download = () => api('GET', `/portal/matters/${m.id}/documents/${doc.id}/download`, token);

    const show = (visible: any, t = AT, id = doc.id) => api('PATCH', `/documents/${id}/client-visibility`, t, { visible });
    assert.equal((await show('no')).status, 422);
    assert.equal((await show(false, token)).status, 403);
    assert.deepEqual(await listed(), [], 'hidden until the firm shows it');
    assert.equal((await show(true)).status, 200);
    assert.deepEqual(await listed(), [doc.id]);
    assert.equal((await download()).status, 200);
    const off = await show(false);
    assert.equal(off.status, 200, off.message);
    assert.equal(off.data.document.clientVisible, false);
    assert.deepEqual(await listed(), []);
    assert.equal((await download()).status, 404);
    const sign = await api('POST', '/portal/documents/sign', token, { documentId: doc.id, signerName: 'Client' });
    assert.ok(sign.status >= 400, String(sign.status));
    await assert.rejects(() => ClientPortalService.signDocument(client.id, { documentId: doc.id, signerName: 'Client' } as any), /not found/);
    const row = (await api('GET', `/documents?matterId=${m.id}`, AT)).data;
    assert.equal((row.documents || row).find((d: any) => d.id === doc.id).clientVisible, false);
    assert.equal((await api('GET', `/documents/${doc.id}`, AT)).data.document.clientVisible, false);

    assert.equal((await show(true)).status, 200);
    assert.deepEqual(await listed(), [doc.id]);
    await api('PATCH', `/documents/${doc.id}`, AT, { isPrivileged: true, privilegeType: 'Work Product' });
    assert.equal((await show(true)).code, 'PRIVILEGED_DOCUMENT');
    assert.deepEqual(await listed(), []);
    assert.equal(await prisma.auditLog.count({ where: { resourceId: doc.id, action: { in: ['DOCUMENT_HIDDEN_FROM_CLIENT', 'DOCUMENT_SHOWN_TO_CLIENT'] } } }), 3);
  });

  await test('Portal passwords are kept in the database; five wrong tries lock the account, even at once', async () => {
    const client = await newClient('Locked');
    await prisma.client.update({ where: { id: client.id }, data: { portalAccessEnabled: true } });
    const code = secret();
    await ClientPortalService.setClientCredential(client.id, code);
    const row = await prisma.portalCredential.findUniqueOrThrow({ where: { clientId: client.id } });
    assert.ok(row.passwordHash.startsWith('$2') && !row.passwordHash.includes(code));
    await Promise.allSettled([1, 2, 3, 4, 5].map(() => PortalCredentialService.verifyClientCredential(client.id, 'wrong-code')));
    const locked = await prisma.portalCredential.findUniqueOrThrow({ where: { clientId: client.id } });
    assert.equal(locked.failedAttempts, 5, 'every try is counted');
    await assert.rejects(() => PortalCredentialService.verifyClientCredential(client.id, code), /temporarily locked/);
    await prisma.portalCredential.update({ where: { clientId: client.id }, data: { lockedUntil: new Date(Date.now() - 1000) } });
    await PortalCredentialService.verifyClientCredential(client.id, code);
    assert.equal((await prisma.portalCredential.findUniqueOrThrow({ where: { clientId: client.id } })).failedAttempts, 0);
  });

  await test('A password from the old file keeps working and moves to the database; the file is not changed', async () => {
    const { CredentialVaultService } = await import('../modules/integrations/credential-vault.service.js');
    const bcrypt = (await import('bcryptjs')).default;
    const before = process.env.STORAGE_ROOT;
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'lp-portal-'));
    process.env.STORAGE_ROOT = folder;
    try {
      const [client, code] = [await newClient('Old file'), secret()];
      const vault = path.join(folder, 'portal_credentials.enc.json');
      CredentialVaultService.writeEncryptedFile(vault, {
        [client.id]: { clientId: client.id, passwordHash: await bcrypt.hash(code, 4), failedAttempts: 0, lockedUntil: null, updatedAt: '2026-01-02T03:04:05.678Z' },
      });
      const bytes = fs.readFileSync(vault);
      PortalCredentialService.clearCache();
      const versions = await Promise.all([1, 2, 3].map(() => PortalCredentialService.credentialVersion(client.id)));
      assert.deepEqual(versions, Array(3).fill(Date.parse('2026-01-02T03:04:05.678Z')), 'open sessions stay valid');
      await PortalCredentialService.verifyClientCredential(client.id, code);
      assert.equal(await prisma.portalCredential.count({ where: { clientId: client.id } }), 1);
      const next = secret();
      await PortalCredentialService.setClientCredential(client.id, next);
      await assert.rejects(() => PortalCredentialService.verifyClientCredential(client.id, code), /Invalid/);
      assert.ok(fs.readFileSync(vault).equals(bytes));
    } finally {
      if (before === undefined) delete process.env.STORAGE_ROOT;
      else process.env.STORAGE_ROOT = before;
      PortalCredentialService.clearCache();
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });

  await test('Contested litigation is saved on the matter and shown in the list', async () => {
    const client = await newClient('Contested');
    const m = await newMatter(client.id, 'pa-prob', 'Contested');
    assert.equal((await api('GET', `/matters/${m.id}`, AT)).data.matter.isLitigationContested, false);
    const on = await api('PUT', `/matters/${m.id}`, AT, { isLitigationContested: true });
    assert.equal(on.data.matter.isLitigationContested, true, on.message);
    assert.equal((await api('PUT', `/matters/${m.id}`, AT, { judge: 'Hon. A' })).data.matter.isLitigationContested, true, 'other edits leave it');
    const list = (await api('GET', `/matters?clientId=${client.id}&limit=50`, AT)).data;
    assert.equal(list.find((x: any) => x.id === m.id).isLitigationContested, true);
    assert.equal((await api('PUT', `/matters/${m.id}`, AT, { isLitigationContested: 'yes' })).status, 422);
  });

  const intake = (name: string, extra: object = {}) =>
    api('POST', '/intakes', AT, {
      prospectiveClient: `${name} ${run}`, email: `${name.toLowerCase().replace(/\W+/g, '.')}.${run}@iso-firm.example`, phone: `801-555-${String(1000 + Math.floor(Math.random() * 8999))}`,
      practiceAreaId: 'pa-fam', adverseParties: 'None', matterSummary: 'Wants advice.', ...extra,
    });
  const convert = async (id: string, extra: object = {}) => {
    const c = await api('POST', `/intakes/${id}/clear-conflict`, AT, { status: 'Review Completed', notes: 'Reviewed every listed match.' });
    assert.equal(c.status, 200, c.message);
    return api('POST', `/intakes/${id}/convert-matter`, AT, { responsibleAttorneyId: users.attorney, billingType: 'Hourly', hourlyRate: 300, ...extra });
  };

  await test('A new intake names earlier intakes and clients with the same email or phone', async () => {
    const [email, phone] = [`same.${run}@iso-firm.example`, '(801) 555-7711'];
    const first = await intake('First Person', { email, phone });
    assert.deepEqual(first.data.intake.possibleDuplicates, []);
    const second = await intake('Second Person', { email, phone: '801.555.7711' });
    assert.equal(second.status, 201, second.message);
    const [d] = second.data.intake.possibleDuplicates;
    assert.deepEqual([d.kind, d.id, d.matchedOn], ['intake', first.data.intake.id, ['email', 'phone']]);
    assert.deepEqual((await intake('Third', { phone: '801-444-7711' })).data.intake.possibleDuplicates, [], 'the same last four digits are not enough');
    const c = await newClient('Known');
    const e = await intake('Fourth', { email: c.email });
    assert.deepEqual(e.data.intake.possibleDuplicates.map((x: any) => [x.kind, x.id]), [['client', c.id]]);
  });

  const answers = (practiceAreaId: string, values: object) => `Wants advice.\n\n[INTAKE_ANSWERS: ${JSON.stringify({ practiceAreaId, values })}]`;
  await test("Questionnaire answers reach the practice area's record and never show as code", async () => {
    const i = await intake('Answers', { matterSummary: answers('pa-fam', { caseType: 'Divorce', marriageDate: '2015-06-01', hasMinorChildren: true, notes: 'Two children [ages 4 and 6]' }) });
    const r = await convert(i.data.intake.id);
    assert.equal(r.status, 201, r.message);
    assert.ok(!r.data.warnings.some((w: any) => w.code === 'QUESTIONNAIRE_NOT_COPIED'), JSON.stringify(r.data.warnings));
    const saved = await prisma.familyLawCase.findUniqueOrThrow({ where: { matterId: r.data.matter.id } });
    assert.deepEqual([saved.caseType, saved.hasMinorChildren, saved.marriageDate?.toISOString().slice(0, 10), saved.notes], ['Divorce', true, '2015-06-01', 'Two children [ages 4 and 6]']);
    const m = await prisma.matter.findUniqueOrThrow({ where: { id: r.data.matter.id }, include: { client: true } });
    assert.ok(!/INTAKE_ANSWERS|\{/.test(`${m.description} ${m.client.notes}`), `${m.description} ${m.client.notes}`);
  });

  await test('Answers that are incomplete give a warning and the matter is still created', async () => {
    const i = await intake('Partial', { practiceAreaId: 'pa-prob', matterSummary: answers('pa-prob', { decedentName: 'Ann' }) });
    const r = await convert(i.data.intake.id);
    assert.equal(r.status, 201, r.message);
    const w = r.data.warnings.find((x: any) => x.code === 'QUESTIONNAIRE_NOT_COPIED');
    assert.match(w?.message || '', /dateOfDeath/);
    assert.equal(await prisma.probateCase.count({ where: { matterId: r.data.matter.id } }), 0);
    const other = await intake('Changed area', { practiceAreaId: 'pa-crim', matterSummary: answers('pa-fam', { caseType: 'Divorce' }) });
    const o = await convert(other.data.intake.id);
    assert.equal(o.status, 201, o.message);
    assert.equal(await prisma.familyLawCase.count({ where: { matterId: o.data.matter.id } }), 0, 'answers of another area are not used');
  });

  await test('A second recovery needs its payer named, pays once, and never repeats costs or liens', async () => {
    const client = await newClient('Recovery');
    const m = await newMatter(client.id, 'pa-pi', 'Recovery', { billingType: 'Contingency', hourlyRate: null, contingencyPercentage: 30 });
    const e = await api('POST', '/expenses', SA, { matterId: m.id, date: today, category: 'Expert Fee', amount: 1000, vendorName: 'Expert' });
    assert.equal(e.status, 201, e.message);
    await api('POST', `/pi/matters/${m.id}/liens`, AT, { lienholderName: 'IHC', assertedAmount: 2000, verifiedAmount: 2000, negotiatedAmount: 2000, finalPayoffAmount: 2000, status: 'Written Payoff Confirmed' });
    const save = (body: object) => api('POST', `/pi/matters/${m.id}/settlements`, AT, { contingencyFeePercentage: 30, ...body });
    const current = (r: any) => r.data.versions.find((v: any) => v.versionNumber === r.data.currentVersionNumber) || r.data.versions[0];
    const pay = (id: string) => api('POST', `/pi/matters/${m.id}/settlements/${id}/execute`, BL, {});
    const one = await save({ grossSettlementAmount: 100000 });
    assert.ok(one.status < 300, one.message);
    assert.match(one.data.warnings.join(), /No fee agreement document/);
    const paid = await pay(current(one).id);
    assert.equal(paid.status, 201, paid.message);
    assert.ok(paid.data.warnings.some((w: string) => /No fee agreement/.test(w)));

    assert.equal((await save({ grossSettlementAmount: 50000 })).code, 'SETTLEMENT_ALREADY_EXECUTED');
    assert.equal((await save({ grossSettlementAmount: 50000, additionalRecovery: { source: ' ' } })).code, 'SETTLEMENT_ALREADY_EXECUTED');
    await file(m, 'Signed fee agreement', 'signed', { category: 'Engagement' });
    const two = await save({ grossSettlementAmount: 50000, additionalRecovery: { source: 'Underinsured motorist carrier' } });
    assert.ok(two.status < 300, two.message);
    assert.deepEqual(two.data.warnings, []);
    assert.notEqual(two.data.id, one.data.id);
    const v = current(two);
    assert.deepEqual([v.calculatedAttorneyFee, v.totalLitigationCosts, v.totalMedicalLiens, v.netClientRecovery].map(Number), [15000, 0, 0, 35000]);
    const revised = await save({ grossSettlementAmount: 60000 });
    assert.ok(revised.status < 300, 'the open second recovery can be corrected without confirming again');
    assert.equal(revised.data.id, two.data.id);

    // An unconfirmed draft left over from before may never be paid.
    const stray = await prisma.pISettlementDisbursement.create({
      data: { matterId: m.id, settlementTitle: 'Stray', status: 'DRAFT', versions: { create: { versionNumber: 1, grossSettlementAmount: 10, contingencyFeePercentage: 0, calculatedAttorneyFee: 0, totalLitigationCosts: 0, totalClientAdvances: 0, totalMedicalLiens: 0, otherDeductions: 0, netClientRecovery: 10, versionStatus: 'DRAFT', createdByUserId: users.attorney } } } as any,
      include: { versions: true },
    });
    assert.equal((await pay(stray.versions[0].id)).code, 'SETTLEMENT_ALREADY_EXECUTED');

    const both = await Promise.all([pay(v.id), pay(current(revised).id)]);
    assert.deepEqual(both.map((r) => r.status).sort(), [201, 409], both.map((r) => r.message).join(' | '));
    const lines = await prisma.pISettlementExecutionLine.findMany({ where: { settlementExecution: { settlementVersion: { settlementDisbursementId: two.data.id } } } as any });
    assert.ok(!lines.some((l) => ['LIEN_PAYOFF', 'LITIGATION_COSTS'].includes(l.disbursementRole)));
    assert.equal(Number((await prisma.trustSubLedger.findUniqueOrThrow({ where: { matterId: m.id } })).balance), 0);
    assert.equal(await prisma.pISettlementExecution.count({ where: { settlementVersion: { settlementDisbursement: { matterId: m.id } } } }), 2);
  });

  await test('With the two-person rule on, whoever prepared a settlement cannot pay it out', async () => {
    await api('PUT', '/trust/approval-policy', SA, { required: true, minAmount: 0 });
    try {
      const client = await newClient('Prepared');
      const m = await newMatter(client.id, 'pa-pi', 'Prepared', { billingType: 'Contingency', hourlyRate: null, contingencyPercentage: 30 });
      const s = await api('POST', `/pi/matters/${m.id}/settlements`, SA, { grossSettlementAmount: 1000, contingencyFeePercentage: 30 });
      const url = `/pi/matters/${m.id}/settlements/${s.data.versions[0].id}/execute`;
      assert.equal((await api('POST', url, SA, {})).code, 'SECOND_APPROVER_REQUIRED');
      assert.equal((await api('POST', url, BL, {})).status, 201);
    } finally {
      await api('PUT', '/trust/approval-policy', SA, { required: false });
    }
  });

  await test('Files go out with a letter: chosen version, numbered, checked, and recorded when sent', async () => {
    const pub = await api('POST', '/documents/automations/publish-content', SA, { dryRun: false });
    assert.ok(pub.status < 300, pub.message);
    const client = await newClient('Letter');
    const [m, other] = [await newMatter(client.id, 'pa-civ', 'Letter'), await newMatter(client.id, 'pa-civ', 'Elsewhere')];
    const made = await api('POST', '/documents/drafts/generate', PL, { matterId: m.id, templateId: 'CAT-004', allowIncomplete: true });
    assert.equal(made.status, 201, made.message);
    const draft = made.data.draft;
    const set = (documentIds: string[], token = PL) => api('PUT', `/documents/drafts/${draft.id}/enclosures`, token, { documentIds });
    const [a, b, away, priv] = [await file(m, 'Exhibit A', 'first text'), await file(m, 'Exhibit B', 'second text'), await file(other, 'Away', 'x'), await file(m, 'Notes', 'secret', { isPrivileged: true })];
    assert.equal((await set([away.id])).code, 'DOCUMENT_NOT_IN_MATTER');
    assert.equal((await set([a.id, priv.id])).code, 'PRIVILEGED_DOCUMENT');
    const chosen = await set([b.id, a.id]);
    assert.equal(chosen.status, 200, chosen.message);
    assert.deepEqual(chosen.data.draft.enclosures.map((x: any) => x.title), ['Exhibit B', 'Exhibit A'], 'in the order chosen');
    assert.deepEqual(chosen.data.draft.pendingWording, draft.pendingWording, 'enclosures are not a reason to hold the letter back');
    assert.equal(chosen.data.draft.missingDataCount, draft.missingDataCount);

    // A newer version uploaded later does not slip into the package.
    await api('POST', `/documents/${a.id}/upload`, AT, { fileName: 'Exhibit A.txt', fileType: 'text/plain', fileContentBase64: Buffer.from('changed later').toString('base64') });
    const zipped = await api('GET', `/documents/drafts/${draft.id}/package`, PL);
    assert.equal(zipped.status, 200, zipped.message);
    const zip = new PizZip(zipped.body);
    const names = Object.keys(zip.files).sort();
    assert.equal(names.length, 4, names.join());
    assert.equal(zip.file(names.find((n) => n.startsWith('Enclosure 2'))!)!.asText(), 'first text');
    assert.ok(names.some((n) => n.startsWith('DRAFT_') && n.endsWith('.pdf')), 'the letter says that it is a draft');
    assert.match(zip.file('Contents.txt')!.asText(), /DRAFT - not approved/);

    const again = await api('POST', `/documents/drafts/${draft.id}/regenerate`, AT, {});
    assert.ok(again.status < 300, again.message);
    const copies = await prisma.documentDraft.findMany({ where: { matterId: m.id, status: 'Candidate' } });
    assert.equal(copies.length, 1);
    assert.equal((await api('GET', `/documents/drafts/${copies[0].id}`, PL)).data.draft.enclosures.length, 2, 'a new version of the letter keeps them');

    await prisma.documentDraft.update({ where: { id: draft.id }, data: { status: 'Approved' } });
    assert.equal((await set([a.id], PL)).code, 'ATTORNEY_ONLY');
    await prisma.document.update({ where: { id: b.id }, data: { isPrivileged: true } });
    const send = () => api('POST', `/documents/drafts/${draft.id}/send`, AT, { recipient: { name: 'Court clerk', mailingAddress: '1 Main St' }, channel: 'CERTIFIED_MAIL' });
    assert.equal((await send()).code, 'PRIVILEGED_DOCUMENT', 'a file marked privileged afterwards stops the letter');
    await prisma.document.update({ where: { id: b.id }, data: { isPrivileged: false } });
    const sent = await send();
    assert.equal(sent.status, 200, sent.message);
    assert.equal(sent.data.transmission.enclosures.length, 2);
    assert.equal((await set([], AT)).code, 'DRAFT_CLOSED');
  });

  await finish();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

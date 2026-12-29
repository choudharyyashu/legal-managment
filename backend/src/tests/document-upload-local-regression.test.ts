import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import PDFDocument from 'pdfkit';
import PizZip from 'pizzip';
import dotenv from 'dotenv';

dotenv.config({ path: process.env.DOTENV_CONFIG_PATH || '.env.dev3-test' });
assert.match(process.env.DATABASE_URL || '', /127\.0\.0\.1(?::\d+)?\/legalpro_dev3_test/i, 'test must target only local legalpro_dev3_test');
for (const name of ['RAILWAY_URL', 'RESEND_API_KEY', 'SENDGRID_API_KEY', 'AWS_ACCESS_KEY_ID']) {
  process.env[name] = '';
}

function makePdf(text: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.text(text);
    doc.end();
  });
}

function makeDocx(text: string): Buffer {
  const zip = new PizZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>');
  zip.file('word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`);
  return zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' });
}

async function main() {
  const { prisma } = await import('../config/database.js');
  const { UserService } = await import('../modules/users/user.service.js');
  const { DocumentService } = await import('../modules/documents/document.service.js');
  const { StorageService } = await import('../modules/documents/storage/storage.service.js');
  const nonce = crypto.randomUUID();
  const admin = await prisma.user.findFirst({ where: { role: 'super_admin', status: 'Active' }, select: { id: true, name: true } });
  assert.ok(admin, 'an existing local Super Admin is required to provision synthetic QA identity');
  const email = `dev3-doc-${nonce.slice(0, 8)}@example.invalid`;
  const password = `T-${crypto.randomBytes(32).toString('base64url')}-9a!`;
  const qaUser = await UserService.createUser({ name: 'Synthetic Document QA', email, password, role: 'super_admin', status: 'Active', initials: 'SDQ' } as any,
    { userId: admin!.id, userName: admin!.name, userRole: 'super_admin' });
  const login = await fetch('http://127.0.0.1:5000/api/v1/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
  assert.equal(login.status, 200, 'synthetic Super Admin login');
  const loginBody: any = await login.json();
  const token = loginBody.data?.accessToken || loginBody.data?.tokens?.accessToken || loginBody.accessToken;
  assert.ok(token, 'login response contains access token');
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };

  const client = await prisma.client.create({ data: { clientNumber: `QA-${nonce.slice(0, 8)}`, name: `Synthetic Document QA ${nonce.slice(0, 8)}`, clientType: 'Individual', email: `client-${nonce.slice(0, 8)}@example.invalid`, phone: '555-0101', assignedAttorneyId: qaUser.id } });
  const unrelatedClient = await prisma.client.create({ data: { clientNumber: `QB-${nonce.slice(0, 8)}`, name: `Synthetic Mismatch QA ${nonce.slice(0, 8)}`, clientType: 'Individual', email: `other-${nonce.slice(0, 8)}@example.invalid`, phone: '555-0102', assignedAttorneyId: qaUser.id } });
  const area = await prisma.practiceArea.findFirst({ where: { isActive: true }, select: { id: true } });
  assert.ok(area, 'local practice area exists');
  const matter = await prisma.matter.create({ data: { matterNumber: `M-QA-${nonce.slice(0, 8)}`, clientId: client.id, title: `Synthetic repository QA ${nonce.slice(0, 8)}`, practiceAreaId: area!.id, responsibleAttorneyId: qaUser.id, billingType: 'No Charge', openDate: new Date() } });

  const marker = `DOCQA_${nonce.replace(/-/g, '').slice(0, 12)}`;
  const ocrMarker = `OCRONLY_${nonce.replace(/-/g, '').slice(0, 12)}`;
  const pdf = await makePdf(`Synthetic PDF OCR test marker ${ocrMarker}. This content is authorized test data.`);
  const docx = makeDocx(`Synthetic DOCX marker ${marker}`);
  const pdfUpload = await fetch('http://127.0.0.1:5000/api/v1/documents/upload', { method: 'POST', headers, body: JSON.stringify({ matterId: matter.id, clientId: client.id, title: `Synthetic PDF ${marker}`, category: 'Other', fileName: `${marker}.pdf`, fileType: 'application/pdf', fileContentBase64: pdf.toString('base64') }) });
  assert.equal(pdfUpload.status, 201, `PDF upload: ${pdfUpload.status}`);
  const pdfBody: any = await pdfUpload.json();
  const pdfDoc = pdfBody.data.document;
  assert.ok(pdfBody.data.ocrExtraction?.text?.includes(ocrMarker), 'PDF OCR extraction contains a unique body-only marker');
  const docxForm = new FormData();
  docxForm.set('matterId', matter.id); docxForm.set('clientId', client.id); docxForm.set('title', `Synthetic DOCX ${marker}`); docxForm.set('category', 'Other');
  docxForm.set('file', new Blob([docx], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), `${marker}.docx`);
  const docxUpload = await fetch('http://127.0.0.1:5000/api/v1/documents/upload', { method: 'POST', headers: { authorization: headers.authorization }, body: docxForm });
  assert.equal(docxUpload.status, 201, `DOCX multipart upload: ${docxUpload.status}`);
  const docxBody: any = await docxUpload.json();
  const docxDoc = docxBody.data.document;

  const mismatch = await fetch('http://127.0.0.1:5000/api/v1/documents/upload', { method: 'POST', headers, body: JSON.stringify({ matterId: matter.id, clientId: unrelatedClient.id, title: `Mismatch ${marker}`, category: 'Other', fileName: 'mismatch.pdf', fileType: 'application/pdf', fileContentBase64: pdf.toString('base64') }) });
  assert.equal(mismatch.status, 400, `mismatched client/matter rejected before save (${mismatch.status})`);
  assert.match(await mismatch.text(), /CLIENT_MATTER_MISMATCH/);
  const unsupportedForm = new FormData();
  unsupportedForm.set('matterId', matter.id); unsupportedForm.set('clientId', client.id); unsupportedForm.set('title', 'unsupported');
  unsupportedForm.set('file', new Blob([Buffer.from('synthetic non-executable test bytes')], { type: 'application/x-msdownload' }), 'synthetic.exe');
  const unsupported = await fetch('http://127.0.0.1:5000/api/v1/documents/upload', { method: 'POST', headers: { authorization: headers.authorization }, body: unsupportedForm });
  assert.equal(unsupported.status, 415, `unsupported type rejected (${unsupported.status})`);
  const unsupportedBase64 = await fetch('http://127.0.0.1:5000/api/v1/documents/upload', { method: 'POST', headers, body: JSON.stringify({ matterId: matter.id, clientId: client.id, title: 'unsupported base64', fileName: 'synthetic.exe', fileType: 'application/x-msdownload', fileContentBase64: Buffer.from('synthetic invalid type').toString('base64') }) });
  assert.equal(unsupportedBase64.status, 415, `unsupported base64 type rejected (${unsupportedBase64.status})`);
  const oversizeForm = new FormData();
  oversizeForm.set('matterId', matter.id); oversizeForm.set('clientId', client.id); oversizeForm.set('title', 'oversized');
  oversizeForm.set('file', new Blob([Buffer.alloc(25 * 1024 * 1024 + 1, 0x61)], { type: 'text/plain' }), 'oversized.txt');
  const oversize = await fetch('http://127.0.0.1:5000/api/v1/documents/upload', { method: 'POST', headers: { authorization: headers.authorization }, body: oversizeForm });
  assert.equal(oversize.status, 413, `oversize multipart mapped to 413 (${oversize.status})`);
  const oversizeBase64Bytes = Buffer.alloc(25 * 1024 * 1024 + 1, 0x61);
  const oversizeBase64 = await fetch('http://127.0.0.1:5000/api/v1/documents/upload', { method: 'POST', headers, body: JSON.stringify({ matterId: matter.id, clientId: client.id, title: 'oversized base64', fileName: 'oversized.txt', fileType: 'text/plain', fileContentBase64: oversizeBase64Bytes.toString('base64') }) });
  assert.equal(oversizeBase64.status, 413, `oversize base64 mapped to 413 (${oversizeBase64.status})`);

  const relation = await prisma.document.findUnique({ where: { id: pdfDoc.id }, select: { clientId: true, matterId: true } });
  assert.deepEqual(relation, { clientId: client.id, matterId: matter.id });
  assert.equal(await prisma.document.count({ where: { matterId: matter.id, clientId: unrelatedClient.id } }), 0, 'no mismatch rows persisted');
  const download = await fetch(`http://127.0.0.1:5000/api/v1/documents/${pdfDoc.id}/download`, { headers: { authorization: headers.authorization } });
  assert.equal(download.status, 200);
  const downloaded = Buffer.from(await download.arrayBuffer());
  const shaHeader = download.headers.get('x-sha256-checksum');
  assert.equal(crypto.createHash('sha256').update(downloaded).digest('hex'), shaHeader);
  assert.ok((await StorageService.verifyIntegrity((await prisma.documentVersion.findFirstOrThrow({ where: { documentId: pdfDoc.id } })).s3StorageKey, shaHeader!)).verified);
  const versions = await fetch(`http://127.0.0.1:5000/api/v1/documents/${pdfDoc.id}/versions`, { headers: { authorization: headers.authorization } });
  assert.equal(versions.status, 200);
  assert.equal((await versions.json() as any).data.versions.length, 1);
  const revisionForm = new FormData();
  revisionForm.set('revisionNotes', 'Synthetic QA revision 2');
  revisionForm.set('file', new Blob([makeDocx(`Synthetic revision two ${marker} ${ocrMarker}`)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), `${marker}-revision.docx`);
  const revision = await fetch(`http://127.0.0.1:5000/api/v1/documents/${pdfDoc.id}/upload`, { method: 'POST', headers: { authorization: headers.authorization }, body: revisionForm });
  assert.equal(revision.status, 201, `version upload: ${revision.status}`);
  const versionsAfterRevision = await fetch(`http://127.0.0.1:5000/api/v1/documents/${pdfDoc.id}/versions`, { headers: { authorization: headers.authorization } });
  assert.equal((await versionsAfterRevision.json() as any).data.versions.length, 2, 'prior version preserved after second upload');
  const search = await fetch(`http://127.0.0.1:5000/api/v1/documents?limit=100&search=${encodeURIComponent(ocrMarker)}&ocrSearch=true`, { headers: { authorization: headers.authorization } });
  assert.equal(search.status, 200);
  const storedOcr = await prisma.document.findUnique({ where: { id: pdfDoc.id }, select: { ocrContent: true } });
  assert.ok(storedOcr?.ocrContent?.includes(ocrMarker), `synthetic OCR text persisted in document index (stored=${JSON.stringify(storedOcr?.ocrContent?.slice(0, 120))}, marker=${ocrMarker})`);
  const searchText = await search.text();
  assert.ok(searchText.includes(pdfDoc.id), `OCR search finds synthetic PDF: ${searchText.slice(0, 1200)}`);
  const unauth = await fetch(`http://127.0.0.1:5000/api/v1/documents/${pdfDoc.id}/download`);
  assert.equal(unauth.status, 401, 'document download requires authentication');
  const paralegalRole = await prisma.role.findUnique({ where: { id: 'paralegal' }, select: { id: true } });
  assert.ok(paralegalRole, 'local paralegal role exists for permission regression');
  await prisma.matter.update({ where: { id: matter.id }, data: { description: '[ETHICAL_WALL:ENABLED:Excluded=Paralegal Staff]\nSynthetic QA permission test only.' } });
  const paralegalEmail = `dev3-view-${nonce.slice(0, 8)}@example.invalid`;
  const paralegalPassword = `P-${crypto.randomBytes(32).toString('base64url')}-7b!`;
  await UserService.createUser({ name: 'Synthetic Restricted QA', email: paralegalEmail, password: paralegalPassword, role: 'paralegal', status: 'Active', initials: 'SRQ' } as any,
    { userId: admin!.id, userName: admin!.name, userRole: 'super_admin' });
  const restrictedLogin = await fetch('http://127.0.0.1:5000/api/v1/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: paralegalEmail, password: paralegalPassword }) });
  assert.equal(restrictedLogin.status, 200);
  const restrictedBody: any = await restrictedLogin.json();
  const restrictedToken = restrictedBody.data?.accessToken || restrictedBody.data?.tokens?.accessToken || restrictedBody.accessToken;
  const restrictedDownload = await fetch(`http://127.0.0.1:5000/api/v1/documents/${pdfDoc.id}/download`, { headers: { authorization: `Bearer ${restrictedToken}` } });
  assert.equal(restrictedDownload.status, 403, 'ethical-wall restricted user cannot download document');

  // Isolated failure-injection: make the transaction fail after the file write, then assert compensation removes only that synthetic file.
  const originalTransaction = (prisma as any).$transaction;
  const originalCount = (prisma as any).documentVersion.count;
  const originalWrite = StorageService.writeFile;
  const originalDelete = StorageService.deleteFile;
  const syntheticFailureKey = `vault/${matter.id}/failure-injection/${nonce}.pdf`;
  let wroteKey = '';
  try {
    (prisma as any).documentVersion.count = async () => 0;
    StorageService.writeFile = async (key: string, bytes: Buffer) => { const real = await originalWrite.call(StorageService, key, bytes); wroteKey = real.storageKey; return real; };
    (prisma as any).$transaction = async () => { throw new Error('synthetic transaction failure injection'); };
    await assert.rejects(DocumentService.uploadVersion(pdfDoc.id, { fileName: `${marker}-fail.pdf`, fileType: 'application/pdf', fileContentBase64: pdf.toString('base64') } as any, { userId: qaUser.id, userRole: 'super_admin' }, undefined, { id: qaUser.id, role: 'super_admin' } as any));
    assert.ok(wroteKey, 'failure scenario wrote synthetic test file');
    assert.equal(StorageService.exists(wroteKey), false, 'compensation removed uploaded file after transaction failure');
    wroteKey = '';
    (prisma as any).documentVersion.count = originalCount;
    const failureTitle = `Synthetic transaction failure ${marker}`;
    const docsBefore = await prisma.document.count({ where: { title: failureTitle } });
    await assert.rejects(DocumentService.createAndUploadDocument({ matterId: matter.id, clientId: client.id, title: failureTitle, category: 'Other', fileName: `${marker}-create-fail.pdf`, fileType: 'application/pdf', fileBuffer: pdf }, { userId: qaUser.id, userRole: 'super_admin' }, { id: qaUser.id, role: 'super_admin' } as any));
    assert.ok(wroteKey, 'initial upload failure scenario wrote a synthetic test file');
    assert.equal(StorageService.exists(wroteKey), false, 'initial upload compensation removed file after transaction failure');
    assert.equal(await prisma.document.count({ where: { title: failureTitle } }), docsBefore, 'initial failed transaction did not leave a document row');
  } finally {
    (prisma as any).$transaction = originalTransaction;
    (prisma as any).documentVersion.count = originalCount;
    StorageService.writeFile = originalWrite;
    StorageService.deleteFile = originalDelete;
    if (wroteKey) await StorageService.deleteFile(wroteKey).catch(() => false);
  }

  console.log(JSON.stringify({ status: 'PASS', database: 'legalpro_dev3_test', syntheticClientId: client.id, syntheticMatterId: matter.id, pdfDocumentId: pdfDoc.id, docxDocumentId: docxDoc.id, mismatchStatus: mismatch.status, unsupportedMultipartStatus: unsupported.status, unsupportedBase64Status: unsupportedBase64.status, oversizeMultipartStatus: oversize.status, oversizeBase64Status: oversizeBase64.status, downloadStatus: download.status, integrity: shaHeader, versions: 2, search: 'PASS', unauthenticatedDownload: unauth.status, ethicalWallRestrictedDownload: restrictedDownload.status, consistencyFailureCompensation: 'PASS for initial create and added version' }));
  await prisma.$disconnect();
}

main().catch((err) => { console.error(err); process.exitCode = 1; });

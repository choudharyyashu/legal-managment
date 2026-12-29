import assert from 'node:assert/strict';
import PizZip from 'pizzip';
import { decodeBase64Document, MAX_DOCUMENT_UPLOAD_BYTES, validateDocumentFile } from '../modules/documents/document-upload.validation.js';

function makeDocx(): Buffer {
  const zip = new PizZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>');
  zip.file('word/document.xml', '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>');
  return zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' });
}

const pdf = Buffer.from('%PDF-1.4\nsynthetic test content\n%%EOF');
const docx = makeDocx();
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

assert.equal(validateDocumentFile('synthetic.pdf', 'application/pdf', pdf).fileType, 'application/pdf');
assert.equal(validateDocumentFile('synthetic.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', docx).buffer.length, docx.length);
assert.equal(validateDocumentFile('synthetic.png', 'image/png', png).fileType, 'image/png');
assert.equal(decodeBase64Document(pdf.toString('base64')).toString(), pdf.toString());

assert.throws(() => validateDocumentFile('malware.exe', 'application/x-msdownload', Buffer.from('MZ')), (e: any) => e.statusCode === 415 && e.code === 'UNSUPPORTED_FILE_TYPE');
assert.throws(() => validateDocumentFile('wrong.pdf', 'image/png', png), (e: any) => e.statusCode === 415 && e.code === 'FILE_TYPE_MISMATCH');
assert.throws(() => validateDocumentFile('fake.pdf', 'application/pdf', Buffer.from('not a pdf')), (e: any) => e.code === 'INVALID_FILE_CONTENT');
assert.throws(() => validateDocumentFile('bad.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', Buffer.from('PKnotzip')), (e: any) => e.code === 'INVALID_FILE_CONTENT');
assert.throws(() => validateDocumentFile('too-large.txt', 'text/plain', Buffer.alloc(MAX_DOCUMENT_UPLOAD_BYTES + 1, 0x61)), (e: any) => e.statusCode === 413 && e.code === 'FILE_TOO_LARGE');
assert.throws(() => decodeBase64Document(Buffer.alloc(MAX_DOCUMENT_UPLOAD_BYTES + 1, 0x61).toString('base64')), (e: any) => e.statusCode === 413 && e.code === 'FILE_TOO_LARGE');

console.log('PASS: supported file signatures, DOCX structure, invalid types/content, and 25 MiB limit');

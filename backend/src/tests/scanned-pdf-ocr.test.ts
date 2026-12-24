/** Scanned PDFs: a page that is only a picture is read, a page with real text is kept, and limits are reported. No database. */
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import PDFDocument from 'pdfkit';
import { OcrService } from '../modules/documents/ocr/ocr.service.js';

function picture(lines: string[]): Buffer {
  const canvas = createCanvas(1700, 2200);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 1700, 2200);
  ctx.fillStyle = '#000';
  ctx.font = '48px Arial';
  lines.forEach((line, i) => ctx.fillText(line, 150, 250 + i * 90));
  return canvas.toBuffer('image/png');
}

function pdf(draw: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: 'LETTER', margin: 0 });
    const parts: Buffer[] = [];
    doc.on('data', (p: Buffer) => parts.push(p));
    doc.on('end', () => resolve(Buffer.concat(parts)));
    draw(doc);
    doc.end();
  });
}

const page = { width: 612, height: 792 };
async function main() {
  const file = await pdf((doc) => {
    doc.image(picture(['CHIEF COMPLAINT: neck pain', 'DIAGNOSIS: cervical strain', 'Total charges $1,250.00']), 0, 0, page);
    doc.addPage().fontSize(12).text('This second page holds typed text about the physical therapy visits.', 72, 72);
    doc.addPage().image(picture(['TREATMENT PLAN: therapy twice weekly', 'Visit date 03/14/2026']), 0, 0, page);
  });

  const full = await OcrService.extract(file, 'records.pdf', 'application/pdf', { ocrTimeLimitMs: 120_000 });
  assert.equal(full.method, 'TESSERACT_OCR', full.warnings.join(' | '));
  assert.equal(full.pageCount, 3);
  assert.equal(full.pagesNotRead, 0);
  assert.match(full.text, /cervical strain/i);
  assert.match(full.text, /TREATMENT PLAN/);
  assert.ok(full.text.indexOf('cervical') < full.text.indexOf('typed text'), 'pages stay in order');
  assert.ok(full.text.indexOf('typed text') < full.text.indexOf('TREATMENT PLAN'));
  assert.ok(full.extractedFields.monetaryAmounts.includes('$1,250.00'));
  assert.equal(OcrService.classifyDocument(full.text).category, 'MEDICAL_RECORD');
  console.log(`PASS 1: two scanned pages and one typed page are read in order (confidence ${full.confidence})`);

  const quick = await OcrService.extract(file, 'records.pdf', 'application/pdf', { ocrTimeLimitMs: 0 });
  assert.equal(quick.pagesNotRead, 2);
  assert.equal(quick.method, 'PDF_TEXT');
  assert.match(quick.text, /typed text/);
  assert.doesNotMatch(quick.text, /\d of \d/, 'no page marks from the parser');
  assert.ok(quick.warnings.some((w) => w.includes('2 of 3 pages')));
  console.log('PASS 2: without reading time the unread pages are reported, not hidden');

  const capped = await OcrService.extract(file, 'records.pdf', 'application/pdf', { ocrTimeLimitMs: 1, maxOcrPages: 5 });
  assert.equal(capped.pagesNotRead, 1, 'one page is always read');
  console.log('PASS 3: the time limit stops the reading and says how much is left');

  const broken = await OcrService.extract(Buffer.from('%PDF-1.4 broken'), 'broken.pdf', 'application/pdf');
  assert.equal(broken.text, '');
  assert.ok(broken.warnings.length > 0);
  assert.ok(file.length > 0 && file.subarray(0, 5).toString() === '%PDF-', 'the uploaded file itself is unchanged');
  console.log('PASS 4: a damaged PDF gives a warning, not a crash');
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  }
);

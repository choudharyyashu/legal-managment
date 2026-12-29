/**
 * The small print "AI can make mistakes" under documents. No database. Run: tsx <this file>
 */
import assert from 'assert/strict';
import PizZip from 'pizzip';
import { PDFParse } from 'pdf-parse';
import { AI_NOTE, DRAFT_MARK, DraftEngine } from '../modules/documents/drafts/draft.engine.js';
import { DraftService } from '../modules/documents/drafts/draft.service.js';
import { AutomationCatalogService } from '../modules/documents/catalog/automation-catalog.service.js';
import { carriesAiNote, specOf } from '../modules/documents/catalog/catalog-content.js';

const count = (text: string, part: string) => text.split(part).length - 1;
const part = (file: Buffer, name: string): string => new PizZip(file).file(name)?.asText() || '';
const pdfText = async (file: Buffer) => {
  const parser = new PDFParse({ data: new Uint8Array(file) });
  const { text, total } = await parser.getText();
  await parser.destroy();
  return { text, pages: total };
};
const pdf = (file: Buffer, isDraft: boolean) => DraftEngine.renderDocxToPdfWithPdfKit(file, 'T', { isDraft });

async function main() {
  // Which documents keep the note after approval.
  const items = AutomationCatalogService.loadCatalog().items;
  const kept = items.filter((i) => carriesAiNote(i.catalogId));
  assert.ok(kept.length > 0);
  for (const item of kept) assert.ok(['questionnaire', 'checklist', 'worksheet', 'report'].includes(specOf(item).kind), item.catalogId);
  for (const item of items.filter((i) => specOf(i).to === 'court')) assert.ok(!carriesAiNote(item.catalogId), `${item.catalogId} goes to court`);
  for (const code of ['CAT-004', 'CAT-013', 'CAT-096', 'CAT-130', 'TPL-1', '', null, undefined]) assert.ok(!carriesAiNote(code), String(code));
  console.log(`ok: ${kept.length} of ${items.length} documents keep the note`);

  // What the software really writes for every document: an approved copy, and the copy before approval.
  const fill = (DraftService as any).fillTemplate.bind(DraftService);
  for (const item of items) {
    const file: Buffer = fill(AutomationCatalogService.buildCatalogTemplateDocx(item), {}, item.catalogId);
    assert.equal(count(part(file, 'word/footer1.xml'), AI_NOTE), carriesAiNote(item.catalogId) ? 1 : 0, item.catalogId);
    const draft = DraftEngine.markDocxAsDraft(file);
    assert.equal(count(part(draft, 'word/footer1.xml'), AI_NOTE), 1, `${item.catalogId} draft`);
    assert.ok(part(draft, 'word/footer1.xml').includes(DRAFT_MARK), item.catalogId);
    assert.ok(!part(draft, 'word/document.xml').includes(AI_NOTE), item.catalogId);
  }
  console.log('ok: Word files of all documents');

  // PDF: once on every page of a draft or an information document, and nowhere on another approved document.
  const long = DraftEngine.buildDocxFromText('Long', Array(160).fill('A line of text.').join('\n'));
  const draft = await pdfText(await pdf(long, true));
  assert.ok(draft.pages > 1);
  assert.equal(count(draft.text, AI_NOTE), draft.pages);
  assert.equal(count((await pdfText(await pdf(long, false))).text, AI_NOTE), 0);
  const info = await pdfText(await pdf(DraftEngine.addAiNote(long), false));
  assert.equal(count(info.text, AI_NOTE), info.pages);
  assert.equal(info.pages, (await pdfText(await pdf(long, false))).pages, 'the note adds no page');
  console.log('ok: PDF files');

  // The same input gives the same file, and adding the note twice adds it once.
  assert.ok(DraftEngine.addAiNote(long).equals(DraftEngine.addAiNote(long)));
  assert.ok(DraftEngine.addAiNote(DraftEngine.addAiNote(long)).equals(DraftEngine.addAiNote(long)));

  // A Word file made elsewhere, without our footer: the note is the last line, before the page settings.
  const zip = new PizZip(long);
  zip.remove('word/footer1.xml');
  const own = DraftEngine.addAiNote(zip.generate({ type: 'nodebuffer' }) as Buffer);
  assert.match(part(own, 'word/document.xml'), new RegExp(`${AI_NOTE}</w:t></w:r></w:p><w:sectPr`));
  assert.equal(DraftEngine.extractTextFromDocx(own).at(-1), AI_NOTE);
  assert.equal(count((await pdfText(await pdf(own, true))).text, AI_NOTE), 1);
  console.log('ok: repeat use, and a file without our footer');
}

main().then(() => process.exit(0)).catch((err) => {
  console.error(err);
  process.exit(1);
});

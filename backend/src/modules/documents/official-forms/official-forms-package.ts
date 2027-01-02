/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * The petition, schedules and statements of one bankruptcy case as a ZIP: every form that applies, the creditor
 * mailing matrix and an index. Nothing is sent to the court.
 */

import PizZip from 'pizzip';
import PDFDocument from 'pdfkit';
import { prisma } from '../../../config/database.js';
import { AppError } from '../../../errors/AppError.js';
import { AuthenticatedUser } from '../../auth/auth.types.js';
import { BankruptcyData, medianResult } from './bankruptcy-values.js';
import { Facts, MatterFacts, splitAddress } from './form-facts.js';
import { isCompany } from './company-lines.js';
import { FORMS_CHECKED_ON, OFFICIAL_FORMS, OfficialForm } from './form-library.js';
import { OfficialFormsService } from './official-forms.service.js';

const SCHEDULES = ['b106sum', 'b106ab', 'b106c', 'b106d', 'b106ef', 'b106g', 'b106h', 'b106i', 'b106j'];

/** The same for a company. */
export function formsOfCompany(f: Facts): { keys: string[]; undecided: string[] } {
  const chapter = f['case.chapter'];
  const undecided: string[] = [];
  const keys = ['b201'];
  if (chapter === '11') {
    if (f['co.ch11.periodic'] === 'yes') keys.push('b201a');
    if (!f['co.ch11.periodic']) undecided.push('Whether the company files periodic reports with the SEC: decides on Form 201A');
    keys.push('b204');
    if (!f['ch11.small']) undecided.push('Whether the company is a small business debtor or chooses Subchapter V: decides on the financial documents to attach');
  } else if (chapter === '13') undecided.push('A company cannot file under Chapter 13. Correct the chapter');
  else if (chapter === '12') undecided.push('Chapter 12: the plan has no official form and is added by the attorney');
  else if (chapter !== '7') undecided.push('The chapter is not saved');
  return { keys: [...keys, 'b206sum', 'b206ab', 'b206d', 'b206ef', 'b206g', 'b206h', 'b202', 'b207', 'b2030'], undecided };
}

/** The forms of this case, and what has to be decided before the list is final. */
export function formsOfCase(f: Facts, bk: BankruptcyData): { keys: string[]; undecided: string[] } {
  const chapter = f['case.chapter'];
  const yes = (fact: string) => f[fact] === 'yes';
  const undecided: string[] = [];
  const keys = ['b101'];
  if (yes('rent.judgment')) keys.push('b101a');
  if (f['fee.court'] === 'installments') keys.push('b103a');
  if (f['fee.court'] === 'waiver') {
    if (chapter === '7') keys.push('b103b');
    else undecided.push('The filing fee can be waived only in Chapter 7. Correct how the fee is paid');
  }
  if (!f['fee.court']) undecided.push('How the filing fee is paid: decides on Forms 103A and 103B');
  keys.push(...SCHEDULES);
  if (f['household.filing'] === 'joint' && yes('debtor2.separate')) keys.push('b106j-2');
  keys.push('b106dec', 'b107');
  if (chapter === '7') {
    keys.push('b108', 'b122a-1');
    if (['business', 'other'].includes(f['debts.kind']) || yes('military.veteran') || yes('military.reserve')) keys.push('b122a-1supp');
    const m = medianResult(bk, f);
    if (m && !m.below) keys.push('b122a-2');
    if (!m) undecided.push('The means test is not complete, so Form 122A-2 may still be needed');
  } else if (chapter === '11') {
    keys.push('b104');
    // The form itself says that it is not used under Subchapter V.
    if (f['ch11.small'] !== 'v') keys.push('b122b');
    if (!f['ch11.small']) undecided.push('Whether the case is under Subchapter V: decides on Form 122B');
  }
  else if (chapter === '13') {
    keys.push('b122c-1');
    const m = medianResult(bk, f, true);
    if (m && !m.below) keys.push('b122c-2');
    if (!m) undecided.push('The means test is not complete, so Form 122C-2 may still be needed');
    keys.push('b113');
  } else undecided.push(chapter === '12' ? 'Chapter 12: the plan has no official form and is added by the attorney' : 'The chapter is not saved');
  return { keys: [...keys, 'b2030', 'b121'], undecided };
}

/** Plain text of at most five lines of forty characters per creditor. The same name at the same address is listed once. */
export function mailingMatrix(creditors: any[]): { text: string; listed: number; problems: string[] } {
  const problems: string[] = [];
  const blocks = new Map<string, string>();
  const plain = (v: unknown) => String(v ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[–—]/g, '-').replace(/[’‘]/g, "'").replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
  const wrap = (line: string) => {
    const out = [''];
    for (const word of line.split(' ')) {
      const longer = `${out[out.length - 1]} ${word}`.trim();
      if (longer.length <= 40 || !out[out.length - 1]) out[out.length - 1] = longer;
      else out.push(word);
    }
    return out;
  };
  for (const c of creditors) {
    const split = c.city ? null : splitAddress(c.address);
    const [street, city, state, zip] = split ? [split.street, split.city, split.state, split.zip] : [c.address, c.city, c.state, c.zip];
    if (!street || !city || !state || !zip) {
      problems.push(`${c.creditorName}: the address is not complete, so the creditor is not in the mailing list`);
      continue;
    }
    const lines = [...wrap(plain(c.creditorName)), ...wrap(plain(street)), plain(`${city}, ${state} ${zip}`)];
    if (lines.length > 5 || lines.some((l) => l.length > 40)) {
      problems.push(`${c.creditorName}: name and address need more than five lines of 40 characters. Shorten them`);
      continue;
    }
    const block = lines.join('\r\n');
    blocks.set(block.replace(/[^A-Z0-9]/g, ''), block);
  }
  return { text: [...blocks.values()].join('\r\n\r\n') + (blocks.size ? '\r\n' : ''), listed: blocks.size, problems };
}

/** One line for the questions of a form that are not answered. On the flat forms each open blank is named already. */
function unanswered(form: OfficialForm, facts: Facts): string[] {
  const missing = form.flat ? [] : OfficialFormsService.missingOf(form, facts);
  return missing.length ? [`Not answered (${missing.length}): ${missing.join('; ')}`] : [];
}

/** What nobody can print from the saved records, and who supplies it. */
const fromOthers = (chapter: string, f: Facts, company = false) => (company ? [
  'Corporate ownership statement (Bankruptcy Rules 1007(a)(1) and 7007.1): the company and the attorney',
  'Resolution of the board or the members that authorizes the filing: the company',
  ...(chapter === '11' ? ['List of equity security holders (Bankruptcy Rule 1007(a)(3)): the company'] : []),
  ...(chapter === '11' && ['small', 'v'].includes(f['ch11.small']) ? ['Latest balance sheet, statement of operations, cash-flow statement and federal tax return (11 U.S.C. § 1116(1)), or a statement that there are none: the company'] : []),
  'Every signature and date: the authorized representative of the company, and the attorney',
] : [
  'Certificate of credit counseling: the approved counseling agency',
  'Pay stubs of the 60 days before filing: the employer, or a statement that there are none',
  'Tax return of the last year: the debtor or the IRS',
  ...(chapter === '7' || chapter === '13' ? ['Certificate of the financial management course, after filing: the course provider'] : []),
  ...(f['preparer.paid'] === 'yes' ? ['Form 119: the petition preparer'] : []),
  'Every signature and date: the debtor or debtors, and the attorney',
]);

interface IndexEntry {
  form: OfficialForm;
  files: Array<{ fileName: string; versionLabel: string | null; filled: number }>;
  open: string[];
}

function indexPdf(head: Array<[string, string]>, entries: IndexEntry[], undecided: string[], others: string[], matrix: { listed: number; problems: string[] }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({ size: 'LETTER', margin: 54, info: { Title: 'Bankruptcy forms: package index' } });
    const chunks: Buffer[] = [];
    pdf.on('data', (c: Buffer) => chunks.push(c));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
    // The built-in fonts hold the Windows Latin characters only.
    const t = (s: string) => s.replace(/[^\x20-\x7e\u00a0-\u00ff–—‘’“”•…]/g, '?');
    const title = (s: string) => pdf.moveDown(0.8).font('Helvetica-Bold').fontSize(12).text(t(s), { paragraphGap: 4 });
    const lines = (items: string[], indent = 0) => items.forEach((i) => pdf.font('Helvetica').fontSize(9).text(t(`• ${i}`), { indent, paragraphGap: 2 }));

    pdf.font('Helvetica-Bold').fontSize(16).text('Bankruptcy forms: package index');
    pdf.font('Helvetica').fontSize(9).text('Draft for attorney review. Nothing in this package is signed, and nothing has been filed.', { paragraphGap: 6 });
    for (const [label, value] of head) pdf.font('Helvetica-Bold').fontSize(9).text(`${label}: `, { continued: true }).font('Helvetica').text(t(value || 'not saved'));
    if (undecided.length) {
      title('Decide before the package is final');
      lines(undecided);
    }
    title('Forms in this package');
    for (const { form, files, open } of entries) {
      pdf.moveDown(0.4).font('Helvetica-Bold').fontSize(10).text(t(`${form.number}: ${form.title}`));
      pdf.font('Helvetica').fontSize(8).text(`Edition ${form.edition}, ${form.page}`, { link: form.page, paragraphGap: 1 });
      files.forEach((x) => pdf.text(t(`${x.fileName}${x.versionLabel ? `, version ${x.versionLabel}` : ', not stored in the system'}, ${x.filled} fields filled in`)));
      if (form.note) pdf.text(t(form.note));
      if (open.length) {
        pdf.font('Helvetica-Bold').fontSize(9).text('Still open', { paragraphGap: 1 });
        lines(open, 8);
      }
    }
    title('Creditor mailing matrix');
    lines([`${matrix.listed} names and addresses. Check the format against the current instructions of the clerk`, ...matrix.problems]);
    title('Supplied by others; not made here');
    lines(others);
    pdf.end();
  });
}

const day = (d: Date) => d.toLocaleDateString('en-US', { timeZone: 'America/Denver', year: 'numeric', month: 'long', day: 'numeric' });

const packageName = (matter: any) => `${matter.matterNumber}_bankruptcy_forms.zip`;

export async function makePackage(matterId: string, user: AuthenticatedUser, context: { ipAddress?: string; userAgent?: string }) {
  const { matter, data } = await OfficialFormsService.load(matterId, 'petition', user);
  const company = isCompany(matter.bankruptcyCase.debtorType);
  const facts = data.facts;
  const bk = (data as MatterFacts).bankruptcy!;
  const { keys, undecided } = company ? formsOfCompany(facts) : formsOfCase(facts, bk);

  const entries: IndexEntry[] = [];
  const zip = new PizZip();
  // One after the other: every new document takes the next number of the firm.
  for (const key of keys) {
    const form = OFFICIAL_FORMS.find((f) => f.key === key)!;
    const made = await OfficialFormsService.make(form, facts, data, matter, user, context);
    for (const file of made.files) zip.file(`${form.confidential ? 'Private - not for the public file' : 'Forms'}/${file.fileName}`, file.pdf);
    entries.push({ form, files: made.files, open: [...unanswered(form, facts), ...made.toPlace, ...made.notPrinted.map((n) => `${n.label}: ${n.reason}`)] });
  }

  const matrix = mailingMatrix(await prisma.bankruptcyCreditor.findMany({ where: { bankruptcyCase: { matterId: matter.id } }, orderBy: { creditorName: 'asc' } }));
  if (matrix.listed) zip.file(`${matter.matterNumber}_creditor_matrix.txt`, matrix.text);

  const filed = bk.filingDate;
  const filing = ({ single: 'One debtor', joint: 'Two debtors, filing together', together: 'One debtor; the spouse does not file', separated: 'One debtor; the spouse lives apart and does not file' } as Facts)[facts['household.filing']];
  const median = medianResult(bk, facts, facts['case.chapter'] === '13');
  const index = await indexPdf(
    [
      ['Matter', matter.matterNumber],
      ['Debtor', [facts['debtor.name'], facts['household.filing'] === 'joint' ? [facts['debtor2.given'], facts['debtor2.family']].filter(Boolean).join(' ') : ''].filter(Boolean).join(' and ')],
      ['Chapter', facts['case.chapter']],
      ['Debtor type', [matter.bankruptcyCase.debtorType, filing].filter(Boolean).join('. ')],
      ['District', facts['case.district']],
      ['Case number', facts['case.number']],
      ['Effective date', filed ? `${filed.toISOString().slice(5, 7)}/${filed.toISOString().slice(8, 10)}/${filed.toISOString().slice(0, 4)}, the saved filing date` : ''],
      ['Prepared on', day(new Date())],
      ['Editions compared with uscourts.gov on', FORMS_CHECKED_ON['pa-bk']],
      ...(company ? [] : [['Median income', median ? `$${median.annual.toFixed(2)} a year against $${median.median.toFixed(2)} (${median.source})` : 'not compared'] as [string, string]]),
    ],
    entries,
    [...undecided, ...data.notes],
    fromOthers(facts['case.chapter'], facts, company),
    matrix
  );
  zip.file('Index.pdf', index);
  await OfficialFormsService.storeFile(
    { title: 'Bankruptcy Forms: Package Index', fileName: `Index_${matter.matterNumber}.pdf`, pdf: index, revisionNotes: `Index of ${entries.length} official forms. Not reviewed.`, category: 'Bankruptcy' },
    matter, user, context
  );
  return { fileName: packageName(matter), zip: zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }) as Buffer };
}

/** What a package would hold, without making it. */
export async function previewPackage(matterId: string, user: AuthenticatedUser) {
  const { data, matter } = await OfficialFormsService.load(matterId, 'petition', user);
  const { keys, undecided } = isCompany(matter.bankruptcyCase.debtorType) ? formsOfCompany(data.facts) : formsOfCase(data.facts, data.bankruptcy!);
  return {
    fileName: packageName(matter),
    chapter: data.facts['case.chapter'] || null,
    undecided: [...undecided, ...data.notes],
    forms: keys.map((key) => {
      const form = OFFICIAL_FORMS.find((f) => f.key === key)!;
      const copies = OfficialFormsService.copiesOf(form, data);
      const open = new Set<string>();
      for (let c = 0; c < copies; c++) OfficialFormsService.build(form, data.facts, data, c, c === copies - 1).open.forEach((o) => open.add(o));
      return { key, number: form.number, title: form.title, edition: form.edition, copies, flat: Boolean(form.flat), confidential: Boolean(form.confidential), open: [...unanswered(form, data.facts), ...open] };
    }),
  };
}

export async function matrixOf(matterId: string) {
  return mailingMatrix(await prisma.bankruptcyCreditor.findMany({ where: { bankruptcyCase: { OR: [{ matterId }, { matter: { matterNumber: matterId } }] } }, orderBy: { creditorName: 'asc' } }));
}

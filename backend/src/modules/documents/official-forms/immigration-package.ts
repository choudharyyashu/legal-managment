/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * One USCIS filing of a matter as a ZIP: the forms the attorney chose, and the firm's own papers around them. The
 * questionnaire behind the forms is read and saved here too. Nothing is sent to an agency.
 */

import PizZip from 'pizzip';
import { prisma } from '../../../config/database.js';
import { AppError } from '../../../errors/AppError.js';
import { createAuditLog } from '../../../utils/auditLogger.js';
import { AuthenticatedUser } from '../../auth/auth.types.js';
import { saveAnswers } from '../../immigration/immigration-form-data.js';
import { assertAttorney } from '../catalog/wording.service.js';
import { Facts, MatterFacts } from './form-facts.js';
import { FORMS_CHECKED_ON, OFFICIAL_FORMS, OfficialForm } from './form-library.js';
import { checkedAnswers, lettersPdf, missingOf, recordBehind } from './immigration-forms.js';
import { derive, historyProblems, PROFILE, ROLES } from './immigration-profile.js';
import { editionProblem, editionWarning, OfficialFormsService } from './official-forms.service.js';

type Context = { ipAddress?: string; userAgent?: string };

const FORMS = OFFICIAL_FORMS.filter((f) => f.practiceAreaId === 'pa-imm');
const formOf = (key: string): OfficialForm => FORMS.find((f) => f.key === key)!;

// -----------------------------------------------------------------------------
// The questionnaire
// -----------------------------------------------------------------------------

/** Every question about the people of the filing, in English and Spanish, with the saved answers. */
export async function readProfile(matterId: string, user: AuthenticatedUser) {
  const { data, matter } = await OfficialFormsService.load(matterId, 'g-28', user);
  const derived = derive(data.facts);
  const { source } = data.immigration!;
  return {
    matterId: matter.id,
    roles: Object.entries(ROLES).map(([role, { en, es }]) => ({
      role, label: en, labelEs: es, person: nameOf(derived, role) || null,
      // A Social Security number is typed on the form itself each time and never saved, so it is not asked here.
      questions: PROFILE.filter((q) => q.role === role && !q.private).map((q) => ({
        fact: q.fact, group: q.group, groupEs: q.groupEs, label: q.label, labelEs: q.labelEs, kind: q.kind,
        value: data.facts[q.fact] || '',
        ...(q.options ? { options: q.options } : {}),
        ...(q.entry ? { entry: q.entry } : {}),
        ...(source[q.fact] ? { source: source[q.fact] } : {}),
        ...(!data.facts[q.fact] && derived[q.fact] ? { derived: derived[q.fact] } : {}),
      })),
    })),
    problems: historyProblems(data.facts),
    notes: data.notes,
  };
}

export async function saveProfile(matterId: string, answers: Record<string, string>, user: AuthenticatedUser) {
  const { data, matter } = await OfficialFormsService.load(matterId, 'g-28', user);
  const { kept, problem } = checkedAnswers(answers);
  if (problem) throw AppError.badRequest(`${problem}.`, 'FORM_ANSWER_REFUSED');
  if (Object.keys(kept).length) await saveAnswers(matter.id, kept, (fact) => recordBehind(data.immigration!.records, fact), user);
  return readProfile(matterId, user);
}

// -----------------------------------------------------------------------------
// Which forms
// -----------------------------------------------------------------------------

/** A hint for the attorney, who decides. Without a chosen scenario nothing is suggested. */
export function suggestedForms(given: Facts): Record<string, string> {
  const f = derive(given);
  const out: Record<string, string> = {};
  const scenario = f['filing.scenario'];
  const petition = ['adjustment', 'petition'].includes(scenario);
  const adjustment = ['adjustment', 'adjustmentOnly'].includes(scenario);
  if (petition || adjustment) out['g-28'] = 'An attorney appears for the client';
  if (petition) out['i-130'] = 'A petition for a relative is part of this filing';
  if (petition && f['filing.relationship'] === 'spouse') out['i-130a'] = 'The beneficiary is the spouse of the petitioner';
  if (adjustment) {
    out['i-485'] = 'The beneficiary adjusts status in the United States';
    out['i-765'] = 'Only if the applicant wants permission to work while waiting';
    out['i-131'] = 'Only if the applicant wants to travel while waiting';
    out['i-864'] = 'A family-based applicant needs an affidavit of support, unless an exception applies';
    if (Number(f['sponsor.householdIncome']) > 0) out['i-864a'] = 'The income of a household member is counted';
  }
  return out;
}

const nameOf = (f: Facts, role: string): string => [f[`${role}.given`], f[`${role}.middle`], f[`${role}.family`]].filter(Boolean).join(' ') || f[`${role}.company`] || f[`${role}.name`] || '';

/** Who is who, so nobody signs in the place of somebody else. */
function parties(f: Facts): Array<[string, string]> {
  const sponsor = nameOf(f, 'sponsor');
  const rows: Array<[string, string]> = [
    ['Petitioner', nameOf(f, 'petitioner')],
    ['Beneficiary or applicant', nameOf(f, 'beneficiary')],
    ['Sponsor', sponsor && (sponsor === nameOf(f, 'petitioner') ? `${sponsor} (also the petitioner)` : `${sponsor} (not the petitioner)`)],
    ['Household member', nameOf(f, 'household')],
    ['Interpreter', nameOf(f, 'interpreter')],
    ['Preparer', f['filing.preparedBy'] === 'other' ? nameOf(f, 'preparer') : f['filing.preparedBy'] === 'attorney' ? `${nameOf(f, 'attorney')} (the attorney)` : ''],
    ['Attorney', nameOf(f, 'attorney')],
  ];
  for (let n = 1; n <= 10; n++) if (f[`beneficiary.child${n}.applying`] === 'yes') rows.push(['Dependent, applying too', nameOf(f, `beneficiary.child${n}`)]);
  return rows.filter(([, v]) => v);
}

// -----------------------------------------------------------------------------
// What goes with each form
// -----------------------------------------------------------------------------

/** Supporting papers commonly asked for. The instructions of the form in force decide. */
const EVIDENCE: Record<string, string[]> = {
  'g-28': [],
  'i-130': ['Proof that the petitioner is a U.S. citizen or permanent resident', 'Proof of the relationship: birth or marriage certificate', 'For a spouse: proof that every earlier marriage of both ended', 'For a spouse: proof that the marriage is genuine (shared home, money, children, statements)', 'For a spouse: one passport-style photograph of each spouse', 'Proof of a legal name change, if any'],
  'i-130a': ['No separate evidence; it goes with Form I-130'],
  'i-485': ['Two passport-style photographs', 'Copy of a government identity document with photograph', 'Copy of the birth certificate', 'Proof of inspection and admission or parole: passport page, visa, Form I-94', 'Proof of the immigrant category: petition filed together, or its receipt or approval notice', 'Form I-693, medical examination, sealed by the civil surgeon', 'Police and court records of any arrest or charge'],
  'i-765': ['Two passport-style photographs', 'Copy of an identity document or an earlier work permit', 'Receipt of Form I-485, when it is already pending'],
  'i-131': ['Copy of an identity document with photograph', 'Two passport-style photographs', 'Receipt of Form I-485, when it is already pending'],
  'i-864': ['Proof that the sponsor is a U.S. citizen or permanent resident', 'The sponsor’s federal tax return or IRS transcript of the latest tax year, with Forms W-2 and 1099', 'Proof of current income, if it differs from the tax return', 'Proof of assets, if they are counted'],
  'i-864a': ['The household member’s federal tax return or IRS transcript of the latest tax year', 'Proof that the household member lives with the sponsor, or of the relationship'],
  'i-129': ['The supplement for the classification, which is part of the form', 'Copy of the beneficiary’s passport, Form I-94 and earlier approval notices', 'Proof of the beneficiary’s qualifications', 'Contract or description of the work', 'For H-1B: certified Labor Condition Application (Department of Labor)'],
  'i-140': ['Labor certification, when the category needs one (Department of Labor)', 'Proof that the employer can pay the offered wage', 'Proof of the beneficiary’s education and experience'],
  'i-539a': [],
  'i-918supa': [],
  'i-918supb': [],
  'i-539': ['Copy of Form I-94 and of a valid passport of each applicant', 'Proof of funds for the longer stay', 'Form I-539A for each co-applicant, in this program'],
  'i-751': ['Copy of the front and back of the permanent resident card of each person', 'Proof that the marriage is genuine, from the wedding until now', 'For a waiver: the divorce decree or the proof for the ground claimed', 'Court records of any arrest or charge'],
  'n-400': ['Copy of the front and back of the permanent resident card', 'For the three-year rule: proof of marriage and of the spouse’s citizenship', 'Proof of a legal name change, if any', 'Court records of any arrest or charge'],
  'i-589': ['Copies of every passport and travel document of each person', 'Proof of identity and of the family relationship', 'The applicant’s statement and the evidence of harm or fear', 'One passport-style photograph of each person'],
  'i-918': ['Form I-918, Supplement B, completed and signed by the certifying agency', 'The petitioner’s own signed statement', 'Proof of the harm and of the help given to the authorities', 'Form I-918, Supplement A, for each family member, in this program', 'Form I-192, when a ground of inadmissibility applies; it is not in this program'],
  'i-360': ['Proof for the classification that is claimed', 'For a religious worker: the attestation of the employer in the form', 'For a widow or widower: marriage and death certificates', 'For a special immigrant juvenile: the order of the juvenile court'],
  'i-601': ['Proof of the relationship to the qualifying relative', 'Proof of extreme hardship to the qualifying relative', 'Court and medical records for the ground of inadmissibility', 'The applicant’s statement'],
};

type Signer = 'client' | 'petitioner' | 'beneficiary' | 'sponsor' | 'household' | 'interpreter' | 'preparer' | 'attorney' | 'filer' | 'other';
/** Where each person signs. Checked against the signature fields of each PDF by a test. */
export const SIGNERS: Record<string, Array<[who: Signer, page: number, note?: string]>> = {
  'g-28': [['client', 4], ['attorney', 4]],
  'i-130': [['petitioner', 9], ['interpreter', 10], ['preparer', 11]],
  'i-130a': [['beneficiary', 3], ['interpreter', 4], ['preparer', 5]],
  'i-485': [['beneficiary', 22], ['interpreter', 22], ['preparer', 23], ['other', 23, 'the lines for the interview stay empty until then']],
  'i-765': [['beneficiary', 4], ['interpreter', 5], ['preparer', 6]],
  'i-131': [['beneficiary', 11], ['interpreter', 12], ['preparer', 12]],
  'i-864': [['sponsor', 10], ['interpreter', 11], ['preparer', 11]],
  'i-864a': [['sponsor', 4], ['household', 6], ['interpreter', 7], ['preparer', 7]],
  'i-129': [['petitioner', 7], ['preparer', 7], ...[11, 12, 14, 15, 18, 19, 30, 31, 35, 36].map((p): [Signer, number, string] => ['other', p, 'only when this supplement is used']) as Array<[Signer, number, string]>],
  'i-140': [['petitioner', 6], ['interpreter', 6], ['preparer', 7]],
  'i-539': [['beneficiary', 5], ['interpreter', 5], ['preparer', 6]],
  'i-751': [['beneficiary', 7], ['other', 8, 'the spouse or the individual listed in Part 5, when the petition is joint'], ['interpreter', 9], ['preparer', 10]],
  'n-400': [['beneficiary', 23], ['interpreter', 23], ['preparer', 24], ['other', 26, 'the lines for the interview and the oath stay empty until then']],
  'i-589': [['beneficiary', 9], ['preparer', 9], ['other', 10, 'the lines for the interview and the hearing stay empty until then']],
  'i-918': [['beneficiary', 8], ['interpreter', 9], ['preparer', 10]],
  'i-539a': [['other', 3, 'the co-applicant signs in ink (Part 4)'], ['interpreter', 3], ['preparer', 4]],
  'i-918supa': [['beneficiary', 8], ['other', 9, 'the qualifying family member signs in ink (Part 8)'], ['interpreter', 10], ['other', 11, 'the second interpreter’s line; stays empty unless an interpreter helped with that part']],
  'i-918supb': [['other', 4, 'the certifying official signs in ink; the firm does not sign or certify']],
  'i-360': [['filer', 15], ['other', 16, 'only when an organization files'], ['interpreter', 17], ['preparer', 18], ['other', 11, 'only for a religious worker: the employer'], ['other', 12, 'only for a religious worker: the denomination']],
  'i-601': [['beneficiary', 7], ['interpreter', 8], ['preparer', 8], ['other', 10, 'only for a Class A tuberculosis condition'], ['other', 11, 'only for a Class A tuberculosis condition']],
};
const ROLE_NAMES: Record<Signer, string> = { client: 'Client', petitioner: 'Petitioner', beneficiary: 'Beneficiary or applicant', sponsor: 'Sponsor', household: 'Household member', interpreter: 'Interpreter', preparer: 'Preparer', attorney: 'Attorney', filer: 'Petitioner', other: 'Others' };

function signers(key: string, f: Facts): string[] {
  const main = SIGNERS[key].filter(([who]) => !['interpreter', 'preparer', 'attorney', 'other'].includes(who)).map(([who]) => who);
  const spoken = main.some((r) => f[`${r}.reads`] === 'interpreter') || (main.includes('filer') && (f['petitioner.reads'] || f['beneficiary.reads']) === 'interpreter');
  return SIGNERS[key].flatMap(([who, page, note]) => {
    if (who === 'other') return [`Page ${page}: ${note}`];
    if (who === 'interpreter' && !spoken) return [`Page ${page}: Interpreter, stays empty; none is recorded for this signer`];
    if (who === 'preparer' && !['attorney', 'other'].includes(f['filing.preparedBy'])) return [`Page ${page}: Preparer, stays empty unless somebody prepared the form for the signer`];
    const role = who === 'preparer' && f['filing.preparedBy'] === 'attorney' ? 'attorney' : who;
    return [`Page ${page}: ${ROLE_NAMES[who]}, ${nameOf(f, role) || 'name not saved'}`];
  });
}

// -----------------------------------------------------------------------------
// The papers of the firm
// -----------------------------------------------------------------------------

const DRAFT = 'Draft by the firm for attorney review. This is not an official form, and nothing has been filed.';
type Write = { title: (s: string) => void; text: (s: string) => void; lines: (items: string[], mark?: string) => void };

function paper(name: string, draft: string, write: (w: Write) => void): Promise<Buffer> {
  return lettersPdf(name, (pdf, font) => {
    const keep = (room: number) => void (pdf.y > 738 - room && pdf.addPage());
    font(true).fontSize(15).text(name);
    font().fontSize(9).text(draft, { paragraphGap: 8 });
    write({
      title: (s) => (keep(60), pdf.moveDown(0.6), font(true).fontSize(11).text(s, { paragraphGap: 3 })),
      text: (s) => void font().fontSize(10).text(s, { paragraphGap: 4 }),
      lines: (items, mark = '•') => items.forEach((i) => (keep(30), font().fontSize(10).text(`${mark} ${i}`, { indent: 8, paragraphGap: 3 }))),
    });
  });
}

const day = (d: Date) => d.toLocaleDateString('en-US', { timeZone: 'America/Denver', year: 'numeric', month: 'long', day: 'numeric' });
interface Exhibit { id: string; documentCode: string; title: string; category: string; currentVersion: string }
/** A, B … Z, AA, AB … */
const letter = (n: number): string => (n >= 26 ? letter(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + (n % 26));

const PAPERS = ['Cover Letter', 'Evidence Checklist', 'Exhibit Index', 'Missing Information', 'Signature Instructions'] as const;
const titleOfPaper = (p: string) => `Immigration Filing: ${p}`;
/** The program's own output is no evidence. */
const OURS = [{ title: { startsWith: 'Official Form ' } }, { title: { startsWith: 'Immigration Filing: ' } }];
const EVIDENCE_CATEGORY = /civil|translation|financial|medical|expert|evidence|exhibit|identity/i;

const candidates = (matterId: string): Promise<Exhibit[]> =>
  prisma.document.findMany({
    where: { matterId, isPrivileged: false, NOT: OURS },
    select: { id: true, documentCode: true, title: true, category: true, currentVersion: true },
    orderBy: { createdAt: 'asc' },
  });

interface Open { form: OfficialForm; unanswered: string[]; unknown: string[]; notApplicable: string[]; notPrinted: string[]; more: string[] }

function papers(f: Facts, matter: any, chosen: OfficialForm[], exhibits: Exhibit[], open: Open[], problems: string[], notes: string[]): Array<[typeof PAPERS[number], Promise<Buffer>]> {
  const people = parties(f);
  const head = (w: Write) => w.lines([`Matter: ${matter.matterNumber}`, `Prepared on: ${day(new Date())}`, ...people.map(([r, n]) => `${r}: ${n}`)], '');
  return [
    ['Cover Letter', paper('Cover letter', DRAFT, (w) => {
      w.text([f['firm.name'], [f['firm.street'], [f['firm.unitType'] && ({ apt: 'Apt.', ste: 'Ste.', flr: 'Flr.' } as Facts)[f['firm.unitType']], f['firm.unit']].filter(Boolean).join(' ')].filter(Boolean).join(', '), [f['firm.city'], f['firm.state'], f['firm.zip']].filter(Boolean).join(' '), f['attorney.phone'] || f['firm.phone']].filter(Boolean).join('\n'));
      w.text(day(new Date()));
      w.text('U.S. Citizenship and Immigration Services\n[Filing address: take it from the “Where to File” page of the form on the day of filing]');
      w.title('Regarding');
      w.lines(people.filter(([r]) => /Petitioner|Beneficiary|Sponsor|Household|Dependent/.test(r)).map(([r, n]) => `${r}: ${n}`), '');
      if (f['beneficiary.alienNumber']) w.lines([`A-Number of the beneficiary or applicant: A${f['beneficiary.alienNumber']}`], '');
      w.title('We enclose');
      w.lines(chosen.map((x) => `Form ${x.number}, ${x.title}, edition ${x.edition}`));
      if (exhibits.length) w.title('Exhibits'), w.lines(exhibits.map((e, i) => `Exhibit ${letter(i)}: ${e.title}`), '');
      w.title('Filing fees');
      w.text('[The attorney enters the amount and the payment of each form after comparing USCIS Form G-1055 on the day of filing.]');
      w.text('\nRespectfully submitted,\n\n\n______________________________');
      w.text([nameOf(f, 'attorney'), f['firm.name'], f['attorney.barNumber'] && `Bar number ${f['attorney.barNumber']}${f['attorney.barState'] ? `, ${f['attorney.barState']}` : ''}`].filter(Boolean).join('\n'));
    })],
    ['Evidence Checklist', paper('Evidence checklist', DRAFT, (w) => {
      head(w);
      w.text('What is commonly asked for with each form. Compare it with the current instructions of the form, and add a certified English translation to every paper in another language.');
      for (const x of chosen) w.title(`Form ${x.number}`), EVIDENCE[x.key].length ? w.lines(EVIDENCE[x.key], '[  ]') : w.text('No evidence of its own.');
    })],
    ['Exhibit Index', paper('Exhibit index', DRAFT, (w) => {
      head(w);
      w.title('Exhibits');
      if (exhibits.length) w.lines(exhibits.map((e, i) => `Exhibit ${letter(i)}: ${e.title} (${e.category}; ${e.documentCode}, version ${e.currentVersion})`), '');
      else w.text('No document of the matter was chosen as an exhibit.');
    })],
    ['Missing Information', paper('Missing information', DRAFT, (w) => {
      head(w);
      if (problems.length) w.title('Contradictions and gaps in the answers'), w.lines(problems);
      if (notes.length) w.title('Check in the case records'), w.lines(notes);
      for (const o of open) {
        w.title(`Form ${o.form.number}`);
        if (o.form.note) w.text(o.form.note);
        const list = (label: string, items: string[]) => items.length && (w.text(`${label} (${items.length})`), w.lines(items));
        list('Nobody answered', o.unanswered);
        list('Answered “unknown”', o.unknown);
        list('Answered “does not apply”; the form stays empty there', o.notApplicable);
        list('Could not be printed', o.notPrinted);
        list('Continued on other pages', o.more);
      }
      w.title('Always done by a person');
      w.lines(['Social Security numbers: never saved and not printed in this package. Type them on the form when it is made, or write them in', 'Every signature and its date', 'Filing fees and the filing address on the day of filing', 'The attorney’s review of every answer']);
    })],
    ['Signature Instructions', paper('Signature instructions', DRAFT, (w) => {
      head(w);
      w.text('Read the whole form with the signer before anyone signs. Each person signs by hand, in ink, only on their own line, and writes the date of that day. A typed name or a stamp is no signature.');
      for (const x of chosen) w.title(`Form ${x.number}`), w.lines(signers(x.key, f));
      w.title('Additional sheets');
      w.text('Sign and date each additional sheet that goes with a form.');
    })],
  ];
}

// -----------------------------------------------------------------------------
// Preview, making and review
// -----------------------------------------------------------------------------

const REVIEWED = 'IMMIGRATION_PACKAGE_REVIEWED';
const zipName = (matter: any) => `${matter.matterNumber}_immigration_filing.zip`;

/** The last attorney review, and what changed after it. */
async function lastReview(matterId: string) {
  const where = { resourceType: 'MATTER', resourceId: matterId, action: REVIEWED };
  const row = await prisma.auditLog.findFirst({ where, orderBy: { timestamp: 'desc' } });
  if (!row) return null;
  const files: Array<{ id: string; title: string; version: string }> = (row.details as any)?.files || [];
  const [now, answers] = await Promise.all([
    prisma.document.findMany({ where: { matterId, OR: OURS }, select: { id: true, title: true, currentVersion: true } }),
    prisma.auditLog.count({ where: { action: 'IMMIGRATION_ANSWERS_SAVED', timestamp: { gt: row.timestamp }, resourceType: 'IMMIGRATION_CASE', details: { path: '$.matterId', equals: matterId } } }),
  ]);
  const changed = files.flatMap((x) => {
    const d = now.find((n) => n.id === x.id);
    return !d ? [`${x.title}: no longer with the documents`] : d.currentVersion !== x.version ? [`${x.title}: reviewed ${x.version}, now ${d.currentVersion}`] : [];
  });
  const added = now.filter((n) => !files.some((x) => x.id === n.id)).map((n) => `${n.title}: made after the review`);
  return { by: row.userName, at: row.timestamp, files, changed: [...changed, ...added, ...(answers ? ['Answers were changed after the review. Make the forms again'] : [])] };
}

function chosenForms(keys: string[]): OfficialForm[] {
  const unknown = keys.find((k) => !formOf(k));
  if (unknown) throw AppError.badRequest(`There is no immigration form '${unknown}'.`, 'OFFICIAL_FORM_NOT_FOUND');
  return FORMS.filter((f) => keys.includes(f.key));
}

/** Every form with a hint whether it belongs to this filing, and what is open on the chosen ones. */
export async function previewImmigrationPackage(matterId: string, user: AuthenticatedUser, asked?: string[]) {
  const { data, matter } = await OfficialFormsService.load(matterId, 'g-28', user);
  const f = derive(data.facts);
  const why = suggestedForms(data.facts);
  const keys = new Set((asked ? chosenForms(asked) : FORMS.filter((x) => why[x.key])).map((x) => x.key));
  const forms = [];
  for (const form of FORMS) {
    let open = null;
    if (keys.has(form.key)) {
      await OfficialFormsService.addAnswers(form, matter, data);
      const m = missingOf(data.immigration!.sheet, data.facts);
      open = { unanswered: m.unanswered.length, unknown: m.unknown.length, notApplicable: m.notApplicable.length };
    }
    forms.push({ key: form.key, catalogId: form.catalogId, number: form.number, title: form.title, edition: form.edition, page: form.page, note: form.note || null, blocked: editionProblem(form) || null, suggested: why[form.key] || null, open });
  }
  const [documents, review] = await Promise.all([candidates(matter.id), lastReview(matter.id)]);
  return {
    fileName: zipName(matter),
    checkedOn: FORMS_CHECKED_ON['pa-imm'],
    warning: editionWarning('pa-imm'),
    scenario: f['filing.scenario'] || null,
    parties: parties(f).map(([role, name]) => ({ role, name })),
    problems: historyProblems(data.facts),
    notes: data.notes,
    forms,
    exhibits: documents.map((d) => ({ ...d, suggested: EVIDENCE_CATEGORY.test(d.category) })),
    review,
  };
}

export async function makeImmigrationPackage(matterId: string, input: { forms?: string[]; exhibits?: string[] }, user: AuthenticatedUser, context: Context) {
  const { matter, data } = await OfficialFormsService.load(matterId, 'g-28', user);
  const chosen = chosenForms(input.forms || []);
  if (!chosen.length) throw AppError.badRequest('Choose at least one form.', 'NO_FORM_CHOSEN');
  // One form that may no longer be filed stops the package, before anything is stored.
  const blocked = chosen.map((x) => editionProblem(x)).filter(Boolean);
  if (blocked.length) throw new AppError(blocked.join(' '), 409, 'EDITION_NOT_SUPPORTED');
  const all = await candidates(matter.id);
  const exhibits = (input.exhibits || []).map((id) => all.find((d) => d.id === id));
  if (exhibits.includes(undefined)) throw AppError.badRequest('An exhibit is not among the documents of this matter.', 'EXHIBIT_NOT_FOUND');

  const zip = new PizZip();
  const open: Open[] = [];
  // One after the other: every new document takes the next number of the firm.
  for (const form of chosen) {
    await OfficialFormsService.addAnswers(form, matter, data as MatterFacts);
    const made = await OfficialFormsService.make(form, data.facts, data, matter, user, context);
    for (const file of made.files) zip.file(`Forms/${file.fileName}`, file.pdf);
    open.push({ form, ...missingOf(data.immigration!.sheet, data.facts), notPrinted: made.notPrinted.map((n) => `${n.label}: ${n.reason}`), more: made.toPlace });
  }
  const f = derive(data.facts);
  for (const [name, pdf] of papers(f, matter, chosen, exhibits as Exhibit[], open, historyProblems(data.facts), data.notes)) {
    const fileName = `${name.replace(/ /g, '_')}_${matter.matterNumber}.pdf`;
    zip.file(`Firm papers - not official forms/${fileName}`, await pdf);
    await OfficialFormsService.storeFile({ title: titleOfPaper(name), fileName, pdf: await pdf, revisionNotes: `For ${chosen.map((x) => x.number).join(', ')}. Draft, not reviewed.`, category: 'Immigration' }, matter, user, context);
  }
  return { fileName: zipName(matter), zip: zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }) as Buffer };
}

/** An attorney states that the stored versions were reviewed. Later versions and answers show up as changes. */
export async function reviewImmigrationPackage(matterId: string, user: AuthenticatedUser, context: Context) {
  assertAttorney(user, 'record the review of a filing');
  const { matter } = await OfficialFormsService.load(matterId, 'g-28', user);
  const docs = await prisma.document.findMany({ where: { matterId: matter.id, OR: OURS }, select: { id: true, title: true, currentVersion: true }, orderBy: { createdAt: 'asc' } });
  if (!docs.length) throw AppError.badRequest('Make the forms first. There is nothing to review yet.', 'NOTHING_TO_REVIEW');
  await createAuditLog({
    userId: user.id, userRole: user.role, action: REVIEWED, resourceType: 'MATTER', resourceId: matter.id,
    details: { files: docs.map((d) => ({ id: d.id, title: d.title, version: d.currentVersion })) },
    ipAddress: context.ipAddress, userAgent: context.userAgent,
  });
  return lastReview(matter.id);
}

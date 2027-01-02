/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * A USCIS form of one matter: the saved records and answers on one side, the fields of the agency's PDF on the other.
 */

import { existsSync } from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import type { ImmigrationAnswers } from '../../immigration/immigration-form-data.js';
import type { FormValues } from './bankruptcy-values.js';
import { Facts, MatterFacts, splitAddress, splitName } from './form-facts.js';
import type { FieldValue } from './form-filler.js';
import { answerValue, ExtraSlot, FormQuestion, FormSheet, Overflow } from './form-sheet.js';
import { answerProblem, askedFor, dayOf, derive, has, isState, NOT_APPLICABLE, PROFILE, profileLabel, profileQuestion, ProfileQuestion, ROLES, sumOf, tidy, UNKNOWN } from './immigration-profile.js';

const ADDRESS = ['careOf', 'street', 'unitType', 'unit', 'city', 'state', 'zip', 'province', 'postal', 'country', 'homeFrom', 'homeSame'];
const NAME = ['family', 'given', 'middle'];
const same = (a?: string, b?: string) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();

/** What the records say about the thing a question asks. An address and a name are one thing each. */
export function recordBehind(records: Facts, fact: string): string | undefined {
  const [role, part, more] = fact.split('.');
  if (more || !ROLES[role]) return undefined;
  if (ADDRESS.includes(part)) {
    const line = ['street', 'city', 'state', 'zip'].map((p) => records[`${role}.${p}`]).filter(Boolean).join(', ');
    return line || undefined;
  }
  if (NAME.includes(part)) return records[`${role}.name`];
  return records[fact];
}

export interface ImmigrationFacts {
  facts: Facts;
  /** Where a value comes from: the case and party records, or an answer. */
  source: Record<string, 'record' | 'answer'>;
  notes: string[];
}

/** Records and answers as one. An answer counts more than a record only while the record says what it said then. */
export function mergedFacts(data: MatterFacts, saved: ImmigrationAnswers, old: Record<string, string> = {}): ImmigrationFacts {
  const records: Facts = { ...data.facts };
  const notes: string[] = [];
  // The petitioner is also the sponsor unless somebody else is named: one person, so one set of answers.
  const other = saved.facts['sponsor.family'] || !['', 'petitioner'].includes(saved.facts['sponsor.basis'] || '');
  const assumed = / \(the petitioner; no sponsor is saved\)$/.test(data.people.sponsor || '');
  if (assumed) for (const k of Object.keys(records)) if (k.startsWith('sponsor.')) delete records[k];

  const facts: Facts = { ...earlier(old), ...records };
  const source: ImmigrationFacts['source'] = Object.fromEntries(Object.keys(facts).map((k) => [k, k in records ? 'record' : 'answer']));
  const changed = new Set<string>();
  for (const [fact, value] of Object.entries(saved.facts)) {
    const now = recordBehind(records, fact);
    if (now !== undefined && !same(now, saved.basis[fact])) {
      if (!same(records[fact], value)) changed.add(`${ROLES[fact.split('.')[0]].en}: ${ADDRESS.includes(fact.split('.')[1]) ? 'the address' : NAME.includes(fact.split('.')[1]) ? 'the name' : profileQuestion(fact)?.label || fact} was changed in the case records after it was answered here. The record is used. Check it`);
      if (ADDRESS.includes(fact.split('.')[1]) && !(fact in records)) delete facts[fact];
      continue;
    }
    facts[fact] = value;
    source[fact] = 'answer';
  }
  notes.push(...changed);
  for (const k of Object.keys(facts)) if (!facts[k]) delete facts[k];
  if (assumed && !other) for (const p of ['family', 'given']) if (facts[`petitioner.${p}`]) [facts[`sponsor.${p}`], source[`sponsor.${p}`]] = [facts[`petitioner.${p}`], 'record'];
  // The names that could not be split are asked for only until somebody types them.
  notes.push(...data.notes.filter((n) => !(/could not be split/.test(n) && Object.entries(ROLES).some(([r, { en }]) => n.startsWith(en.split(' ')[0]) && facts[`${r}.family`]))));
  return { facts, source, notes };
}

/** What the first questionnaire saved as free text, where it says clearly what the forms ask. */
function earlier(old: Record<string, string>): Facts {
  const out: Facts = {};
  const put = (fact: string, raw?: string) => {
    const q = profileQuestion(fact)!;
    const value = raw ? tidy(q, raw) : '';
    if (value && !answerProblem(q, value)) out[fact] = value;
  };
  const address = (entry: string, raw?: string) => {
    const a = splitAddress(raw);
    if (a) for (const [k, v] of Object.entries(a)) put(`${entry}.${k}`, v);
  };
  address('beneficiary', old.currentAddress);
  address('beneficiary.addr2', old.priorAddress1);
  const name = splitName(old.otherNames);
  if (name) for (const [k, v] of Object.entries(name)) put(`beneficiary.other1.${k}`, v);
  put('beneficiary.entryDate', old.dateOfLastArrival?.slice(0, 10));
  put('beneficiary.passport', old.passportNumber);
  const place = /^([^,]+), ?([A-Za-z]{2})$/.exec(old.placeOfEntry || '');
  if (place) put('beneficiary.entryCity', place[1]), put('beneficiary.entryState', place[2]);
  return out;
}

/** Numbered blocks of the Additional Information page that a person can write, and then the lists that go on. */
const TYPED_BLOCKS = 8;
const BLOCK: Array<[string, string, number]> = [['page', 'Page number', 4], ['part', 'Part number', 8], ['item', 'Item number', 10], ['text', 'Explanation', 1500]];
export const blockFacts = (key: string): Array<{ fact: string; group: string; label: string; maxLength: number }> =>
  Array.from({ length: TYPED_BLOCKS }, (_, i) => i + 1).flatMap((n) => BLOCK.map(([p, label, maxLength]) => ({ fact: `${key}/more${n}.${p}`, group: `Additional information ${n}`, label, maxLength })));

interface Block {
  page: string;
  part: string;
  item: string;
  text: string;
}

const unitWord: Facts = { apt: 'Apt.', ste: 'Ste.', flr: 'Flr.' };
/** One entry of a list in words, for the additional page. */
function inWords(f: Facts, e: string): string {
  const v = (p: string) => f[`${e}.${p}`];
  const name = [v('family') && `${v('family')},`, v('given'), v('middle')].filter(Boolean).join(' ');
  const address = [v('street'), v('unit') && `${unitWord[v('unitType')] || ''} ${v('unit')}`.trim(), v('city'), v('state') || v('province'), v('zip') || v('postal'), v('country')].filter(Boolean).join(', ');
  const say = (label: string, p: string) => v(p) && `${label}: ${v(p)}`;
  return [
    name && `Name (last, first middle): ${name}`, say('Employer or school', 'company'), say('Occupation', 'occupation'), say('Relationship', 'relationship'), address && `Address: ${address}`,
    v('from') && `From ${v('from')} to ${v('to') || 'present'}`, say('Date of birth', 'birthDate'), say('Country of birth', 'birthCountry'), say('Citizenship', 'citizenship'), say('A-Number', 'alienNumber'),
    say('Date of marriage', 'married'), say('Date marriage ended', 'ended'),
  ].filter(Boolean).join('. ');
}

export interface ImmigrationValues extends FormValues {
  /** Blocks that find no room on the form go on a sheet of their own. */
  sheet: Block[];
}

/** Totals of Form I-864 that add up answers of the form itself: the immigrant's assets (line 9) and all assets (line 10). */
function withTotals(form: FormSheet, given: Facts): Facts {
  if (form.key !== 'i-864') return given;
  const out = { ...given };
  const total = (line: string, lines: Array<string | undefined>) => {
    const fact = `i-864/P7_${line}[0]`;
    if (!out[fact]) out[fact] = sumOf(lines);
  };
  total('Line9_Total', ['Line6_BalanceofAccounts', 'Line7_RealEstate', 'Line8_StocksBonds'].map((l) => out[`i-864/P7_${l}[0]`]));
  const own = ['cash', 'realEstate', 'stocks'].some((p) => out[`sponsor.${p}`] === UNKNOWN) ? UNKNOWN : derive(out)['sponsor.assets'];
  const theirs = ['Line6_BalanceofAccounts', 'Line7_RealEstate', 'Line8_StocksBonds'].some((l) => out[`i-864/P7_${l}[0]`] === UNKNOWN) ? UNKNOWN : out['i-864/P7_Line9_Total[0]'];
  total('Line10_TotalValueAssets', [own, out['i-864/P7_Line5_TotalAssetsHouseholdMembers[0]'], theirs]);
  return out;
}

/** What is typed into one form. `given` holds the merged facts and the answers to questions of this form. */
export function immigrationValues(form: FormSheet, answers: Facts): ImmigrationValues {
  const given = withTotals(form, answers);
  const f = derive(given);
  // A total nobody can add up yet stays empty: the blank form would print "0.00000000".
  const values = new Map<string, FieldValue>(form.fields.filter((x) => x.zero).map((x) => [x.name, '']));
  const labels = new Map<string, string>();
  const open: string[] = [];
  const blocks: Block[] = [];
  const byName = new Map(form.fields.map((x) => [x.name, x]));
  const place = (name: string) => byName.get(name)!;
  for (const { fact, field } of form.texts) {
    const value = f[fact];
    if (!value) continue;
    const at = place(field);
    labels.set(field, labelFor(fact));
    if (at.kind === 'choice' && at.options.length) {
      values.set(field, fromList(at.options, value));
      continue;
    }
    // Too long for the boxes of the form: in full on the additional page, which is how the agency asks for it.
    if (at.kind === 'text' && at.maxLen && value.length > at.maxLen && !at.readOnly) {
      const where = form.questions.find((q) => q.page === at.page)?.group.match(/\d+/)?.[0] || '';
      blocks.push({ page: String(at.page), part: where, item: itemOf(at.tip), text: `${labelFor(fact)}: ${value}` });
      open.push(`${labelFor(fact)}: longer than the ${at.maxLen} characters of the form, so it is printed in full on the additional page`);
    } else if (!(at.readOnly && at.maxLen && value.length > at.maxLen)) values.set(field, value);
  }
  for (const { fact, is, field } of form.picks) if (f[fact] === is) values.set(field, true), labels.set(field, labelFor(fact));
  for (const q of form.questions) {
    const value = given[q.fact];
    if (!value || isState(value)) continue;
    const put = answerValue(q, value);
    if (put) values.set(...put), labels.set(put[0], q.label);
  }
  for (let n = 1; n <= TYPED_BLOCKS; n++) {
    const [page, part, item, text] = BLOCK.map(([p]) => given[`${form.key}/more${n}.${p}`] || '');
    if (text) blocks.push({ page, part, item, text });
  }
  for (const o of form.overflow) blocks.push(...beyond(f, o));

  const sheet: Block[] = [];
  const free = [...form.extras];
  for (const b of blocks) {
    const slot = free.findIndex((s) => b.text.length <= s.room && fits(s, b, byName));
    if (slot < 0) {
      sheet.push(b);
      continue;
    }
    const [s] = free.splice(slot, 1);
    for (const p of ['page', 'part', 'item', 'text'] as const) if (b[p]) values.set(s[p], b[p]), labels.set(s[p], 'Additional information');
  }
  if (sheet.length) open.push(`${sheet.length} ${sheet.length === 1 ? 'entry is' : 'entries are'} printed on a separate sheet that goes with the form`);
  return { values, labels, open: [...new Set(open)], prints: [], attachments: undefined, sheet };
}

/** "B-2 visitor" is "B2" or "B2 - VISITOR FOR PLEASURE" in the lists of the agency. Anything else is left as it was typed. */
function fromList(options: string[], value: string): string {
  if (options.some((o) => same(o, value))) return value;
  const code = (v: string) => /^[A-Z]{1,2}-?\d[A-Z]?\b/i.exec(v.trim())?.[0].replace('-', '').toUpperCase();
  const found = code(value) ? options.filter((o) => code(o) === code(value)) : [];
  return found.length === 1 ? found[0] : value;
}

const itemOf = (tip: string) => [...tip.matchAll(/(?:^|[.)]\s+)(\d{1,2})\. ?(?:([A-Za-z])\.)?/g)].pop()?.slice(1).filter(Boolean).join('.') || '';
const fits = (s: ExtraSlot, b: Block, fields: Map<string, { maxLen: number }>) => (['page', 'part', 'item'] as const).every((p) => !fields.get(s[p])?.maxLen || b[p].length <= fields.get(s[p])!.maxLen);

function beyond(f: Facts, o: Overflow): Block[] {
  const out: Block[] = [];
  for (let n = o.from; n <= 20; n++) {
    if (!has(f, `${o.entry}${n}`)) continue;
    const text = inWords(f, `${o.entry}${n}`);
    if (text) out.push({ page: o.page, part: o.part, item: o.item, text: `${o.label}. ${text}` });
  }
  return out;
}

const PLACES: Facts = { at: 'physical address', mail: 'mailing address', mate1: 'first marriage listed', mate2: 'second marriage listed' };
/** What a fact is called where people read it. */
export function labelFor(fact: string): string {
  const q = profileQuestion(fact);
  if (q) return profileLabel(q);
  const [role, ...rest] = fact.split('.');
  const base = profileQuestion(`${role}.${rest[rest.length - 1]}`);
  const entry = /^(kin|along|cover)(\d+)$/.exec(rest[0]);
  const where = entry ? `family member ${entry[2]}` : PLACES[rest[0]] || (rest.length > 1 ? rest[0].replace(/(\d+)$/, ' $1') : '');
  const asked = askedFor(fact)[0];
  return `${ROLES[role]?.en || ({ client: 'Client', firm: 'Law firm', filer: 'Petitioner' } as Facts)[role] || role}${where ? `, ${where}` : ''}: ${base?.label || (asked && profileQuestion(asked)?.label) || rest[rest.length - 1]}`;
}

/** The questions of the shared profile whose answers this form prints. */
export function profileOf(form: FormSheet): ProfileQuestion[] {
  const wanted = new Set([...form.texts.map((t) => t.fact), ...form.picks.map((p) => p.fact)].flatMap((fact) => askedFor(fact)));
  for (const o of form.overflow) for (const q of PROFILE) if (q.entry && new RegExp(`^${o.entry.replace('.', '\\.').replace(/mate$/, 'prior').replace(/(kin|along|cover)$/, 'child')}\\d+$`).test(q.entry)) wanted.add(q.fact);
  return PROFILE.filter((q) => wanted.has(q.fact));
}

export interface Missing {
  unanswered: string[];
  unknown: string[];
  notApplicable: string[];
}

/** What nobody answered, and what somebody said is not known or does not apply. */
export function missingOf(form: FormSheet, answers: Facts): Missing {
  const facts = withTotals(form, answers);
  const out: Missing = { unanswered: [], unknown: [], notApplicable: [] };
  const sort = (value: string | undefined, label: string) => {
    if (value === UNKNOWN) out.unknown.push(label);
    else if (value === NOT_APPLICABLE) out.notApplicable.push(label);
    else if (!value) out.unanswered.push(label);
  };
  const derived = derive(facts);
  for (const q of profileOf(form)) {
    if (q.entry && !has(facts, q.entry) && !has(derived, q.entry) && !expected(q.entry, derived)) continue;
    if (derived[q.fact] || !needed(q.fact, derived)) continue;
    sort(facts[q.fact], profileLabel(q));
  }
  // An answer that is not among the choices of the form prints nothing, so it counts as none.
  const known = (q: FormQuestion, v: string | undefined) => (v && q.options && !isState(v) && !q.options.some(([o]) => o === v) ? undefined : v);
  for (const q of form.questions) if (!q.private || !facts[q.fact]) sort(known(q, facts[q.fact]), `${q.group}, page ${q.page}: ${q.label}`);
  return out;
}

/** A person or address that another answer says there is: a spouse of somebody married, a home that is not the mailing address, a child that was counted. */
function expected(entry: string, f: Facts): boolean {
  const [role, key] = entry.split('.');
  if (key === 'spouse') return ['married', 'separated'].includes(f[`${role}.marital`]);
  if (key === 'home') return f[`${role}.homeSame`] === 'no';
  return key.startsWith('child') && Number(key.slice(5)) <= Number(f[`${role}.children`] || 0);
}

/** A question that an earlier answer settles is not missing. */
function needed(fact: string, f: Facts): boolean {
  const [role, part] = [fact.split('.')[0], fact.split('.').slice(1).join('.')];
  const us = Boolean(f[`${fact.replace(/\.[^.]+$/, '')}.state`]);
  if (/(^|\.)(careOf|middle|unit|unitType|to|citizenship2|uscisAccount|mobile|fax|employer2|race\.\w+|travelDoc|sevis|visaNumber|visaDate)$/.test(part)) return false;
  if (/(^|\.)(province|postal)$/.test(part)) return false;
  // A couple that files together gives the address of each with that person.
  if (part === 'spouse.together') return f['filing.relationship'] !== 'spouse';
  if (/^spouse\.(street|city|state|zip|country)$/.test(part) && (f['filing.relationship'] === 'spouse' || f[`${role}.spouse.together`] !== 'no')) return false;
  if (part.endsWith('alienNumber') && part !== 'alienNumber') return false;
  if (part === 'alienNumber' && role !== 'beneficiary') return f[`${role}.usStatus`] === 'lpr';
  // Nobody has an address or an employer while out of work.
  if (/^work\d\.(street|city|state|zip|country|occupation)$/.test(part) && /^(unemployed|retired|none|desempleado|jubilado)/i.test(f[`${role}.${part.split('.')[0]}.company`] || '')) return false;
  if (/^prior\d\.(birthDate|birthCountry|citizenship)$/.test(part)) return role === 'beneficiary';
  if (/(^|\.)(state|zip)$/.test(part)) return !f[`${fact.replace(/\.[^.]+$/, '')}.province`] && (us || !f[`${fact.replace(/\.[^.]+$/, '')}.country`] || /united states/i.test(f[`${fact.replace(/\.[^.]+$/, '')}.country`]));
  if (part.startsWith('home.')) return f[`${role}.homeSame`] === 'no';
  if (/^lpr/.test(part)) return f[`${role}.usStatus`] === 'lpr' || (role === 'beneficiary' && !f[`${role}.usStatus`]);
  if (/^marriage(Date|City|State|Country)$/.test(part)) return ['married', 'separated'].includes(f[`${role}.marital`]) && !(part === 'marriageState' && !/united states/i.test(f[`${role}.marriageCountry`] || 'united states'));
  if (part === 'marriageProvince') return false;
  if (part === 'marriages') return f[`${role}.marital`] !== 'single';
  if (['employer', 'occupation'].includes(part)) return !['retired', 'unemployed'].includes(f[`${role}.employment`]);
  if (part === 'retiredSince') return f[`${role}.employment`] === 'retired';
  if (part === 'unemployedSince') return f[`${role}.employment`] === 'unemployed';
  if (['company', 'ein'].includes(part) && role === 'petitioner') return !f['petitioner.family'];
  if (role === 'petitioner' && f['petitioner.company'] && NAME.includes(part)) return false;
  if (role === 'interpreter') return ['petitioner', 'beneficiary', 'sponsor', 'household'].some((r) => f[`${r}.reads`] === 'interpreter');
  if (role === 'household') return Number(f['sponsor.householdIncome'] || 0) > 0 || has(f, 'household');
  if (part === 'eadReason' || part === 'eadCategory') return true;
  if (/^(entry|i94|stay|admission|visa)/.test(part)) return f[`${role}.everInUS`] !== 'no';
  return true;
}

/** The answers of one form and of the persons on it, checked. Throws the first problem as text. */
export function checkedAnswers(answers: Record<string, string>, questions: FormQuestion[] = [], key = ''): { facts: Facts; kept: Facts; problem?: string } {
  const facts: Facts = {};
  const kept: Facts = {};
  const asked = new Map(questions.map((q) => [q.fact, q]));
  const blocks = new Map(key ? blockFacts(key).map((b) => [b.fact, b]) : []);
  for (const [fact, raw] of Object.entries(answers)) {
    const shared = profileQuestion(fact);
    const own = asked.get(fact);
    const block = blocks.get(fact);
    const label = shared ? profileLabel(shared) : own?.label || block?.label;
    if (!label) return { facts, kept, problem: `'${fact}' is not asked` };
    const value = shared ? tidy(shared, raw) : raw.replace(/\r\n?/g, '\n').trim();
    let problem = shared ? answerProblem(shared, value) : '';
    if (!shared && value && !isState(value)) {
      const most = own?.maxLength || block?.maxLength || 2000;
      if (value.length > most) problem = `is longer than ${most} characters`;
      else if (own?.options && !own.options.some(([v]) => v === value)) problem = 'is not one of the choices';
      else if (!own?.private && /\b\d{3}-\d{2}-\d{4}\b/.test(value)) problem = 'holds what looks like a Social Security number, which is never saved here';
    }
    if (problem) return { facts, kept, problem: `“${label}” ${problem}` };
    facts[fact] = value;
    if (!(shared?.private || own?.private)) kept[fact] = value;
  }
  return { facts, kept };
}

/** Takes the numbers out that are printed only in the copy handed to the user. */
export const withoutPrivate = (form: FormSheet, facts: Facts): Facts => Object.fromEntries(Object.entries(facts).filter(([k]) => !profileQuestion(k)?.private && !form.questions.find((q) => q.fact === k)?.private));

const fontFile = (name: string) => ['node_modules', path.join('backend', 'node_modules')].map((d) => path.resolve(process.cwd(), d, 'pdfjs-dist', 'standard_fonts', name)).find((p) => existsSync(p));
/** A PDF in a font that holds the letters of every European language, so names keep their accents. */
export function lettersPdf(title: string, write: (pdf: PDFKit.PDFDocument, font: (bold?: boolean) => PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({ size: 'LETTER', margin: 54, info: { Title: title } });
    const chunks: Buffer[] = [];
    pdf.on('data', (c: Buffer) => chunks.push(c));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
    const files = [fontFile('LiberationSans-Regular.ttf'), fontFile('LiberationSans-Bold.ttf')];
    write(pdf, (bold = false) => pdf.font(files[bold ? 1 : 0] || (bold ? 'Helvetica-Bold' : 'Helvetica')));
    pdf.end();
  });
}

/** The separate sheet: name and A-Number on top, page, part and item of each entry, and a line to sign. */
export function continuationPdf(number: string, who: string, alienNumber: string, blocks: Block[]): Promise<Buffer> {
  return lettersPdf(`Additional sheet for Form ${number}`, (pdf, font) => {
    const head = () => {
      font(true).fontSize(13).text(`Additional sheet for Form ${number}`);
      font().fontSize(10).text(`Name: ${who || '______________________'}`).text(`A-Number: ${alienNumber ? `A${alienNumber}` : 'none given'}`).moveDown();
    };
    head();
    for (const b of blocks) {
      if (pdf.y > 600) pdf.addPage(), head();
      font(true).fontSize(10).text(`Page ${b.page || '___'}, Part ${b.part || '___'}, Item Number ${b.item || '___'}`, { paragraphGap: 2 });
      font().fontSize(10).text(b.text, { paragraphGap: 10 });
    }
    if (pdf.y > 660) pdf.addPage(), head();
    font().fontSize(10).moveDown(2).text('Signature: ______________________________      Date (mm/dd/yyyy): ______________');
  });
}

/** An age for the minor-child hints, or null. */
export const ageOn = (birth: string | undefined, now: number): number | null => {
  const born = dayOf(birth);
  return born === null ? null : Math.floor((now - born) / 365.2425);
};

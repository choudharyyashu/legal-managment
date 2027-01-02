/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * A blank USCIS form read once: its fields, which shared answer each one prints, and a question for every other field,
 * worded with the description the agency itself gives the field for screen readers.
 */

import type { FieldValue } from './form-filler.js';
import { formFields, openForm } from './form-filler.js';
import { IMMIGRATION_FIELDS } from './immigration-fields.js';

export interface SheetField {
  /** Full name in the PDF. */
  name: string;
  /** The last part of the name, unique on every form except N-400. */
  seg: string;
  page: number;
  kind: 'text' | 'choice' | 'box';
  box: string;
  readOnly: boolean;
  lines: boolean;
  maxLen: number;
  options: string[];
  tip: string;
  rect: number[];
  /** The blank form shows "0.00000000" here until Adobe Reader adds up. */
  zero?: boolean;
}

export interface FormQuestion {
  /** "<form>/<field>", so an answer belongs to one form only. */
  fact: string;
  group: string;
  label: string;
  page: number;
  /** One of these, each with the box it ticks; a list field has values of its own. */
  options?: Array<[value: string, label: string]>;
  fields: Record<string, string>;
  maxLength: number;
  /** A Social Security number: printed, never saved. */
  private?: true;
}

/** One numbered block of the form's Additional Information page. */
export interface ExtraSlot {
  page: string;
  part: string;
  item: string;
  text: string;
  room: number;
}

export interface FormSheet {
  key: string;
  fields: SheetField[];
  /** Shared fact -> fields that print it. */
  texts: Array<{ fact: string; field: string }>;
  picks: Array<{ fact: string; is: string; field: string }>;
  questions: FormQuestion[];
  extras: ExtraSlot[];
  /** Fields left for the signer. */
  signatures: SheetField[];
  overflow: Overflow[];
}

/** Entries of a list beyond the lines of the form go to its Additional Information page. */
export interface Overflow {
  /** For example "beneficiary.addr". */
  entry: string;
  from: number;
  page: string;
  part: string;
  item: string;
  label: string;
}

/** Finds fields by the last part of their name. A name that is not there, or is there twice, is an error in the map. */
export class FieldMap {
  readonly texts: FormSheet['texts'] = [];
  readonly picks: FormSheet['picks'] = [];
  readonly overflow: Overflow[] = [];
  readonly left = new Set<string>();
  constructor(private key: string, private fields: SheetField[]) {}

  /** "12:StartDate_1[0]" looks on page 12 only. Without [n] the first one is meant. */
  private one(at: string): SheetField {
    const [, page, seg] = /^(?:(\d+):)?(.+)$/.exec(at)!;
    const wanted = seg.endsWith(']') ? seg : `${seg}[0]`;
    const found = this.fields.filter((f) => f.seg === wanted && (!page || f.page === Number(page)));
    if (found.length !== 1) throw new Error(`${this.key}: ${found.length} fields are named ${at}`);
    return found[0];
  }

  /** The fact is printed in each of these fields. */
  t(fact: string, ...at: string[]): this {
    for (const a of at) this.texts.push({ fact, field: this.one(a).name });
    return this;
  }

  /** Family, given and middle name in fields that differ in that word only. */
  name(entry: string, ...at: [family: string, given: string, middle?: string]): this {
    ['family', 'given', 'middle'].forEach((p, i) => at[i] && this.t(`${entry}.${p}`, at[i]!));
    return this;
  }

  /** Every field of an address whose name starts this way. `only` leaves out other fields that start the same. */
  addr(entry: string, pattern: RegExp, page?: number, skip?: RegExp): this {
    const parts: Array<[string, RegExp]> = [
      ['careOf', /in_?care|careof|_co\[/i], ['country', /country/i], ['province', /province/i], ['postal', /postal/i], ['zip', /zip/i], ['unit', /apt|number\[|unitnum|_Number/i],
      ['street', /street/i], ['city', /city|town/i], ['state', /state/i],
    ];
    let count = 0;
    for (const f of this.fields) {
      if (!pattern.test(f.seg) || (page && f.page !== page) || skip?.test(f.seg)) continue;
      if (f.kind === 'box') {
        // The description comes first: on page 5 of Form I-765 the box printed "Flr." exports "STE".
        const unit = UNITS[/\b(apartment|suite|floor)\b[^a-z]*(?:\([a-z ]+\))?\W*$/i.exec(f.tip)?.[1].toLowerCase() || f.box.trim().toLowerCase()];
        if (unit) this.picks.push({ fact: `${entry}.unitType`, is: unit, field: f.name }), count++;
        continue;
      }
      const rest = f.seg.replace(pattern, '_');
      // "StreetNumberName" holds both words; the unit is the field that names no street.
      const part = /street/i.test(rest) ? 'street' : parts.find(([, r]) => r.test(rest))?.[0];
      if (part) this.texts.push({ fact: `${entry}.${part}`, field: f.name }), count++;
    }
    if (count < 4) throw new Error(`${this.key}: no address ${pattern} (${count})`);
    return this;
  }

  /** One of several boxes: the answer -> what the PDF calls that box. */
  pick(fact: string, at: string, boxes: Record<string, string>): this {
    const [, page, stem] = /^(?:(\d+):)?(.+)$/.exec(at)!;
    for (const [is, box] of Object.entries(boxes)) {
      const found = this.fields.filter((f) => f.kind === 'box' && f.seg.replace(/\[\d+\]$/, '') === stem && f.box.trim() === box && (!page || f.page === Number(page)));
      if (found.length !== 1) throw new Error(`${this.key}: ${found.length} boxes ${at} = ${box}`);
      this.picks.push({ fact, is, field: found[0].name });
    }
    return this;
  }

  /** Ticks this box when the fact says so. */
  box(fact: string, is: string, at: string): this {
    this.picks.push({ fact, is, field: this.one(at).name });
    return this;
  }

  /** The field of this kind on the same line of the page as another field. */
  beside(fact: string, pattern: RegExp, at: string): this {
    const middle = (f: SheetField) => (f.rect[1] + f.rect[3]) / 2;
    const anchor = this.one(at);
    const near = this.fields.filter((f) => f.page === anchor.page && pattern.test(f.seg) && Math.abs(middle(f) - middle(anchor)) < 9);
    if (near.length !== 1) throw new Error(`${this.key}: ${near.length} fields beside ${at}`);
    this.texts.push({ fact, field: near[0].name });
    return this;
  }

  /** The box whose description says this, where the PDF names all boxes alike. */
  saying(fact: string, is: string, stem: string, words: RegExp): this {
    const found = this.fields.filter((f) => f.kind === 'box' && f.seg.startsWith(`${stem}[`) && words.test(f.tip));
    if (found.length !== 1) throw new Error(`${this.key}: ${found.length} boxes say ${words}`);
    this.picks.push({ fact, is, field: found[0].name });
    return this;
  }

  /** The signer's number and name, which the form repeats on later pages. */
  again(fact: string, pattern: RegExp): this {
    const found = this.fields.filter((f) => pattern.test(f.seg));
    if (!found.length) throw new Error(`${this.key}: no fields ${pattern}`);
    for (const f of found) this.texts.push({ fact, field: f.name });
    return this;
  }

  more(entry: string, from: number, label: string, page: string, part: string, item: string): this {
    this.overflow.push({ entry, from, label, page, part, item });
    return this;
  }
}

/** Boxes the PDF describes with the words of another question. The words printed beside them, in the order of the boxes. */
const PRINTED: Record<string, { label: string; boxes: string[] }> = {
  'i-485/Pt2Line11_CB': {
    label: '10. When I last arrived in the United States',
    boxes: ['I was inspected at a port of entry and admitted', 'I was inspected at a port of entry and paroled', 'I came into the United States without admission or parole', 'Other'],
  },
};

const UNITS: Record<string, string | undefined> = { apartment: 'apt', suite: 'ste', floor: 'flr', apt: 'apt', ste: 'ste', flr: 'flr' };

const clean = (tip: string): string => tip.replace(/\s+/g, ' ').trim();
const NOT_ASKED = /barcode|PDF417|#pageSet/i;

/** The wording of a field without the headings and the typing instructions around it. */
function labelOf(tip: string): string {
  const label = clean(tip)
    .replace(/Enter (?:the )?(?:date )?as (?:a )?(?:2|two|m ?m)[- ]?(?:digit|\/).*$/i, '')
    .replace(/Enter the 2-digit month.*$/i, '')
    .replace(/This is a drop-?down.*$/i, '')
    .replace(/\(?m ?m ?\/ ?d ?d ?\/ ?y ?y ?y ?y\)?/gi, '')
    .replace(/^Part \d+\. ?[^.]{3,140}\.\s*(?=\S)/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (label.length <= 300) return label;
  // The end names the field; what stands before it is an instruction for the whole block.
  const parts = label.split(/(?<=[.?:)]) (?=[A-Z0-9])/);
  let tail = parts.pop()!;
  while (parts.length && tail.length + parts[parts.length - 1].length < 300) tail = `${parts.pop()} ${tail}`;
  return tail;
}

/** What one box of several stands for. */
const meaningOf = (label: string): string => (/(?:^|[.?:)”"] ?|\b)(?:Select|Check)(?: this box)?(?: if| for)?:? (?!only|all|one)([^.?]{1,140})[.?]?\s*$/i.exec(label)?.[1] || label.split(/(?<=[.?]) (?=[A-Z])/).pop()!).trim().replace(/\.$/, '');

/** "Yes" or "No" as the description of the box, its name or its value has it; empty when the box says something else. */
function saidBy(f: SheetField): string {
  const label = labelOf(clean(f.tip)) || f.seg.replace(/\[\d+\]$/, '').replace(/_/g, ' ');
  const named = /_?(yes|no)\[\d+\]$/i.exec(f.seg)?.[1];
  return (/^(yes|no)\b/i.exec(meaningOf(label))?.[1] || (/\b(?:select|check) [a-z]/i.test(label) && !/select (?:yes|no|only|one)/i.test(label) ? '' : named || (/^(y|yes)$/i.test(f.box) ? 'yes' : /^(n|no)$/i.test(f.box) ? 'no' : ''))).toLowerCase();
}

/** The description of a box that ends with the question itself; others end with a note about the answer. */
const asks = (label: string): number => (/\?\s*(?:Select|Check)?\s*(?:Yes|No)\.?\s*$/i.test(label) ? 1 : 0);

function questionsOf(key: string, fields: SheetField[], used: Set<string>): FormQuestion[] {
  const repeated = new Set(fields.map((f) => f.seg).filter((s, i, all) => all.indexOf(s) !== i));
  // Some PDFs describe the Yes and the No box of a question with the same word, or with a note only. What the two boxes
  // export, Y and N, then tells them apart.
  const confused = new Set<string>();
  for (const yes of fields.filter((f) => f.kind === 'box' && /^(?:y|yes)$/i.test(f.box.trim()))) {
    const stem = (f: SheetField) => f.seg.replace(/\[\d+\]$/, '');
    const twins = fields.filter((f) => f.kind === 'box' && f.page === yes.page && stem(f) === stem(yes));
    const no = twins.find((f) => /^(?:n|no)$/i.test(f.box.trim()));
    if (twins.length === 2 && no && saidBy(yes) && saidBy(yes) === saidBy(no)) confused.add(yes.name).add(no.name);
  }
  const out: FormQuestion[] = [];
  const byStem = new Map<string, FormQuestion>();
  let group = '';
  let item = '';
  for (const f of fields) {
    const tip = clean(f.tip);
    const part = /^Part (\d+)\. ?([A-Z][^.]{3,110})/.exec(tip);
    if (part) group = `Part ${part[1]}. ${part[2].replace(/\s*\($/, '').replace(/\s*\(.*$/, '').trim()}`;
    const number = [...labelOf(tip).matchAll(/(?:^|[.)]\s+)(\d{1,2})\. ?(?:([A-Za-z])\.)?/g)].pop();
    if (number) item = `${number[1]}${number[2] ? `.${number[2]}` : ''}`;
    if (used.has(f.name)) continue;
    const label = labelOf(tip) || f.seg.replace(/\[\d+\]$/, '').replace(/_/g, ' ');
    const own = repeated.has(f.seg) ? `p${f.page}.${f.seg}` : f.seg;
    const base = { group: group || `Page ${f.page}`, page: f.page };
    const shown = item && !new RegExp(`(^|\\s)${item.split('.')[0]}\\.`).test(label) ? `${item}. ${label}` : label;
    if (f.kind !== 'box') {
      out.push({ ...base, fact: `${key}/${own}`, label: shown, fields: { '': f.name }, maxLength: f.maxLen || 2000, ...(f.kind === 'choice' ? { options: f.options.map((o): [string, string] => [o, o]) } : {}) });
      continue;
    }
    // Yes and No, or one of several: the boxes share a name and differ in its number.
    const yesNo = /_?(yes|no)(\[\d+\])$/i.exec(own);
    const stem = (yesNo ? own.slice(0, yesNo.index) : own.replace(/\[\d+\]$/, '')) + `@${f.page}`;
    const many = /all (?:that apply|applicable)/i.test(tip) || (byStem.get(stem)?.label || '').match(/all (?:that apply|applicable)/i);
    const meaning = meaningOf(label);
    const says = confused.has(f.name) ? (/^y/i.test(f.box.trim()) ? 'yes' : 'no') : saidBy(f);
    const value = says || own;
    const named = (v: string) => (/^(yes|no)$/.test(v) ? v[0].toUpperCase() + v.slice(1) : meaning);
    const before = byStem.get(stem);
    if (before && !many && !before.fields[value]) {
      before.fields[value] = f.name;
      before.options!.push([value, named(value)]);
      if (asks(label) > asks(before.label) || (asks(label) === asks(before.label) && labelOf(tip).length > before.label.length && /\?/.test(label))) before.label = shown;
      continue;
    }
    const q: FormQuestion = { ...base, fact: `${key}/${many ? own : stem.replace(/@\d+$/, '')}${before && !many ? `#${f.page}` : ''}`, label: shown, fields: { [value]: f.name }, options: [[value, named(value)]], maxLength: 120 };
    out.push(q);
    if (!before || many) byStem.set(stem, q);
  }
  for (const q of out) {
    const printed = PRINTED[q.fact];
    if (printed) {
      q.label = printed.label;
      q.options = q.options!.map(([v], i) => [v, printed.boxes[i]]);
    }
    // A box that stands alone is ticked or not.
    if (q.options?.length === 1 && Object.keys(q.fields).length === 1 && !q.fields['']) {
      const field = Object.values(q.fields)[0];
      q.fields = { tick: field };
      q.options = [['tick', 'Tick this box']];
    }
  }
  const seen = new Map<string, number>();
  for (const q of out) {
    if (!q.options && /social security n/i.test(q.label)) q.private = true;
    const n = (seen.get(q.fact) || 0) + 1;
    seen.set(q.fact, n);
    if (n > 1) q.fact += `#${n}`;
  }
  return out;
}

function extrasOf(fields: SheetField[]): { slots: ExtraSlot[]; used: string[] } {
  const slots: ExtraSlot[] = [];
  const numbers = fields.filter((f) => f.kind === 'text' && /page_?number/i.test(f.seg + f.tip.slice(-60).replace(/ /g, '')) && f.maxLen > 0 && f.maxLen <= 4);
  for (const p of numbers) {
    const middle = (f: SheetField) => (f.rect[1] + f.rect[3]) / 2;
    const row = fields.filter((f) => f.page === p.page && f.kind === 'text' && Math.abs(middle(f) - middle(p)) < 8 && f.rect[0] > p.rect[0] && f.rect[0] - p.rect[0] < 230 && f.maxLen > 0 && f.maxLen <= 8).sort((a, b) => a.rect[0] - b.rect[0]);
    const text = fields
      .filter((f) => f.page === p.page && f.kind === 'text' && f.rect[3] - f.rect[1] > 30 && f.rect[3] < p.rect[3] && f.rect[0] < p.rect[2] + 60 && f.rect[2] > p.rect[0])
      .sort((a, b) => b.rect[3] - a.rect[3])[0];
    if (row.length < 2 || !text) continue;
    const size = Math.floor((text.rect[2] - text.rect[0]) / 5.4) * Math.floor((text.rect[3] - text.rect[1]) / 13);
    slots.push({ page: p.name, part: row[0].name, item: row[1].name, text: text.name, room: text.maxLen ? Math.min(text.maxLen, size) : size });
  }
  return { slots, used: slots.flatMap((s) => [s.page, s.part, s.item, s.text]) };
}

const sheets = new Map<string, Promise<FormSheet>>();

/** Reading a blank takes a second, and a blank never changes while the server runs. */
export function formSheet(key: string, blank: () => Promise<Buffer>): Promise<FormSheet> {
  let sheet = sheets.get(key);
  if (!sheet) {
    sheet = read(key, blank);
    sheets.set(key, sheet);
    sheet.catch(() => sheets.delete(key));
  }
  return sheet;
}

async function read(key: string, blank: () => Promise<Buffer>): Promise<FormSheet> {
  const doc = await openForm(await blank());
  let fields: SheetField[];
  try {
    fields = [...(await formFields(doc))].flatMap(([name, boxes]) =>
      boxes.slice(0, 1).map((a: any): SheetField => ({
        name, seg: name.split('.').pop()!, page: a.page,
        kind: a.checkBox || a.radioButton ? 'box' : a.combo || a.listBox ? 'choice' : 'text',
        box: String(a.exportValue ?? a.buttonValue ?? ''), readOnly: Boolean(a.readOnly), lines: Boolean(a.multiLine), maxLen: a.maxLen || 0,
        options: (a.options || []).map((o: any) => String(o.displayValue).trim()).filter(Boolean), tip: a.alternativeText || '', rect: a.rect,
        zero: /^0\.0{4,}$/.test(String([a.fieldValue].flat()[0] ?? '')),
      }))
    );
  } finally {
    await doc.destroy();
  }
  fields = fields.filter((f) => !NOT_ASKED.test(f.name) && f.rect[2] - f.rect[0] > 2);
  const map = new FieldMap(key, fields);
  IMMIGRATION_FIELDS[key]?.(map);
  const extras = extrasOf(fields);
  // The name and number of the signer are printed again, read-only, at the top of the additional pages.
  const stem = (f: SheetField) => f.seg.replace(/\[\d+\]$/, '');
  for (const f of fields) {
    if (!f.readOnly || f.kind !== 'text' || map.texts.some((t) => t.field === f.name)) continue;
    const first = fields.find((o) => stem(o) === stem(f) && o.page < f.page && !o.readOnly);
    for (const t of first ? map.texts.filter((x) => x.field === first.name && /\.(?:family|given|middle|alienNumber|company)$/.test(x.fact)) : []) map.texts.push({ fact: t.fact, field: f.name });
  }
  const signature = (f: SheetField) => f.kind === 'text' && !map.texts.some((t) => t.field === f.name) && (/signature|DateOfSig/i.test(f.seg) || /^[^.]{0,80}signature[^.]{0,20}\.?(?: Enter .*)?$/i.test(labelOf(f.tip).replace(/^(?:.*\. )?(?=\d{1,2}\.)/, '')));
  const signatures = fields.filter(signature);
  // Text the form fills in by itself, for the office of the agency, or repeats from an earlier page.
  const repeats = fields.filter((f) => f.readOnly && f.kind === 'text' && /read only field|pre-?populate/i.test(f.tip) && !map.texts.some((t) => t.field === f.name));
  const used = new Set([...map.texts.map((t) => t.field), ...map.picks.map((p) => p.field), ...map.left, ...extras.used, ...signatures.map((f) => f.name), ...repeats.map((f) => f.name)]);
  return { key, fields, texts: map.texts, picks: map.picks, questions: questionsOf(key, fields, used), extras: extras.slots, signatures, overflow: map.overflow };
}

/** What one answer to a question of this form puts into the PDF. */
export function answerValue(q: FormQuestion, value: string): [field: string, value: FieldValue] | null {
  if (!q.options || q.fields[''] !== undefined) return [q.fields[''], value];
  return q.fields[value] ? [q.fields[value], true] : null;
}

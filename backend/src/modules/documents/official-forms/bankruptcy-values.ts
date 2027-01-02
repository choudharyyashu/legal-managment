/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Turns the saved records of a bankruptcy case into the values of each official form: lines, tick boxes and totals.
 *
 * The forms are signed under penalty of perjury. A total is printed only when every entry behind it has its line, a
 * "No" or a zero only when the firm confirmed that the list is complete, and everything left out is reported.
 */

import { compareWithUtahMedian } from '../../bankruptcy/utah-median-income.js';
import { findLine, LIEN_KINDS, Line, PRIORITY_KINDS, REAL_ESTATE, SCHEDULE_LINES, UNSECURED_KINDS } from './bankruptcy-lines.js';
import { companyValues, isCompanyForm } from './company-forms.js';
import { largest104 } from './form104.js';
import { CMI_FIELDS, isAsked, questionsOf } from './bankruptcy-questions.js';
import { Attachment, PlanRecord, printPlan } from './chapter13-plan.js';
import type { FieldValue, Print } from './form-filler.js';

type Facts = Record<string, string>;

export interface BkItem {
  id: string;
  schedule: string;
  description: string;
  value: number;
  exempt: number;
  law: string;
  d: Record<string, string>;
}
export interface BkClaim {
  id: string;
  name: string;
  /** Last four digits. */
  account: string;
  address: { street: string; city: string; state: string; zip: string; complete: boolean };
  claim: number;
  collateral: string;
  collateralValue: number | null;
  kindText: string;
  group: 'secured' | 'priority' | 'unsecured' | 'notice';
  d: Record<string, string>;
}
export interface BankruptcyData {
  items: BkItem[];
  claims: BkClaim[];
  householdSize: number | null;
  monthlyGrossIncome: number | null;
  filingDate: Date | null;
  /** The saved Chapter 13 plan. */
  plan: PlanRecord | null;
}

export interface FormValues {
  values: Map<string, FieldValue>;
  prints: Print[];
  /** What the form still needs from a person. */
  open: string[];
  labels: Map<string, string>;
  /** Made into a PDF of its own when a flat form has too little room. */
  attachments?: Attachment[];
}

const cents = (x: number) => Math.round(x * 100);
const sum = (xs: number[]) => xs.reduce((a, x) => a + cents(x), 0) / 100;
export const dollars = (x: number) => x.toFixed(2);
const number = (v: string | undefined): number | null => {
  const t = (v || '').replace(/[$,\s]/g, '');
  return /^-?\d+(\.\d{1,2})?$/.test(t) ? Number(t) : null;
};
/** One monthly amount, or six months whose average is taken. */
export function monthlyAverage(v: string | undefined): number | null {
  const parts = (v || '').split(';').map((x) => number(x));
  if (parts.some((x) => x === null) || ![1, 6].includes(parts.length)) return null;
  return Math.round(parts.reduce<number>((a, x) => a + cents(x!), 0) / parts.length) / 100;
}

export const lineOf = (item: BkItem): Line | undefined => findLine(item.schedule, item.d.line);
const onSchedule = (bk: BankruptcyData, code: string) => bk.items.filter((i) => i.schedule === code);
const isJoint = (f: Facts) => f['household.filing'] === 'joint';

const WHO_EXPORTS: Record<string, string[]> = {
  d1: ['debtor 1', 'debtor1'],
  d2: ['debtor 2', 'dentor 2'],
  both: ['debtor 1 and 2'],
  other: ['one of debtors and another', 'on'],
};

/** What kind of claim it is: chosen by the firm, or plain from the claim type it typed. */
function claimKind(c: BkClaim): string {
  if (c.d.kind) return c.d.kind;
  const t = c.kindText.toLowerCase();
  if (c.group === 'priority') return /\btax(es)?\b/.test(t) && !/support/.test(t) ? 'taxes' : /support|alimony/.test(t) && !/tax/.test(t) ? 'support' : '';
  if (c.group === 'unsecured') return /student loan/.test(t) ? 'student' : '';
  return '';
}

/** Totals of each schedule. Null where the saved entries cannot carry the total. */
export function scheduleTotals(bk: BankruptcyData, f: Facts) {
  const done = (code: string) => f[`complete.${code}`] === 'yes';
  const placed = (code: string) => onSchedule(bk, code).every(lineOf) && (onSchedule(bk, code).length > 0 || done(code));

  const property = onSchedule(bk, 'A/B');
  const sections = placed('A/B') || (property.length === 0 && done('AB'))
    ? [1, 2, 3, 4, 5, 6, 7].map((s) => sum(property.filter((i) => lineOf(i)?.section === s).map((i) => i.value)))
    : null;
  const assets = sections && { sections, real: sections[0], personal: sum(sections.slice(1)), all: sum(sections) };

  const group = (g: BkClaim['group'], code: string) => {
    const found = bk.claims.filter((c) => c.group === g);
    return found.length || done(code) ? sum(found.map((c) => c.claim)) : null;
  };
  const secured = group('secured', 'D');
  const priority = group('priority', 'EF');
  const unsecured = group('unsecured', 'EF');
  const owesAnything = bk.claims.some((c) => c.group !== 'notice');
  const liabilities = owesAnything || (done('D') && done('EF')) ? sum([secured || 0, priority || 0, unsecured || 0]) : null;

  const income = placed('I') ? incomeTotals(bk) : null;
  const main = onSchedule(bk, 'J').filter((i) => i.d.household !== 'd2');
  const separate = onSchedule(bk, 'J').filter((i) => i.d.household === 'd2');
  const expenses = placed('J') ? { main: sum(main.map((i) => i.value)), separate: sum(separate.map((i) => i.value)), all: sum([...main, ...separate].map((i) => i.value)) } : null;
  return { assets, secured, priority, unsecured, liabilities, income, expenses };
}

function incomeTotals(bk: BankruptcyData) {
  const of = (who: string, test: RegExp) => sum(onSchedule(bk, 'I').filter((i) => (i.d.who || 'd1') === who && test.test(i.d.line)).map((i) => i.value));
  const person = (who: string) => {
    const gross = of(who, /^[23]$/);
    const deductions = of(who, /^5/);
    const other = of(who, /^8/);
    const net = sum([gross, -deductions]);
    return { gross, deductions, net, other, all: sum([net, other]) };
  };
  const d1 = person('d1');
  const d2 = person('d2');
  const shared = sum(onSchedule(bk, 'I').filter((i) => i.d.line === '11').map((i) => i.value));
  return { d1, d2, hasD2: onSchedule(bk, 'I').some((i) => i.d.who === 'd2'), both: sum([d1.all, d2.all]), all: sum([d1.all, d2.all, shared]) };
}

/** Current monthly income of section 101(10A), line by line. */
export function currentMonthlyIncome(f: Facts) {
  const problems: string[] = [];
  const spouse = ['joint', 'together'].includes(f['household.filing']);
  const columns = [1, 2].map((who) => {
    const amount = (k: string) => {
      const raw = f[`cmi${who}.${k}`];
      if (!raw) return null;
      const v = monthlyAverage(raw);
      if (v === null) problems.push(`Debtor ${who} ${k}: "${raw}" is neither one amount nor six amounts`);
      return v;
    };
    const keys = ['wages', 'alimony', 'support', 'businessGross', 'businessCosts', 'rentGross', 'rentCosts', 'interest', 'unemployment', 'pension', 'other'];
    const lines = Object.fromEntries(keys.map((k) => [k, amount(k)])) as Record<string, number | null>;
    // The form counts a net loss of a business or property as zero only when counsel enters it so.
    const net = (a: string) => (lines[`${a}Gross`] === null && lines[`${a}Costs`] === null ? null : sum([lines[`${a}Gross`] || 0, -(lines[`${a}Costs`] || 0)]));
    const business = net('business');
    const rent = net('rent');
    const total = sum([lines.wages, lines.alimony, lines.support, business, rent, lines.interest, lines.unemployment, lines.pension, lines.other].map((x) => x || 0));
    return { lines, business, rent, total, used: who === 1 || spouse };
  });
  const complete = f['cmi.complete'] === 'yes' && !problems.length && Boolean(f['household.filing']);
  const total = sum(columns.filter((c) => c.used).map((c) => c.total));
  let adjustment: number | null = 0;
  if (f['household.filing'] === 'together') {
    const rows = ['a', 'b', 'c'].map((r) => f[`marital.${r}Amount`]).filter(Boolean).map(number);
    adjustment = rows.some((r) => r === null) ? null : sum(rows as number[]);
  }
  return { columns, complete, total, adjustment, spouse, problems };
}

/** The dated Utah median against the annual income. Null while anything it needs is missing. */
export function medianResult(bk: BankruptcyData, f: Facts, adjusted = false) {
  const cmi = currentMonthlyIncome(f);
  if (!cmi.complete || f['debtor.state'] !== 'UT' || (adjusted && cmi.adjustment === null)) return null;
  const monthly = adjusted ? sum([cmi.total, -cmi.adjustment!]) : cmi.total;
  const median = compareWithUtahMedian({ householdSize: bk.householdSize, monthlyGrossIncome: monthly > 0 ? monthly : 0.01, filingDate: bk.filingDate });
  if (!median) return null;
  const annual = Math.round(cents(monthly) * 12) / 100;
  return { monthly, annual, median: median.median, source: median.source, below: annual <= median.median, atLeast: annual >= median.median };
}

export function bankruptcyValues(key: string, f: Facts, bk: BankruptcyData, copy = 0, last = true): FormValues {
  if (isCompanyForm(key)) return companyValues(key, f, bk, page, copy, last);
  const out: FormValues = { values: new Map(), prints: [], open: [], labels: new Map() };
  const put = (field: string | undefined, value: string | number | null | undefined, label?: string) => {
    if (!field || value === null || value === undefined || value === '') return;
    out.values.set(field, typeof value === 'number' ? dollars(value) : value);
    if (label) out.labels.set(field, label);
  };
  const tick = (target: string, label?: string, exports?: string[]) => {
    const [field, wanted, onPage] = target.split('|');
    out.values.set(field, exports || wanted ? { tick: exports || [wanted], ...(onPage ? { page: Number(onPage) } : {}) } : true);
    if (label) out.labels.set(field, label);
  };
  const answer = (field: string, yes: boolean, label: string) => tick(field, label, yes ? ['yes', 'on', 'yes_2'] : ['no', 'on', 'no_2']);
  const total = scheduleTotals(bk, f);

  // Plain questions. Sums of money are checked where they are used, so the text is printed as it was typed.
  for (const x of questionsOf(key)) {
    const value = f[x.fact];
    const target = x.forms[key];
    if (!value || !isAsked(x, f)) continue;
    if (typeof target === 'object' && !Array.isArray(target)) {
      const fields = target[value];
      if (!fields) continue;
      if (Array.isArray(fields) && !fields.length) out.open.push(`${x.label}: tick "Yes" by hand and add the details`);
      else [fields].flat().forEach((t) => tick(t, x.label));
    } else [target].flat().forEach((t) => put(t, value, x.label));
  }

  const handlers: Record<string, () => void> = {
    b101: petition, b106sum: summary, b106ab: property, b106c: exemptions, b106d: secured, b106ef: unsecured, b106g: contracts, b106h: codebtors,
    b106i: income, b106j: () => expenses(false), 'b106j-2': () => expenses(true), b107: affairs, b108: intention, b121: () => undefined,
    'b122a-1': meansTest7, 'b122a-2': calculation7, 'b122c-1': meansTest13, 'b122c-2': calculation13, b103a: installments, b103b: waiver,
    b104: () => largest104(f, bk, out), b101a: eviction, b122b: income11, b2030: compensation, b113: plan,
  };
  if (isJoint(f) && !['b101', 'b121', 'b101a', 'b122b', 'b2030', 'b113'].includes(key)) put(key.startsWith('b122a') ? 'Debtor2.Name' : 'Debtor 2', f['debtor2.name']);
  handlers[key]?.();
  return out;

  /** The saved entries of one list on this copy of the form, with the number each has on the schedule. */
  function unplaced(schedule: string) {
    for (const i of onSchedule(bk, schedule)) if (!lineOf(i)) out.open.push(`${i.description}: $${dollars(i.value)}. Choose its line in the Schedules Ledger, or place it by hand`);
  }

  function petition() {
    // The PDF has one name for the district in its heading and the one of an earlier case.
    if (f['case.districtRegion']) out.values.set('District', { text: f['case.districtRegion'], page: 1 });
    if (f['prior.filed'] === 'yes' && f['prior.district']) out.open.push(`Line 9: type the district of the earlier case by hand: ${f['prior.district']}`);
    const digits = (fact: string, fields: string[]) => {
      if (!f[fact]) return;
      if (/^\d{4}$/.test(f[fact])) fields.forEach((field, i) => put(field, f[fact][i]));
      else out.open.push('The last four digits of the Social Security number are not four digits');
    };
    digits('debtor.ssn4', ['xx', 'undefined', 'undefined_2', 'undefined_3']);
    if (isJoint(f)) digits('debtor2.ssn4', ['xx_2', 'undefined_4', 'undefined_5', 'undefined_6']);
    const chapter = f['case.chapter'];
    if (chapter) {
      tick(`Chapter ${chapter}_2`);
      if (chapter !== '11') tick('No_4');
      tick(chapter === '7' ? 'Yes I am filing under Chapter 7 Do you estimate that after any exempt property is excluded and' : 'No I am not filing under Chapter 7 Go to line 18');
    }
    const creditors = new Set(bk.claims.filter((c) => c.group !== 'notice').map((c) => c.name.toLowerCase())).size;
    const range = (x: number, steps: Array<[number, string]>) => steps.find(([to]) => x <= to)?.[1];
    if (creditors) tick(range(creditors, [[49, '149'], [99, '5099'], [199, '100199'], [999, '200999'], [5000, '10005000'], [10000, '500110000'], [25000, '1000125000'], [50000, '2500150000'], [100000, '50001100000'], [Infinity, 'More than 100000']])!);
    else out.open.push('Line 18: no creditors are saved');
    const worth = (x: number | null | undefined, s: string, s2: string, line: string) => {
      if (x === null || x === undefined) out.open.push(line);
      else tick(range(x, [[5e4, `050000${s}`], [1e5, `50001100000${s2}`], [5e5, `100001500000${s}`], [1e6, `5000011 million${s}`], [1e7, `100000110 million${s}`], [5e7, `1000000150 million${s}`], [1e8, `50000001100 million${s}`], [5e8, `100000001500 million${s}`], [1e9, `5000000011 billion${s}`], [1e10, `100000000110 billion${s}`], [5e10, `1000000000150 billion${s}`], [Infinity, `More than 50 billion${s}`]])!);
    };
    worth(total.assets?.all, '', '_2', 'Line 19: the assets cannot be added up until every property has its Schedule A/B line');
    worth(total.liabilities, '_2', '_3', 'Line 20: no claims are saved');
  }

  function summary() {
    const t = total;
    if (t.assets) [['1a', t.assets.real], ['1b', t.assets.personal], ['1c', t.assets.all]].forEach(([a, v]) => put(a as string, v as number));
    else out.open.push('Part 1: the property total is open until every property has its Schedule A/B line');
    put('2', t.secured);
    put('3a', t.priority);
    put('3b', t.unsecured);
    if (t.secured !== null && t.priority !== null && t.unsecured !== null) put('3c', t.liabilities);
    else out.open.push('Part 2: confirm on Schedules D and E/F that all claims are entered; a kind of claim without an entry has no total yet');
    if (t.income) put('4', t.income.all);
    else out.open.push('Line 4: the income total is open until every income entry has its Schedule I line');
    if (t.expenses) put('5', t.expenses.all);
    else out.open.push('Line 5: the expense total is open until every expense has its Schedule J line');
    if (['7', '11', '13'].includes(f['case.chapter'])) answer('check6', true, 'Line 6');
    if (f['debts.kind'] !== 'consumer') return;
    const cmi = currentMonthlyIncome(f);
    if (cmi.complete && cmi.adjustment !== null) put('8', f['case.chapter'] === '13' ? sum([cmi.total, -cmi.adjustment]) : cmi.total);
    else out.open.push('Line 8: complete the means test income');
    const k = kindTotals();
    if (!k) return void out.open.push('Line 9: choose the type of every unsecured claim');
    const nine = [k.support, k.taxes, k.injury, k.student, k.divorce, k.pension];
    nine.forEach((v, i) => put(`9${'abcdef'[i]}`, v));
    put('9g', sum(nine));
  }

  function kindTotals() {
    const claims = bk.claims.filter((c) => ['priority', 'unsecured'].includes(c.group));
    if (claims.some((c) => !claimKind(c)) || (!claims.length && f['complete.EF'] !== 'yes')) return null;
    const of = (g: string, k: string) => sum(claims.filter((c) => c.group === g && claimKind(c) === k).map((c) => c.claim));
    return {
      support: of('priority', 'support'), taxes: of('priority', 'taxes'), injury: of('priority', 'injury'), otherPriority: of('priority', 'other'),
      student: of('unsecured', 'student'), divorce: of('unsecured', 'divorce'), pension: of('unsecured', 'pension'), otherUnsecured: of('unsecured', 'other'),
    };
  }

  function property() {
    const all = onSchedule(bk, 'A/B');
    const allEntered = f['complete.AB'] === 'yes' && all.every(lineOf);
    unplaced('A/B');
    const asked = new Map<string, boolean>();
    for (const line of SCHEDULE_LINES['A/B']) {
      const found = all.filter((i) => lineOf(i) === line);
      if (line.ask) asked.set(line.ask, asked.get(line.ask) || found.length > 0);
      if (!found.length) continue;
      if (line.box) {
        put(line.box.amount, sum(found.map((i) => i.value)), line.label);
        if (line.box.description) {
          const before = out.values.get(line.box.description);
          put(line.box.description, [...(typeof before === 'string' ? [before] : []), ...found.map((i) => i.description)].join('; '), line.label);
        }
        if (line.code === '43' && found[0].d.personal) answer('check 43_1', found[0].d.personal === 'yes', line.label);
        continue;
      }
      found.forEach((item, i) => {
        const slot = line.slots![i];
        if (!slot) return void out.open.push(`${item.description}: $${dollars(item.value)}. ${line.slots!.length ? 'No room is left at' : 'The PDF has no usable field at'} line ${line.code.split('-')[0]}; type it by hand or attach a sheet. The totals include it`);
        for (const [part, field] of Object.entries(slot)) {
          if (['whoBox', 'communityBox', 'amount', 'description', 'sharedDescription', 'entire'].includes(part)) continue;
          put(field, item.d[part], line.label);
        }
        put(slot.amount, item.value, line.label);
        put(slot.description, item.description, line.label);
        if (slot.sharedDescription) put(slot.sharedDescription, found.slice(0, line.slots!.length).map((x) => x.description).join('; '), line.label);
        const entire = item.d.entire ? number(item.d.entire) : item.d.who === 'd1' || item.d.who === 'd2' || item.d.who === 'both' ? item.value : null;
        if (entire !== null) put(slot.entire, entire, line.label);
        else if (slot.entire) out.open.push(`${item.description}: value of the entire property`);
        if (slot.whoBox && item.d.who) tick(slot.whoBox, line.label, WHO_EXPORTS[item.d.who]);
        if (slot.communityBox && item.d.community === 'yes') tick(slot.communityBox, line.label);
        if (line.code === '1') {
          const kind = REAL_ESTATE.find(([v]) => v === item.d.kind);
          if (kind) tick(`${kind[2]}${i ? `_${i + 1}` : ''}`, line.label);
        }
      });
    }
    const say = (field: string, yes: boolean, label: string) => {
      if (!yes && !allEntered) return;
      if (field.startsWith('Examples Boats')) tick(`${field}|${yes ? 'Yes_2' : 'No_2'}`, label);
      else answer(field, yes, label);
    };
    for (const [field, yes] of asked) say(field, yes, 'Schedule A/B question');
    say('check 37', all.some((i) => lineOf(i)?.section === 5), 'Line 37');
    say('check 46', all.some((i) => lineOf(i)?.section === 6), 'Line 46');
    if (!total.assets) return void out.open.push('Totals: open until every property has its line');
    const s = total.assets.sections;
    // A part without entries is zero only once the firm confirmed the list.
    const partTotal = (i: number, ...fields: string[]) => (s[i] || allEntered) && fields.forEach((field) => put(field, s[i], 'Part total'));
    partTotal(0, 'undefined_13', 'undefined_159');
    partTotal(1, 'undefined_26', 'undefined_160');
    partTotal(2, '15 amount', 'undefined_161');
    partTotal(3, 'undefined_124', 'undefined_162');
    partTotal(4, 'undefined_143', 'undefined_163');
    partTotal(5, 'undefined_154', 'undefined_164');
    partTotal(6, 'undefined_158', 'undefined_165');
    put('undefined_166', total.assets.personal);
    put('undefined_167', total.assets.all);
    if (!allEntered) out.open.push('Lines without an entry are open. Confirm that all property is entered to answer them “No”');
  }

  function exemptions() {
    const claimed = bk.items.filter((i) => ['A/B', 'C'].includes(i.schedule) && i.exempt > 0);
    const unique = claimed.filter((i, n, all) => all.findIndex((x) => x.description === i.description && x.exempt === i.exempt && x.value === i.value) === n);
    if (unique.length && last) put('undefined_7', sum(unique.map((i) => i.exempt)), 'Line 2.1');
  }

  /** The additional pages leave the number of an entry open and have no field for it. */
  function entryNumbers(shown: Array<{ slot: number; index: number }>, from: number, onPage: number, part: number, heights: number[]) {
    for (const x of shown) if (x.slot >= from) out.prints.push({ page: onPage, x: onPage === 2 && key === 'b106d' ? 30 : 33, y: heights[x.slot - from], text: `${part}.${x.index + 1}` });
  }

  function claimTicks(c: BkClaim, s: string, who: string | null, kinds: Array<[string, string, string]>) {
    for (const k of ['contingent', 'unliquidated', 'disputed']) if (c.d[k] === 'yes') tick(`${k[0].toUpperCase()}${k.slice(1)}${s}`);
    if (c.d.community === 'yes') tick(`Check if this claim relates to a${s}`);
    if (c.d.who && who) tick(who, `${c.name}: who owes the debt`, WHO_EXPORTS[c.d.who]);
    const kind = kinds.find(([v]) => v === claimKind(c));
    if (kind) tick(`${kind[2]}${s}`);
    else out.open.push(`${c.name}: type of the claim`);
    if (!c.d.who) out.open.push(`${c.name}: who owes the debt`);
  }

  function secured() {
    const claims = bk.claims.filter((c) => c.group === 'secured');
    if (claims.length || f['complete.D'] === 'yes') answer('check1', claims.length > 0, 'Line 1');
    else out.open.push('Line 1: no secured claim is saved. Confirm that all are entered to answer it “No”');
    const shown = page(claims, 5, 2, copy);
    shown.forEach(({ row: c, slot }) => {
      const s = slot ? `_${slot + 1}` : '';
      // The PDF gives the four boxes of the fourth creditor one meaning, so that answer is ticked by hand.
      const who = slot === 3 ? null : slot === 4 ? null : `check ${slot + 2}`;
      claimTicks(c, s, who, LIEN_KINDS);
      if (slot === 3 && c.d.who) out.open.push(`${c.name}: tick who owes the debt by hand`);
      const fifth = ({ d1: 'Debtor 1 only_5', d2: 'Debtor 2 only_5', both: 'Debtor 1 and Debtor 2 only_5', other: 'At least one of the debtors and another_5' } as Facts)[c.d.who];
      if (slot === 4 && fifth) tick(fifth);
      put(`Date debt was incurred${s}`, c.d.incurred);
    });
    entryNumbers(shown, 2, 2, 2, [678, 465, 263]);
    // The account number of the first claim has the same field name as one on page 3.
    const account = shown.find((x) => x.slot === 0)?.row.account;
    if (account) out.values.set('account number', { text: account, page: 1 });
    const add = (a: number, b: number) => sum(shown.filter((x) => x.slot >= a && x.slot <= b).map((x) => x.row.claim));
    if (shown.some((x) => x.slot < 2)) put('undefined_9', add(0, 1));
    if (shown.some((x) => x.slot > 1)) put('undefined_23', add(2, 4));
    if (last && (claims.length > 2 || copy)) put('undefined_24', total.secured);
  }

  function unsecured() {
    const priority = bk.claims.filter((c) => c.group === 'priority');
    const other = bk.claims.filter((c) => c.group === 'unsecured');
    const done = f['complete.EF'] === 'yes';
    if (priority.length || done) answer('check1', priority.length > 0, 'Line 1');
    if (other.length || done) answer('check7', other.length > 0, 'Line 3');
    if (!done && (!priority.length || !other.length)) out.open.push('A part without an entry is open. Confirm that all unsecured claims are entered to answer it “No”');
    const amounts = [['undefined_2', 'undefined_3'], ['undefined_6', 'undefined_7'], ['undefined_13', 'undefined_15'], ['undefined_17', 'undefined_18'], ['undefined_22', 'undefined_25']];
    const shown = page(priority, 5, 2, copy);
    shown.forEach(({ row: c, slot }) => {
      const s = slot ? `_${slot + 1}` : '';
      claimTicks(c, s, `check ${slot + 1}`, PRIORITY_KINDS);
      if (claimKind(c) === 'other') put(`Other unsecurecured claim 2.${slot + 1}`, c.collateral);
      const part = c.d.priorityAmount ? number(c.d.priorityAmount) : c.claim;
      if (part === null || part > c.claim || part < 0) out.open.push(`${c.name}: the priority part is not an amount within the claim`);
      else {
        put(amounts[slot][0], part);
        put(amounts[slot][1], sum([c.claim, -part]));
      }
      if (c.d.offset) answer(`check${slot + 2}`, c.d.offset === 'yes', `${c.name}: offset`);
      put(`Date debt was incurred${s}`, c.d.incurred);
    });
    entryNumbers(shown, 2, 2, 2, [694, 469, 247]);
    const rest = page(other, 6, 3, copy);
    entryNumbers(rest, 3, 4, 4, [677, 462, 252]);
    rest.forEach(({ row: c, slot }) => {
      const k = slot + 6;
      claimTicks(c, `_${k}`, `check ${k}`, UNSECURED_KINDS);
      if (claimKind(c) === 'other') put(`Other unsecurecured claim 4.${slot + 1}`, c.collateral);
      if (c.d.offset) answer(`check${slot + 8}`, c.d.offset === 'yes', `${c.name}: offset`);
      put(`Date debt was incurred_${k}`, c.d.incurred);
    });
    page(bk.claims.filter((c) => c.group === 'notice'), 7, 0, copy).forEach(({ row: c, slot }) => {
      put(`Referenced line 5.${slot + 1}`, c.d.line);
      if (c.d.part) tick(`check${slot + 14}`, `${c.name}: part`, c.d.part === '1' ? ['part 1'] : ['yes', 'part 2']);
      else out.open.push(`${c.name}: line of the original creditor`);
    });
    if (!last) return;
    put('Total_6e', total.priority);
    put('Total_6j', total.unsecured);
    const k = kindTotals();
    if (!k) return void out.open.push('Lines 6a to 6i: choose the type of every claim');
    [['6a', k.support], ['6b', k.taxes], ['6c', k.injury], ['6d', k.otherPriority], ['6f', k.student], ['6g', k.divorce], ['6h', k.pension], ['6i', k.otherUnsecured]].forEach(([line, v]) => put(`Total_${line}`, v as number));
  }

  function contracts() {
    const found = onSchedule(bk, 'G');
    if (found.length || f['complete.G'] === 'yes') answer('check1', found.length > 0, 'Line 1');
    else out.open.push('Line 1: no contract or lease is saved. Confirm that all are entered to answer it “No”');
    page(found, 13, 5, copy).forEach(({ slot, index }) => {
      if (slot < 5) return;
      if (index < 9) put(`fill 2.${slot + 1}`, String(index + 1));
      else out.open.push(`Number the entry 2.${index + 1} by hand`);
    });
    for (const i of found) if (!i.d.name) out.open.push(`${i.description}: the person or company it is with`);
  }

  function codebtors() {
    const found = onSchedule(bk, 'H');
    if (found.length || f['complete.H'] === 'yes') answer('check1', found.length > 0, 'Line 1');
    else out.open.push('Line 1: no codebtor is saved. Confirm that all are entered to answer it “No”');
    if (f['community.state'] === 'yes') out.open.push('Line 2: add the state and the spouse by hand');
    page(found, 11, 3, copy).forEach(({ row: i, slot, index }) => {
      if (slot > 2) put(`fill 3.${slot + 1}`, String(index + 1));
      if (!i.d.name) out.open.push(`${i.description}: name and address of the codebtor`);
      for (const [part, name] of [['lineD', 'D'], ['lineEF', 'E/F'], ['lineG', 'G']]) {
        if (!i.d[part]) continue;
        tick(`check schedule line ${name} 3.${slot + 1}|yes`);
        put(`Schedule line ${name} 3.${slot + 1}`, i.d[part]);
      }
      if (!i.d.lineD && !i.d.lineEF && !i.d.lineG) out.open.push(`${i.d.name || i.description}: the schedule and line of the debt`);
    });
  }

  function income() {
    unplaced('I');
    const zero = f['complete.I'] === 'yes' && total.income;
    const t = total.income;
    const spouse = t?.hasD2 || isJoint(f);
    const lines = SCHEDULE_LINES.I.filter((l) => l.code !== '11');
    for (const [who, d] of [['d1', 'Debtor 1'], ['d2', 'Debtor 2']]) {
      for (const line of lines) {
        const found = onSchedule(bk, 'I').filter((i) => lineOf(i) === line && (i.d.who || 'd1') === who);
        if (found.length) put(`Amount ${line.code} ${d}`, sum(found.map((i) => i.value)), line.label);
        else if (zero && (who === 'd1' || spouse)) put(`Amount ${line.code} ${d}`, 0);
      }
      if (!t || (who === 'd2' && !spouse)) continue;
      const x = who === 'd1' ? t.d1 : t.d2;
      put(`Amount 4 ${d}`, x.gross);
      put(`Amount 4 ${d}a`, x.gross);
      put(`Amount 6 ${d}`, x.deductions);
      put(`Amount 7 ${d}`, x.net);
      put(`Amount 9 ${d}`, x.other);
      put(`Amount 10 ${d}`, x.all);
    }
    const names = (code: string) => onSchedule(bk, 'I').filter((i) => i.d.line === code).map((i) => i.description).join('; ');
    put('Other deductions 5h', names('5h'));
    put('Other income 8h', names('8h'));
    if (names('8f') || names('11')) out.open.push('Lines 8f and 11: type “Specify” by hand; the PDF uses one field for both');
    const shared = onSchedule(bk, 'I').filter((i) => i.d.line === '11');
    if (shared.length || zero) put('Amount 11', sum(shared.map((i) => i.value)));
    if (t) {
      put('Amount 10', t.both);
      put('Amount 12', t.all);
    } else out.open.push('Totals: open until every income entry has its line');
    if (f['job1.status'] === 'yes' || f['job2.status'] === 'yes') out.open.push('“How long employed there?”: type it by hand; the PDF uses one field for both debtors');
  }

  function expenses(separate: boolean) {
    const entries = onSchedule(bk, 'J');
    if (!separate) unplaced('J');
    const mine = entries.filter((i) => (i.d.household === 'd2') === separate);
    const zero = f['complete.J'] === 'yes' && total.expenses;
    for (const line of SCHEDULE_LINES.J) {
      const found = mine.filter((i) => lineOf(i) === line);
      if (found.length) put(line.code, sum(found.map((i) => i.value)), line.label);
      else if (zero) put(line.code, 0);
      if (found.length && ['6d', '15d', '16', '17c', '17d', '19', '21'].includes(line.code)) put(`Other ${line.code}`, found.map((i) => i.description).join('; '), line.label);
    }
    const t = total.expenses;
    if (separate) return t ? put('22', t.separate) : void out.open.push('Total: open until every expense has its line');
    const filing = f['household.filing'];
    if (filing) answer('check1', filing === 'joint', 'Line 1');
    if (t) {
      put('22a', t.main);
      if (t.separate || (zero && isJoint(f) && f['debtor2.separate'] === 'yes')) put('22b', t.separate);
      put('22c', t.all);
      put('23b', t.all);
      if (total.income) {
        put('23a', total.income.all);
        put('23c', sum([total.income.all, -t.all]));
      } else out.open.push('Line 23: needs the total of Schedule I');
    } else out.open.push('Totals: open until every expense has its line');
    const list = (f['dependents.list'] || '').split(';').map((x) => x.trim()).filter(Boolean);
    if (f['dependents.any'] !== 'yes') return;
    if (!list.length) out.open.push('Line 2: the dependents');
    list.forEach((entry, i) => {
      const [relation, age, home, ...rest] = entry.split(',').map((x) => x.trim());
      const s = 'abcde'[i];
      if (!s || !relation || !age || !/^(yes|no)$/i.test(home || '') || rest.length) return void out.open.push(`Line 2: “${entry}” is not “relationship, age, yes or no”, or no line is left`);
      put(`Dependant Relation 2${s}`, relation);
      put(`Dependant age 2${s}`, age);
      answer(`check2${s}`, /yes/i.test(home), 'Line 2');
    });
  }

  function affairs() {
    if (f['sofa.6'] && f['debts.kind']) answer(f['debts.kind'] === 'consumer' ? 'check6b' : 'check6a', f['sofa.6'] === 'yes', 'Line 6');
    const earned = [1, 2].some((w) => ['y0', 'y1', 'y2'].some((y) => (number(f[`sofa.income${w}.${y}`]) || 0) > 0));
    if (earned) {
      answer('check4', true, 'Line 4');
      if (bk.filingDate) {
        const year = bk.filingDate.getUTCFullYear();
        put('Year from 4b Debtor1', String(year - 1));
        put('Year from 4c Debtor1', String(year - 2));
      } else out.open.push('Lines 4 and 5: the calendar years depend on the filing date, which is not saved');
    }
    const more = [6, 7, 8, 10, 11, 12, 13, 14, 15, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28].filter((n) => f[`sofa.${n}`] === 'yes');
    if (f['sofa.2'] === 'yes') more.unshift(2);
    if (more.length) out.open.push(`Answered “Yes”; add the details by hand at line ${more.join(', ')}`);
    // The PDF gives the “Yes” of line 3 and of line 5 the same name.
    if (f['sofa.5'] === 'yes') out.open.push('Line 5: tick “Yes” by hand');
    if (f['community.state'] === 'yes') out.open.push('Line 3: tick “Yes” by hand');
  }

  function intention() {
    if (f['case.chapter'] && f['case.chapter'] !== '7') out.open.push('This form is only for Chapter 7');
    page(bk.claims.filter((c) => c.group === 'secured'), 4, 0, copy).forEach(({ row: c, slot }) => {
      const s = `1${'abcd'[slot]}`;
      const wanted = ({ surrender: 'surrender', redeem: 'retain and redeem', reaffirm: 'retain and reaffirmation', explain: 'retain and explain' } as Facts)[c.d.intention];
      if (wanted) tick(`check1 ${s}|${wanted}`, `${c.name}: intention`);
      else out.open.push(`${c.name}: what the debtor intends to do with the property`);
      if (c.d.intention === 'explain') put(`Explain2 ${s}`, c.d.explain);
      if (c.d.exempt) answer(`check2 ${s}`, c.d.exempt === 'yes', `${c.name}: exempt`);
      else out.open.push(`${c.name}: claimed as exempt or not`);
    });
    const leases = onSchedule(bk, 'G').filter((i) => i.d.vehicleOrGoods === 'yes');
    page(leases, 7, 0, copy).forEach(({ row: i, slot }) => {
      put(`Lessors Name 2${'abcdefg'[slot]}`, i.d.name);
      put(`PropertyDescription 2${'abcdefg'[slot]}`, i.description);
      out.open.push(`${i.description}: whether the lease will be assumed`);
    });
  }

  function cmiLines(form: 'b122a-1' | 'b122c-1') {
    const cmi = currentMonthlyIncome(f);
    cmi.columns.forEach((c, i) => {
      if (!c.used) return;
      const fields = CMI_FIELDS[form][i];
      for (const [k, v] of Object.entries(c.lines)) if (v !== null) put(fields[k], v);
        else if (cmi.complete && !/Gross|Costs/.test(k)) put(fields[k], 0);
      const seven = form === 'b122a-1';
      const d = `Debto${i + 1}.Quest`;
      const business = c.business ?? (cmi.complete ? 0 : null);
      const rent = c.rent ?? (cmi.complete ? 0 : null);
      put(seven ? `${d}5C` : `undefined_6.${i}`, business);
      put(seven ? `${d}6C` : `undefined_10.${i}`, rent);
      if (cmi.complete) put(seven ? `${d}11` : ['undefined_30', 'undefined_31'][i], c.total);
      if ((business || 0) < 0 || (rent || 0) < 0) out.open.push(`Debtor ${i + 1}: a business or property shows a loss. Counsel decides how it counts`);
    });
    out.open.push(...cmi.problems);
    if (!cmi.complete) out.open.push('The income is not confirmed as complete, so nothing is added up or compared with the median');
    if (bk.monthlyGrossIncome !== null && cmi.complete && Math.abs(bk.monthlyGrossIncome - cmi.total) >= 0.01) {
      out.open.push(`The case shows $${dollars(bk.monthlyGrossIncome)} of monthly gross income, these lines add up to $${dollars(cmi.total)}. Check which is right`);
    }
    return cmi;
  }
  function medianDate() {
    if (!bk.filingDate) out.open.push('No filing date is saved, so the median of today is used. Fill in the form again once the date is known');
  }

  function noMedian() {
    out.open.push(f['debtor.state'] && f['debtor.state'] !== 'UT' ? 'The median of this state is not in the system. Compare by hand' : 'The median is not compared: the Utah address, household size or a table for the filing date is missing');
  }

  function meansTest7() {
    const cmi = cmiLines('b122a-1');
    if (!cmi.complete) return;
    put('Quest11', cmi.total);
    put('12B', Math.round(cents(cmi.total) * 12) / 100);
    const m = medianResult(bk, f);
    if (!m) return void noMedian();
    medianDate();
    put('13A', 'Utah');
    put('13B', String(bk.householdSize));
    put('13C', m.median);
    tick('14a', 'Line 14', [m.below ? '12b less or equal to 13' : '12b more than 13']);
    tick('CheckBox1', 'Presumption of abuse', [m.below ? 'No Abuse' : 'Presumption of abuse applies']);
  }

  /** Form 122B has no fields, so every answer is printed on it. A spouse who does not file has no column here. */
  function income11() {
    const cmi = currentMonthlyIncome(f);
    const filing = f['household.filing'];
    const columns = cmi.columns.slice(0, isJoint(f) ? 2 : 1);
    const at = (page: number, x: number, y: number, v: number | null | undefined, size?: number) => {
      if (v !== null && v !== undefined) out.prints.push({ page, x, y, text: dollars(v), ...(size ? { size } : {}) });
    };
    const person = (role: string, y: number, label: string) => {
      if (f[`${role}.given`] && f[`${role}.family`]) {
        ([['given', 95], ['middle', 184], ['family', 270]] as const).forEach(([part, x]) => f[`${role}.${part}`] && out.prints.push({ page: 1, x, y, text: f[`${role}.${part}`] }));
      } else write(1, 95, y, f[`${role}.name`], label);
    };
    person('debtor', 737, 'Name of Debtor 1');
    if (isJoint(f)) person('debtor2', 717, 'Name of Debtor 2');
    // Utah is one district, so the part of the state may stay open.
    if (f['case.districtRegion']) write(1, 172, 692, f['case.districtRegion'], '');
    write(1, 302, 692, f['case.districtState'], 'District: state');
    write(1, 95, 672, f['case.number'], 'Case number');
    write(2, 90, 739, f['debtor.given'] && f['debtor.family'] ? ['given', 'middle', 'family'].map((k) => f[`debtor.${k}`]).filter(Boolean).join(' ') : f['debtor.name'], 'Name of Debtor 1');
    write(2, 432, 739, f['case.number'], 'Case number');
    write(1, 62, filing === 'single' ? 479 : filing === 'joint' ? 464 : 446, filing && 'X', 'Line 1: marital status and filing');

    columns.forEach((c, i) => {
      const line = (k: string) => c.lines[k] ?? (cmi.complete ? 0 : null);
      const x1 = [391, 476][i];
      const x2 = [378, 467][i];
      at(1, x1, 311, line('wages'));
      at(1, x1, 283, line('alimony'));
      at(1, x1, 232, line('support'));
      for (const [k, gross, costs, net, copied, copiedY] of [['business', 186, 172, 151, 151, 145], ['rent', 115, 100, 81, 81, 85]] as const) {
        const total = (k === 'business' ? c.business : c.rent) ?? (cmi.complete ? 0 : null);
        const small = [278, 322][i];
        at(1, small, gross, line(`${k}Gross`), 7);
        at(1, small, costs, line(`${k}Costs`), 7);
        at(1, small, net, total, 7);
        at(1, [393, 467][i], i ? copied - (k === 'business' ? 4 : -4) : copiedY, total);
        if ((total || 0) < 0) out.open.push(`Debtor ${i + 1}: a business or property shows a loss. Counsel decides how it counts`);
      }
      at(2, x2, 658, line('interest'));
      at(2, x2, 639, line('unemployment'));
      at(2, x2, i ? 462 : 458, line('pension'));
      at(2, x2, 368, line('other'));
      const benefit = number(f[`cmi${i + 1}.socialSecurity`]);
      at(2, 289, i ? 557 : 582, benefit);
      if (cmi.complete) at(2, [378, 472][i], 274, c.total);
      if (c.lines.other && !f['cmi.otherSource']) out.open.push('Line 10: the source of the other income');
    });
    if (columns.some((c) => c.lines.other) && f['cmi.otherSource']) out.prints.push({ page: 2, x: 68, y: 368, text: f['cmi.otherSource'], size: 8 });
    out.open.push(...cmi.problems);
    const all = sum(columns.map((c) => c.total));
    if (cmi.complete) {
      at(2, 538, 274, all);
      if (bk.monthlyGrossIncome !== null && Math.abs(bk.monthlyGrossIncome - all) >= 0.01) out.open.push(`The case shows $${dollars(bk.monthlyGrossIncome)} of monthly gross income, these lines add up to $${dollars(all)}. Check which is right`);
    } else out.open.push('The income is not confirmed as complete, so nothing is added up');
    if (f['ch11.small'] === 'v') out.open.push('A case under Subchapter V does not use this form');
    out.open.push('The debtor signs and dates the form');
  }

  function calculation7() {
    const cmi = currentMonthlyIncome(f);
    if (!cmi.complete) return void out.open.push('Complete Form 122A-1 first');
    put('Quest1', cmi.total);
    tick(`CheckBox3|${cmi.spouse ? 'Yes' : 'No'}`);
    if (cmi.spouse) tick(`CheckBox4|${isJoint(f) ? 'Yes' : 'No'}`);
    if (cmi.adjustment !== null) {
      put('Quest3', cmi.adjustment);
      put('Quest4', sum([cmi.total, -cmi.adjustment]));
      if (f['household.filing'] === 'together') tick('CheckBox5', 'Line 3', cmi.adjustment ? ['on'] : ['no']);
    }
    out.open.push('Lines 6 to 43: the IRS standards and the deductions are entered by the attorney');
  }

  function meansTest13() {
    const cmi = cmiLines('b122c-1');
    const filing = f['household.filing'];
    if (!cmi.complete) return;
    put('undefined_32', cmi.total);
    if (filing === 'separated') return void out.open.push('Lines 13 to 21: the spouses live apart. Counsel decides on Column B and the marital adjustment');
    tick(`check13|${filing === 'single' ? 1 : filing === 'joint' ? 2 : 3}`);
    if (cmi.adjustment === null) return void out.open.push('Line 13: an adjustment is not an amount');
    const monthly = sum([cmi.total, -cmi.adjustment]);
    put('undefined_37', cmi.adjustment);
    put('undefined_38', monthly);
    put('undefined_40', Math.round(cents(monthly) * 12) / 100);
    put('fill_7', cmi.adjustment);
    put('undefined_43', monthly);
    put('undefined_45', Math.round(cents(monthly) * 12) / 100);
    if (cmi.adjustment) out.open.push('Line 19a repeats the marital adjustment. Counsel confirms that it applies to the commitment period');
    const m = medianResult(bk, f, true);
    if (!m) return void noMedian();
    medianDate();
    put('16 Calculate the median family income that applies to you Follow these steps', 'Utah');
    put('Fill in the number of people in your household', String(bk.householdSize));
    put('undefined_41', m.median);
    tick(`check17|${m.below ? '17a' : '17b'}`);
    tick(`check|${m.below ? 1 : 2}`);
    answer('check21', !m.atLeast, 'Line 21');
    tick(`check2|${m.atLeast ? 4 : 3}`);
  }

  function calculation13() {
    const cmi = currentMonthlyIncome(f);
    if (cmi.complete && cmi.adjustment !== null) put('undefined_96', sum([cmi.total, -cmi.adjustment]));
    else out.open.push('Complete Form 122C-1 first');
    out.open.push('Lines 6 to 38 and 40 to 46: the IRS standards and the deductions are entered by the attorney');
  }

  function installments() {
    if (f['case.chapter']) tick(`Filing Chapter1|${f['case.chapter']}|1`);
    const amounts = [1, 2, 3, 4].map((i) => f[`install.${i}amount`]).filter(Boolean).map(number);
    if (amounts.length && amounts.every((a) => a !== null)) put('Application.Fee.Amt.Ttl.0', sum(amounts as number[]));
    else out.open.push('The payments and their total');
  }

  function waiver() {
    put('Debtor.Name1', f['debtor.name']);
    if (bk.householdSize) put('Total number of people', String(bk.householdSize));
    if (total.expenses) put('undefined_7', total.expenses.all);
    out.open.push('The remaining answers about income, property and payments are typed by hand');
  }

  function write(page: number, x: number, y: number, text: string | undefined, label: string) {
    if (text) out.prints.push({ page, x, y, text });
    else out.open.push(label);
  }
  function region(page: number, x: number, x2: number, y: number) {
    write(page, x, y, f['case.districtRegion'], 'District: part of the state');
    write(page, x2, y, f['case.districtState'], 'District: state');
  }

  function eviction() {
    write(1, 90, 725, f['debtor.name'], 'Name of Debtor 1');
    if (isJoint(f)) write(1, 90, 705, f['debtor2.name'], 'Name of Debtor 2');
    write(1, 284, 680, f['case.districtState'], 'District');
    write(1, 90, 662, f['case.number'], 'Case number');
    write(1, 133, 501, f['landlord.name'], 'Landlord’s name');
    write(1, 133, 480, f['landlord.street'], 'Landlord’s address');
    write(1, 133, 457, f['landlord.city'], 'Landlord’s city');
    write(1, 268, 457, f['landlord.state'], 'Landlord’s state');
    write(1, 313, 457, f['landlord.zip'], 'Landlord’s ZIP code');
    out.open.push('The certification boxes are ticked by the debtor');
  }

  function compensation() {
    region(1, 192, 335, 673);
    write(1, 90, 612, [f['debtor.name'], isJoint(f) ? f['debtor2.name'] : ''].filter(Boolean).join(' and '), 'Debtor');
    write(1, 402, 615, f['case.number'], 'Case number');
    write(1, 402, 592, f['case.chapter'], 'Chapter');
    const agreed = number(f['fee.agreed']);
    const received = number(f['fee.received']);
    write(1, 412, 489, agreed === null ? '' : dollars(agreed), 'Fee agreed');
    write(1, 412, 466, received === null ? '' : dollars(received), 'Fee received before filing');
    write(1, 412, 443, agreed === null || received === null ? '' : dollars(sum([agreed, -received])), 'Balance due');
    for (const [k, y, label] of [['paidBy', 391, 'Source of the compensation paid'], ['toBePaidBy', 341, 'Source of the compensation to be paid']] as const) {
      const who = f[`fee.${k}`];
      write(1, who === 'other' ? 214 : 106, y, who && 'X', label);
      if (who === 'other') write(1, 295, y, f[`fee.${k}Other`], `${label}: name`);
    }
    write(1, 106, f['fee.shared'] === 'yes' ? 277 : 315, f['fee.shared'] && 'X', 'Sharing of the compensation');
    if (f['fee.otherServices']) out.open.push(`Line 5e, type by hand: ${f['fee.otherServices']}`);
    if (f['fee.excluded']) out.open.push(`Line 6, type by hand: ${f['fee.excluded']}`);
    out.open.push('The attorney signs and dates the certification');
  }

  function plan() {
    const m = medianResult(bk, f, true);
    const made = printPlan(f, bk, m && (m.atLeast ? 60 : 36));
    out.prints.push(...made.prints);
    out.open.push(...made.open);
    out.attachments = made.attachments;
  }
}

/** The rows one copy of a form prints. Later copies use only the slots of its continuation page. */
export function page<T>(rows: T[], slots: number, continuation: number, copy: number): Array<{ row: T; slot: number; index: number }> {
  const perCopy = slots - continuation;
  const start = copy ? slots + (copy - 1) * perCopy : 0;
  const first = copy ? continuation : 0;
  return rows.slice(start, start + (copy ? perCopy : slots)).map((row, i) => ({ row, slot: first + i, index: start + i }));
}

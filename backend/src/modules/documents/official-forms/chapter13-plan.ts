/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Official Form 113, the Chapter 13 plan: where each saved claim is treated, what the trustee pays on it, and what is
 * printed on the nine pages. The court publishes the form without fields, so every value has its place here.
 *
 * Utah: Local Rules 2083-1 and 2083-2 as effective December 1, 2026 (General Order UTB-GO-26-001) require this form
 * and the provisions of Part 8 named in rule 2083-2(f).
 */

import PDFDocument from 'pdfkit';
import type { BankruptcyData, BkClaim, BkItem } from './bankruptcy-values.js';
import type { Print } from './form-filler.js';

type Facts = Record<string, string>;
type Money = number | null;

export interface PlanRecord {
  months: number;
  priorityDebt: number;
  securedPaid: number;
  attorneyFee: number;
  unsecuredDebt: number;
  percent: number;
  feePct: number;
  monthly: number;
}
/** Entries and texts that do not fit on the form. */
export interface Attachment {
  title: string;
  rows?: Array<Array<[label: string, value: string]>>;
  text?: string;
}

const cents = (x: number) => Math.round(x * 100);
const add = (xs: number[]) => xs.reduce((a, x) => a + cents(x), 0) / 100;
const addAll = (xs: Money[]): Money => (xs.some((x) => x === null) ? null : add(xs as number[]));
const usd = (x: number) => x.toFixed(2);
const shown = (x: Money) => (x === null ? '' : usd(x));
/** A typed amount or rate. Null when it is missing or no number. */
export const amount = (v: string | undefined): Money => {
  const t = (v || '').replace(/[$,%\s]/g, '');
  return /^\d+(\.\d{1,3})?$/.test(t) ? Number(t) : null;
};

/** What is paid until the balance is gone, with monthly interest. Null when it is not gone within the plan. */
export function paidInFull(balance: number, yearlyRate: number, monthly: Money, months: number): Money {
  if (balance <= 0) return 0;
  // Without interest only the balance counts; the trustee can also pay it pro rata.
  if (monthly === null) return yearlyRate ? null : balance;
  let left = cents(balance);
  let paid = 0;
  for (let m = 0; m < months && left > 0; m++) {
    const interest = Math.round((left * yearlyRate) / 1200);
    const now = Math.min(cents(monthly), left + interest);
    paid += now;
    left += interest - now;
  }
  return left > 0 ? null : paid / 100;
}

type Row = { name: string; cells: Record<string, string>; payer: string; total: Money };

/** Every claim and contract in its section of the plan, with what the trustee pays on it. */
export function planSections(bk: BankruptcyData, months: number) {
  const open: string[] = [];
  const need = (who: string, what: string, v: Money): Money => {
    if (v === null) open.push(`${who}: ${what}`);
    return v;
  };
  const late = (who: string, total: Money, known: boolean): Money => {
    if (total === null && known && months) open.push(`${who}: the monthly payment does not pay the claim within ${months} months`);
    return total;
  };
  const payerOf = (x: { d: Facts }, who: string) => {
    if (!x.d.planPayer) open.push(`${who}: who pays, the trustee or the debtor`);
    return x.d.planPayer || '';
  };
  const rateOf = (x: { d: Facts }, who: string, needed: boolean): Money => {
    const r = amount(x.d.planRate);
    if (x.d.planRate && r === null) open.push(`${who}: the interest rate "${x.d.planRate}" is no number`);
    else if (r === null && needed) open.push(`${who}: interest rate`);
    return r;
  };
  /** Current installments count only where the trustee passes them on. */
  const installments = (payer: string, each: Money): Money => (payer === 'debtor' ? 0 : payer && months && each !== null ? (cents(each) * months) / 100 : null);
  const secured = bk.claims.filter((c) => c.group === 'secured');
  const inPart = (where: string) => secured.filter((c) => c.d.plan === where);

  const maintain = inPart('maintain').map((c): Row => {
    const w = `§ 3.1, ${c.name}`;
    const installment = need(w, 'current installment payment', amount(c.d.planInstallment));
    const arrears = need(w, 'amount of the arrearage, 0 if there is none', amount(c.d.planArrears));
    const rate = rateOf(c, w, false);
    const monthly = amount(c.d.planMonthly) || null; // empty or zero: the trustee pays it pro rata
    const payer = payerOf(c, w);
    const cure = arrears === null ? null : paidInFull(arrears, rate || 0, monthly, months);
    if (arrears && rate && monthly === null) open.push(`${w}: monthly plan payment on the arrearage`);
    late(w, cure, arrears !== null && monthly !== null);
    return {
      name: c.name, payer,
      cells: { collateral: c.collateral, installment: shown(installment), arrears: shown(arrears), rate: rate === null ? '' : String(rate), monthly: shown(monthly) },
      total: addAll([cure, installments(payer, installment)]),
    };
  });

  const value = inPart('value').map((c): Row & { unsecured: Money } => {
    const w = `§ 3.2, ${c.name}`;
    const worth = need(w, 'value of the collateral', c.collateralValue);
    const senior = need(w, 'claims senior to this one, 0 if there are none', amount(c.d.planSenior));
    const part = worth === null || senior === null ? null : Math.max(0, Math.min(c.claim, add([worth, -senior])));
    const rate = part === 0 ? amount(c.d.planRate) : rateOf(c, w, true);
    const monthly = part === 0 ? amount(c.d.planMonthly) : need(w, 'monthly payment to the creditor', amount(c.d.planMonthly));
    const total = part === 0 ? 0 : part === null || rate === null || monthly === null ? null : late(w, paidInFull(part, rate, monthly, months), true);
    return {
      name: c.name, payer: 'trustee', total, unsecured: part === null ? null : add([c.claim, -part]),
      cells: { claim: usd(c.claim), collateral: c.collateral, value: shown(worth), senior: shown(senior), secured: shown(part), rate: rate === null ? '' : String(rate), monthly: shown(monthly) },
    };
  });

  const full = inPart('full').map((c): Row => {
    const w = `§ 3.3, ${c.name}`;
    const payer = payerOf(c, w);
    const rate = rateOf(c, w, true);
    const monthly = need(w, 'monthly plan payment', amount(c.d.planMonthly));
    const all = rate === null || monthly === null ? null : paidInFull(c.claim, rate, monthly, months);
    // A claim the debtor pays keeps its contract term, which can be longer than the plan.
    const total = payer === 'debtor' ? 0 : payer ? late(w, all, rate !== null && monthly !== null) : null;
    return { name: c.name, payer, total, cells: { collateral: c.collateral, claim: usd(c.claim), rate: rate === null ? '' : String(rate), monthly: shown(monthly) } };
  });

  const avoid = inPart('avoid').map((c): Row & { unsecured: Money; whole: boolean | null } => {
    const w = `§ 3.4, ${c.name}`;
    const others = need(w, 'amount of all other liens, 0 if there are none', amount(c.d.planSenior));
    const exempt = need(w, 'value of the claimed exemptions', amount(c.d.planExemption));
    const interest = need(w, 'value of the debtor’s interest in the property', c.collateralValue);
    const sumOf = addAll([c.claim, others, exempt]);
    const impaired = sumOf === null || interest === null ? null : add([sumOf, -interest]);
    if (impaired !== null && impaired <= 0) open.push(`${w}: the lien does not impair the exemption by this calculation`);
    const whole = impaired === null ? null : impaired >= c.claim;
    const rest = impaired === null ? null : whole ? 0 : add([c.claim, -Math.max(0, impaired)]);
    const rate = rest ? rateOf(c, w, true) : null;
    const monthly = rest ? need(w, 'monthly payment on the secured claim', amount(c.d.planMonthly)) : null;
    const total = rest === 0 ? 0 : rest === null || rate === null || monthly === null ? null : late(w, paidInFull(rest, rate, monthly, months), true);
    if (!c.d.planLien) open.push(`${w}: lien identification, such as the judgment date and recording data`);
    return {
      name: c.name, payer: 'trustee', total, whole, unsecured: rest === null ? null : add([c.claim, -rest]),
      cells: {
        collateral: c.collateral, lien: c.d.planLien || '', a: usd(c.claim), b: shown(others), c: shown(exempt), d: shown(sumOf), e: shown(interest), f: impaired === null ? '' : usd(Math.max(0, impaired)),
        rest: rest ? usd(rest) : '', rate: rate === null ? '' : String(rate), monthly: shown(monthly), total: rest ? shown(total) : '',
      },
    };
  });
  const surrender = inPart('surrender').map((c): Row => ({ name: c.name, payer: '', total: 0, cells: { collateral: c.collateral } }));

  const priorityPart = (c: BkClaim): Money => (c.d.priorityAmount ? need(c.name, `the priority part "${c.d.priorityAmount}" is no amount`, amount(c.d.priorityAmount)) : c.claim);
  const priorities = bk.claims.filter((c) => c.group === 'priority').map((c) => ({ c, part: priorityPart(c) }));
  const support = priorities.filter(({ c }) => c.d.planLess).map(({ c }): Row => {
    const less = need(`§ 4.5, ${c.name}`, `"${c.d.planLess}" is no amount`, amount(c.d.planLess));
    return { name: c.name, payer: 'trustee', total: less, cells: { amount: shown(less) } };
  });
  const priority = addAll(priorities.filter(({ c }) => !c.d.planLess).map((x) => x.part));

  const unsecuredClaims = bk.claims.filter((c) => c.group === 'unsecured');
  const keep = unsecuredClaims.filter((c) => c.d.plan === 'maintain').map((c): Row => {
    const w = `§ 5.2, ${c.name}`;
    const installment = need(w, 'current installment payment', amount(c.d.planInstallment));
    const arrears = need(w, 'amount of the arrearage, 0 if there is none', amount(c.d.planArrears));
    const payer = payerOf(c, w);
    return { name: c.name, payer, cells: { installment: shown(installment), arrears: shown(arrears) }, total: addAll([arrears, installments(payer, installment)]) };
  });
  const separate = unsecuredClaims.filter((c) => c.d.plan === 'separate').map((c): Row => {
    const w = `§ 5.3, ${c.name}`;
    if (!c.d.planBasis) open.push(`${w}: basis for the separate classification`);
    const pays = need(w, 'amount to be paid on the claim', amount(c.d.planAmount));
    const rate = rateOf(c, w, false);
    const monthly = amount(c.d.planMonthly) || null;
    const total = pays === null ? null : paidInFull(pays, rate || 0, monthly, months);
    if (pays && rate && monthly === null) open.push(`${w}: monthly payment, needed for the interest`);
    late(w, total, pays !== null && monthly !== null);
    return { name: c.name, payer: 'trustee', total, cells: { basis: c.d.planBasis || '', amount: shown(pays), rate: rate === null ? '' : String(rate) } };
  });
  const pool = addAll([
    ...unsecuredClaims.filter((c) => !['maintain', 'separate'].includes(c.d.plan)).map((c) => c.claim),
    ...value.map((r) => r.unsecured), ...avoid.map((r) => r.unsecured), ...priorities.map(({ c, part }) => (part === null ? null : add([c.claim, -part]))),
  ]);

  const contracts = bk.items.filter((i) => i.schedule === 'G');
  const assumed = contracts.filter((i) => i.d.plan === 'assume').map((i: BkItem): Row => {
    const w = `§ 6.1, ${i.d.name || i.description}`;
    const installment = need(w, 'current installment payment', amount(i.d.planInstallment));
    const arrears = need(w, 'amount of the arrearage, 0 if there is none', amount(i.d.planArrears));
    const payer = payerOf(i, w);
    return {
      name: i.d.name || i.description, payer, total: addAll([arrears, installments(payer, installment)]),
      cells: { description: i.description, installment: shown(installment), arrears: shown(arrears), treatment: i.d.planTreatment || '' },
    };
  });

  const undecided = [...secured, ...contracts].filter((x) => !x.d.plan).map((x) => ('name' in x ? `${x.name}: choose its place in Part 3 of the plan` : `${x.d.name || x.description}: assumed or rejected (§ 6.1)`));
  return {
    maintain, value, full, avoid, surrender, support, keep, separate, assumed, priority, pool, open: [...new Set(open)], undecided,
    securedKnown: secured.every((c) => c.d.plan), contractsKnown: contracts.every((i) => i.d.plan),
    hasSecured: secured.length > 0, hasPriority: priorities.length > 0, hasUnsecured: unsecuredClaims.length > 0, hasContracts: contracts.length > 0,
    /** What the trustee pays on secured claims and cured contracts: the plan has to bring it in. */
    securedPaid: addAll([...maintain, ...value, ...full, ...avoid, ...assumed].map((r) => r.total)),
  };
}

/** Differences between the saved plan figures and the saved claims, in words for the plan screen. */
export function planWarnings(bk: BankruptcyData): string[] {
  const plan = bk.plan;
  if (!plan) return [];
  const s = planSections(bk, plan.months);
  const out: string[] = [];
  const more = (found: Money, saved: number, what: string, verb: string) => {
    if (found !== null && found > saved + 0.004) out.push(`The creditor list holds $${usd(found)} of ${what}; the plan ${verb} $${usd(saved)}.`);
  };
  more(addAll([s.priority, ...s.support.map((r) => r.total)]), plan.priorityDebt, 'priority claims', 'covers');
  more(s.pool, plan.unsecuredDebt, 'unsecured claims', 'counts');
  if (s.securedPaid !== null && s.securedPaid > plan.securedPaid + 0.004) {
    out.push(`The trustee pays $${usd(s.securedPaid)} on secured claims and contracts under Parts 3 and 6; the plan covers $${usd(plan.securedPaid)}.`);
  }
  if (s.undecided.length) out.push(`Not yet placed in the plan: ${s.undecided.map((u) => u.split(':')[0]).join(', ')}.`);
  return out;
}

const metrics = new PDFDocument({ autoFirstPage: false }).font('Helvetica');
const widthOf = (text: string, size: number) => metrics.fontSize(size).widthOfString(text);
function wrap(text: string, width: number, size: number): string[] {
  const lines = [''];
  for (const word of text.split(/\s+/)) {
    const longer = `${lines[lines.length - 1]} ${word}`.trim();
    if (widthOf(longer, size) <= width || !lines[lines.length - 1]) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines;
}
/** The text in the largest size that fits. Null when none does. */
export function fitted(text: string, width: number, rows: number, sizes = [9, 8, 7, 6, 5.5]): { lines: string[]; size: number } | null {
  for (const size of sizes) {
    const lines = wrap(text, width, size);
    if (lines.length <= rows && lines.every((l) => widthOf(l, size) <= width)) return { lines, size };
  }
  return null;
}

export const UTAH_PROVISIONS = {
  commitment: (months: number) => `The applicable commitment period of this plan is ${months} months.`,
  rules: 'The Local Rules of Practice of the United States Bankruptcy Court for the District of Utah are incorporated by reference in the Plan.',
  returns: 'The debtor has filed or will file, within the time stated in 11 U.S.C. § 1308(b)(1), all tax returns for taxable periods ending during the four-year period before the filing of the petition.',
  liens: 'Each creditor listed in Part 3.4 retains its lien until the earliest of: payment of the underlying debt determined under nonbankruptcy law; discharge of the underlying debt under 11 U.S.C. § 1328 or completion of the plan; or an order releasing the lien for cause under 11 U.S.C. § 349(b).',
};

/** Everything printed on Form 113. `commitment` is the period Form 122C-1 leads to, when it is complete. */
export function printPlan(f: Facts, bk: BankruptcyData, commitment: 36 | 60 | null): { prints: Print[]; open: string[]; attachments: Attachment[] } {
  const prints: Print[] = [];
  const open: string[] = [];
  const attachments: Attachment[] = [];
  const write = (page: number, x: number, y: number, width: number, text: string, rows = 1) => {
    if (!text) return;
    const fit = fitted(text, width, rows);
    const lines = fit?.lines || wrap(text, width, 5.5).slice(0, rows);
    if (!fit) open.push(`Shortened on page ${page}: ${text}`);
    const size = fit?.size || 5.5;
    lines.forEach((line, i) => prints.push({ page, x, y: y + 2 - (i ? 2 + i * size * 1.15 : 0), text: line, size }));
  };
  const tick = (page: number, x: number, y: number) => prints.push({ page, x: x + 1.6, y: y + 0.6, text: 'X', size: 8 });
  const ask = (label: string, known: unknown) => {
    if (!known) open.push(label);
    return known;
  };
  /** Text over ruled lines; the whole text goes to the attachment when the lines do not hold it. */
  const onLines = (page: number, x: number, width: number, ys: number[], text: string, title: string) => {
    const fit = fitted(text, width, ys.length, [9, 8, 7.5]);
    if (!fit) attachments.push({ title, text });
    (fit ? fit.lines : ['See the attachment to this plan.']).forEach((line, i) => prints.push({ page, x, y: ys[i] + 2, text: line, size: fit?.size || 9 }));
  };
  const plan = bk.plan;
  const utah = f['case.districtState'] === 'Utah';
  const months = plan?.months || 0;
  const s = planSections(bk, months);
  const names = [f['debtor.name'], f['household.filing'] === 'joint' ? f['debtor2.name'] : ''].filter(Boolean).join(' and ');

  // Heading
  write(1, 82, 690, 250, String(ask('Name of Debtor 1', f['debtor.name']) || ''));
  if (f['household.filing'] === 'joint') write(1, 82, 656, 240, String(ask('Name of Debtor 2', f['debtor2.name']) || ''));
  write(1, 160, 620, 84, f['case.districtRegion'] || '');
  write(1, 282, 620, 54, String(ask('District', f['case.districtState']) || ''));
  write(1, 84, 595, 160, String(ask('Case number', f['case.number']) || ''));
  for (let page = 2; page <= 8; page++) {
    write(page, 62, 758, 288, names);
    write(page, 430, 758, 103, f['case.number'] || '');
  }
  if (f['plan.amended'] === 'yes') {
    tick(1, 457, 663);
    if (ask('Sections of the plan that have been changed', f['plan.amendedSections'])) onLines(1, 458, 126, [617, 603], f['plan.amendedSections'], 'Sections of the plan that have been changed');
  }
  if (!plan) open.push('Save the Chapter 13 plan figures: Bankruptcy, Chapter 13 Plan');

  // Part 2
  const extra = f['plan.additional'] === 'yes' ? amount(f['plan.additionalTotal']) : f['plan.additional'] === 'none' ? 0 : null;
  const brings = plan && extra !== null ? add([(cents(plan.monthly) * plan.months) / 100, extra]) : null;
  if (plan) {
    write(1, 66, 122, 47, usd(plan.monthly));
    write(1, 152, 122, 30, 'month');
    write(1, 210, 122, 20, String(plan.months));
  }
  const how = ask('§ 2.2: how the payments are made', f['plan.payments']);
  if (how === 'payroll' || how === 'both') tick(2, 58, 702);
  if (how === 'direct' || how === 'both') tick(2, 58, 688);
  if (how === 'other') {
    tick(2, 58, 674);
    write(2, 199, 674, 122, String(ask('§ 2.2: the other method of payment', f['plan.paymentsOther']) || ''));
  }
  const refunds = ask('§ 2.3: income tax refunds', f['plan.refunds']);
  if (refunds) tick(2, 58, ({ retain: 629, supply: 614, other: 591 } as Record<string, number>)[String(refunds)]);
  if (refunds === 'other' && ask('§ 2.3: how the refunds are treated', f['plan.refundsOther'])) onLines(2, 75, 440, [575, 560], f['plan.refundsOther'], '§ 2.3 Income tax refunds');
  if (ask('§ 2.4: additional payments', f['plan.additional'])) tick(2, 58, f['plan.additional'] === 'yes' ? 499 : 515);
  if (f['plan.additional'] === 'yes') {
    if (ask('§ 2.4: source, amount and date of each payment', f['plan.additionalText'])) onLines(2, 74, 472, [479, 464], f['plan.additionalText'], '§ 2.4 Additional payments');
    ask('§ 2.4: total of the additional payments', extra !== null);
  }
  write(2, 394, 441, 78, shown(brings));

  // Rows of a table: the first ones on the form, the others on the attachment.
  const table = (title: string, rows: Row[], slots: number, draw: (row: Row, slot: number) => void, labels: Record<string, string>, note: [page: number, x: number, y: number]) => {
    rows.slice(0, slots).forEach(draw);
    const more = rows.slice(slots);
    if (!more.length) return;
    write(note[0], note[1], note[2] - 2, 250, `${more.length} more: see the attachment to this plan.`);
    attachments.push({
      title,
      rows: more.map((r) => [
        ['Name of creditor', r.name],
        ...Object.entries(labels).map(([k, label]) => [label, r.cells[k] || 'open'] as [string, string]),
        ...(r.payer ? [['Disbursed by', r.payer === 'debtor' ? 'Debtor(s)' : 'Trustee'] as [string, string]] : []),
        ...(title.includes('3.5') ? [] : [['Estimated total payments by trustee', shown(r.total) || 'open'] as [string, string]]),
      ]),
    });
  };
  const payer = (page: number, x: number, trustee: number, debtor: number, who: string) => who && tick(page, x, who === 'debtor' ? debtor : trustee);
  const choose = (page: number, x: number, none: number, some: number, rows: Row[], known: boolean, label: string) => {
    if (rows.length) tick(page, x, some);
    else if (known) tick(page, x, none);
    else open.push(label);
  };
  const securedKnown = s.securedKnown && (s.hasSecured || f['complete.D'] === 'yes');
  const wait = (n: string) => `§ ${n}: “None” is ticked once every secured claim has its place`;

  // Part 3
  choose(2, 58, 362, 345, s.maintain, securedKnown, wait('3.1'));
  table('§ 3.1 Maintenance of payments and cure of default', s.maintain, 2, (r, i) => {
    const y = [182, 114][i];
    write(2, 78, y, 108, r.name, 3);
    write(2, 196, y, 62, r.cells.collateral, 4);
    write(2, 268, y, 45, r.cells.installment);
    write(2, 354, y, 45, r.cells.arrears);
    write(2, 413, y, 24, r.cells.rate);
    write(2, 475, y, 45, r.cells.monthly);
    write(2, 538, y, 48, shown(r.total));
    payer(2, 263, [156, 88][i], [144, 76][i], r.payer);
  }, { collateral: 'Collateral', installment: 'Current installment payment ($)', arrears: 'Amount of arrearage ($)', rate: 'Interest rate on arrearage (%)', monthly: 'Monthly plan payment on arrearage ($)' }, [2, 190, 57]);
  choose(3, 58, 714, 681, s.value, securedKnown, wait('3.2'));
  table('§ 3.2 Valuation of security and modification of undersecured claims', s.value, 2, (r, i) => {
    const y = [471, 442][i];
    write(3, 78, y, 80, r.name, 3);
    write(3, 167, y, 29, r.cells.claim);
    write(3, 230, y, 54, r.cells.collateral, 3);
    write(3, 294, y, 27, r.cells.value);
    write(3, 340, y, 29, r.cells.senior);
    write(3, 403, y, 26, r.cells.secured);
    write(3, 451, y, 13, r.cells.rate);
    write(3, 493, y, 29, r.cells.monthly);
    write(3, 547, y, 29, shown(r.total));
  }, { claim: 'Estimated amount of creditor’s total claim ($)', collateral: 'Collateral', value: 'Value of collateral ($)', senior: 'Claims senior to creditor’s claim ($)', secured: 'Amount of secured claim ($)', rate: 'Interest rate (%)', monthly: 'Monthly payment to creditor ($)' }, [3, 200, 413]);
  choose(3, 58, 369, 352, s.full, securedKnown, wait('3.3'));
  table('§ 3.3 Secured claims excluded from 11 U.S.C. § 506', s.full, 2, (r, i) => {
    const y = [188, 126][i];
    write(3, 77, y, 145, r.name, 3);
    write(3, 232, y, 92, r.cells.collateral, 3);
    write(3, 339, y, 46, r.cells.claim);
    write(3, 403, y - 1, 24, r.cells.rate);
    write(3, 452, y, 34, r.cells.monthly);
    write(3, 511, y, 68, shown(r.total));
    payer(3, 443, [160, 98][i], [149, 87][i], r.payer);
  }, { collateral: 'Collateral', claim: 'Amount of claim ($)', rate: 'Interest rate (%)', monthly: 'Monthly plan payment ($)' }, [3, 200, 77]);
  choose(4, 58, 708, 680, s.avoid, securedKnown, wait('3.4'));
  table('§ 3.4 Lien avoidance', s.avoid, 1, (r) => {
    write(4, 78, 540, 118, r.name, 2);
    write(4, 78, 480, 118, r.cells.collateral, 2);
    const lien = fitted(r.cells.lien, 116, 2, [9, 8, 7, 6]);
    if (lien) lien.lines.forEach((line, i) => prints.push({ page: 4, x: 78, y: [410, 385][i], text: line, size: lien.size }));
    else if (r.cells.lien) onLines(4, 78, 116, [408, 383], r.cells.lien, `§ 3.4 Lien identification, ${r.name}`);
    for (const [k, y] of [['a', 571], ['b', 541], ['c', 514], ['d', 487], ['e', 448], ['f', 398]] as Array<[string, number]>) write(4, 373, y, 55, r.cells[k]);
    write(4, 452, 549, 92, r.cells.rest);
    write(4, 452, 486, 26, r.cells.rate);
    write(4, 452, 436, 92, r.cells.monthly);
    write(4, 452, 384, 92, r.cells.total);
    const whole = (r as Row & { whole: boolean | null }).whole;
    if (whole !== null) tick(4, 211, whole ? 333 : 297);
  }, { collateral: 'Collateral', lien: 'Lien identification', a: 'a. Amount of lien ($)', b: 'b. Amount of all other liens ($)', c: 'c. Value of claimed exemptions ($)', d: 'd. Total of a, b and c ($)', e: 'e. Value of debtor(s)’ interest in property ($)', f: 'f. Line d minus line e ($)', rest: 'Secured claim after avoidance ($)', rate: 'Interest rate (%)', monthly: 'Monthly payment on secured claim ($)' }, [4, 192, 256]);
  choose(4, 58, 184, 167, s.surrender, securedKnown, wait('3.5'));
  table('§ 3.5 Surrender of collateral', s.surrender, 2, (r, i) => {
    write(4, 77, [102, 85][i], 236, r.name);
    write(4, 366, [102, 85][i], 196, r.cells.collateral);
  }, { collateral: 'Collateral' }, [4, 196, 60]);

  // Part 4
  const fee = plan && brings !== null ? Math.round((cents(brings) * plan.feePct) / 100) / 100 : null;
  if (plan) {
    write(5, 447, 650, 32, String(plan.feePct));
    write(5, 346, 597, 46, usd(plan.attorneyFee));
  }
  write(5, 231, 639, 46, shown(fee));
  const allUnsecured = f['complete.EF'] === 'yes';
  if (s.priority) {
    tick(5, 63, 523);
    write(5, 319, 523, 56, usd(s.priority));
  } else if (s.priority === 0 && (allUnsecured || s.support.length)) tick(5, 63, 540);
  else open.push('§ 4.4: priority claims. “None” is ticked once all unsecured claims are marked as entered');
  choose(5, 63, 466, 449, s.support, allUnsecured, '§ 4.5: “None” is ticked once all unsecured claims are marked as entered');
  table('§ 4.5 Domestic support obligations paid less than full amount', s.support, 2, (r, i) => {
    write(5, 88, [351, 324][i], 345, r.name);
    write(5, 459, [352, 325][i], 106, r.cells.amount);
  }, { amount: 'Amount of claim to be paid ($)' }, [5, 205, 309]);

  // Part 5
  const payout = plan ? Math.round((cents(plan.unsecuredDebt) * plan.percent) / 100) / 100 : null;
  const way = String(ask('§ 5.1: what unsecured creditors are paid', f['plan.unsecured']) || '');
  if (/sum/.test(way)) {
    tick(5, 63, 212);
    write(5, 128, 212, 46, shown(payout));
  }
  if (/percent/.test(way)) {
    tick(5, 63, 195);
    write(5, 84, 195, 29, plan ? String(plan.percent) : '');
    write(5, 346, 195, 36, shown(payout));
  }
  if (/remaining/.test(way)) tick(5, 63, 178);
  const liquidation = amount(f['plan.liquidation']);
  ask('§ 5.1: what unsecured creditors would be paid in a Chapter 7 liquidation', liquidation !== null);
  write(5, 507, 163, 42, shown(liquidation));
  choose(6, 63, 708, 690, s.keep, allUnsecured, '§ 5.2: “None” is ticked once all unsecured claims are marked as entered');
  table('§ 5.2 Maintenance of payments on nonpriority unsecured claims', s.keep, 2, (r, i) => {
    write(6, 86, [592, 531][i], 216, r.name);
    write(6, 331, [592, 531][i], 46, r.cells.installment);
    write(6, 424, [592, 532][i], 55, r.cells.arrears);
    write(6, 511, [592, 532][i], 47, shown(r.total));
    payer(6, 325, [565, 504][i], [553, 492][i], r.payer);
  }, { installment: 'Current installment payment ($)', arrears: 'Amount of arrearage to be paid ($)' }, [6, 200, 476]);
  choose(6, 55, 419, 402, s.separate, allUnsecured, '§ 5.3: “None” is ticked once all unsecured claims are marked as entered');
  table('§ 5.3 Other separately classified nonpriority unsecured claims', s.separate, 2, (r, i) => {
    const y = [327, 304][i];
    write(6, 88, y, 150, r.name, 2);
    write(6, 247, y, 126, r.cells.basis, 3);
    write(6, 387, y, 51, r.cells.amount);
    write(6, 460, y, 24, r.cells.rate);
    write(6, 523, y, 39, shown(r.total));
  }, { basis: 'Basis for separate classification and treatment', amount: 'Amount to be paid on the claim ($)', rate: 'Interest rate (%)' }, [6, 207, 280]);

  // Part 6
  choose(6, 55, 187, 170, s.assumed, s.contractsKnown && (s.hasContracts || f['complete.G'] === 'yes'), '§ 6.1: “None” is ticked once every contract and lease is assumed or rejected');
  table('§ 6.1 Assumed executory contracts and unexpired leases', s.assumed, 2, (r, i) => {
    const y = [687, 625][i];
    write(7, 78, y + (i ? 0 : 1), 105, r.name, 3);
    write(7, 192, y + (i ? 0 : 1), 84, r.cells.description, 4);
    write(7, 287, y, 46, r.cells.installment);
    write(7, 370, y, 36, r.cells.arrears);
    const note = fitted(r.cells.treatment, 74, 2, [9, 8, 7, 6]);
    if (note) note.lines.forEach((line, n) => prints.push({ page: 7, x: 426, y: y + (i ? 2 : 3) - n * 21, text: line, size: note.size }));
    else if (r.cells.treatment) onLines(7, 426, 74, [y, y - 21], r.cells.treatment, `§ 6.1 Treatment of arrearage, ${r.name}`);
    write(7, 525, y + (i ? 0 : 1), 40, shown(r.total));
    payer(7, 280.5, [663, 600][i], [648, 585][i], r.payer);
  }, { description: 'Description of leased property or executory contract', installment: 'Current installment payment ($)', arrears: 'Amount of arrearage to be paid ($)', treatment: 'Treatment of arrearage' }, [7, 240, 568]);

  // Part 7
  const vests = ask('§ 7.1: when the property vests in the debtor', f['plan.vesting']);
  if (vests) tick(7, 54, ({ confirmation: 444, discharge: 429, other: 414 } as Record<string, number>)[String(vests)]);
  if (vests === 'other') write(7, 101, 414, 194, String(ask('§ 7.1: the other time', f['plan.vestingOther']) || ''));

  // Part 8 and the boxes of Part 1 that announce it
  const period = (amount(f['plan.commitment']) as 36 | 60 | null) || commitment;
  const provisions: string[] = [];
  if (utah) {
    if (ask('§ 8.1, Utah: applicable commitment period of 36 or 60 months. Complete Form 122C-1 or choose it', period)) provisions.push(UTAH_PROVISIONS.commitment(period!));
    provisions.push(UTAH_PROVISIONS.rules);
    if (ask('§ 8.1, Utah: the debtor confirms that the tax returns of the last four years are or will be filed', f['plan.taxReturns'] === 'yes')) provisions.push(UTAH_PROVISIONS.returns);
    if (s.avoid.length) provisions.push(UTAH_PROVISIONS.liens);
  }
  if (f['plan.provisions'] === 'yes' && ask('§ 8.1: text of the other nonstandard provisions', f['plan.provisionsText'])) provisions.push(f['plan.provisionsText']);
  const otherKnown = ask('§ 8.1: whether there are other nonstandard provisions', f['plan.provisions']);
  if (provisions.length) {
    const ys = [268, 251, 234, 217, 200];
    const size = [9, 8].find((z) => provisions.reduce((n, p, i) => n + wrap(`${i + 1}. ${p}`, 482, z).length, 0) <= ys.length);
    const lines = size ? provisions.flatMap((p, i) => wrap(`${i + 1}. ${p}`, 482, size)) : ['See the attachment to this plan, which sets forth the nonstandard provisions of § 8.1.'];
    lines.forEach((text, i) => prints.push({ page: 7, x: 52, y: ys[i] + 2, text, size: size || 9 }));
    if (!size) attachments.push({ title: '§ 8.1 Nonstandard plan provisions', text: provisions.map((p, i) => `${i + 1}. ${p}`).join('\n') });
  } else if (otherKnown) tick(7, 55, 337);
  const box = (y: number, included: boolean, known: boolean, label: string) => {
    if (included || known) tick(1, included ? 450 : 510, y);
    else open.push(label);
  };
  box(256, s.value.length > 0, securedKnown, '§ 1.1: limit on a secured claim, once every secured claim has its place');
  box(228, s.avoid.length > 0, securedKnown, '§ 1.2: lien avoidance, once every secured claim has its place');
  box(199, provisions.length > 0, Boolean(otherKnown), '§ 1.3: nonstandard provisions');

  // Exhibit
  const total = (rows: Row[]) => addAll(rows.map((r) => r.total));
  const securedTotal = (rows: Row[]) => (rows.length || securedKnown ? total(rows) : null);
  const unsecuredTotal = (rows: Row[]) => (rows.length || allUnsecured ? total(rows) : null);
  const stated = way ? Math.max(/sum|percent/.test(way) ? payout ?? NaN : 0, liquidation || 0) : NaN;
  const exhibit: Money[] = [
    securedTotal(s.maintain), securedTotal(s.value), securedTotal(s.full), securedTotal(s.avoid),
    s.hasPriority || allUnsecured ? addAll([fee, plan ? plan.attorneyFee : null, s.priority, total(s.support)]) : null,
    Number.isNaN(stated) ? null : stated, unsecuredTotal(s.keep), unsecuredTotal(s.separate),
    s.assumed.length || (s.contractsKnown && (s.hasContracts || f['complete.G'] === 'yes')) ? total(s.assumed) : null,
    f['plan.provisions'] === 'no' ? 0 : f['plan.provisions'] === 'yes' ? amount(f['plan.provisionsAmount']) : null,
  ];
  exhibit.forEach((x, i) => write(9, 439, [654, 631, 609, 586, 564, 541, 519, 496, 473, 451][i], 58, shown(x)));
  const pays = addAll(exhibit);
  write(9, 439, 420, 62, shown(pays));
  const missing = exhibit.map((x, i) => (x === null ? 'abcdefghij'[i] : '')).filter(Boolean);
  if (missing.length) open.push(`Exhibit: line${missing.length > 1 ? 's' : ''} ${missing.join(', ')} and the total`);

  // What does not agree
  if (pays !== null && brings !== null && pays > brings + 0.004) open.push(`The plan brings in $${usd(brings)}, but the trustee would pay $${usd(pays)}. Raise the plan by $${usd(add([pays, -brings]))}`);
  if (plan) {
    const differs = (found: Money, saved: number, what: string) => found !== null && Math.abs(found - saved) > 0.004 && open.push(`${what}: $${usd(found)} by the saved claims, $${usd(saved)} in the saved plan`);
    if (s.hasPriority) differs(addAll([s.priority, ...s.support.map((r) => r.total)]), plan.priorityDebt, 'Priority claims');
    if (s.hasUnsecured || s.pool) differs(s.pool, plan.unsecuredDebt, 'Unsecured claims of § 5.1');
    if (securedKnown) differs(s.securedPaid, plan.securedPaid, 'Secured claims and contracts paid by the trustee');
    const agreed = amount(f['fee.agreed']);
    const received = amount(f['fee.received']);
    if (agreed !== null && received !== null) differs(add([agreed, -received]), plan.attorneyFee, 'Balance of the attorney’s fee');
    if (plan.months > 60) open.push('The plan is longer than 60 months, which 11 U.S.C. § 1322(d) does not allow');
    if (period && plan.months < period) open.push(`The plan runs ${plan.months} months; the commitment period is ${period} months`);
    if (s.support.length && plan.months !== 60) open.push('§ 4.5 requires a plan of 60 months');
    if (utah && plan.feePct !== 10) open.push(`§ 4.2: Utah Local Rule 2083-2(b) uses a trustee fee of 10% unless the court approves another; the plan has ${plan.feePct}%`);
  }
  if (commitment && period !== commitment) open.push(`Form 122C-1 leads to a commitment period of ${commitment} months, not ${period}`);
  if (utah) {
    if (s.maintain.some((r) => r.payer === 'trustee')) open.push('§ 3.1: Utah Local Rule 2083-2(g)(2) has the debtor pay current installments directly, unless the court orders otherwise');
    if (s.assumed.some((r) => r.payer === 'trustee')) open.push('§ 6.1: Utah Local Rule 2083-2(n)(2) has the debtor pay an assumed contract directly');
    if (s.assumed.some((r) => Number(r.cells.arrears) > 0)) open.push('§ 6.1: Utah Local Rule 2083-2(n)(3) has the arrears of a contract also listed in § 5.3');
    if (s.value.length || s.avoid.length || s.support.length) open.push('Serve the plan on each creditor of §§ 3.2, 3.4 and 4.5 and file a separate certificate of service (Utah Local Rule 2083-2)');
    if (s.avoid.length) open.push('Attach Utah Local Form 2083-2, the lien avoidance worksheet; it is not made here');
  }
  open.push('The attorney signs and dates Part 9');
  return { prints, open: [...new Set([...s.undecided, ...s.open, ...open])], attachments };
}

export function attachmentPdf(debtor: string, caseNumber: string, attachments: Attachment[], form = '113, Chapter 13 Plan'): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({ size: 'LETTER', margin: 54, info: { Title: `Attachment to Official Form ${form}` } });
    const chunks: Buffer[] = [];
    pdf.on('data', (c: Buffer) => chunks.push(c));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
    const t = (x: string) => x.replace(/\r\n?/g, '\n').replace(/\t/g, ' ').replace(/[^\n\x20-\x7e\u00a0-\u00ff–—‘’“”•…]/g, '?');
    pdf.font('Helvetica-Bold').fontSize(14).text(t(`Attachment to Official Form ${form}`));
    pdf.font('Helvetica').fontSize(10).text(t(`Debtor: ${debtor}`)).text(t(`Case number: ${caseNumber || 'not assigned'}`));
    for (const a of attachments) {
      pdf.moveDown().font('Helvetica-Bold').fontSize(11).text(t(a.title), { paragraphGap: 4 });
      if (a.text) pdf.font('Helvetica').fontSize(10).text(t(a.text), { paragraphGap: 4 });
      for (const row of a.rows || []) {
        if (pdf.y > 700 - row.length * 13) pdf.addPage();
        for (const [label, value] of row) pdf.font('Helvetica').fontSize(10).text(t(`${label}: `), { continued: true }).font('Helvetica-Bold').text(t(value));
        pdf.moveDown(0.6);
      }
    }
    pdf.end();
  });
}

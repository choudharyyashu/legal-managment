/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * The 200-series forms of a company that files for bankruptcy, printed from the saved case. The court publishes them
 * without fields. Nothing is guessed: an unanswered line is reported as open, a total is printed only when every entry
 * behind it has its line, and the signature, its date and the statements beside it stay blank.
 */

import type { BankruptcyData, BkClaim, BkItem, FormValues } from './bankruptcy-values.js';
import { AFFAIRS, Blank, CONTROL, einPlaces } from './company-affairs.js';
import { At, Box, CompanyLine, COMPANY_PROPERTY, PROPERTY_PARTS, PROPERTY_QUESTIONS, RECENT } from './company-lines.js';
import { affairFact, blankLabel, COMPANY_KEYS } from './company-questions.js';
import { amount, fitted } from './chapter13-plan.js';

type Facts = Record<string, string>;

const add = (xs: number[]) => xs.reduce((a, x) => a + Math.round(x * 100), 0) / 100;
const usd = (x: number) => x.toFixed(2);
const placeOf = (claim: BkClaim) => [claim.address.street, [claim.address.city, [claim.address.state, claim.address.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')];

export const isCompanyForm = (key: string) => COMPANY_KEYS.includes(key);
const lineOf = (i: BkItem): CompanyLine | undefined => COMPANY_PROPERTY.find((l) => l.code === i.d.line);

/** Totals of Schedules A/B, D and E/F of a company. Null where the saved entries cannot carry the total. */
export function companyTotals(bk: BankruptcyData, f: Facts) {
  const property = bk.items.filter((i) => i.schedule === 'A/B');
  const known = property.every(lineOf) && (property.length > 0 || f['complete.AB'] === 'yes');
  const parts = known ? PROPERTY_PARTS.map((_, n) => add(property.filter((i) => lineOf(i)!.part === n + 1).map((i) => i.value))) : null;
  const real = parts && parts[8];
  const personal = parts && add(parts.filter((_, n) => n !== 8));
  const group = (g: BkClaim['group'], code: string) => {
    const found = bk.claims.filter((c) => c.group === g);
    return found.length || f[`complete.${code}`] === 'yes' ? add(found.map((c) => c.claim)) : null;
  };
  const secured = group('secured', 'D');
  const priority = group('priority', 'EF');
  const unsecured = group('unsecured', 'EF');
  const all = [secured, priority, unsecured];
  return { parts, real, personal, assets: parts && add(parts), secured, priority, unsecured, liabilities: all.some((x) => x === null) ? null : add(all as number[]) };
}

export interface LargeClaim {
  claim: BkClaim;
  /** Set when a part of the claim is secured or set off. */
  total: number | null;
  deduction: number | null;
  unsecured: number;
}
/** The unsecured claims of creditors who are not insiders, largest first, and what keeps the order from being final. */
export function largestClaims(bk: BankruptcyData): { claims: LargeClaim[]; open: string[] } {
  const open: string[] = [];
  const claims: LargeClaim[] = [];
  for (const claim of bk.claims) {
    if (claim.group === 'notice' || claim.d.insider === 'yes') continue;
    const held = claim.group === 'secured' ? claim.collateralValue : claim.d.setoff ? amount(claim.d.setoff) : 0;
    if (held === null) {
      open.push(claim.group === 'secured' ? `${claim.name}: the value of the collateral, which decides whether a part is unsecured` : `${claim.name}: the setoff "${claim.d.setoff}" is no amount`);
      continue;
    }
    const unsecured = Math.max(0, add([claim.claim, -held]));
    if (!unsecured) continue;
    claims.push({ claim, unsecured, total: held ? claim.claim : null, deduction: held || null });
  }
  claims.sort((a, b) => b.unsecured - a.unsecured || a.claim.name.localeCompare(b.claim.name));
  for (const { claim } of claims.slice(0, 20)) if (!claim.d.insider) open.push(`${claim.name}: is the creditor an insider? Insiders do not belong on this list`);
  return { claims: claims.slice(0, 20), open };
}

export function companyValues(key: string, f: Facts, bk: BankruptcyData, page: <T>(rows: T[], slots: number, continuation: number, copy: number) => Array<{ row: T; slot: number; index: number }>, copy = 0, last = true): FormValues {
  const out: FormValues = { values: new Map(), prints: [], open: [], labels: new Map(), attachments: [] };
  const number = key === 'b206sum' ? '206Sum' : key.slice(1).toUpperCase().replace('206AB', '206A/B').replace('206EF', '206E/F');
  const total = companyTotals(bk, f);

  /** Prints over the ruled lines. What does not fit there goes to the attachment in full. */
  const write = ([pg, x, y, width]: At, text: string | null | undefined, label: string) => {
    if (!text) return;
    const ys = [y].flat();
    const fit = fitted(text, width, ys.length);
    const shown = fit || fitted('See attachment', width, ys.length, [8, 7, 6, 5]) || { lines: ['Att.'], size: 6 };
    shown.lines.forEach((line, i) => out.prints.push({ page: pg, x, y: ys[i] + 2, text: line, size: shown.size }));
    if (!fit) out.attachments!.push({ title: `Form ${number}, ${label}`, text });
  };
  const ask = (at: At, text: string | null | undefined, label: string) => {
    if (text) write(at, text, label);
    else out.open.push(label);
  };
  const tick = ([pg, x, y]: Box) => out.prints.push({ page: pg, x: x + 1.2, y: y + 0.6, text: 'X', size: 8 });
  const digits = (pg: number, y: number, xs: number[], value: string | undefined, label: string) => {
    if (!value) return void out.open.push(label);
    const found = value.replace(/[\s–-]/g, '');
    if (!/^[A-Za-z0-9]+$/.test(found) || found.length !== xs.length) return void out.open.push(`${label}: "${value}" does not have ${xs.length} digits`);
    [...found].forEach((d, i) => out.prints.push({ page: pg, x: xs[i], y: y + 2, text: d, size: 8 }));
  };
  const fourAt = (x: number, width: number) => [0, 1, 2, 3].map((i) => x + width * (0.06 + 0.259 * i));
  const account = (pg: number, x: number, y: number, width: number, c: BkClaim) => {
    if (c.account.length === 4) digits(pg, y, fourAt(x, width), c.account, c.name);
    else if (c.account) write([pg, x + 1, y, width], c.account, `${c.name}: account number`);
  };
  /** One of the boxes, or an open point. */
  const choose = (value: string | undefined, boxes: Record<string, Box>, label: string) => {
    if (value && boxes[value]) tick(boxes[value]);
    else out.open.push(label);
  };
  const flags = (c: BkClaim, pg: number, x: number, ys: number[]) => ['contingent', 'unliquidated', 'disputed'].forEach((k, i) => c.d[k] === 'yes' && tick([pg, x, ys[i]]));
  const undecided = (c: BkClaim) => {
    const left = ['contingent', 'unliquidated', 'disputed'].filter((k) => !c.d[k]);
    if (left.length) out.open.push(`${c.name}: is the claim ${left.join(', ')}?`);
  };
  const totalOf = (at: At, value: number | null, label: string) => ask(at, value === null ? '' : usd(value), label);

  const pages: Record<string, number> = { b201: 5, b204: 2, b206ab: 8, b206d: 3, b206ef: 7, b206g: 2, b206h: 2, b207: 14 };
  const TOP: Record<string, [name: At, region: At, state: At, number: At, amended: Box]> = {
    b201: [[1, 191, 513, 372], [1, 44, 691, 88], [1, 176, 691, 56], [1, 125, 672, 102], [1, 487, 668]],
    b202: [[1, 94, 713, 232], [1, 169, 697, 94], [1, 300, 697, 34], [1, 124, 679, 92], [1, 68, 276]],
    b204: [[1, 92, 711, 234], [1, 173, 696, 92], [1, 303, 696, 34], [1, 132, 678, 92], [1, 494, 684]],
    b206sum: [[1, 88, 709, 234], [1, 166, 687, 96], [1, 302, 687, 34], [1, 128, 669, 92], [1, 497, 646]],
    b206ab: [[1, 88, 724, 234], [1, 165, 703, 96], [1, 300, 703, 34], [1, 128, 685, 92], [1, 497, 685]],
    b206d: [[1, 83, 730, 234], [1, 164, 718, 92], [1, 294, 718, 34], [1, 123, 698, 92], [1, 497, 695]],
    b206ef: [[1, 88, 731, 234], [1, 169, 716, 92], [1, 300, 716, 34], [1, 93, 697, 120], [1, 497, 675]],
    b206g: [[1, 88, 719, 234], [1, 165, 698, 92], [1, 302, 698, 34], [1, 129, 680, 92], [1, 497, 648]],
    b206h: [[1, 88, 724, 234], [1, 165, 703, 96], [1, 300, 703, 34], [1, 129, 684, 92], [1, 497, 648]],
    b207: [[1, 83, 709, 234], [1, 164, 694, 92], [1, 295, 694, 34], [1, 123, 676, 92], [1, 497, 643]],
  };
  const name = f['debtor.name'];
  if (TOP[key]) {
    const [n, region, state, no, amended] = TOP[key];
    ask(n, name, 'Name of the debtor');
    write(region, f['case.districtRegion'], 'District');
    ask(state, f['case.districtState'] === 'Utah' ? 'Utah' : f['case.districtState'], 'District: state');
    // A new petition has no number yet.
    if (f['case.number']) write(no, f['case.number'], 'Case number');
    else if (key !== 'b201') out.open.push('Case number');
    if (f['co.amended'] === 'yes') tick(amended);
  }
  const head = ({ b204: 730, b206ef: 763, b206h: 751, b206g: 741, b206d: 760, b201: 736, b207: 737 } as Record<string, number>)[key] || 757;
  for (let n = 2; n <= (pages[key] || 1); n++) {
    const y = key === 'b206d' && n === 3 ? 748 : head;
    write([n, 87, y, 250], name, 'Name of the debtor');
    write([n, 432, y, 120], f['case.number'], 'Case number');
  }

  ({ b201: petition, b201a: securities, b202: declaration, b204: largest, b206sum: summary, b206ab: property, b206d: secured, b206ef: unsecured, b206g: contracts, b206h: codebtors, b207: affairs } as Record<string, () => void>)[key]();
  return out;

  function petition() {
    const other = (f['co.names'] || '').split(/\s*[;\n]\s*/).filter(Boolean);
    if (other.length > 1 && other.length <= 5) other.forEach((n, i) => write([1, 191, [475, 464, 454, 443, 430][i], 372], n, 'Line 2, other names'));
    else ask([1, 191, [475, 464, 454, 443, 430], 372], f['co.names'], 'Line 2. Other names used in the last 8 years, or “none”');
    digits(1, 384.5, [...einPlaces(189.7, 136.4)].map((x, i) => (i < 2 ? 191 + 14.7 * i : 230.5 + 14.7 * (i - 2))), f['co.ein'], 'Line 3. Employer Identification Number');
    const address = (role: string, page1: [x: number, state: number, zip: number], street: number, city: number, label: string, needed: boolean) => {
      const put = needed ? ask : write;
      put([1, page1[0], street, 170], f[`${role}.street`], `${label}: street`);
      put([1, page1[0], city, page1[1] - page1[0] - 4], f[`${role}.city`], `${label}: city`);
      put([1, page1[1], city, page1[2] - page1[1] - 4], f[`${role}.state`], `${label}: state`);
      put([1, page1[2], city, 34], f[`${role}.zip`], `${label}: ZIP code`);
    };
    address('debtor', [191, 297, 333], 312, 257, 'Line 4. Principal place of business', true);
    address('mailing', [396, 498, 538], 312, 257, 'Line 4, mailing address', false);
    write([1, 396, 283, 170], f['mailing.box'], 'Line 4, P.O. box');
    address('co.assets', [396, 498, 538], 197, 149, 'Line 4, principal assets', false);
    ask([1, 191, 205, 166], f['co.county'], 'Line 4. County');
    write([1, 191, 104, 372], f['co.website'], 'Line 5, website');

    choose(f['co.type'], { corporation: [2, 190, 707], partnership: [2, 190, 693], other: [2, 190, 679] }, 'Line 6. Type of debtor');
    if (f['co.type'] === 'other') ask([2, 262, 679, 290], f['co.typeOther'], 'Line 6. The other type of debtor');
    choose(f['co.business'], { health: [2, 190, 638], realty: [2, 190, 624], railroad: [2, 190, 611], stock: [2, 190, 597], commodity: [2, 190, 584], clearing: [2, 190, 570], none: [2, 190, 556] }, 'Line 7A. Kind of business');
    for (const [fact, y] of [['co.exempt', 510], ['co.investment', 497], ['co.adviser', 474]] as const) if (f[fact] === 'yes') tick([2, 190, y]);
    if (!f['co.exempt'] || !f['co.investment'] || !f['co.adviser']) out.open.push('Line 7B. Tax-exempt entity, investment company or investment advisor');
    digits(2, 421, fourAt(201.7, 66.7), f['co.naics'], 'Line 7C. NAICS code');
    const chapter = f['case.chapter'];
    if (chapter) write([1, 274, 672, 40], chapter, 'Chapter');
    choose(chapter, { 7: [2, 190, 383], 11: [2, 190, 356], 12: [2, 190, 82] }, chapter === '13' ? 'Line 8. A company cannot file under Chapter 13' : 'Line 8. Chapter');
    if (chapter === '11') {
      if (f['co.ch11.belowLimit'] === 'yes') tick([2, 247, 342]);
      if (f['ch11.small'] === 'small') tick([2, 247, 310]);
      if (f['ch11.small'] === 'v') tick([2, 247, 268]);
      for (const [fact, y] of [['plan', 194], ['accepted', 177], ['periodic', 150], ['shell', 105]] as const) if (f[`co.ch11.${fact}`] === 'yes') tick([2, 247, y]);
      if (!f['ch11.small']) out.open.push('Line 8. Small business debtor, or Subchapter V');
      if (f['ch11.small'] === 'small' && f['co.ch11.belowLimit'] === 'no') out.open.push('Line 8. A small business debtor must be able to check the first box as well');
      const left = ['belowLimit', 'plan', 'accepted', 'periodic', 'shell'].filter((k) => !f[`co.ch11.${k}`]).length;
      if (left) out.open.push(`Line 8. ${left} of the Chapter 11 boxes are not answered`);
    }

    choose(f['prior.filed'], { no: [3, 190, 708], yes: [3, 190, 690] }, 'Line 9. Earlier bankruptcy cases within 8 years');
    if (f['prior.filed'] === 'yes') for (const [role, y] of [['prior', 690], ['co.prior2', 666]] as const) {
      const put = role === 'prior' ? ask : write;
      put([3, 253, y, 88], f[`${role}.district`], 'Line 9. Earlier case: district');
      put([3, 370, y, 56], f[`${role}.when`], 'Line 9. Earlier case: date');
      put([3, 485, y, 78], f[`${role}.number`], 'Line 9. Earlier case: number');
    }
    choose(f['related.pending'], { no: [3, 190, 636], yes: [3, 190, 618] }, 'Line 10. Cases of a partner or affiliate');
    if (f['related.pending'] === 'yes') {
      ask([3, 253, 618, 170], f['related.debtor'], 'Line 10. Related case: debtor');
      ask([3, 478, 618, 86], f['related.relationship'], 'Line 10. Related case: relationship');
      ask([3, 253, 602, 170], f['related.district'], 'Line 10. Related case: district');
      ask([3, 478, 602, 86], f['related.when'], 'Line 10. Related case: date');
      write([3, 302, 580, 120], f['related.number'], 'Line 10. Related case: number');
    }
    if (f['co.venue.days'] === 'yes') tick([3, 190, 537]);
    if (f['co.venue.affiliate'] === 'yes') tick([3, 190, 501]);
    if (f['co.venue.days'] !== 'yes' && f['co.venue.affiliate'] !== 'yes') out.open.push('Line 11. Why the case is filed in this district');
    choose(f['hazard.any'], { no: [3, 190, 470], yes: [3, 190, 456] }, 'Line 12. Property that needs immediate attention');
    if (f['hazard.any'] === 'yes') {
      const why = [['threat', 419], ['weather', 386], ['perish', 369]] as const;
      for (const [k, y] of why) if (f[`co.hazard.${k}`] === 'yes') tick([3, 220, y]);
      if (f['co.hazard.threat'] === 'yes') ask([3, 308, 404, 256], f['hazard.what'], 'Line 12. What the hazard is');
      if (f['co.hazard.other']) {
        tick([3, 220, 332]);
        write([3, 257, 332, 306], f['co.hazard.other'], 'Line 12, other reason');
      } else if (!why.some(([k]) => f[`co.hazard.${k}`] === 'yes')) out.open.push('Line 12. Why the property needs immediate attention');
      ask([3, 308, 295, 256], f['co.hazard.street'], 'Line 12. Where the property is: street');
      ask([3, 311, 256, 156], f['co.hazard.city'], 'Line 12. Where the property is: city');
      ask([3, 474, 256, 28], f['co.hazard.state'], 'Line 12. Where the property is: state');
      ask([3, 508, 256, 56], f['co.hazard.zip'], 'Line 12. Where the property is: ZIP code');
      choose(f['co.hazard.insured'], { no: [3, 220, 205], yes: [3, 220, 192] }, 'Line 12. Whether the property is insured');
      if (f['co.hazard.insured'] === 'yes') {
        ask([3, 318, 192, 246], f['co.hazard.agency'], 'Line 12. Insurance agency');
        ask([3, 312, 171, 252], f['co.hazard.contact'], 'Line 12. Insurance: contact name');
        ask([3, 312, 151, 252], f['co.hazard.phone'], 'Line 12. Insurance: telephone');
      }
    }

    choose(f['co.funds'], { yes: [4, 190, 681], no: [4, 190, 669] }, 'Line 13. Whether funds will be available for unsecured creditors');
    const creditors = new Set(bk.claims.filter((c) => c.group !== 'notice').map((c) => c.name.toLowerCase())).size;
    const COLUMNS = [190, 301, 445];
    const range = (value: number | null, limits: number[], ys: number[], label: string) => {
      if (value === null) return void out.open.push(label);
      const i = limits.findIndex((to) => value <= to);
      const at = i < 0 ? limits.length : i;
      // Lines 15 and 16 have four rows a column; line 14 has four, three and three.
      const column = at < 4 ? 0 : limits.length === 9 && at >= 7 ? 2 : limits.length === 11 && at >= 8 ? 2 : 1;
      tick([4, COLUMNS[column], ys[at - [0, 4, limits.length === 9 ? 7 : 8][column]]]);
    };
    range(creditors || null, [49, 99, 199, 999, 5000, 10000, 25000, 50000, 100000], [640, 629, 617, 606], 'Line 14. No creditors are saved');
    const money = [5e4, 1e5, 5e5, 1e6, 1e7, 5e7, 1e8, 5e8, 1e9, 1e10, 5e10];
    range(total.assets, money, [582, 570, 559, 547], 'Line 15. Every property needs its Schedule A/B line before the assets can be added up');
    range(total.liabilities, money, [520, 509, 497, 486], 'Line 16. Confirm that all claims are entered before the liabilities can be added up');
    ask([4, 401, 223, 162], f['co.rep.name'], 'Line 17. Name of the authorized representative');
    ask([4, 221, 190, 172], f['co.rep.title'], 'Line 17. Title of the authorized representative');
    out.open.push('Line 17. The statements, the date and the signature are for the authorized representative');

    ask([5, 204, 654, 360], f['attorney.name'], 'Line 18. Attorney: name');
    ask([5, 204, 631, 360], f['firm.name'], 'Line 18. Attorney: firm');
    ask([5, 204, 609, 360], f['firm.street'], 'Line 18. Attorney: street');
    ask([5, 204, 587, 200], f['firm.city'], 'Line 18. Attorney: city');
    ask([5, 415, 587, 40], f['firm.state'], 'Line 18. Attorney: state');
    ask([5, 464, 587, 98], f['firm.zip'], 'Line 18. Attorney: ZIP code');
    ask([5, 204, 559, 200], f['attorney.phone'], 'Line 18. Attorney: telephone');
    ask([5, 417, 559, 146], f['attorney.email'], 'Line 18. Attorney: e-mail');
    ask([5, 204, 519, 200], f['attorney.barNumber'], 'Line 18. Attorney: bar number');
    ask([5, 415, 519, 60], f['attorney.barState'], 'Line 18. Attorney: state of the bar number');
  }

  function securities() {
    ask([1, 196, 661, 320], [name, f['case.district'], f['case.number'] && `Case ${f['case.number']}`, f['case.chapter'] && `Chapter ${f['case.chapter']}`].filter(Boolean).join(', '), 'Caption');
    ask([1, 205, 583, 78], f['co.sec.number'], 'Line 1. SEC file number, or that no securities are registered');
    ask([1, 73, 545, 74], f['co.sec.asOf'], 'Line 2. Date of the financial data');
    ask([1, 368, 526, 136], f['co.sec.assets'], 'Line 2a. Total assets');
    ask([1, 372, 501, 132], f['co.sec.debts'], 'Line 2b. Total debts');
    [418, 406, 393, 380, 367].forEach((y, i) => {
      const at = (k: string) => f[`co.sec.${i + 1}.${k}`];
      if (!at('kind') && !at('amount') && !at('holders')) return;
      choose(at('kind'), { secured: [1, 135, y], unsecured: [1, 206, y], subordinated: [1, 289, y] }, `Line 2c. Debt security ${i + 1}: kind`);
      ask([1, 319, y, 120], at('amount'), `Line 2c. Debt security ${i + 1}: amount`);
      ask([1, 469, y, 68], at('holders'), `Line 2c. Debt security ${i + 1}: number of holders`);
    });
    ask([1, 469, 336, 68], f['co.sec.preferred'], 'Line 2d. Shares of preferred stock');
    ask([1, 469, 323, 68], f['co.sec.common'], 'Line 2e. Shares of common stock');
    write([1, 180, 298, 358], f['co.sec.comments'], 'Comments');
    ask([1, 277, 247, 262], f['co.sec.business'], 'Line 3. Brief description of the business');
    ask([1, 73, [170, 157, 144], 466], f['co.sec.owners'], 'Line 4. Persons with 5% or more of the voting securities, or that there are none');
  }

  function declaration() {
    const covers = f['co.declares'];
    if (!covers) out.open.push('The documents the declaration covers');
    if (['all', 'schedules'].includes(covers)) [387, 368, 350, 331, 313, 294].forEach((y) => tick([1, 68, y]));
    if (covers === 'list' || (covers === 'all' && f['case.chapter'] === '11')) tick([1, 68, 251]);
    if (f['co.declares.other']) {
      tick([1, 68, 227]);
      write([1, 239, 227, 320], f['co.declares.other'], 'Other document');
    }
    ask([1, 258, 103, 300], f['co.rep.name'], 'Name of the person who signs');
    ask([1, 258, 74, 300], f['co.rep.title'], 'Position of the person who signs');
    out.open.push('Date and signature of the representative');
  }

  function largest() {
    const { claims, open } = largestClaims(bk);
    const rows = [...[402, 357, 312, 268, 223, 178, 134, 89].map((y) => [1, y]), ...[587, 543, 498, 453, 409, 364, 319, 275, 230, 185, 141, 96].map((y) => [2, y])];
    claims.forEach(({ claim: c, total: whole, deduction, unsecured: rest }, i) => {
      const [pg, y] = rows[i];
      // The cells are boxes of four lines, not ruled lines.
      const four = [0, 10, 20, 30].map((d) => y - d - 2);
      const lines = placeOf(c);
      write([pg, 42, four.slice(0, 2), 134], c.name, `${i + 1}. Name of the creditor`);
      if (c.address.complete) lines.forEach((t, n) => write([pg, 42, four[2 + n], 134], t, `${i + 1}. Address of the creditor`));
      else out.open.push(`${c.name}: complete mailing address`);
      ask([pg, 183, four, 110], c.d.contact, `${c.name}: name, telephone and e-mail of the contact`);
      ask([pg, 298, four, 68], c.d.basis || c.d.lien || c.kindText, `${c.name}: nature of the claim`);
      const states = ['contingent', 'unliquidated', 'disputed'].filter((k) => c.d[k] === 'yes');
      write([pg, 371, four, 47], states.join(', '), `${i + 1}. State of the claim`);
      undecided(c);
      if (whole !== null) write([pg, 422, y - 2, 56], usd(whole), `${i + 1}. Total claim`);
      if (deduction !== null) write([pg, 482, y - 2, 56], usd(deduction), `${i + 1}. Deduction`);
      write([pg, 542, y - 2, 46], usd(rest), `${i + 1}. Unsecured claim`);
    });
    out.open.push(...open);
    if (!claims.length) out.open.push('No unsecured claim is saved');
    if (f['complete.D'] !== 'yes' || f['complete.EF'] !== 'yes') out.open.push('Confirm that all claims are entered, or a larger claim may be missing');
  }

  function summary() {
    const no = 'every property needs its Schedule A/B line before it can be added up';
    totalOf([1, 505, 470, 62], total.real, `Line 1a. Real property: ${no}`);
    totalOf([1, 505, 437, 62], total.personal, `Line 1b. Personal property: ${no}`);
    totalOf([1, 505, 403, 62], total.assets, `Line 1c. All property: ${no}`);
    totalOf([1, 505, 273, 62], total.secured, 'Line 2. Confirm that all secured claims are entered');
    totalOf([1, 505, 215, 62], total.priority, 'Line 3a. Confirm that all unsecured claims are entered');
    totalOf([1, 505, 180, 62], total.unsecured, 'Line 3b. Confirm that all unsecured claims are entered');
    totalOf([1, 505, 132, 62], total.liabilities, 'Line 4. The liabilities can be added up once all claims are entered');
  }

  function property() {
    const items = bk.items.filter((i) => i.schedule === 'A/B');
    for (const i of items) if (!lineOf(i)) out.open.push(`${i.description}: $${usd(i.value)}. Choose its line in the Schedules Ledger`);
    const all = items.every(lineOf);
    PROPERTY_PARTS.forEach((part, n) => {
      const mine = items.filter((i) => lineOf(i)?.part === n + 1);
      if (mine.length) tick(part.yes);
      else if (all && f['complete.AB'] === 'yes') tick(part.no);
      else out.open.push(`Part ${n + 1}, ${part.name}: “No” is ticked once all property is entered and confirmed`);
      if (!mine.length) return;
      if (all) write(part.total, usd(total.parts![n]), `Total of Part ${n + 1}`);
      for (const line of COMPANY_PROPERTY.filter((l) => l.part === n + 1)) {
        const entries = mine.filter((i) => i.d.line === line.code);
        entries.forEach((i, at) => {
          const label = (k: string) => `Line ${line.number}, ${i.description}: ${(line.parts?.find((p) => p.key === k)?.label || k).toLowerCase()}`;
          for (const k of line.needs) if (!i.d[k]) out.open.push(label(k));
          const place = line.places[at];
          if (!place) return;
          for (const [k, where] of Object.entries(place)) {
            const text = k === 'description' ? i.description : k === 'amount' ? usd(i.value) : i.d[k];
            if (k === 'last4' && text) digits(where[0], where[2] as number, [374, 394, 413, 432], text, label(k));
            else write(where, text, label(k));
          }
        });
        const more = entries.slice(line.places.length);
        if (more.length) out.attachments!.push({ title: `Form 206A/B, line ${line.number}: ${line.label}. These amounts are included in the total of Part ${n + 1}`, rows: more.map((i) => [['Description', i.description], ...(line.parts || []).filter((p) => i.d[p.key]).map((p) => [p.label, i.d[p.key]] as [string, string]), ['Current value of the debtor’s interest', `$${usd(i.value)}`]]) });
      }
      for (const x of PROPERTY_QUESTIONS.filter((x) => x.part === n + 1)) {
        const answer = f[`co.ab.${x.number}`];
        if (x.when && f[`co.ab.${x.when}`] !== 'yes') continue;
        choose(answer, { no: x.no, yes: x.yes }, `Line ${x.number}. ${x.label}`);
        const recent = RECENT[x.number];
        if (recent && answer === 'yes') for (const [k, where] of Object.entries(recent)) ask(where as At, f[`co.ab.${x.number}.${k}`], `Line ${x.number}. ${k === 'book' ? 'Book value' : k === 'method' ? 'Valuation method' : 'Current value'} of that property`);
      }
    });
    if (!total.parts) return;
    PROPERTY_PARTS.forEach((part, n) => write(part.summary, usd(total.parts![n]), `Line ${80 + n}`));
    write([8, 324, 355, 62], usd(total.personal!), 'Line 91a');
    write([8, 433, 355, 68], usd(total.real!), 'Line 91b');
    write([8, 509, 302, 64], usd(total.assets!), 'Line 92');
  }

  /** Name over the first ruled line, address over the others. */
  function creditor(c: BkClaim, pg: number, x: number, ys: number[], width: number) {
    const [first, ...rest] = ys;
    write([pg, x, first, width], c.name, `Name of ${c.name}`);
    if (!c.address.complete) return void out.open.push(`${c.name}: complete mailing address`);
    placeOf(c).forEach((t, i) => write([pg, x, rest[i], width], t, `Address of ${c.name}`));
  }

  function secured() {
    const claims = bk.claims.filter((c) => c.group === 'secured');
    const SLOTS = [
      { pg: 1, name: 508, at: [473, 461], email: 426, incurred: 406, last4: 386, shared: [355, 346], said: null, order: [322, 314], lines: null, what: [505, 490, 473], lien: 452, insider: [430, 421], liable: [399, 390], flags: [351, 342, 333], money: 505, x: [428, 513] },
      { pg: 1, name: 285, at: [257, 245], email: 212, incurred: 192, last4: 171, shared: [136, 127], said: [108, 73], order: [91, 82], lines: 65, what: [285, 270, 257], lien: 238, insider: [216, 207], liable: [185, 176], flags: [136, 127, 118], money: 285, x: [428, 513] },
      { pg: 2, name: 647, at: [605, 593], email: 553, incurred: 523, last4: 502, shared: [461, 450], said: [429, 377], order: [411, 403, 395], lines: 369, what: [644, 630, 610], lien: 584, insider: [557, 548], liable: [516, 507], flags: [461, 454, 445], money: 638, x: [429, 514] },
      { pg: 2, name: 320, at: [272, 260], email: 220, incurred: 200, last4: 179, shared: [137, 126], said: [107, 58], order: [89, 81, 73], lines: 50, what: [314, 300, 280], lien: 253, insider: [224, 215], liable: [193, 184], flags: [137, 130, 121], money: 309, x: [429, 514] },
    ];
    if (claims.length) tick([1, 45, 590]);
    else if (f['complete.D'] === 'yes') tick([1, 45, 601]);
    else out.open.push('Line 1. Confirm that there are no secured claims');
    for (const { row: c, slot, index } of page(claims, 4, 2, copy)) {
      const s = SLOTS[slot];
      if (s.pg === 2) write([2, 37, slot === 2 ? 664 : 343, 10], String(index + 1), 'Line number');
      creditor(c, s.pg, 50, [s.name, ...s.at], 160);
      write([s.pg, 50, s.email, 160], c.d.email, `${c.name}: e-mail`);
      ask([s.pg, 136, s.incurred, 74], c.d.incurred, `${c.name}: date the debt was incurred`);
      account(s.pg, 134.9, s.last4, 56.7, c);
      ask([s.pg, 223, s.what, 184], c.collateral, `${c.name}: property subject to the lien`);
      ask([s.pg, 225, s.lien, 182], c.d.lien, `${c.name}: describe the lien`);
      choose(c.d.insider, { no: [s.pg, 223, s.insider[0]], yes: [s.pg, 223, s.insider[1]] }, `${c.name}: is the creditor an insider or related party?`);
      choose(c.d.liable, { no: [s.pg, 223, s.liable[0]], yes: [s.pg, 223, s.liable[1]] }, `${c.name}: is anyone else liable?`);
      choose(c.d.shared, { no: [s.pg, 45, s.shared[0]], yes: [s.pg, 45, s.shared[1]] }, `${c.name}: do several creditors have an interest in the property?`);
      if (c.d.shared === 'yes') {
        if (c.d.orderLines && s.said) {
          tick([s.pg, 58, s.said[1]]);
          write([s.pg, 148, s.lines!, 60], c.d.orderLines, `${c.name}: lines with the relative priority`);
        } else {
          if (s.said) tick([s.pg, 58, s.said[0]]);
          ask([s.pg, s.said ? 85 : 72, s.order, s.said ? 124 : 138], c.d.order || (c.d.orderLines && `See line ${c.d.orderLines}`), `${c.name}: each creditor and its relative priority`);
        }
      }
      flags(c, s.pg, 223, s.flags);
      undecided(c);
      write([s.pg, s.x[0], s.money, 68], usd(c.claim), `${c.name}: amount`);
      ask([s.pg, s.x[1], s.money, 62], c.collateralValue === null ? '' : usd(c.collateralValue), `${c.name}: value of the collateral`);
    }
    if (!copy) totalOf([1, 434, 48, 62], total.secured, 'Line 3. Confirm that all secured claims are entered');
    const notified = bk.claims.filter((c) => c.group === 'notice' && c.d.part === 'D');
    const tops = [625, 582, 539, 495, 452, 409, 366, 323, 280, 237, 194, 151, 108, 67];
    if (!copy) notified.forEach((c, i) => {
      const y = tops[i];
      if (!y) return;
      creditor(c, 3, 50, [y, y - 12, y - 24.5], 340);
      ask([3, 433, y - 12, 26], (c.d.line || '').replace(/^2\./, ''), `${c.name}: Schedule D line of the original creditor`);
      account(3, 509.6, y - 12, 62.9, c);
    });
    more(copy ? [] : notified.slice(tops.length), 'Form 206D, Part 2: others to be notified');
    if (last) unsettled();
  }

  /** Creditors that receive notice only and do not fit on the page. */
  function more(claims: BkClaim[], title: string) {
    if (claims.length) out.attachments!.push({ title, rows: claims.map((c) => [['Name', c.name], ['Mailing address', placeOf(c).filter(Boolean).join(', ') || 'open'], ['Line of the original creditor', c.d.line || 'open'], ...(c.account ? [['Last 4 digits of the account', c.account] as [string, string]] : [])]) });
  }
  function unsettled() {
    for (const c of bk.claims) if (c.group === 'notice' && !c.d.part) out.open.push(`${c.name}, notice only: choose the schedule of the original creditor`);
  }

  function unsecured() {
    const priority = bk.claims.filter((c) => c.group === 'priority');
    const general = bk.claims.filter((c) => c.group === 'unsecured');
    const P: Array<{ pg: number; no?: number; money: number; at: number[]; incurred: number; last4: number; code: number; flags: number[]; basis: number; offset: number[] }> = [
      { pg: 1, money: 449, at: [444, 431, 416], incurred: 387, last4: 362, code: 338, flags: [434, 425, 416], basis: 393, offset: [362, 352] },
      { pg: 1, money: 308, at: [303, 290, 276], incurred: 246, last4: 221, code: 197, flags: [294, 285, 276], basis: 252, offset: [221, 211] },
      { pg: 1, money: 169, at: [164, 151, 136], incurred: 107, last4: 82, code: 57, flags: [154, 145, 136], basis: 113, offset: [82, 71] },
      { pg: 2, no: 668, money: 664, at: [634, 619, 607], incurred: 578, last4: 553, code: 528, flags: [637, 628, 619], basis: 584, offset: [553, 542] },
      { pg: 2, no: 502, money: 497, at: [466, 452, 440], incurred: 410, last4: 385, code: 361, flags: [470, 461, 452], basis: 416, offset: [385, 375] },
      { pg: 2, no: 341, money: 336, at: [311, 297, 283], incurred: 254, last4: 230, code: 206, flags: [311, 302, 293], basis: 260, offset: [230, 220] },
      { pg: 2, no: 184, money: 180, at: [158, 149, 134], incurred: 104, last4: 79, code: 55, flags: [158, 149, 140], basis: 110, offset: [79, 69] },
    ];
    if (priority.length) tick([1, 45, 511]);
    else if (f['complete.EF'] === 'yes') tick([1, 45, 524]);
    else out.open.push('Line 1. Confirm that there are no priority claims');
    for (const { row: c, slot, index } of page(priority, 7, 3, copy)) {
      const s = P[slot];
      const x = s.pg === 1 ? 46 : 51;
      if (s.no) write([2, 37, s.no, 11], String(index + 1), 'Line number');
      creditor(c, s.pg, x, s.at, 164);
      ask([s.pg, x, s.incurred, 164], c.d.incurred, `${c.name}: date the debt was incurred`);
      account(s.pg, s.pg === 1 ? 84.5 : 88.9, s.last4, 56.3, c);
      ask([s.pg, s.pg === 1 ? 146 : 150, s.code, 28], c.d.code, `${c.name}: paragraph of § 507(a)`);
      flags(c, s.pg, 236, s.flags);
      undecided(c);
      ask([s.pg, 237, s.basis, 134], c.d.basis || c.kindText, `${c.name}: basis for the claim`);
      choose(c.d.offset, { no: [s.pg, 236, s.offset[0]], yes: [s.pg, 236, s.offset[1]] }, `${c.name}: is the claim subject to offset?`);
      write([s.pg, 394, s.money, 82], usd(c.claim), `${c.name}: amount`);
      const part = c.d.priorityAmount ? amount(c.d.priorityAmount) : c.claim;
      ask([s.pg, s.pg === 1 ? 501 : 496, s.money, 72], part === null ? '' : usd(part), `${c.name}: the priority amount "${c.d.priorityAmount}" is no amount`);
    }

    const N: Array<{ pg: number; no?: number; money: number; at: number[]; incurred: number; last4: number; flags: number[]; basis: number; offset: number[] }> = [
      { pg: 3, money: 669, at: [663, 641, 629], incurred: 603, last4: 588, flags: [659, 650, 641], basis: 623, offset: [596, 588] },
      { pg: 3, money: 557, at: [550, 529, 515], incurred: 489, last4: 474, flags: [547, 538, 529], basis: 508, offset: [482, 474] },
      { pg: 3, money: 446, at: [439, 421, 407], incurred: 383, last4: 368, flags: [436, 427, 418], basis: 400, offset: [376, 368] },
      { pg: 3, money: 340, at: [333, 310, 298], incurred: 270, last4: 256, flags: [328, 319, 310], basis: 291, offset: [263, 256] },
      { pg: 3, money: 233, at: [225, 207, 193], incurred: 168, last4: 153, flags: [220, 211, 202], basis: 185, offset: [161, 153] },
      { pg: 3, money: 127, at: [120, 101, 87], incurred: 62, last4: 48, flags: [114, 105, 96], basis: 80, offset: [55, 48] },
      { pg: 4, no: 670, money: 662, at: [653, 626, 613], incurred: 579, last4: 564, flags: [653, 644, 635], basis: 599, offset: [572, 564] },
      { pg: 4, no: 535, money: 522, at: [515, 494, 479], incurred: 453, last4: 439, flags: [512, 503, 494], basis: 472, offset: [446, 439] },
      { pg: 4, no: 411, money: 398, at: [391, 370, 356], incurred: 331, last4: 317, flags: [388, 379, 370], basis: 349, offset: [324, 317] },
      { pg: 4, no: 293, money: 282, at: [274, 251, 238], incurred: 213, last4: 198, flags: [269, 260, 251], basis: 231, offset: [206, 198] },
      { pg: 4, no: 165, money: 154, at: [147, 123, 110], incurred: 85, last4: 71, flags: [141, 132, 123], basis: 103, offset: [78, 71] },
    ];
    for (const { row: c, slot, index } of page(general, 11, 6, copy)) {
      const s = N[slot];
      const x = s.pg === 3 ? 46 : 50;
      if (s.no) write([4, 37, s.no, 11], String(index + 1), 'Line number');
      creditor(c, s.pg, x, s.at, 210);
      ask([s.pg, s.pg === 3 ? 194 : 199, s.incurred, 68], c.d.incurred, `${c.name}: date the debt was incurred`);
      account(s.pg, s.pg === 3 ? 193.4 : 197.8, s.last4, 52.7, c);
      flags(c, s.pg, 285, s.flags);
      undecided(c);
      ask([s.pg, 357, s.basis, 82], c.d.basis, `${c.name}: basis for the claim`);
      choose(c.d.offset, { no: [s.pg, 285, s.offset[0]], yes: [s.pg, 285, s.offset[1]] }, `${c.name}: is the claim subject to offset?`);
      write([s.pg, 456, s.money, 112], usd(c.claim), `${c.name}: amount`);
    }

    const notified = bk.claims.filter((c) => c.group === 'notice' && ['1', '2'].includes(c.d.part));
    const ONE = [619, 573, 527, 481, 435, 389, 343, 297, 252, 206, 160, 107].map((y, i) => ({ pg: 5, x: 50, y, at: i === 11 ? [98, 86, 71] : [y - 4, y - 16.5, y - 31], last4: i === 11 ? 95 : y - 13 }));
    const TWO = [676, 630, 584, 538, 492, 446, 400, 354, 309, 263, 217, 171, 125, 79].map((y) => ({ pg: 6, x: 45, y, at: [y - 4, y - 16, y - 31], last4: y - 13 }));
    for (const { row: c, slot, index } of page(notified, 26, 12, copy)) {
      const s = [...ONE, ...TWO][slot];
      if (s.pg === 6) write([6, 37, s.y, 8], String(index + 1), 'Line number');
      creditor(c, s.pg, s.x, s.at, 270);
      ask([s.pg, 358, s.y, 19], c.d.line, `${c.name}: Schedule E/F line of the original creditor`);
      account(s.pg, 503.5, s.last4, 58.5, c);
    }
    if (!copy) {
      totalOf([7, 457, 628, 100], total.priority, 'Line 5a. Confirm that all unsecured claims are entered');
      totalOf([7, 457, 584, 100], total.unsecured, 'Line 5b. Confirm that all unsecured claims are entered');
      if (total.priority !== null && total.unsecured !== null) write([7, 457, 537, 100], usd(add([total.priority, total.unsecured])), 'Line 5c');
    }
    if (last) unsettled();
  }

  function party(x: BkItem, pg: number, at: number, ys: number[], width: number, label: string) {
    ask([pg, at, ys[0], width], x.d.name, `${label}: name`);
    ask([pg, at, ys[1], width], x.d.street, `${label}: street address`);
    ask([pg, at, ys[2], width], [x.d.city, [x.d.state, x.d.zip].filter(Boolean).join(' ')].filter(Boolean).join(', '), `${label}: city, state and ZIP code`);
  }

  function contracts() {
    const all = bk.items.filter((i) => i.schedule === 'G');
    if (all.length) tick([1, 54, 529]);
    else if (f['complete.G'] === 'yes') tick([1, 54, 541]);
    else out.open.push('Line 1. Confirm that there are no contracts or leases');
    const SLOTS = [...[471, 385, 299, 213, 127].map((y, i) => ({ pg: 1, y, second: y - (i > 2 ? 17 : 14) })), ...[626, 537, 448, 364, 275, 191, 107].map((y, i) => ({ pg: 2, y, second: y - (i === 6 ? 17 : 14) }))];
    for (const { row: x, slot, index } of page(all, 12, 5, copy)) {
      const { pg, y, second } = SLOTS[slot];
      const label = x.d.name || x.description;
      if (pg === 2) write([2, 50, y - 9, 10], String(index + 1), 'Line number');
      ask([pg, 176, [y, second], 150], x.description, `${label}: what the contract or lease is for`);
      ask([pg, 176, y - 37, 150], x.d.term, `${label}: remaining term`);
      write([pg, 176, y - 58, 150], x.d.government, `${label}: government contract number`);
      party(x, pg, 343, [y, second, y - 29], 226, label);
    }
  }

  function codebtors() {
    const all = bk.items.filter((i) => i.schedule === 'H');
    if (all.length) tick([1, 54, 523]);
    else if (f['complete.H'] === 'yes') tick([1, 54, 537]);
    else out.open.push('Line 1. Confirm that there are no codebtors');
    const SLOTS = [
      ...([[420, 410, 399], [352, 344, 333], [284, 274, 263], [221, 213, 202], [157, 149, 138], [91, 81, 70]].map((boxes) => ({ pg: 1, x: 510, boxes }))),
      ...([[613, 605, 594], [544, 533, 522], [476, 465, 454], [404, 394, 383], [337, 329, 318], [266, 256, 245], [194, 186, 175], [125, 115, 104]].map((boxes) => ({ pg: 2, x: 505, boxes }))),
    ];
    for (const { row: x, slot, index } of page(all, 14, 6, copy)) {
      const { pg, x: box, boxes } = SLOTS[slot];
      const y = boxes[0];
      const label = x.d.name || x.description;
      if (pg === 2) write([2, 50, y + 6, 11], String(index + 1), 'Line number');
      ask([pg, 64, y, 90], x.d.name || x.description, `${label}: name`);
      ask([pg, 163, y, 188], x.d.street, `${label}: street address`);
      ask([pg, 163, y - 35, 88], x.d.city, `${label}: city`);
      ask([pg, 256, y - 35, 58], x.d.state, `${label}: state`);
      ask([pg, 320, y - 35, 42], x.d.zip, `${label}: ZIP code`);
      ask([pg, 394, y, 106], x.d.creditor, `${label}: creditor the debt is owed to`);
      ['onD', 'onEF', 'onG'].forEach((k, i) => x.d[k] === 'yes' && tick([pg, box, boxes[i]]));
      if (!['onD', 'onEF', 'onG'].some((k) => x.d[k] === 'yes')) out.open.push(`${label}: the schedule on which the creditor is listed`);
    }
  }

  function affairs() {
    const print = (line: string, blanks: Blank[], i: number, entry: string) => {
      const at = (k: string) => f[affairFact(line, i, k)];
      for (const x of blanks) {
        const label = blankLabel(line, entry, x);
        const value = at(x.key);
        if (x.when && at(x.when[0]) !== x.when[1]) continue;
        if (!value) {
          if (!x.optional) out.open.push(label);
        } else if (x.options) {
          // Both ways of keeping the records are two boxes.
          const chosen = value === 'both' ? x.options : x.options.filter(([v]) => v === value);
          chosen.forEach(([, , box]) => box && tick(box));
        } else if (x.digits) digits(x.digits.page, x.digits.y, x.digits.xs, value, label);
        else write(x.at!, value, label);
      }
    };
    const started = (line: string, blanks: Blank[], i: number) => blanks.some((x) => f[affairFact(line, i, x.key)]);
    for (const a of AFFAIRS) {
      const answer = f[affairFact(a.line)];
      if (!answer) out.open.push(`Line ${a.line}. ${a.label}: yes or ${a.noneLabel.toLowerCase()}`);
      if (answer === 'none') tick(a.none);
      if (answer !== 'yes') continue;
      if (a.yes) tick(a.yes);
      a.entries.forEach((blanks, i) => {
        // The first entry is needed; a further one once something was typed into it. Lines 1 and 2 have a row for each year.
        if (i && !a.names && !started(a.line, blanks, i)) return;
        if (a.names && a.line === '2' && !started(a.line, blanks, i)) return void out.open.push(`Line 2. ${a.names[i]}: revenue, or that there was none`);
        print(a.line, blanks, i, a.names?.[i] || (a.entries.length > 1 ? `entry ${i + 1}` : ''));
      });
      if (f[`co.sofa.${a.line}.more`]) out.attachments!.push({ title: `Form 207, line ${a.line}: ${a.label}`, text: f[`co.sofa.${a.line}.more`] });
    }
    CONTROL.forEach((blanks, i) => {
      if (!i || started('28', blanks, i)) print('28', blanks, i, `person in control now, ${i + 1}`);
    });
    if (f['co.sofa.28.more']) out.attachments!.push({ title: 'Form 207, line 28: persons in control of the debtor', text: f['co.sofa.28.more'] });
    ask([14, 374, 179, 190], f['co.rep.name'], 'Printed name of the person who signs');
    ask([14, 182, 147, 300], f['co.rep.title'], 'Position of the person who signs');
    // The answer follows the attachments; with lines still open it is not known yet.
    if (out.attachments!.length) tick([14, 64, 83]);
    else if (!out.open.length) tick([14, 64, 96]);
    else out.open.push('Whether additional pages are attached (Form 207, page 14)');
    out.open.push('Date and signature of the representative');
  }
}

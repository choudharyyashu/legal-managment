/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * The schedules of a company that files for bankruptcy (Forms 206A/B, D, E/F, G and H): their numbered lines, what
 * each asks, and where the page prints it. The court publishes these forms without fields, so every blank is a place:
 * page, points from the left, points from the bottom, width. Several heights are the ruled lines of one answer.
 */

import type { Line, Part } from './bankruptcy-lines.js';

export type At = [page: number, x: number, y: number | number[], width: number];
/** The lower left corner of a tick box. */
export type Box = [page: number, x: number, y: number];

const YES_NO: Array<[string, string]> = [['yes', 'Yes'], ['no', 'No']];
const p = (key: string, label: string, options?: Array<[string, string]>): Part => ({ key, label, ...(options ? { options } : {}) });

/** A company debtor, by the debtor type saved with the case. */
export const isCompany = (debtorType: unknown): boolean => /corp|company|business|entity|\bll[cp]\b|\binc\b|partnership/i.test(String(debtorType ?? ''));

export interface CompanyLine extends Line {
  /** What the form calls the line. */
  number: string;
  part: number;
  places: Array<Record<string, At>>;
  /** Details that are added up when the entries are more than the places. */
  needs: string[];
}

const BOOK = p('book', 'Net book value ($), where available');
const METHOD = p('method', 'Valuation method used for the current value');
const INSPECTED = p('inspected', 'Date of the last physical inventory, MM/DD/YYYY');
const FACE = p('face', 'Face amount ($)');
const DOUBTFUL = p('doubtful', 'Doubtful or uncollectible part ($)');
const CLAIM_PARTS = [p('nature', 'Nature of the claim'), p('requested', 'Amount requested ($)')];

const line = (part: number, number: string, label: string, parts: Part[], needs: string[], places: CompanyLine['places']): CompanyLine => ({
  code: `co-${number}`, number, part, label, section: part, ...(parts.length ? { parts } : {}), needs, places,
});
/** Lines with a net book value and a method, all on one ruled line. */
const valued = (part: number, number: string, label: string, page: number, ys: number[], x: { text: [number, number]; book: number; method: [number, number]; amount: number }, more: { parts?: Part[]; needs?: string[]; cells?: (y: number) => Record<string, At> } = {}) =>
  line(part, number, label, [...(more.parts || []), BOOK, METHOD], [...(more.needs || []), 'method'], ys.map((y) => ({
    description: [page, x.text[0], y, x.text[1]], book: [page, x.book, y, 57], method: [page, x.method[0], y, x.method[1]], amount: [page, x.amount, y, 74], ...(more.cells?.(y) || {}),
  })));

const STOCK = { text: [46, 155] as [number, number], book: 306, method: [389, 84] as [number, number], amount: 494 };
const inventory = (number: string, label: string, y: number, dateY: number) =>
  valued(5, number, label, 3, [y], STOCK, { parts: [INSPECTED], needs: ['inspected'], cells: () => ({ inspected: [3, 217, dateY, 54] }) });
const FARM = { text: [46, 238] as [number, number], book: 312, method: [392, 77] as [number, number], amount: 494 };
const OFFICE = { text: [60, 222] as [number, number], book: 312, method: [396, 73] as [number, number], amount: 494 };
const MACHINE = { text: [62, 226] as [number, number], book: 313, method: [396, 77] as [number, number], amount: 499 };
const IDEAS = { text: [50, 241] as [number, number], book: 313, method: [396, 80] as [number, number], amount: 503 };

export const COMPANY_PROPERTY: CompanyLine[] = [
  line(1, '2', 'Cash on hand', [], [], [{ amount: [1, 489, 365, 76] }]),
  line(1, '3', 'Checking, savings, money market or brokerage account', [p('type', 'Type of account'), p('last4', 'Last 4 digits of the account number')], ['type', 'last4'],
    [319, 309].map((y, i) => ({ description: [1, 64, y, 184], type: [1, 257, y, 84], last4: [1, 372, y, 72], amount: [1, 491, i ? 306 : 316.5, 74] }))),
  line(1, '4', 'Other cash equivalent', [], [], [272, 256].map((y) => ({ description: [1, 64, y, 384], amount: [1, 489, y, 76] }))),
  line(2, '7', 'Deposit, including security and utility deposits (name the holder)', [], [], [66, 52].map((y) => ({ description: [1, 64, y, 384], amount: [1, 493, y, 72] }))),
  line(2, '8', 'Prepayment on contracts, leases, insurance, taxes or rent (name the holder)', [], [], [690, 676].map((y) => ({ description: [2, 64, y, 384], amount: [2, 493, y, 72] }))),
  line(3, '11a', 'Accounts receivable, 90 days old or less', [FACE, DOUBTFUL], ['face', 'doubtful'], [{ face: [2, 146, 500, 96], doubtful: [2, 267, 500, 100], amount: [2, 490, 500, 74] }]),
  line(3, '11b', 'Accounts receivable, over 90 days old', [FACE, DOUBTFUL], ['face', 'doubtful'], [{ face: [2, 148, 475, 96], doubtful: [2, 267, 475, 100], amount: [2, 490, 475, 74] }]),
  line(4, '14', 'Mutual fund or publicly traded stock', [METHOD], ['method'], [[290, 287], [278, 274]].map(([y, a]) => ({ description: [2, 68, y, 310], method: [2, 389, y, 84], amount: [2, 490, a, 74] }))),
  line(4, '15', 'Stock or interest in a business that is not publicly traded, an LLC or a partnership', [p('percent', 'Percent owned'), METHOD], ['percent', 'method'],
    [[196, 196], [186, 183]].map(([y, a]) => ({ description: [2, 68, y, 238], percent: [2, 323, y, 35], method: [2, 390, y, 80], amount: [2, 490, a, 74] }))),
  line(4, '16', 'Government or corporate bond, or another instrument', [METHOD], ['method'], [[121, 121], [109, 106]].map(([y, a]) => ({ description: [2, 68, y, 305], method: [2, 390, y, 84], amount: [2, 492, a, 72] }))),
  inventory('19', 'Raw materials', 595, 598), inventory('20', 'Work in progress', 561, 564), inventory('21', 'Finished goods, including goods held for resale', 525, 527), inventory('22', 'Other inventory or supplies', 491, 491),
  valued(6, '28', 'Crops, planted or harvested', 3, [176], FARM), valued(6, '29', 'Farm animals', 3, [143], FARM), valued(6, '30', 'Farm machinery and equipment, other than titled vehicles', 3, [110], FARM),
  valued(6, '31', 'Farm and fishing supplies, chemicals and feed', 3, [77], FARM), valued(6, '32', 'Other farming or fishing property', 3, [44], FARM),
  valued(7, '39', 'Office furniture', 4, [327], { ...OFFICE, text: [46, 238] }), valued(7, '40', 'Office fixtures', 4, [291], { ...OFFICE, text: [46, 238] }),
  valued(7, '41', 'Office equipment, computers, communication systems and software', 4, [249], { ...OFFICE, text: [46, 238] }), valued(7, '42', 'Collectibles', 4, [199, 185, 170], OFFICE),
  valued(8, '47', 'Automobile, van, truck, motorcycle, trailer or titled farm vehicle (year, make, model, VIN)', 5, [563, 547, 530, 514], MACHINE),
  valued(8, '48', 'Watercraft, trailer, motor or accessory (year, make, model, HIN)', 5, [460, 444], MACHINE), valued(8, '49', 'Aircraft or accessory (year, make, model, N-number)', 5, [401, 385], MACHINE),
  valued(8, '50', 'Other machinery, fixtures and equipment', 5, [331], { ...MACHINE, text: [46, 240] }),
  valued(9, '55', 'Real property: address or parcel number, and type of property', 6, [584, 566, 548, 530, 512, 494], { text: [66, 156], book: 313, method: [393, 84], amount: 498 },
    { parts: [p('interest', 'Nature and extent of the debtor’s interest, for example fee simple or leasehold')], needs: ['interest'], cells: (y) => ({ interest: [6, 230, y, 65] }) }),
  valued(10, '60', 'Patents, copyrights, trademarks and trade secrets', 6, [234], IDEAS), valued(10, '61', 'Internet domain names and websites', 6, [205], IDEAS), valued(10, '62', 'Licenses, franchises and royalties', 6, [179], IDEAS),
  valued(10, '63', 'Customer lists, mailing lists or other compilations', 6, [152], IDEAS), valued(10, '64', 'Other intangibles or intellectual property', 6, [129], IDEAS), valued(10, '65', 'Goodwill', 6, [106], IDEAS),
  line(11, '71', 'Note receivable (include the name of the obligor)', [FACE, DOUBTFUL], ['face', 'doubtful'], [{ description: [7, 51, 469, 206], face: [7, 275, 474, 58], doubtful: [7, 351, 474, 96], amount: [7, 498, 471, 66] }]),
  line(11, '72', 'Tax refund or unused net operating loss (federal, state or local)', [p('year', 'Tax year')], ['year'], [[419, 414], [408, 403], [397, 392]].map(([y, a]) => ({ description: [7, 51, y, 314], year: [7, 431, a, 39], amount: [7, 496, a, 68] }))),
  line(11, '73', 'Interest in an insurance policy or annuity', [], [], [{ description: [7, 51, 358, 239], amount: [7, 496, 358, 68] }]),
  line(11, '74', 'Cause of action against a third party, filed or not', CLAIM_PARTS, ['nature', 'requested'], [{ description: [7, 51, 316, 239], nature: [7, 153, 303, 135], requested: [7, 160, 288, 58], amount: [7, 496, 316, 68] }]),
  line(11, '75', 'Other contingent or unliquidated claim, counterclaim or right of setoff', CLAIM_PARTS, ['nature', 'requested'], [{ description: [7, 51, 237, 239], nature: [7, 153, 222, 135], requested: [7, 160, 207, 58], amount: [7, 496, 237, 68] }]),
  line(11, '76', 'Trust, equitable or future interest in property', [], [], [{ description: [7, 51, 173, 239], amount: [7, 501, 173, 64] }]),
  line(11, '77', 'Other property of any kind', [], [], [133, 119].map((y) => ({ description: [7, 47, y, 232], amount: [7, 497, y, 68] }))),
];

/** Parts 1 to 11 of Schedule A/B: name, the No and Yes boxes, and the place of the total. */
export const PROPERTY_PARTS: Array<{ name: string; no: Box; yes: Box; total: At; summary: At }> = [
  { name: 'cash and cash equivalents', no: [1, 45, 425], yes: [1, 45, 412], total: [1, 492, 229, 72], summary: [8, 324, 621, 57] },
  { name: 'deposits and prepayments', no: [1, 45, 148], yes: [1, 45, 133], total: [2, 492, 650, 72], summary: [8, 324, 599, 57] },
  { name: 'accounts receivable', no: [2, 50, 574], yes: [2, 50, 559], total: [2, 490, 438, 74], summary: [8, 324, 572, 57] },
  { name: 'investments', no: [2, 50, 368], yes: [2, 50, 353], total: [2, 490, 62, 74], summary: [8, 324, 547, 57] },
  { name: 'inventory', no: [3, 50, 682], yes: [3, 50, 668], total: [3, 492, 459, 72], summary: [8, 324, 526, 57] },
  { name: 'farming and fishing assets', no: [3, 50, 260], yes: [3, 50, 244], total: [4, 491, 710, 72], summary: [8, 324, 502, 57] },
  { name: 'office furniture, equipment and collectibles', no: [4, 50, 423], yes: [4, 50, 408], total: [4, 491, 145, 72], summary: [8, 324, 478, 57] },
  { name: 'machinery, equipment and vehicles', no: [5, 50, 681], yes: [5, 50, 666], total: [5, 496, 297, 70], summary: [8, 324, 452, 57] },
  { name: 'real property', no: [6, 50, 682], yes: [6, 50, 667], total: [6, 498, 465, 66], summary: [8, 432, 429, 62] },
  { name: 'intangibles and intellectual property', no: [6, 50, 310], yes: [6, 50, 297], total: [6, 502, 79, 62], summary: [8, 324, 408, 57] },
  { name: 'other assets', no: [7, 50, 540], yes: [7, 50, 527], total: [7, 496, 94, 68], summary: [8, 325, 383, 56] },
];

/** Yes or No questions of Schedule A/B about a part that has entries. */
export const PROPERTY_QUESTIONS: Array<{ number: string; part: number; label: string; no: Box; yes: Box; when?: string }> = [
  { number: '24', part: 5, label: 'Is any property of Part 5 perishable?', no: [3, 50, 415], yes: [3, 50, 402] },
  { number: '25', part: 5, label: 'Was any property of Part 5 bought within 20 days before filing?', no: [3, 50, 370], yes: [3, 50, 357] },
  { number: '26', part: 5, label: 'Was any property of Part 5 appraised by a professional within the last year?', no: [3, 50, 329], yes: [3, 50, 315] },
  { number: '34', part: 6, label: 'Is the debtor a member of an agricultural cooperative?', no: [4, 50, 667], yes: [4, 50, 654] },
  { number: '34a', part: 6, label: 'Is any of its property stored at the cooperative?', no: [4, 63, 638], yes: [4, 63, 625], when: '34' },
  { number: '35', part: 6, label: 'Was any property of Part 6 bought within 20 days before filing?', no: [4, 50, 595], yes: [4, 50, 582] },
  { number: '36', part: 6, label: 'Is there a depreciation schedule for property of Part 6?', no: [4, 50, 550], yes: [4, 50, 537] },
  { number: '37', part: 6, label: 'Was any property of Part 6 appraised by a professional within the last year?', no: [4, 50, 508], yes: [4, 50, 494] },
  { number: '44', part: 7, label: 'Is there a depreciation schedule for property of Part 7?', no: [4, 49, 107], yes: [4, 49, 93] },
  { number: '45', part: 7, label: 'Was any property of Part 7 appraised by a professional within the last year?', no: [4, 49, 60], yes: [4, 49, 46] },
  { number: '52', part: 8, label: 'Is there a depreciation schedule for property of Part 8?', no: [5, 49, 240], yes: [5, 49, 227] },
  { number: '53', part: 8, label: 'Was any property of Part 8 appraised by a professional within the last year?', no: [5, 49, 193], yes: [5, 49, 179] },
  { number: '57', part: 9, label: 'Is there a depreciation schedule for property of Part 9?', no: [6, 49, 422], yes: [6, 49, 409] },
  { number: '58', part: 9, label: 'Was any property of Part 9 appraised by a professional within the last year?', no: [6, 49, 380], yes: [6, 49, 367] },
  { number: '67', part: 10, label: 'Do the lists or records include personally identifiable information of customers?', no: [7, 49, 704], yes: [7, 49, 691] },
  { number: '68', part: 10, label: 'Is there an amortization schedule for property of Part 10?', no: [7, 49, 662], yes: [7, 49, 648] },
  { number: '69', part: 10, label: 'Was any property of Part 10 appraised by a professional within the last year?', no: [7, 49, 621], yes: [7, 49, 607] },
  { number: '79', part: 11, label: 'Was any property of Part 11 appraised by a professional within the last year?', no: [7, 49, 55], yes: [7, 49, 41] },
];
/** Lines 25 and 35: what was bought within 20 days. */
export const RECENT: Record<string, { book: At; method: At; current: At }> = {
  25: { book: [3, 132, 357, 66], method: [3, 272, 357, 86], current: [3, 412, 357, 60] },
  35: { book: [4, 129, 582, 54], method: [4, 253, 582, 74], current: [4, 388, 582, 60] },
};

const ADDRESS = [p('street', 'Street address'), p('city', 'City'), p('state', 'State'), p('zip', 'ZIP code')];
export const COMPANY_LINES: Record<string, Line[]> = {
  'A/B': COMPANY_PROPERTY,
  G: [{ code: 'co-2', number: '2', label: 'Contract or lease: describe what it is for and the debtor’s interest', parts: [p('name', 'Other party to the contract'), ...ADDRESS, p('term', 'Remaining term'), p('government', 'Number of a government contract')] }],
  H: [{ code: 'co-2', number: '2', label: 'Codebtor', parts: [p('name', 'Name of the codebtor'), ...ADDRESS, p('creditor', 'Creditor the debt is owed to'), p('onD', 'Creditor is on Schedule D', YES_NO), p('onEF', 'Creditor is on Schedule E/F', YES_NO), p('onG', 'Creditor is on Schedule G', YES_NO)] }],
};

const CLAIM = [
  p('incurred', 'Date or dates the debt was incurred'), p('contingent', 'Contingent', YES_NO), p('unliquidated', 'Unliquidated', YES_NO), p('disputed', 'Disputed', YES_NO),
  p('insider', 'The creditor is an insider or related party (11 U.S.C. § 101(31))', YES_NO),
];
export const CONTACT = p('contact', 'Contact for the list of the 20 largest claims: name, telephone, e-mail');
export const COMPANY_CREDITOR_PARTS: Record<string, Part[]> = {
  secured: [
    ...CLAIM, p('lien', 'Describe the lien'), p('email', 'Creditor’s e-mail address'), p('liable', 'Anyone else is liable on this claim (Schedule H)', YES_NO), p('shared', 'Several creditors have an interest in the same property', YES_NO),
    { ...p('order', 'Each creditor with an interest, and its relative priority'), when: ['shared', 'yes'] }, { ...p('orderLines', 'Or the Schedule D lines that already state the priority, for example 2.1'), when: ['shared', 'yes'] }, CONTACT,
  ],
  priority: [...CLAIM, p('basis', 'Basis for the claim'), p('code', 'Paragraph of 11 U.S.C. § 507(a) that gives priority, for example 8'), p('priorityAmount', 'Priority part of the claim ($), if not all of it'), p('offset', 'Subject to offset', YES_NO), CONTACT],
  unsecured: [...CLAIM, p('basis', 'Basis for the claim, for example trade debt'), p('offset', 'Subject to offset', YES_NO), p('setoff', 'Value of a setoff ($), for the list of the 20 largest claims'), CONTACT],
  notice: [p('part', 'The original creditor is listed in', [['D', 'Schedule D'], ['1', 'Schedule E/F, Part 1, priority claims'], ['2', 'Schedule E/F, Part 2, nonpriority claims']]), p('line', 'Line of the original creditor, for example 3.1')],
};

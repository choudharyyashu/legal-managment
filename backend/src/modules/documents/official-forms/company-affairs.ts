/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Form 207, the statement of financial affairs of a company: every line with its None or Yes box, the blanks of its
 * printed entries and where they stand. Both the questions on the screen and the printed form are made from this list.
 */

import type { At, Box } from './company-lines.js';

export interface Blank {
  key: string;
  label: string;
  at?: At;
  /** One digit in each ruled space: where each stands. */
  digits?: { page: number; y: number; xs: number[] };
  options?: Array<[value: string, label: string, box?: Box]>;
  /** Not every entry has it, so an empty one is no open point. */
  optional?: true;
  /** Needed, and asked, only after this answer in the same entry. */
  when?: [key: string, value: string];
}

export interface Affair {
  line: string;
  group: string;
  label: string;
  none: Box;
  noneLabel: string;
  yes?: Box;
  entries: Blank[][];
  /** Names of the entries, where they are not simply numbered. */
  names?: string[];
  /** The line is a single question, so there are no further entries. */
  single?: true;
}

const b = (key: string, label: string, page: number, x: number, y: number | number[], width: number): Blank => ({ key, label, at: [page, x, y, width] });
const maybe = (x: Blank): Blank => ({ ...x, optional: true });
/** Name, street, second street line, then city, state and ZIP code on one ruled line. */
const address = (page: number, x: number, ys: number[], stateX: number, zipX: number, right: number, who: string, named = true): Blank[] => {
  const [name, street, second, city] = named ? ys : [0, ...ys];
  return [
    ...(named ? [b('name', who, page, x, name, right - x)] : []), b('street', `${who}: street address`, page, x, street, right - x), maybe(b('street2', `${who}: second address line`, page, x, second, right - x)),
    b('city', `${who}: city`, page, x, city, stateX - x - 4), b('state', `${who}: state`, page, stateX, city, zipX - stateX - 4), b('zip', `${who}: ZIP code`, page, zipX, city, right - zipX),
  ];
};
const four = (page: number, x: number, y: number, width: number): Blank => ({ key: 'last4', label: 'last 4 digits of the account', digits: { page, y, xs: [0, 1, 2, 3].map((i) => x + width * (0.06 + 0.259 * i)) } });
/** "12-3456789" over "___ ___ – ___ ___ ___ ___ ___ ___ ___". */
export const einPlaces = (x: number, width: number): number[] => {
  const em = width / 18.07;
  return Array.from({ length: 9 }, (_, i) => x + em * (0.55 + 1.946 * i + (i > 1 ? 0.834 : 0)));
};
const ein = (page: number, x: number, y: number, label: string): Blank => ({ key: 'ein', label, digits: { page, y, xs: einPlaces(x, 140.2) } });
const choice = (key: string, label: string, options: Array<[value: string, label: string, box?: Box]>): Blank => ({ key, label, options });
const still = (page: number, x: number, no: number, yes: number): Blank => choice('still', 'does the debtor still have it', [['no', 'No', [page, x, no]], ['yes', 'Yes', [page, x, yes]]]);

const affair = (line: string, group: string, label: string, none: Box, entries: Blank[][], more: Partial<Affair> = {}): Affair => ({ line, group, label, none, noneLabel: 'None', entries, ...more });
const yesNo = (yes: Box): Partial<Affair> => ({ noneLabel: 'No', yes });

const PERIODS = ['this year to the filing date', 'last fiscal year', 'the year before that'];
const income = (y: number, busy: number, other: number, amount: number, to: number | null): Blank[] => [
  b('from', 'from', 1, 210, y, 46), ...(to === null ? [] : [b('to', 'to', 1, 294, to, 46)]),
  choice('source', 'source', [['business', 'Operating a business', [1, 361, busy]], ['other', 'Other', [1, 361, other]]]), { ...b('otherSource', 'the other source', 1, 399, other, 78), when: ['source', 'other'] }, b('amount', 'gross revenue ($)', 1, 502, amount, 62),
];
const other = (y: number, line: number, to: boolean): Blank[] => [b('from', 'from', 1, 212, y, 46), ...(to ? [b('to', 'to', 1, 294, y, 46)] : []), b('source', 'description of the source', 1, 357, line, 119), b('amount', 'gross revenue ($)', 1, 498, line, 66)];
const REASONS: Array<[string, string]> = [['secured', 'Secured debt'], ['loan', 'Unsecured loan repayments'], ['supplier', 'Suppliers or vendors'], ['services', 'Services'], ['other', 'Other']];
const paid = (ys: number[], dates: number[], ticks: number[]): Blank[] => [
  ...address(2, 80, ys, 177, 213, 240, 'creditor'), b('dates', 'dates', 2, 256, dates, 32), b('amount', 'total amount or value ($)', 2, 317, ys[0], 65),
  choice('reason', 'reason for the payment', REASONS.map(([v, l], i): [string, string, Box] => [v, l, [2, 413, ticks[i]]])), { ...b('otherReason', 'the other reason', 2, 459, ticks[4], 96), when: ['reason', 'other'] },
];
const insider = (ys: number[], relation: number): Blank[] => [
  ...address(2, 80, ys, 177, 213, 240, 'insider'), b('relationship', 'relationship to the debtor', 2, 80, relation, 160), b('dates', 'dates', 2, 253, [ys[0], ys[1] - 1, ys[2] - 2], 35), b('amount', 'total amount or value ($)', 2, 313, ys[0], 69), b('reason', 'reason for the payment', 2, 407, [ys[0], ys[1] - 1, ys[2] - 2], 150),
];
const STATUS = (page: number, x: number, ys: number[]) => choice('status', 'status of the case', [['pending', 'Pending', [page, x, ys[0]]], ['appeal', 'On appeal', [page, x, ys[1]]], ['concluded', 'Concluded', [page, x, ys[2]]]]);
const lawsuit = (title: number, number: number, court: number[], ticks: number[], state: number): Blank[] => [
  b('title', 'case title', 3, 80, title, 130), b('number', 'case number', 3, 80, number, 130), b('nature', 'nature of the case', 3, 223, title, 114), ...address(3, 349, court, state, 482, 509, 'court or agency'), STATUS(3, 523, ticks),
];
const gift = (ys: number[], relation: number): Blank[] => [
  ...address(4, 76, ys, 172, 208, 236, 'recipient'), b('relationship', 'recipient’s relationship to the debtor', 4, 81, relation, 155), b('gifts', 'description of the gifts', 4, 259, ys.slice(0, 2), 168), b('dates', 'dates given', 4, 453, ys[0], 57), b('value', 'value ($)', 4, 532, ys[0], 40),
];
const adviser = (name: number, ys: number[], email: number, payer: number, what: number[], date: number): Blank[] => [
  b('name', 'who was paid', 5, 80, name, 160), ...address(5, 80, ys, 177, 213, 240, 'who was paid', false), maybe(b('email', 'e-mail or website address', 5, 80, email, 128)), maybe(b('payer', 'who made the payment, if not the debtor', 5, 80, payer, 160)),
  maybe(b('property', 'property transferred, if not money', 5, 257, what, 168)), b('dates', 'dates', 5, 455, date, 56), b('amount', 'total amount or value ($)', 5, 532, date, 34),
];
const transfer = (name: number, ys: number[], relation: number, what: number[]): Blank[] => [
  b('name', 'who received the transfer', 6, 80, name, 160), ...address(6, 80, ys, 177, 213, 240, 'who received the transfer', false), b('relationship', 'relationship to the debtor', 6, 80, relation, 160),
  b('property', 'property transferred, or payments received or debts paid in exchange', 6, 257, what, 168), b('dates', 'date of the transfer', 6, 457, what[0], 56), b('amount', 'total amount or value ($)', 6, 532, what[0], 40),
];
const facility = (ys: number[], nature: number[], records: number[], electronic: number, paper: number): Blank[] => [
  ...address(7, 80, ys, 152, 195, 236, 'facility'), b('nature', 'nature of the business operation and the services', 7, 251, nature, 232), maybe(b('patients', 'number of patients, if meals and housing are provided', 7, 498, ys[0], 74)),
  b('records', 'where patient records are kept, if different, and any electronic service provider', 7, 251, records, 232),
  choice('kept', 'how the records are kept', [['electronic', 'Electronically', [7, 498, electronic]], ['paper', 'Paper', [7, 498, paper]], ['both', 'Electronically and on paper']]),
];
const account = (ys: number[], ticks: number[]): Blank[] => [
  ...address(8, 80, ys, 152, 195, 229, 'financial institution'), four(8, 268, ys[0] - 1, 62),
  choice('type', 'type of account', ([['checking', 'Checking'], ['savings', 'Savings'], ['market', 'Money market'], ['brokerage', 'Brokerage'], ['other', 'Other']] as Array<[string, string]>).map(([v, l], i): [string, string, Box] => [v, l, [8, 348, ticks[i]]])),
  { ...b('otherType', 'the other type', 8, 383, ticks[4], 46), when: ['type', 'other'] }, b('closed', 'date closed, sold, moved or transferred', 8, 443, ys[0], 66), b('balance', 'last balance ($)', 8, 532, ys[0] - 2, 40),
];
const site = (page: number, ys: number[], law: number[]): Blank[] => [
  ...address(page, 80, ys, 152, 186, 212, 'site'), ...address(page, 226, ys, 298, 341, 370, 'governmental unit').map((x) => ({ ...x, key: `unit_${x.key}` })), maybe(b('law', 'environmental law, if known', page, 385, law, 130)), b('notice', 'date of the notice', page, 531, ys[0], 42),
];
const business = (ys: number[], nature: number[], einY: number, dates: number): Blank[] => [
  ...address(10, 80, ys, 152, 186, 212, 'business'), b('nature', 'nature of the business', 10, 229, nature, 170), ein(10, 436.4, einY, 'employer identification number'), b('from', 'existed from', 10, 440, dates, 29), b('to', 'existed to', 10, 497, dates, 30),
];
const keeper = (page: number, x: number, ys: number[], dates: number, state: number, zip: number, who: string): Blank[] => [...address(page, x, ys, state, zip, 388, who), b('from', 'served from', page, 440, dates, 29), b('to', 'served to', page, 497, dates, 30)];
const reader = (page: number, ys: number[], who: string): Blank[] => address(page, 98, ys, 276, 352, 400, who);
const inventory = (page: number, y: number, ys: number[]): Blank[] => [
  b('supervisor', 'who supervised the inventory', page, 80, y, 272), b('date', 'date of the inventory', page, 367, y, 30), b('amount', 'amount ($) and basis (cost, market or other)', page, 422, y, 73), ...address(page, 80, ys, 276, 325, 354, 'who has the inventory records'),
];
const person = (y: number): Blank[] => [b('name', 'name', 13, 79, y, 109), b('address', 'address', 13, 204, y, 176), b('position', 'position and nature of any interest', 13, 393, y, 112), maybe(b('percent', '% of interest', 13, 521, y, 48))];
const former = (y: number): Blank[] => [b('name', 'name', 13, 79, y, 109), b('address', 'address', 13, 204, y, 176), b('position', 'position and nature of any interest', 13, 394, y, 86), b('from', 'from', 13, 512, y, 26), b('to', 'to', 13, 551, y, 24)];
const payment = (page: number, ys: number[], relation: number, top: number, dates: number[]): Blank[] => [
  ...address(page, 80, ys, 222, 276, 320, 'recipient'), b('relationship', 'relationship to the debtor', page, 80, relation, 240), b('amount', 'amount of money, or description and value of property', page, 340, top, 100), b('dates', 'dates', page, 454, dates, 50), b('reason', 'reason for providing the value', page, 521, top, 47),
];

const G = (n: number, name: string) => `Financial affairs, Part ${n}: ${name}`;
const TRANSFERS = G(2, 'transfers before filing');
const LEGAL = G(3, 'legal actions');
const PAYMENTS = G(6, 'payments and transfers');
const ACCOUNTS = G(10, 'accounts, boxes and storage');
const ENVIRONMENT = G(12, 'environment');
const RECORDS = G(13, 'the business');

export const AFFAIRS: Affair[] = [
  affair('1', G(1, 'income'), 'Gross revenue from business', [1, 59, 476], [income(412, 421, 409, 412, null), income(383, 383, 371, 376, 383), income(352, 352, 341, 345, 352)], { names: PERIODS }),
  affair('2', G(1, 'income'), 'Non-business revenue, such as interest, dividends, lawsuits and royalties', [1, 60, 263], [other(187, 191, false), other(153, 145, true), other(103, 92, true)], { names: PERIODS }),
  affair('3', TRANSFERS, 'Payments to a creditor within 90 days before filing, $8,575 or more in all', [2, 60, 626], [paid([577, 558, 539, 527], [577, 551, 527], [580, 566, 551, 539, 523]), paid([489, 470, 451, 439], [489, 463, 439], [492, 478, 463, 451, 435])]),
  affair('4', TRANSFERS, 'Payments within 1 year that benefited an insider, $8,575 or more in all', [2, 60, 335], [insider([292, 273, 254, 242], 201), insider([166, 147, 128, 116], 70)]),
  affair('5', TRANSFERS, 'Property repossessed, foreclosed or returned within 1 year', [3, 60, 659], [
    [...address(3, 76, [621, 602, 583, 571], 173, 209, 240, 'creditor'), b('property', 'description of the property', 3, 257, [621, 602, 583], 168), b('date', 'date', 3, 453, 621, 56), b('value', 'value of the property ($)', 3, 526, 621, 42)],
    [...address(3, 76, [539, 520, 501, 489], 173, 209, 240, 'creditor'), b('property', 'description of the property', 3, 257, [539, 520, 498], 168), b('date', 'date', 3, 453, 539, 56), b('value', 'value of the property ($)', 3, 532, 539, 40)],
  ]),
  affair('6', TRANSFERS, 'Setoffs by a creditor or bank within 90 days', [3, 60, 421], [[...address(3, 80, [378, 359, 340, 328], 177, 213, 240, 'creditor'), b('action', 'what the creditor did', 3, 259, [378, 359], 168), four(3, 402, 331, 41), b('date', 'date', 3, 449, 378, 60), b('amount', 'amount ($)', 3, 526, 378, 42)]]),
  affair('7', LEGAL, 'Legal actions, proceedings, investigations and audits within 1 year', [3, 60, 245], [lawsuit(212, 164, [212, 195, 176, 164], [216, 202, 188], 421), lawsuit(115, 71, [115, 96, 77, 65], [129, 115, 101], 446)]),
  affair('8', LEGAL, 'Property held by an assignee, receiver, custodian or other officer', [4, 60, 657], [[
    ...address(4, 80, [624, 605, 586, 574], 177, 213, 240, 'custodian'), b('property', 'description of the property', 4, 259, 627, 148), b('value', 'value ($)', 4, 427, 627, 57), b('title', 'case title', 4, 258, 590, 148), b('number', 'case number', 4, 258, 553, 148), b('date', 'date of the order or assignment', 4, 258, 519, 148),
    ...address(4, 418, [590, 572, 553, 541], 489, 550, 575, 'court').map((x) => ({ ...x, key: `court_${x.key}` })),
  ]]),
  affair('9', G(4, 'gifts'), 'Gifts or charitable contributions within 2 years, $1,000 or more to one recipient', [4, 60, 453], [gift([418, 399, 380, 368], 327), gift([301, 282, 263, 251], 216)]),
  affair('10', G(5, 'losses'), 'Losses from fire, theft or other casualty within 1 year', [4, 60, 156], [[b('property', 'property lost, and how', 4, 79, [74, 60], 166), b('received', 'payments received for the loss', 4, 259, 74, 168), b('date', 'date of the loss', 4, 453, 74, 57), b('value', 'value of the property lost ($)', 4, 532, 74, 40)]]),
  affair('11', PAYMENTS, 'Payments related to bankruptcy or debt relief within 1 year, including to attorneys', [5, 60, 629], [adviser(586, [549, 530, 518], 477, 436, [582, 561], 577), adviser(377, [345, 326, 314], 280, 243, [377, 356], 373)]),
  affair('12', PAYMENTS, 'Transfers within 10 years to a self-settled trust of which the debtor is a beneficiary', [5, 60, 164], [[b('name', 'name of the trust or device', 5, 80, 112, 160), b('trustee', 'trustee', 5, 80, 79, 160), b('property', 'property transferred', 5, 257, [112, 92], 168), b('dates', 'dates of the transfers', 5, 457, 112, 56), b('amount', 'total amount or value ($)', 5, 533, 112, 35)]]),
  affair('13', PAYMENTS, 'Other transfers within 2 years, not in the ordinary course of business', [6, 60, 629], [transfer(570, [533, 514, 502], 456, [570, 549]), transfer(384, [354, 335, 323], 281, [404, 384])]),
  affair('14', G(7, 'previous locations'), 'Previous addresses within 3 years', [6, 60, 195], [158, 100].map((y) => [...address(6, 80, [y, y - 20, y - 32], 244, 294, 340, 'previous address', false), b('from', 'from', 6, 457, y, 46), b('to', 'to', 6, 538, y, 38)]), { noneLabel: 'Does not apply' }),
  affair('15', G(8, 'health care'), 'The debtor primarily offers health care: diagnosis, treatment, surgery, psychiatric, drug or obstetric care', [7, 60, 623], [facility([559, 531, 512, 492], [559, 544], [497, 483], 485, 475), facility([419, 391, 372, 352], [419, 404], [357, 345], 348, 335)], yesNo([7, 60, 611])),
  affair('16', G(9, 'personal information'), 'The debtor collects and keeps personally identifiable information of customers', [7, 60, 277], [[b('information', 'nature of the information', 7, 299, 264, 259), choice('policy', 'is there a privacy policy about it', [['no', 'No', [7, 91, 236]], ['yes', 'Yes', [7, 92, 224]]])]], { ...yesNo([7, 60, 264]), single: true }),
  affair('17', G(9, 'personal information'), 'Employees took part in a pension or profit-sharing plan of the debtor within 6 years', [7, 60, 182], [[
    choice('administrator', 'does the debtor serve as plan administrator', [['no', 'No', [7, 92, 155]], ['yes', 'Yes', [7, 92, 143]]]), { ...b('plan', 'name of the plan', 7, 112, 118, 276), when: ['administrator', 'yes'] },
    { ...ein(7, 427.4, 116, 'employer identification number of the plan'), when: ['administrator', 'yes'] }, { ...choice('terminated', 'has the plan been terminated', [['no', 'No', [7, 105, 82]], ['yes', 'Yes', [7, 105, 70]]]), when: ['administrator', 'yes'] },
  ]], { ...yesNo([7, 60, 170]), single: true }),
  affair('18', ACCOUNTS, 'Financial accounts closed, sold, moved or transferred within 1 year', [8, 60, 621], [account([568, 549, 530, 518], [568, 555, 541, 525, 510]), account([482, 463, 444, 432], [482, 469, 455, 439, 424])]),
  affair('19', ACCOUNTS, 'Safe deposit boxes within 1 year', [8, 60, 372], [[...address(8, 80, [328, 309, 290, 278], 152, 195, 229, 'institution'), b('access', 'who has access', 8, 239, [328, 314, 302], 134), b('accessAddress', 'address of those with access', 8, 239, [263, 249], 134), b('contents', 'description of the contents', 8, 387, [328, 314, 302], 132), still(8, 542, 331, 318)]]),
  affair('20', ACCOUNTS, 'Property in storage units or warehouses within 1 year', [8, 57, 192], [[...address(8, 80, [148, 129, 110, 98], 152, 195, 229, 'facility'), b('access', 'who has access', 8, 239, [148, 134, 119], 134), b('accessAddress', 'address of those with access', 8, 242, [85, 71], 124), b('contents', 'description of the contents', 8, 387, [148, 134, 119], 132), still(8, 544, 156, 144)]]),
  affair('21', G(11, 'property of others'), 'Property the debtor holds or controls that belongs to another', [9, 60, 640], [[...address(9, 80, [602, 583, 564, 552], 152, 195, 229, 'owner'), b('location', 'location of the property', 9, 239, [602, 588, 574], 131), b('property', 'description of the property', 9, 387, [602, 588, 574], 131), b('value', 'value ($)', 9, 549, 607, 26)]]),
  affair('22', ENVIRONMENT, 'The debtor was a party in a proceeding under an environmental law', [9, 60, 352], [[b('title', 'case title', 9, 80, 308, 128), b('number', 'case number', 9, 80, 277, 128), ...address(9, 227, [303, 284, 265, 253], 299, 342, 371, 'court or agency'), b('nature', 'nature of the case', 9, 385, [303, 289, 274], 130), STATUS(9, 529, [303, 295, 281])]], yesNo([9, 60, 340])),
  affair('23', ENVIRONMENT, 'A governmental unit notified the debtor of a possible liability under an environmental law', [9, 60, 181], [site(9, [132, 113, 94, 82], [132, 118, 104])], yesNo([9, 60, 169])),
  affair('24', ENVIRONMENT, 'The debtor notified a governmental unit of a release of hazardous material', [10, 60, 686], [site(10, [632, 613, 594, 582], [632, 618, 604])], yesNo([10, 60, 673])),
  affair('25', RECORDS, 'Other businesses in which the debtor had an interest within 6 years', [10, 60, 457], [business([404, 384, 365, 353], [404, 389, 377], 409, 365), business([286, 267, 248, 236], [286, 272, 260], 288, 248), business([174, 155, 136, 123], [174, 159, 147], 175, 127)]),
  affair('26a', RECORDS, 'Accountants and bookkeepers who kept the books within 2 years', [11, 78, 667], [keeper(11, 85, [627, 607, 588, 576], 632, 262, 339, 'accountant or bookkeeper'), keeper(11, 85, [520, 500, 481, 469], 525, 262, 339, 'accountant or bookkeeper')]),
  affair('26b', RECORDS, 'Who audited, compiled or reviewed the books, or prepared a financial statement, within 2 years', [11, 78, 411], [keeper(11, 98, [368, 348, 329, 317], 373, 276, 352, 'who did the work'), keeper(11, 98, [261, 241, 222, 210], 266, 276, 352, 'who did the work')]),
  affair('26c', RECORDS, 'Who had the books and records when the case is filed', [11, 78, 164], [[...reader(11, [123, 103, 84, 72], 'who has the books'), maybe(b('unavailable', 'why any books are unavailable', 11, 417, [122, 108, 94], 150))], [...reader(12, [661, 641, 622, 610], 'who has the books'), maybe(b('unavailable', 'why any books are unavailable', 12, 416, [661, 646, 634], 150))]]),
  affair('26d', RECORDS, 'Who received a financial statement from the debtor within 2 years', [12, 78, 545], [reader(12, [498, 478, 459, 447], 'who received it'), reader(12, [390, 370, 351, 339], 'who received it')]),
  affair('27', RECORDS, 'Inventories of the debtor’s property taken within 2 years (the two most recent)', [12, 60, 270], [inventory(12, 194, [144, 124, 105, 93]), inventory(13, 674, [627, 607, 588, 576])], yesNo([12, 60, 258])),
  affair('29', RECORDS, 'Officers, directors, managing members, partners or controlling shareholders who left within 1 year', [13, 60, 380], [320, 302, 285, 268].map(former), yesNo([13, 60, 367])),
  affair('30', RECORDS, 'Payments, distributions or withdrawals to insiders within 1 year', [13, 60, 208], [payment(13, [141, 121, 102, 90], 55, 141, [141, 114, 92, 70, 54]), payment(14, [675, 656, 637, 625], 579, 692, [692, 667, 648, 622, 596])], yesNo([13, 60, 196])),
  affair('31', RECORDS, 'Member of a consolidated group for tax purposes within 6 years', [14, 60, 535], [[b('name', 'name of the parent corporation', 14, 79, 483, 242), ein(14, 409.4, 483, 'employer identification number of the parent')]], { ...yesNo([14, 60, 523]), single: true }),
  affair('32', RECORDS, 'Responsible as an employer for contributing to a pension fund within 6 years', [14, 60, 435], [[b('name', 'name of the pension fund', 14, 79, 384, 242), ein(14, 409.4, 384, 'employer identification number of the fund')]], { ...yesNo([14, 60, 423]), single: true }),
];

/** Line 28 has no box: the people in control of the debtor when the case is filed. */
export const CONTROL: Blank[][] = [491, 474, 456, 439, 422].map(person);

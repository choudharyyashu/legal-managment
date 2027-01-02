/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * The numbered lines of the bankruptcy schedules, for saved property, contracts, codebtors, income and expenses, and
 * the fields of the official PDFs that print them. The screen offers the same lines when an entry is saved.
 */

import { COMPANY_CREDITOR_PARTS, COMPANY_LINES } from './company-lines.js';

export interface Part {
  key: string;
  label: string;
  options?: Array<[string, string]>;
  /** Asked only when another detail of the entry has one of these values. */
  when?: [string, ...string[]];
  /** Asked only in a case of this chapter. */
  chapter?: string;
}

export interface Line {
  code: string;
  /** What the form calls the line, where the code says more. */
  number?: string;
  label: string;
  parts?: Part[];
  /** Schedule A/B: part of the form, the No / Yes boxes of the line, and where its entries are printed. */
  section?: number;
  ask?: string;
  /** One box for all entries of the line: descriptions are joined, amounts are added up. */
  box?: { description?: string; amount: string };
  /** One line per entry. */
  slots?: Array<Record<string, string>>;
}

export const YES_NO: Array<[string, string]> = [['yes', 'Yes'], ['no', 'No']];
export const WHO: Array<[string, string]> = [
  ['d1', 'Debtor 1 only'],
  ['d2', 'Debtor 2 only'],
  ['both', 'Debtor 1 and Debtor 2 only'],
  ['other', 'At least one of the debtors and another'],
];

const p = (key: string, label: string, options?: Array<[string, string]>): Part => ({ key, label, ...(options ? { options } : {}) });
/** What the Chapter 13 plan (Form 113) asks about a claim or contract. */
const plan = (key: string, label: string, when?: [string, ...string[]], options?: Array<[string, string]>): Part => ({ ...p(key, label, options), chapter: '13', ...(when ? { when } : {}) });
const PAYER: Array<[string, string]> = [['debtor', 'The debtor, directly'], ['trustee', 'The trustee']];
const n = (i: number) => (i ? `_${i + 1}` : '');
const ADDRESS = [p('street', 'Street address'), p('city', 'City'), p('state', 'State'), p('zip', 'ZIP code')];
const OWNER = [p('who', 'Who has an interest', WHO), p('entire', 'Value of the entire property ($), if more than your share'), p('community', 'Community property', YES_NO)];

/** Kinds of real estate: the value saved, its label, and the name of its tick box on the form. */
export const REAL_ESTATE: Array<[string, string, string]> = [
  ['single', 'Single-family home', 'Singlefamily home'],
  ['multi', 'Duplex or multi-unit building', 'Duplex or multiunit building'],
  ['condo', 'Condominium or cooperative', 'Condominium or cooperative'],
  ['mobile', 'Manufactured or mobile home', 'Manufactured or mobile home'],
  ['land', 'Land', 'Land'],
  ['investment', 'Investment property', 'Investment property'],
  ['timeshare', 'Timeshare', 'Timeshare'],
  ['other', 'Other', 'Other'],
];

const box = (section: number, code: string, label: string, ask: string, description: string | undefined, amount: string, parts?: Part[]): Line => ({
  code, label, section, ask, box: { description, amount }, ...(parts ? { parts } : {}),
});
const list = (section: number, code: string, label: string, ask: string, slots: Array<[string, string]>): Line => ({
  code, label, section, ask, slots: slots.map(([description, amount]) => ({ description, amount })),
});

const PROPERTY: Line[] = [
  {
    code: '1', label: 'Real estate: home, building or land', section: 1, ask: 'Check 2',
    parts: [...ADDRESS, p('county', 'County'), p('kind', 'What the property is', REAL_ESTATE.map(([v, l]) => [v, l])), p('nature', 'Nature of ownership, for example fee simple'), ...OWNER],
    slots: [0, 1, 2].map((i) => ({
      street: ['1 1', '12', '13'][i], city: `City${n(i)}`, state: `State${n(i)}`, zip: `ZIP Code${n(i)}`, county: `County${n(i)}`,
      entire: ['undefined_2', 'undefined_6', 'undefined_10'][i], amount: ['undefined_3', 'undefined_7', 'undefined_11'][i],
      nature: ['the entireties or a life estate if known', 'Who has an interest in the property Check one', 'Who has an interest in the property Check one_2'][i],
      description: `property identification number${n(i)}`,
      whoBox: ['Who has interest in property', 'Who has interest in property 2', 'Who has interest in property 3'][i],
      communityBox: `Check if this is community property${n(i)}`,
    })),
  },
  {
    code: '3', label: 'Car, van, truck, SUV or motorcycle', section: 2, ask: 'Check 3',
    parts: [p('make', 'Make'), p('model', 'Model'), p('year', 'Year'), p('mileage', 'Approximate mileage'), ...OWNER],
    slots: [0, 1, 2, 3].map((i) => ({
      make: ['3 1', 'If you own or have more than one describe here', '1_3', '1_4'][i], model: ['3 2', '1_2', '2_3', '2_4'][i], year: ['3 3', '2_2', '3_2', '3_3'][i],
      mileage: i ? `Approximate mileage_${i + 1}` : '3 4', description: `Other information${n(i)}`,
      entire: `undefined_${14 + 2 * i}`, amount: `undefined_${15 + 2 * i}`,
      whoBox: `Who has interest in property ${4 + i}`, communityBox: `Check if this is community property see${n(i)}`,
    })),
  },
  {
    code: '4', label: 'Boat, aircraft, motor home, ATV or trailer', section: 2, ask: 'Examples Boats trailers motors personal watercraft fishing vessels snowmobiles motorcycle accessories',
    parts: [p('make', 'Make'), p('model', 'Model'), p('year', 'Year'), ...OWNER],
    slots: [0, 1].map((i) => ({
      make: `Make${n(i)}`, model: `Model${n(i)}`, year: `Year${n(i)}`, description: `Other information_${5 + i}`,
      entire: `undefined_${22 + 2 * i}`, amount: `undefined_${23 + 2 * i}`,
      whoBox: `Who has interest in property ${8 + i}`, communityBox: `Check if this is community property see_${5 + i}`,
    })),
  },
  ...([
    ['6', 'Household goods and furnishings'], ['7', 'Electronics'], ['8', 'Collectibles of value'], ['9', 'Equipment for sports and hobbies'], ['10', 'Firearms'],
    ['11', 'Clothes'], ['12', 'Jewelry'], ['13', 'Non-farm animals'], ['14', 'Other personal and household items, including health aids'],
  ] as Array<[string, string]>).map(([code, label]) => box(3, code, label, Number(code) < 13 ? `${code} check` : `check ${code}`, `${code} description`, `${code} description amount`)),
  box(4, '16', 'Cash', 'Check 16', undefined, '16 Cash amount'),
  list(4, '17-checking', 'Checking account', 'Check 17', [['17.1 Checking account', '17.1 Checking amount'], ['17.2 Checking account', '17.2 Checking amount']]),
  list(4, '17-savings', 'Savings account', 'Check 17', [['17.3 Checking account', '17.3 Checking amount'], ['17.4 Checking account', '17.4 Checking amount']]),
  list(4, '17-cd', 'Certificate of deposit', 'Check 17', [['17.5 Certificates of deposit account', '17.5 Certificates of deposit amount']]),
  list(4, '17-other', 'Other financial account', 'Check 17', [6, 7, 8, 9].map((i) => [`17.${i} Other financial account`, `17.${i} Other financial amount`])),
  list(4, '18', 'Bonds, mutual funds or publicly traded stocks', 'Check 18', [1, 2, 3].map((i) => [`18.${i} Institution or issuer name`, `18.${i} Institution or issuer name${i === 1 ? ' 1' : ''} amount`])),
  {
    code: '19', label: 'Stock or interest in a business that is not publicly traded', section: 4, ask: 'check 19', parts: [p('percent', 'Percent owned')],
    slots: [1, 2, 3].map((i) => ({ description: `19.${i} Name of entity`, percent: `19.${i} % of ownership`, amount: `19.${i} amount` })),
  },
  list(4, '20', 'Government or corporate bonds and notes', 'check 20', [1, 2, 3].map((i) => [`20.${i} Issuer name`, `20.${i} Issuer name amount`])),
  list(4, '21-401k', '401(k) or similar plan', 'check 21', [['21.1 401k or similar plan', '21.1 401k or similar plan amount']]),
  list(4, '21-pension', 'Pension plan', 'check 21', [['21.2 Pension plan', '21.2 Pension plan amount']]),
  list(4, '21-ira', 'IRA', 'check 21', [['21.3 IRA', '21.3 IRA amount']]),
  list(4, '21-retirement', 'Retirement account', 'check 21', [['21.4 Retirement account', '21.4 Retirement account amount']]),
  list(4, '21-keogh', 'Keogh', 'check 21', [['21.5 Keogh', '21.5 Keogh amount']]),
  list(4, '21-other', 'Another retirement account', 'check 21', [6, 7].map((i) => [`21.${i} Additional account`, `21.${i} Additional account amount`])),
  ...([
    ['electric', 'Electric', 1], ['gas', 'Gas', 2], ['oil', 'Heating oil', 3], ['rental', 'Security deposit on rental unit', 4], ['rent', 'Prepaid rent', 5],
    ['telephone', 'Telephone', 6], ['water', 'Water', 7], ['furniture', 'Rented furniture', 8], ['other', 'Other', 9],
  ] as Array<[string, string, number]>).map(([k, name, i]) => list(4, `22-${k}`, i === 4 ? name : `Deposit or prepayment: ${name}`, 'check 22', [[`22.${i} ${name}`, `22.${i} ${name} amount`]])),
  list(4, '23', 'Annuity', 'check 23', [1, 2, 3].map((i) => [`23.${i} Annuities`, `23.${i} Annuities amount`])),
  // The court's PDF uses one field for two different boxes of this line, so its entries are typed by hand.
  { code: '24', label: 'Education IRA, ABLE or tuition program account', section: 4, ask: 'check 24', slots: [] },
  box(4, '25', 'Trust or future interest in property', 'check 25', '25 Trusts, equitable or future interests in property', '25 Trusts, equitable or future interests in property amount'),
  box(4, '26', 'Patent, copyright, trademark or other intellectual property', 'check 26', '26 Patents, copyrights, trademarks, trade secrets', '26 Patents, copyrights, trademarks, trade secrets amount'),
  box(4, '27', 'License, franchise or other intangible', 'check 27', '27 Liscenses, Franchises', '27 Liscenses, Franchises amount'),
  box(4, '28-federal', 'Tax refund owed: federal', 'check 28', '28 Tax refunds owed', '28 Tax refunds owed amout1'),
  box(4, '28-state', 'Tax refund owed: state', 'check 28', '28 Tax refunds owed', '28 Tax refunds owed amout2'),
  box(4, '28-local', 'Tax refund owed: local', 'check 28', '28 Tax refunds owed', '28 Tax refunds owed amout3'),
  ...['Alimony', 'Maintenance', 'Support', 'Divorce settlement', 'Property settlement'].map((name, i) =>
    box(4, `29-${i + 1}`, `Family support owed to you: ${name.toLowerCase()}`, 'check 29', '29 Family support', `29 Family support amount${i + 1}`)),
  box(4, '30', 'Other amounts someone owes you, for example unpaid wages', 'check 30', 'undefined_107', 'undefined_108'),
  {
    code: '31', label: 'Insurance policy', section: 4, ask: 'check 31', parts: [p('beneficiary', 'Beneficiary')],
    slots: [1, 2, 3].map((i) => ({ description: `Company name ${i}`, beneficiary: `Beneficiary ${i}`, amount: `undefined_${108 + i}` })),
  },
  box(4, '32', 'Property due to you from someone who has died', 'check 32', '32 Interest in property due you from someone who died', 'undefined_114'),
  box(4, '33', 'Claim against a third party, for example an accident', 'check 33', '33', 'undefined_117'),
  box(4, '34', 'Other contingent or unliquidated claim', 'check 34', '34', 'undefined_120'),
  box(4, '35', 'Other financial asset', 'check 35', '35', 'undefined_123'),
  box(5, '38', 'Business: accounts receivable or commissions', 'check 38', '38 Accounts receivable or commissions already earned', 'undefined_125'),
  box(5, '39', 'Business: office equipment, furnishings and supplies', 'check 39', '39 Office equipment furnishings and supplies', 'undefined_126'),
  box(5, '40', 'Business: machinery, equipment and tools of your trade', 'check 40', '40 Machinery fixtures equipment and tools of your trade', 'undefined_127'),
  box(5, '41', 'Business: inventory', 'check 41', '41 Inventory', 'undefined_128'),
  {
    code: '42', label: 'Business: interest in a partnership or joint venture', section: 5, ask: 'check 42', parts: [p('percent', 'Percent owned')],
    slots: [
      { description: '42.1 Name of entity', percent: 'undefined_130', amount: 'undefined_129' },
      { description: '42.2 Name of entity', percent: 'undefined_131', amount: 'undefined_132' },
      { description: '42.3 Name of entity', percent: 'undefined_133', amount: 'undefined_134' },
    ],
  },
  box(5, '43', 'Business: customer or mailing lists', 'check 43', '43 Identifiable information', 'undefined_135', [p('personal', 'Holds personally identifiable information', YES_NO)]),
  list(5, '44', 'Business: other property', 'check 44', [1, 2, 3, 4, 5, 6].map((i) => [`44.${i}`, `undefined_${136 + i}`])),
  box(6, '47', 'Farm animals', 'check 47', '47 Farm Animals', 'undefined_144'),
  box(6, '48', 'Crops', 'check 48', '48 Cropseither growing or harvested', 'undefined_145'),
  box(6, '49', 'Farm and fishing equipment', 'check 49', '49', 'undefined_148'),
  box(6, '50', 'Farm and fishing supplies, chemicals and feed', 'check 50', '50', 'undefined_151'),
  box(6, '51', 'Other farm or fishing property', 'check 51', '51', 'undefined_153'),
  {
    code: '53', label: 'Property of any other kind', section: 7, ask: 'check 53',
    slots: ['undefined_155', 'undefined_156', 'undefined_157'].map((amount) => ({ amount, sharedDescription: '53 Examples Season tickets country club membership' })),
  },
];

const EARNER = p('who', 'Whose income or deduction', [['d1', 'Debtor 1'], ['d2', 'Debtor 2 or non-filing spouse']]);
const income = (code: string, label: string): Line => ({ code, label, parts: [EARNER] });
const HOUSE = p('household', 'Household', [['main', 'Debtor 1 or the joint household (Schedule J)'], ['d2', 'Separate household of Debtor 2 (Schedule J-2)']]);
const expense = (code: string, label: string): Line => ({ code, label, parts: [HOUSE] });

export const SCHEDULE_LINES: Record<string, Line[]> = {
  'A/B': PROPERTY,
  G: [{ code: '2', label: 'Contract or lease', parts: [p('name', 'Person or company you have it with'), ...ADDRESS, p('vehicleOrGoods', 'Lease of personal property (also listed on Form 108)', YES_NO),
    plan('plan', 'Plan § 6.1: the contract or lease is', undefined, [['assume', 'Assumed'], ['reject', 'Rejected']]), plan('planInstallment', 'Plan: current installment payment ($ a month)', ['plan', 'assume']),
    plan('planPayer', 'Plan: who pays the installments', ['plan', 'assume'], PAYER), plan('planArrears', 'Plan: arrearage to be paid ($), 0 if none', ['plan', 'assume']), plan('planTreatment', 'Plan: treatment of the arrearage', ['plan', 'assume'])] }],
  H: [{ code: '3', label: 'Codebtor', parts: [p('name', 'Name of the codebtor'), ...ADDRESS, p('lineD', 'Line of the debt on Schedule D, for example 2.1'), p('lineEF', 'Line of the debt on Schedule E/F, for example 4.2'), p('lineG', 'Line on Schedule G')] }],
  I: [
    income('2', 'Gross wages, salary and commissions'), income('3', 'Overtime pay'),
    income('5a', 'Deduction: tax, Medicare and Social Security'), income('5b', 'Deduction: mandatory retirement contributions'), income('5c', 'Deduction: voluntary retirement contributions'),
    income('5d', 'Deduction: repayment of retirement fund loans'), income('5e', 'Deduction: insurance'), income('5f', 'Deduction: domestic support obligations'), income('5g', 'Deduction: union dues'),
    income('5h', 'Deduction: other'), income('8a', 'Net income from rental property or a business'), income('8b', 'Interest and dividends'), income('8c', 'Family support received'),
    income('8d', 'Unemployment compensation'), income('8e', 'Social Security'), income('8f', 'Other government assistance'), income('8g', 'Pension or retirement income'), income('8h', 'Other monthly income'),
    { code: '11', label: 'Regular contributions of others to the Schedule J expenses' },
  ],
  J: ([
    ['4', 'Rent or first mortgage payment'], ['4a', 'Real estate taxes, not in line 4'], ['4b', 'Homeowner’s or renter’s insurance, not in line 4'], ['4c', 'Home maintenance and repair'], ['4d', 'Homeowner’s association dues'],
    ['5', 'Additional mortgage payments'], ['6a', 'Electricity, heat, natural gas'], ['6b', 'Water, sewer, garbage collection'], ['6c', 'Telephone, cell phone, Internet, cable'], ['6d', 'Other utilities'],
    ['7', 'Food and housekeeping supplies'], ['8', 'Childcare and children’s education'], ['9', 'Clothing, laundry, dry cleaning'], ['10', 'Personal care'], ['11', 'Medical and dental expenses'],
    ['12', 'Transportation, without car payments'], ['13', 'Entertainment, clubs, recreation'], ['14', 'Charitable and religious donations'], ['15a', 'Life insurance'], ['15b', 'Health insurance'],
    ['15c', 'Vehicle insurance'], ['15d', 'Other insurance'], ['16', 'Taxes not deducted from pay'], ['17a', 'Car payment, vehicle 1'], ['17b', 'Car payment, vehicle 2'], ['17c', 'Other installment or lease payment'],
    ['17d', 'Another installment or lease payment'], ['18', 'Alimony, maintenance and support paid'], ['19', 'Payments to support others outside the home'], ['20a', 'Mortgage on other property'], ['20b', 'Real estate taxes on other property'],
    ['20c', 'Insurance on other property'], ['20d', 'Maintenance of other property'], ['20e', 'Association dues of other property'], ['21', 'Other expenses'],
  ] as Array<[string, string]>).map(([code, label]) => expense(code, label)),
};

/** The lines of the schedules of an individual or of a company. Their codes differ, so a saved line always has one meaning. */
export const scheduleLines = (company: boolean): Record<string, Line[]> => (company ? COMPANY_LINES : SCHEDULE_LINES);
export const findLine = (schedule: string, code?: string): Line | undefined => (code ? [...(SCHEDULE_LINES[schedule] || []), ...(COMPANY_LINES[schedule] || [])].find((l) => l.code === code) : undefined);

export const PRIORITY_KINDS: Array<[string, string, string]> = [
  ['support', 'Domestic support obligations', 'Domestic support obligations'],
  ['taxes', 'Taxes and other debts owed to the government', 'Taxes and ceratin other debts you owe the government'],
  ['injury', 'Death or personal injury while intoxicated', 'Claims for death or personal injury while intoxicated'],
  ['other', 'Other priority claim', 'Other'],
];
export const UNSECURED_KINDS: Array<[string, string, string]> = [
  ['student', 'Student loan', 'Student loans'],
  ['divorce', 'Separation agreement or divorce, not priority', 'Obligations arising out of divorce'],
  ['pension', 'Pension or profit-sharing plan', 'Debts in pension plans'],
  ['other', 'Other, for example credit card or medical', 'Other'],
];
export const LIEN_KINDS: Array<[string, string, string]> = [
  ['agreement', 'Agreement, such as a mortgage or car loan', 'An agreement you made such as mortgage or secured'],
  ['statutory', 'Statutory lien, such as a tax or mechanic’s lien', 'Statutory lien such as tax lien mechanics lien'],
  ['judgment', 'Judgment lien from a lawsuit', 'Judgment lien from a lawsuit'],
  ['other', 'Other, including a right to offset', 'Other including a right to offset'],
];
/** Asked in an individual Chapter 11 case for the list of the 20 largest unsecured claims (Form 104). */
const LARGEST: Part[] = [
  { ...p('insider', 'The creditor is an insider, such as a relative or a company you control (11 U.S.C. § 101(31))', YES_NO), chapter: '11' },
  { ...p('contact', 'Contact at the creditor for Form 104'), chapter: '11' }, { ...p('contactPhone', 'Telephone of that contact'), chapter: '11' },
];
const pairs = (kinds: Array<[string, string, string]>) => kinds.map(([v, l]) => [v, l] as [string, string]);

const CLAIM = [
  p('incurred', 'When the debt was incurred'), p('who', 'Who owes the debt', WHO), p('community', 'Community debt', YES_NO),
  p('contingent', 'Contingent', YES_NO), p('unliquidated', 'Unliquidated', YES_NO), p('disputed', 'Disputed', YES_NO),
];
/** What the schedules ask about a claim beyond the creditor record. */
export const CREDITOR_PARTS: Record<string, Part[]> = {
  secured: [
    ...CLAIM, ...LARGEST, p('kind', 'Nature of the lien', pairs(LIEN_KINDS)),
    p('intention', 'Chapter 7: what the debtor intends to do (Form 108)', [['surrender', 'Surrender the property'], ['redeem', 'Keep it and redeem it'], ['reaffirm', 'Keep it and sign a reaffirmation agreement'], ['explain', 'Keep it, other']]),
    p('explain', 'Explanation when “other” is chosen'), p('exempt', 'Property claimed as exempt on Schedule C', YES_NO),
    plan('plan', 'Place in the Chapter 13 plan', undefined, [
      ['maintain', '§ 3.1 Keep up the payments and cure the arrears'], ['value', '§ 3.2 Court sets the value; paid up to it'], ['full', '§ 3.3 Recent purchase, excluded from § 506; paid in full'],
      ['avoid', '§ 3.4 Lien avoided, it impairs an exemption'], ['surrender', '§ 3.5 Collateral surrendered'],
    ]),
    plan('planInstallment', 'Plan: current installment payment ($ a month)', ['plan', 'maintain']),
    plan('planPayer', 'Plan: who pays', ['plan', 'maintain', 'full'], PAYER),
    plan('planArrears', 'Plan: arrearage ($), 0 if none', ['plan', 'maintain']),
    plan('planSenior', 'Plan: § 3.2 claims senior to this one, § 3.4 all other liens ($), 0 if none', ['plan', 'value', 'avoid']),
    plan('planExemption', 'Plan: value of the claimed exemptions ($)', ['plan', 'avoid']),
    plan('planLien', 'Plan: judgment date, recording date, book and page of the lien', ['plan', 'avoid']),
    plan('planRate', 'Plan: interest rate (%)', ['plan', 'maintain', 'value', 'full', 'avoid']),
    plan('planMonthly', 'Plan: monthly payment by the plan ($). § 3.1: on the arrearage', ['plan', 'maintain', 'value', 'full', 'avoid']),
  ],
  priority: [...CLAIM, ...LARGEST, p('kind', 'Type of priority claim', pairs(PRIORITY_KINDS)), p('priorityAmount', 'Priority part of the claim ($), if not all of it'), p('offset', 'Subject to offset', YES_NO), plan('planLess', 'Plan § 4.5: support owed to a government unit and paid less than in full: amount paid ($)', ['kind', 'support'])],
  unsecured: [...CLAIM, ...LARGEST, p('kind', 'Type of claim', pairs(UNSECURED_KINDS)), p('offset', 'Subject to offset', YES_NO),
    plan('plan', 'Place in the Chapter 13 plan, if not with the other unsecured claims of § 5.1', undefined, [['maintain', '§ 5.2 Keep up the payments and cure the arrears'], ['separate', '§ 5.3 Separately classified']]),
    plan('planInstallment', 'Plan: current installment payment ($ a month)', ['plan', 'maintain']), plan('planPayer', 'Plan: who pays', ['plan', 'maintain'], PAYER), plan('planArrears', 'Plan: arrearage ($), 0 if none', ['plan', 'maintain']),
    plan('planBasis', 'Plan: basis for the separate classification and treatment', ['plan', 'separate']), plan('planAmount', 'Plan: amount to be paid on the claim ($)', ['plan', 'separate']),
    plan('planRate', 'Plan: interest rate (%)', ['plan', 'separate']), plan('planMonthly', 'Plan: monthly payment ($), needed with interest', ['plan', 'separate'])],
  notice: [p('part', 'The original creditor is listed in', [['1', 'Part 1, priority claims'], ['2', 'Part 2, nonpriority claims']]), p('line', 'Line of the original creditor, for example 4.1')],
};
export const creditorParts = (company: boolean): Record<string, Part[]> => (company ? COMPANY_CREDITOR_PARTS : CREDITOR_PARTS);

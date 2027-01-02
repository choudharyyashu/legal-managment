/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * What the bankruptcy forms ask beyond the client, case, creditor and schedule records. An answer is kept with the
 * case and printed on every form that asks for it.
 */

import { YES_NO } from './bankruptcy-lines.js';
import { COMPANY_QUESTIONS, SHARED_WITH_COMPANY } from './company-questions.js';

/** A field that prints the answer, or for a choice: the tick box of each option, as "field", "field|export value" or "field|export value|page". */
export type Target = string | string[] | Record<string, string | string[]>;

export interface Question {
  fact: string;
  label: string;
  group: string;
  options?: Array<[string, string]>;
  /** Asked only when another answer has one of these values. */
  when?: [string, ...string[]];
  /** Printed once and never kept. */
  private?: true;
  /** A text of several paragraphs. */
  long?: true;
  /** Form key -> where it goes. An empty target is used in a calculation or printed by code. */
  forms: Record<string, Target>;
}

const q = (group: string, fact: string, label: string, forms: Question['forms'], more: Partial<Question> = {}): Question => ({ group, fact, label, forms, ...more });
const yn = (field: string) => ({ yes: `${field}|yes`, no: `${field}|no` });
const joint: Partial<Question> = { when: ['household.filing', 'joint'] };
const DEBTOR_2 = { when: ['household.filing', 'joint', 'together', 'separated'] } as Partial<Question>;

const COUNSELING: Array<[string, string]> = [
  ['certificate', 'Briefing received, certificate at hand'],
  ['pending', 'Briefing received, no certificate yet'],
  ['waiver', 'Asked for it, could not get it in 7 days'],
  ['exempt', 'Not required'],
];
const counseling = (s: [string, string, string, string]) => ({
  certificate: `I received a briefing from an approved credit${s[0]}`, pending: `I received a briefing from an approved credit${s[1]}`,
  waiver: `I certify that I asked for credit counseling${s[2]}`, exempt: `I am not required to receive a briefing about${s[3]}`,
});

const ALL_FORMS = ['b101', 'b106sum', 'b106ab', 'b106c', 'b106d', 'b106ef', 'b106g', 'b106h', 'b106i', 'b106j', 'b106j-2', 'b106dec', 'b107', 'b108', 'b122a-1', 'b122a-1supp', 'b122a-2', 'b122b', 'b122c-1', 'b122c-2', 'b101a', 'b101b', 'b103a', 'b103b', 'b121', 'b2030', 'b113'];
const everywhere = (named: Record<string, Target>) => ({ ...Object.fromEntries(ALL_FORMS.map((k) => [k, [] as string[]])), ...named });

const CMI: Array<[string, string, string, string, string, string]> = [
  // fact, label, then the fields: 122A-1 debtor 1 and 2, 122C-1 debtor 1 and 2
  ['wages', 'wages, salary, tips, bonuses, overtime', 'Debto1.Quest2.0', 'Debto2.Quest2.0', 'undefined', 'undefined_11'],
  ['alimony', 'alimony and maintenance', 'Debto1.Quest3', 'Debto2.Quest3', 'undefined_2', 'undefined_12'],
  ['support', 'regular contributions, child support', 'Debto1.Quest4', 'Debto2.Quest2.2', 'undefined_3', 'undefined_13'],
  ['businessGross', 'business: gross receipts', 'Debto1.Quest5A', 'Debto2.Quest5A', 'undefined_4.0', 'undefined_4.1'],
  ['businessCosts', 'business: necessary expenses', 'Debto1.Quest5B', 'Debto2.Quest5B', 'undefined_5.0', 'undefined_5.1'],
  ['rentGross', 'rental property: gross receipts', 'Debto1.Quest6A', 'Debto2.Quest6A', 'undefined_8.0', 'undefined_8.1'],
  ['rentCosts', 'rental property: necessary expenses', 'Debto1.Quest6B', 'Debto2.Quest6B', 'undefined_9.0', 'undefined_9.1'],
  ['interest', 'interest, dividends, royalties', 'Debto1.Quest7', 'Debto2.Quest7', 'undefined_16', 'undefined_17'],
  ['unemployment', 'unemployment compensation', 'Debto1.Quest8.0', 'Debto2.Quest8.0', 'undefined_18', 'undefined_19'],
  ['pension', 'pension or retirement income', 'Debto1.Quest9', 'Debto2.Quest9', 'undefined_22', 'undefined_23'],
  ['other', 'other income', 'Debto1.Quest10A', 'Debto2.Quest10A', 'undefined_24', 'undefined_25'],
];
/** Income lines of the means test: fact part -> field, per form and debtor. */
export const CMI_FIELDS: Record<string, Array<Record<string, string>>> = {
  'b122a-1': [Object.fromEntries(CMI.map((c) => [c[0], c[2]])), Object.fromEntries(CMI.map((c) => [c[0], c[3]]))],
  'b122c-1': [Object.fromEntries(CMI.map((c) => [c[0], c[4]])), Object.fromEntries(CMI.map((c) => [c[0], c[5]]))],
};
const CMI_FORMS = { 'b122a-1': [], 'b122a-2': [], b122b: [], 'b122c-1': [], 'b122c-2': [], b106sum: [] };

const sofa = (line: number, label: string, field = `check${line}`) => q('Financial affairs (Form 107)', `sofa.${line}`, `Line ${line}. ${label}`, { b107: yn(field) }, { options: YES_NO });
const AFFAIRS = 'Financial affairs (Form 107)';
const PRIOR: Partial<Question> = { when: ['prior.filed', 'yes'] };
const SPOUSE_CASE: Partial<Question> = { when: ['related.pending', 'yes'] };
const SOLE: Partial<Question> = { when: ['sole.owner', 'yes'] };
const JOB = (who: 1 | 2): Question[] => {
  const d = `Debtor ${who}`;
  const more = who === 2 ? DEBTOR_2 : {};
  const g = who === 2 ? 'Job of Debtor 2 or the spouse' : 'Job of Debtor 1';
  return [
    q(g, `job${who}.status`, 'Employed', { b106i: { yes: `Check emploment status ${d}|employed`, no: `Check emploment status ${d}|unemployed` } }, { options: YES_NO, ...more }),
    ...([
      ['occupation', 'Occupation', `Occupation ${d}`], ['employer', 'Employer’s name', `Employers Name ${d}`], ['street', 'Employer’s street address', `Employers Street1 ${d}`],
      ['city', 'Employer’s city', `Employers City ${d}`], ['state', 'Employer’s state', `Employers State ${d}`], ['zip', 'Employer’s ZIP code', `Employers Zip debtor ${who}`],
    ] as Array<[string, string, string]>).map(([k, label, field]) => q(g, `job${who}.${k}`, label, { b106i: field }, { when: [`job${who}.status`, 'yes'] })),
  ];
};

export const QUESTIONS: Question[] = [
  q('Household', 'household.filing', 'Marital status and filing', everywhere({
    b107: { single: 'check1|yes', joint: 'check1|married', together: 'check1|married', separated: 'check1|married' },
    'b122a-1': { single: 'CheckBox3|Not married', joint: 'CheckBox3|Maried and filing', together: ['CheckBox3|Married but not filing', 'CheckBox3A|together'], separated: ['CheckBox3|Married but not filing', 'CheckBox3A|separately'] },
    'b122c-1': { single: 'check1|single', joint: 'check1|married', together: 'check1|married', separated: 'check1|married' },
  }), { options: [['single', 'Not married'], ['joint', 'Married, filing together'], ['together', 'Married, spouse not filing, same household'], ['separated', 'Married, spouse not filing, living apart or legally separated']] }),
  q('Household', 'debtor.suffix', 'Debtor 1: suffix (Sr., Jr., II, III)', { b101: 'Suffix Sr Jr II III' }),
  q('Household', 'debtor.ssn4', 'Debtor 1: last 4 digits of the Social Security number', { b101: [] }),
  q('Household', 'former.given', 'Debtor 1: other first name used in the last 8 years', { b101: 'First name_3' }),
  q('Household', 'former.middle', 'Debtor 1: other middle name used in the last 8 years', { b101: 'Middle name_3' }),
  q('Household', 'former.family', 'Debtor 1: other last name used in the last 8 years', { b101: 'Last name_3' }),
  q('Household', 'former.business', 'Debtor 1: business name used in the last 8 years', { b101: 'Business name if applicable' }),
  q('Household', 'debtor2.given', 'Debtor 2: first name', everywhere({ b101: 'First name_2', b121: 'Debtor2.First name' }), joint),
  q('Household', 'debtor2.middle', 'Debtor 2: middle name', { b101: 'Middle name_2', b121: 'Debtor2.Middle name_2' }, joint),
  q('Household', 'debtor2.family', 'Debtor 2: last name', everywhere({ b101: 'Last name_2', b121: 'Debtor2.Last name' }), joint),
  q('Household', 'debtor2.suffix', 'Debtor 2: suffix', { b101: 'Suffix Sr Jr II III_2' }, joint),
  q('Household', 'debtor2.ssn4', 'Debtor 2: last 4 digits of the Social Security number', { b101: [] }, joint),
  q('Household', 'mailing.street', 'Mailing address, if different: street', { b101: 'Street_2' }),
  q('Household', 'mailing.box', 'Mailing address, if different: P.O. box', { b101: 'PO Box' }),
  q('Household', 'mailing.city', 'Mailing address, if different: city', { b101: 'City_2' }),
  q('Household', 'mailing.state', 'Mailing address, if different: state', { b101: 'State_3' }),
  q('Household', 'mailing.zip', 'Mailing address, if different: ZIP code', { b101: 'ZIP Code_2' }),
  q('Household', 'private.ssn', 'Debtor 1: full Social Security number. Printed here only and never kept', { b121: 'Debtor1a.SSNum' }, { private: true }),
  q('Household', 'private.ssn2', 'Debtor 2: full Social Security number. Printed here only and never kept', { b121: 'Debtor2a SSNum' }, { private: true, ...joint }),

  q('Filing', 'venue.reason', 'Why this district', { b101: { days: 'Over the last 180 days before filing this petition', other: 'I have another reason Explain' } }, { options: [['days', 'Lived here longer than elsewhere in the last 180 days'], ['other', 'Another reason']] }),
  q('Filing', 'venue.explain', 'The other reason for this district', { b101: 'See 28 USC  1408 1' }, { when: ['venue.reason', 'other'] }),
  q('Filing', 'venue2.reason', 'Debtor 2: why this district', { b101: { days: 'Over the last 180 days before filing this petition_2', other: 'I have another reason Explain_2' } }, { options: [['days', 'Lived here longer than elsewhere in the last 180 days'], ['other', 'Another reason']], ...joint }),
  q('Filing', 'fee.court', 'How the filing fee is paid', { b101: {
    full: 'I will pay the entire fee when I file my petition Please check with the clerks office in your',
    installments: 'I need to pay the fee in installments If you choose this option sign and attach the',
    waiver: 'I request that my fee be waived You may request this option only if you are filing for Chapter 7',
  } }, { options: [['full', 'In full with the petition'], ['installments', 'In installments (adds Form 103A)'], ['waiver', 'Asking for a waiver, Chapter 7 only (adds Form 103B)']] }),
  q('Filing', 'prior.filed', 'Filed for bankruptcy in the last 8 years', { b101: { yes: 'bankruptcy within the|Yes', no: 'bankruptcy within the|No' }, b103b: yn('check_20') }, { options: YES_NO }),
  q('Filing', 'prior.district', 'Earlier case: district', { b101: [], b103b: 'undefined_37' }, PRIOR),
  q('Filing', 'prior.when', 'Earlier case: date filed', { b101: 'When', b103b: 'When' }, PRIOR),
  q('Filing', 'prior.number', 'Earlier case: number', { b101: 'Case number', b103b: 'Case number_2' }, PRIOR),
  q('Filing', 'related.pending', 'Case pending of a spouse, business partner or affiliate', { b101: { yes: 'filed by a spouse who is|Yes_2', no: 'filed by a spouse who is|No_2' } }, { options: YES_NO }),
  q('Filing', 'related.debtor', 'Related case: debtor', { b101: 'Debtor' }, SPOUSE_CASE),
  q('Filing', 'related.relationship', 'Related case: relationship', { b101: 'Relationship to you' }, SPOUSE_CASE),
  q('Filing', 'related.district', 'Related case: district', { b101: 'District_4' }, SPOUSE_CASE),
  q('Filing', 'related.when', 'Related case: date filed', { b101: 'When_4' }, SPOUSE_CASE),
  q('Filing', 'related.number', 'Related case: number', { b101: 'Case number if known_3' }, SPOUSE_CASE),
  q('Filing', 'rent.rents', 'Rents the residence', { b101: { yes: 'Go to line 12|Yes_3', no: 'Go to line 12|No_3' } }, { options: YES_NO }),
  q('Filing', 'rent.judgment', 'The landlord has an eviction judgment (adds Form 101A)', { b101: { no: 'No Go to line 12', yes: 'Yes Fill out Initial Statement About an Eviction Judgment Against You Form 101A and file it as' } }, { options: YES_NO, when: ['rent.rents', 'yes'] }),
  q('Filing', 'landlord.name', 'Landlord’s name', { b101a: [] }),
  q('Filing', 'landlord.street', 'Landlord’s street address', { b101a: [] }),
  q('Filing', 'landlord.city', 'Landlord’s city', { b101a: [] }),
  q('Filing', 'landlord.state', 'Landlord’s state', { b101a: [] }),
  q('Filing', 'landlord.zip', 'Landlord’s ZIP code', { b101a: [] }),
  q('Filing', 'sole.owner', 'Sole proprietor of a business', { b101: { no: 'No Go to Part 4', yes: 'Yes Name and location of business' } }, { options: YES_NO }),
  q('Filing', 'sole.name', 'Business name', { b101: 'Name of business if any' }, SOLE),
  q('Filing', 'sole.street', 'Business street address', { b101: 'Street_5' }, SOLE),
  q('Filing', 'sole.city', 'Business city', { b101: '2' }, SOLE),
  q('Filing', 'sole.state', 'Business state', { b101: 'State_6' }, SOLE),
  q('Filing', 'sole.zip', 'Business ZIP code', { b101: 'ZIP Code_5' }, SOLE),
  q('Filing', 'sole.kind', 'Kind of business', { b101: {
    health: 'Health Care Business as defined in 11 USC  10127A', realty: 'Single Asset Real Estate as defined in 11 USC  10151B', stock: 'Stockbroker as defined in 11 USC  10153A',
    commodity: 'Commodity Broker as defined in 11 USC  1016', none: 'None of the above',
  } }, { options: [['health', 'Health care business'], ['realty', 'Single asset real estate'], ['stock', 'Stockbroker'], ['commodity', 'Commodity broker'], ['none', 'None of these']], ...SOLE }),
  q('Filing', 'ch11.small', 'Chapter 11: small business debtor', { b101: {
    no: 'No_5', small: 'Yes I am filing under Chapter 11 I am a small business debtor according to the definition in the',
    v: 'Yes  I am filing under Chapter 11 I am a debtor according to the definition in  11821 of the Bankruptcy',
  } }, { options: [['no', 'No'], ['small', 'Yes, without Subchapter V'], ['v', 'Yes, under Subchapter V']], when: ['case.chapter', '11'] }),
  q('Filing', 'hazard.any', 'Property that is a hazard or needs immediate attention', { b101: { yes: 'property that poses or is|Yes_4', no: 'property that poses or is|No_6' } }, { options: YES_NO }),
  q('Filing', 'hazard.what', 'What the hazard is', { b101: 'What is the hazard' }, { when: ['hazard.any', 'yes'] }),
  q('Filing', 'hazard.why', 'Why immediate attention is needed', { b101: 'If immediate attention is needed why is it needed' }, { when: ['hazard.any', 'yes'] }),
  q('Filing', 'counseling.status', 'Debtor 1: credit counseling briefing', { b101: counseling(['', '_2', '', '']) }, { options: COUNSELING }),
  q('Filing', 'counseling.reason', 'Debtor 1: why it is not required', { b101: { incapacity: 'Incapacity', disability: 'Disability', duty: 'Active duty I am currently on active military' } }, { options: [['incapacity', 'Incapacity'], ['disability', 'Disability'], ['duty', 'Active military duty']], when: ['counseling.status', 'exempt'] }),
  q('Filing', 'counseling2.status', 'Debtor 2: credit counseling briefing', { b101: counseling(['_3', '_4', '_2', '_2']) }, { options: COUNSELING, ...joint }),
  q('Filing', 'debts.kind', 'The debts are primarily', {
    b101: { consumer: 'Yes Go to line 17', business: ['No Go to line 16b', 'Yes Go to line 17_2'], other: ['No Go to line 16b', 'No Go to line 16c'] },
    b106sum: { consumer: 'check7|consumer', business: 'check7|not consumer', other: 'check7|not consumer' },
    b107: { consumer: 'check6|yes', business: 'check6|no', other: 'check6|no' },
    'b122a-1supp': { consumer: 'CheckBox2|Yes', business: 'CheckBox2|no', other: 'CheckBox2|no' },
  }, { options: [['consumer', 'Consumer debts'], ['business', 'Business debts'], ['other', 'Neither']] }),
  q('Filing', 'debts.other', 'Type of the debts that are neither', { b101: '16c State the type of debts you owe that are not consumer debts or business debts' }, { when: ['debts.kind', 'other'] }),
  q('Filing', 'assets.available', 'Chapter 7: funds will be left for unsecured creditors', { b101: {
    yes: 'administrative expenses are paid that funds will be available to distribute to unsecured creditors|Yes_5', no: 'administrative expenses are paid that funds will be available to distribute to unsecured creditors|No_7',
  } }, { options: YES_NO, when: ['case.chapter', '7'] }),
  q('Filing', 'preparer.paid', 'Someone who is not an attorney was paid to help with the forms', { b106dec: yn('check1'), b107: yn('check30') }, { options: YES_NO }),
  q('Filing', 'preparer.name', 'Name of that person', { b106dec: 'Name of person payed to help file', b107: 'Name of person agreed to pay' }, { when: ['preparer.paid', 'yes'] }),

  q('Completeness', 'complete.AB', 'All property is entered. Lines without an entry are answered “No”', { b106ab: [], b106sum: [] }, { options: YES_NO }),
  q('Completeness', 'complete.D', 'All secured claims are entered', { b106d: [], b106sum: [], b113: [] }, { options: YES_NO }),
  q('Completeness', 'complete.EF', 'All unsecured claims are entered', { b106ef: [], b106sum: [], b113: [] }, { options: YES_NO }),
  q('Completeness', 'complete.G', 'All contracts and leases are entered', { b106g: [], b113: [] }, { options: YES_NO }),
  q('Completeness', 'complete.H', 'All codebtors are entered', { b106h: [] }, { options: YES_NO }),
  q('Completeness', 'complete.I', 'All income and deductions are entered. Lines without an entry show $0', { b106i: [], b106j: [], b106sum: [] }, { options: YES_NO }),
  q('Completeness', 'complete.J', 'All expenses are entered. Lines without an entry show $0', { b106j: [], 'b106j-2': [], b106sum: [] }, { options: YES_NO }),

  q('Exemptions', 'exemptions.set', 'Exemptions claimed', { b106c: { state: 'You are claiming state and federal nonbankruptcy exemptions 11 USC  522b3', federal: 'You are claiming federal exemptions 11 USC  522b2' } }, { options: [['state', 'State and federal nonbankruptcy, § 522(b)(3)'], ['federal', 'Federal, § 522(b)(2)']] }),
  q('Exemptions', 'exemptions.large', 'Homestead exemption of more than $214,000', { b106c: { no: 'No', yes: 'Yes Did you acquire the property covered by the exemption within 1215 days before you filed this case' } }, { options: YES_NO }),
  q('Exemptions', 'exemptions.recent', 'That property was acquired in the last 1,215 days', { b106c: { no: 'undefined_8|No_2', yes: 'undefined_8|Yes' } }, { options: YES_NO, when: ['exemptions.large', 'yes'] }),

  q('Household', 'community.state', 'Lived in a community property state in the last 8 years', { b106h: yn('check2'), b107: { no: 'check3|no', yes: [] } }, { options: YES_NO }),
  ...JOB(1), ...JOB(2),
  q('Budget', 'income.change', 'Income will change within a year', { b106i: yn('Check increase') }, { options: YES_NO }),
  q('Budget', 'income.explain', 'How the income will change', { b106i: 'Increase/Decrease 13' }, { when: ['income.change', 'yes'] }),
  q('Budget', 'debtor2.separate', 'Debtor 2 has a separate household (adds Schedule J-2)', { b106j: yn('check1a'), 'b106j-2': yn('check1a') }, { options: YES_NO, ...joint }),
  q('Budget', 'dependents.any', 'Dependents', { b106j: yn('check2') }, { options: YES_NO }),
  q('Budget', 'dependents.list', 'Each dependent as: relationship, age, lives with you yes or no; next one', { b106j: [] }, { when: ['dependents.any', 'yes'] }),
  q('Budget', 'expenses.others', 'The expenses include other people', { b106j: yn('check3') }, { options: YES_NO }),
  q('Budget', 'expenses.change', 'Expenses will change within a year', { b106j: yn('check24') }, { options: YES_NO }),
  q('Budget', 'expenses.explain', 'How the expenses will change', { b106j: 'Other 24' }, { when: ['expenses.change', 'yes'] }),

  q('Means test', 'cmi.complete', 'The six months of income below are complete. The median is compared only then', CMI_FORMS, { options: YES_NO }),
  ...[1, 2].flatMap((who) =>
    CMI.map(([k, label]) => q('Means test', `cmi${who}.${k}`, `Debtor ${who}${who === 2 ? ' or spouse' : ''}: ${label}. One monthly average, or six months as 4000; 4100; …`, CMI_FORMS, who === 2 ? DEBTOR_2 : {}))),
  q('Means test', 'cmi.otherSource', 'Source of the other income', { 'b122a-1': 'terrorism If necessary list other sources on a separate page and put the total below 1', b122b: [], 'b122c-1': '10a' }),
  q('Means test', 'cmi1.socialSecurity', 'Debtor 1: Social Security unemployment benefit, shown but not counted', { 'b122a-1': 'Debto1.Quest8A', b122b: [], 'b122c-1': 'undefined_20' }),
  q('Means test', 'cmi2.socialSecurity', 'Debtor 2: Social Security unemployment benefit, shown but not counted', { b122b: [] }, joint),
  ...['a', 'b', 'c'].flatMap((row) => [
    q('Means test', `marital.${row}Purpose`, `Spouse’s income not used for the household, ${row}: purpose`, { 'b122a-2': `Quest3${row.toUpperCase()}`, 'b122c-1': `13${row}`, 'b122c-2': [] }, { when: ['household.filing', 'together'] }),
    q('Means test', `marital.${row}Amount`, `Spouse’s income not used for the household, ${row}: monthly amount`, { 'b122a-2': `Quest3${row.toUpperCase()}1`, 'b122c-1': `undefined_${{ a: 34, b: 35, c: 36 }[row]}`, 'b122c-2': [] }, { when: ['household.filing', 'together'] }),
  ]),
  q('Means test', 'means.people', 'People counted for the IRS standards (line 5)', { 'b122a-2': 'Quest5', 'b122c-2': 'undefined' }),
  q('Means test', 'military.veteran', 'Disabled veteran', { 'b122a-1supp': { yes: 'CheckBox3|Yes', no: 'CheckBox3|no' } }, { options: YES_NO }),
  q('Means test', 'military.veteranDebts', 'Debts mostly incurred on active duty or homeland defense', { 'b122a-1supp': { yes: 'CheckBox4|Yes', no: 'CheckBox4|no' } }, { options: YES_NO, when: ['military.veteran', 'yes'] }),
  q('Means test', 'military.reserve', 'Reservist or National Guard member', { 'b122a-1supp': { yes: 'CheckBox5|Yes', no: 'CheckBox5|no' } }, { options: YES_NO }),
  q('Means test', 'military.called', 'Called to active duty or homeland defense', { 'b122a-1supp': { yes: 'CheckBox6|Yes', no: 'CheckBox6|no' } }, { options: YES_NO, when: ['military.reserve', 'yes'] }),
  q('Means test', 'military.kind', 'Kind of service', { 'b122a-1supp': { active: 'CheckBox7|1', released: 'CheckBox7|2', homeland: 'CheckBox7|3', homelandEnded: 'CheckBox7|4' } }, { options: [['active', 'Called after September 11, 2001, 90 days or more, still on active duty'], ['released', 'Called after September 11, 2001, 90 days or more, released less than 540 days before filing'], ['homeland', 'Homeland defense for 90 days or more, still active'], ['homelandEnded', 'Homeland defense for 90 days or more, ended less than 540 days before filing']], when: ['military.called', 'yes'] }),
  q('Means test', 'military.released', 'Date of release from active duty, MM/DD/YYYY', { 'b122a-1supp': 'Date1' }, { when: ['military.kind', 'released'] }),
  q('Means test', 'military.ended', 'Date the homeland defense activity ended, MM/DD/YYYY', { 'b122a-1supp': 'Date2' }, { when: ['military.kind', 'homelandEnded'] }),

  q(AFFAIRS, 'sofa.2', 'Line 2. Lived anywhere else in the last 3 years', { b107: yn('check2') }, { options: YES_NO }),
  ...[['y0', 'this year', '4a', 'a', 'b'], ['y1', 'last calendar year', '4b', 'c', 'd'], ['y2', 'the year before that', '4c', 'e', 'f']].flatMap(([y, name, amount, wages, business]) =>
    [1, 2].flatMap((who) => {
      const more = who === 2 ? joint : {};
      const tick = (x: string) => `check4${x} Debtor ${who}`;
      return [
        q(AFFAIRS, `sofa.income${who}.${y}`, `Line 4. Debtor ${who}: gross earnings ${name}`, { b107: `Income ${amount} Debtor ${who}` }, more),
        q(AFFAIRS, `sofa.source${who}.${y}`, `Line 4. Debtor ${who}: source of the earnings ${name}`, { b107: { wages: tick(wages), business: tick(business), both: [tick(wages), tick(business)] } }, { options: [['wages', 'Wages, commissions, tips'], ['business', 'Operating a business'], ['both', 'Both']], ...more }),
      ];
    })),
  q(AFFAIRS, 'sofa.5', 'Line 5. Other income this year or in the two years before', { b107: { no: 'check5|no', yes: [] } }, { options: YES_NO }),
  ...[['a', 'this year'], ['d', 'last calendar year'], ['g', 'the year before that']].flatMap(([row, name]) => [
    q(AFFAIRS, `sofa.other${row}`, `Line 5. Other income ${name}: source`, { b107: `Income source 5${row} Debtor 1` }, { when: ['sofa.5', 'yes'] }),
    q(AFFAIRS, `sofa.other${row}Amount`, `Line 5. Other income ${name}: amount`, { b107: `Income 5${row} Debtor 1` }, { when: ['sofa.5', 'yes'] }),
  ]),
  q(AFFAIRS, 'sofa.6', 'Line 6. Paid one creditor $600 or more ($8,575 if not consumer debts) in the last 90 days', { b107: [] }, { options: YES_NO }),
  sofa(7, 'Payment to an insider within 1 year'), sofa(8, 'Payment that benefited an insider within 1 year'), sofa(9, 'Party in a lawsuit or proceeding within 1 year'),
  ...([['title', 'case title', 'Case title1 9a'], ['number', 'case number', 'Case number 9a'], ['nature', 'nature of the case', 'Case nature 9a'], ['court', 'court', 'Court Name 9a'], ['address', 'court street address', 'Court address 9a'], ['city', 'court city', 'Court City 9a'], ['state', 'court state', 'Court State 9a'], ['zip', 'court ZIP code', 'Court ZIP Code 9a']] as const)
    .map(([k, label, field]) => q(AFFAIRS, `sofa.9${k}`, `Line 9. Lawsuit: ${label}`, { b107: field }, { when: ['sofa.9', 'yes'] })),
  q(AFFAIRS, 'sofa.9status', 'Line 9. Lawsuit: status', { b107: { pending: 'check9a|pending', appeal: 'check9a|on appeal', concluded: 'check9a|concluded' } }, { options: [['pending', 'Pending'], ['appeal', 'On appeal'], ['concluded', 'Concluded']], when: ['sofa.9', 'yes'] }),
  sofa(10, 'Property repossessed, foreclosed, garnished or seized within 1 year'), sofa(11, 'Set-off by a creditor within 90 days'), sofa(12, 'Property held by an assignee, receiver or custodian within 1 year'),
  sofa(13, 'Gifts of more than $600 per person within 2 years'), sofa(14, 'Gifts to charity of more than $600 within 2 years'), sofa(15, 'Loss by theft, fire, disaster or gambling within 1 year'),
  sofa(16, 'Payment for bankruptcy advice or preparation within 1 year'),
  ...([['name', 'person paid', 'Name to who you was paid 16a'], ['street', 'street address', 'address 16a'], ['city', 'city', 'City 16a'], ['state', 'state', 'State 16a'], ['zip', 'ZIP code', 'ZIP Code 16a'], ['date', 'date', 'Date1 16a'], ['amount', 'amount', 'Amount1 16a']] as const)
    .map(([k, label, field]) => q(AFFAIRS, `sofa.16${k}`, `Line 16. Payment: ${label}`, { b107: field }, { when: ['sofa.16', 'yes'] })),
  sofa(17, 'Payment to someone who promised to deal with creditors within 1 year'), sofa(18, 'Property sold or transferred within 2 years'), sofa(19, 'Transfer to a self-settled trust within 10 years'),
  sofa(20, 'Financial account closed or moved within 1 year'), sofa(21, 'Safe deposit box within 1 year'), sofa(22, 'Property in a storage unit within 1 year'), sofa(23, 'Holds property of someone else'),
  sofa(24, 'Notice of liability under an environmental law'), sofa(25, 'Notified a government of hazardous material'), sofa(26, 'Party in an environmental proceeding'),
  sofa(27, 'Owned or ran a business within 4 years', 'check27a'), sofa(28, 'Gave a financial statement about a business within 2 years'),
  q(AFFAIRS, 'sofa.29', 'Additional pages are attached', { b107: yn('check29') }, { options: YES_NO }),

  q('Attorney compensation', 'fee.agreed', 'Fee agreed for legal services ($)', { b2030: [], b113: [] }),
  q('Attorney compensation', 'fee.received', 'Received before filing ($)', { b2030: [], b113: [] }),
  ...([['paidBy', 'The compensation was paid by'], ['toBePaidBy', 'The balance is to be paid by']] as const).flatMap(([k, label]) => [
    q('Attorney compensation', `fee.${k}`, label, { b2030: [] }, { options: [['debtor', 'The debtor'], ['other', 'Someone else']] }),
    q('Attorney compensation', `fee.${k}Other`, `${label}: name`, { b2030: [] }, { when: [`fee.${k}`, 'other'] }),
  ]),
  q('Attorney compensation', 'fee.shared', 'The fee is shared with someone outside the firm', { b2030: [] }, { options: YES_NO }),
  q('Attorney compensation', 'fee.otherServices', 'Other services included', { b2030: [] }),
  q('Attorney compensation', 'fee.excluded', 'Services not included in the fee', { b2030: [] }),

  q('Installments', 'install.first', 'First payment', { b103a: { petition: 'Application.Fee.Amt.1st.When|WithPetition|1', later: 'Application.Fee.Amt.1st.When|OtherDate|1' } }, { options: [['petition', 'With the petition'], ['later', 'On a later date']] }),
  ...[1, 2, 3, 4].flatMap((i) => [
    q('Installments', `install.${i}amount`, `Payment ${i}: amount ($)`, { b103a: `Application.Fee.Amt.Install.${i}.0` }),
    q('Installments', `install.${i}date`, `Payment ${i}: date, MM/DD/YYYY`, { b103a: `Application.Fee.Amt.${['1st', '2nd', '3rd', '4th'][i - 1]}.Date.0` }, i === 1 ? { when: ['install.first', 'later'] } : {}),
  ]),
];

const PLAN = 'Chapter 13 plan';
/** Most characters an answer may have. */
export const longestAnswer = (asked?: Question) => (asked?.long ? 8000 : 500);

const plan = (key: string, label: string, options?: Array<[string, string]>, when?: [string, ...string[]]) => q(PLAN, `plan.${key}`, label, { b113: [] }, { ...(options ? { options } : {}), ...(when ? { when } : {}) });
const LONG = ['plan.refundsOther', 'plan.additionalText', 'plan.provisionsText'];
QUESTIONS.push(
  ...[
  plan('amended', 'This is an amended plan', YES_NO), plan('amendedSections', 'Sections that have been changed', undefined, ['plan.amended', 'yes']),
  plan('payments', '§ 2.2 How the payments are made', [['payroll', 'Payroll deduction order'], ['direct', 'Directly to the trustee'], ['both', 'Both'], ['other', 'Another way']]),
  plan('paymentsOther', '§ 2.2 The other way', undefined, ['plan.payments', 'other']),
  plan('refunds', '§ 2.3 Income tax refunds', [['retain', 'The debtor keeps them'], ['supply', 'Returns go to the trustee and all refunds are turned over'], ['other', 'Treated in another way']]),
  plan('refundsOther', '§ 2.3 How the refunds are treated', undefined, ['plan.refunds', 'other']),
  plan('additional', '§ 2.4 Additional payments', [['none', 'None'], ['yes', 'Yes, from other sources']]),
  plan('additionalText', '§ 2.4 Source, estimated amount and date of each payment', undefined, ['plan.additional', 'yes']),
  plan('additionalTotal', '§ 2.4 Total of these payments ($)', undefined, ['plan.additional', 'yes']),
  plan('unsecured', '§ 5.1 Unsecured creditors are paid', [
    ['percent', 'The saved percentage of their claims'], ['sum', 'A fixed sum'], ['remaining', 'What remains after all other payments'], ['percent+remaining', 'The percentage, or what remains if more'], ['sum+remaining', 'The sum, or what remains if more'],
  ]),
  plan('liquidation', '§ 5.1 What they would be paid in a Chapter 7 liquidation ($)'),
  plan('vesting', '§ 7.1 Property vests in the debtor upon', [['confirmation', 'Plan confirmation'], ['discharge', 'Entry of discharge'], ['other', 'Another time']]),
  plan('vestingOther', '§ 7.1 The other time', undefined, ['plan.vesting', 'other']),
  plan('commitment', 'Applicable commitment period, if Form 122C-1 is not complete or counsel decides otherwise', [['36', '36 months'], ['60', '60 months']]),
  plan('taxReturns', 'The debtor has filed or will file in time the tax returns of the four years before the petition (stated in § 8.1 in Utah)', YES_NO),
  plan('provisions', '§ 8.1 Other nonstandard provisions', YES_NO),
  plan('provisionsText', '§ 8.1 Text of these provisions', undefined, ['plan.provisions', 'yes']),
  plan('provisionsAmount', '§ 8.1 Payments by the trustee under these provisions ($), 0 if none', undefined, ['plan.provisions', 'yes']),
  ].map((x): Question => (LONG.includes(x.fact) ? { ...x, long: true } : x))
);

QUESTIONS.push(...COMPANY_QUESTIONS);

const BY_FACT = new Map(QUESTIONS.map((x) => [x.fact, x]));
for (const [fact, keys] of Object.entries(SHARED_WITH_COMPANY)) for (const key of keys.split(' ')) BY_FACT.get(fact)!.forms[key] = [];
export const questionFor = (fact: string): Question | undefined => BY_FACT.get(fact);
export const questionsOf = (formKey: string): Question[] => QUESTIONS.filter((x) => x.forms[formKey]);
/** False when an earlier answer makes the question pointless. */
export const isAsked = (x: Question, facts: Record<string, string>): boolean => !x.when || x.when.slice(1).includes(facts[x.when[0]] || '');

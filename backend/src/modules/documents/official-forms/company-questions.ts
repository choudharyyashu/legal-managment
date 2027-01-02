/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * What the 200-series forms ask about a company beyond the client, case, creditor and schedule records.
 */

import type { Question } from './bankruptcy-questions.js';
import { AFFAIRS, Blank, CONTROL } from './company-affairs.js';
import { PROPERTY_QUESTIONS, RECENT } from './company-lines.js';

const YES_NO: Array<[string, string]> = [['yes', 'Yes'], ['no', 'No']];
const q = (group: string, fact: string, label: string, keys: string, more: Partial<Question> = {}): Question => ({ group, fact, label, forms: Object.fromEntries(keys.split(' ').map((k) => [k, []])), ...more });
const yn: Partial<Question> = { options: YES_NO };
const when = (fact: string, ...values: string[]): Partial<Question> => ({ when: [fact, ...values] as [string, ...string[]] });

export const COMPANY_KEYS = ['b201', 'b201a', 'b202', 'b204', 'b206sum', 'b206ab', 'b206d', 'b206ef', 'b206g', 'b206h', 'b207'];
const ALL = COMPANY_KEYS.join(' ');
const COMPANY = 'The company';
const PETITION = 'Petition (Form 201)';
const CHAPTER_11 = when('case.chapter', '11');
const HAZARD = when('hazard.any', 'yes');

/** The fact of one blank of Form 207. */
export const affairFact = (line: string, entry?: number, key?: string) => `co.sofa.${line}${entry === undefined ? '' : `.${entry + 1}.${key}`}`;
const nameOf = (names: string[] | undefined, entry: number, count: number) => names?.[entry] || (count > 1 ? `entry ${entry + 1}` : '');
export const blankLabel = (line: string, entry: string, blank: Blank) => `Line ${line}. ${[entry, blank.label].filter(Boolean).join(': ')}`;

const affairs: Question[] = AFFAIRS.flatMap((a) => [
  q(a.group, affairFact(a.line), `Line ${a.line}. ${a.label}`, 'b207', { options: [['yes', 'Yes'], ['none', a.noneLabel]] }),
  ...a.entries.flatMap((blanks, i) => blanks.map((x) => q(a.group, affairFact(a.line, i, x.key), blankLabel(a.line, nameOf(a.names, i, a.entries.length), x), 'b207', {
    ...(x.options ? { options: x.options.map(([v, l]) => [v, l] as [string, string]) } : {}),
    ...(x.when ? when(affairFact(a.line, i, x.when[0]), x.when[1]) : when(affairFact(a.line), 'yes')),
  }))),
  ...(a.single ? [] : [q(a.group, `co.sofa.${a.line}.more`, `Line ${a.line}. Further entries, with everything the line asks. Printed on an attachment`, 'b207', { long: true, ...when(affairFact(a.line), 'yes') })]),
]);

export const COMPANY_QUESTIONS: Question[] = [
  q(COMPANY, 'co.ein', 'Federal Employer Identification Number (EIN)', 'b201'),
  q(COMPANY, 'co.names', 'All other names used in the last 8 years, including trade names and “doing business as” names', 'b201'),
  q(COMPANY, 'co.county', 'County of the principal place of business', 'b201'),
  q(COMPANY, 'co.website', 'Website', 'b201'),
  q(COMPANY, 'co.assets.street', 'Principal assets, if elsewhere: street address', 'b201'),
  q(COMPANY, 'co.assets.city', 'Principal assets, if elsewhere: city', 'b201'),
  q(COMPANY, 'co.assets.state', 'Principal assets, if elsewhere: state', 'b201'),
  q(COMPANY, 'co.assets.zip', 'Principal assets, if elsewhere: ZIP code', 'b201'),
  q(COMPANY, 'co.type', 'Type of debtor', 'b201', { options: [['corporation', 'Corporation, LLC or LLP'], ['partnership', 'Partnership, not an LLP'], ['other', 'Other']] }),
  q(COMPANY, 'co.typeOther', 'The other type of debtor', 'b201', when('co.type', 'other')),
  q(COMPANY, 'co.rep.name', 'Person authorized to act for the company: name', 'b201 b202 b207'),
  q(COMPANY, 'co.rep.title', 'Person authorized to act for the company: position', 'b201 b202 b207'),
  q(COMPANY, 'co.amended', 'These are amended forms', ALL, yn),

  q(PETITION, 'co.business', 'Line 7A. Kind of business', 'b201', { options: [['health', 'Health care business'], ['realty', 'Single asset real estate'], ['railroad', 'Railroad'], ['stock', 'Stockbroker'], ['commodity', 'Commodity broker'], ['clearing', 'Clearing bank'], ['none', 'None of these']] }),
  q(PETITION, 'co.exempt', 'Line 7B. Tax-exempt entity', 'b201', yn),
  q(PETITION, 'co.investment', 'Line 7B. Investment company, hedge fund or pooled investment vehicle', 'b201', yn),
  q(PETITION, 'co.adviser', 'Line 7B. Investment advisor', 'b201', yn),
  q(PETITION, 'co.naics', 'Line 7C. NAICS code, 4 digits', 'b201'),
  q(PETITION, 'co.ch11.belowLimit', 'Line 8. Debts to others than insiders are not more than the amount named in the first box', 'b201', { ...yn, ...CHAPTER_11 }),
  q(PETITION, 'co.ch11.plan', 'Line 8. A plan is filed with the petition', 'b201', { ...yn, ...CHAPTER_11 }),
  q(PETITION, 'co.ch11.accepted', 'Line 8. Acceptances of the plan were solicited before filing', 'b201', { ...yn, ...CHAPTER_11 }),
  q(PETITION, 'co.ch11.periodic', 'Line 8. The debtor files periodic reports with the SEC (adds Form 201A)', 'b201 b201a', { ...yn, ...CHAPTER_11 }),
  q(PETITION, 'co.ch11.shell', 'Line 8. The debtor is a shell company under Rule 12b-2', 'b201', { ...yn, ...CHAPTER_11 }),
  q(PETITION, 'co.prior2.district', 'Line 9. Second earlier case: district', 'b201', when('prior.filed', 'yes')),
  q(PETITION, 'co.prior2.when', 'Line 9. Second earlier case: date filed', 'b201', when('prior.filed', 'yes')),
  q(PETITION, 'co.prior2.number', 'Line 9. Second earlier case: number', 'b201', when('prior.filed', 'yes')),
  q(PETITION, 'co.venue.days', 'Line 11. Domicile, principal place of business or principal assets were here for 180 days, or longer than elsewhere', 'b201', yn),
  q(PETITION, 'co.venue.affiliate', 'Line 11. A case about an affiliate, general partner or partnership is pending here', 'b201', yn),
  q(PETITION, 'co.hazard.threat', 'Line 12. Threat of imminent hazard to public health or safety', 'b201', { ...yn, ...HAZARD }),
  q(PETITION, 'co.hazard.weather', 'Line 12. Must be secured or protected from the weather', 'b201', { ...yn, ...HAZARD }),
  q(PETITION, 'co.hazard.perish', 'Line 12. Perishable, or quickly loses value', 'b201', { ...yn, ...HAZARD }),
  q(PETITION, 'co.hazard.other', 'Line 12. Another reason', 'b201', HAZARD),
  q(PETITION, 'co.hazard.street', 'Line 12. Where the property is: street address', 'b201', HAZARD),
  q(PETITION, 'co.hazard.city', 'Line 12. Where the property is: city', 'b201', HAZARD),
  q(PETITION, 'co.hazard.state', 'Line 12. Where the property is: state', 'b201', HAZARD),
  q(PETITION, 'co.hazard.zip', 'Line 12. Where the property is: ZIP code', 'b201', HAZARD),
  q(PETITION, 'co.hazard.insured', 'Line 12. The property is insured', 'b201', { ...yn, ...HAZARD }),
  q(PETITION, 'co.hazard.agency', 'Line 12. Insurance agency', 'b201', when('co.hazard.insured', 'yes')),
  q(PETITION, 'co.hazard.contact', 'Line 12. Insurance: contact name', 'b201', when('co.hazard.insured', 'yes')),
  q(PETITION, 'co.hazard.phone', 'Line 12. Insurance: telephone', 'b201', when('co.hazard.insured', 'yes')),
  q(PETITION, 'co.funds', 'Line 13. Funds will be available for unsecured creditors', 'b201', yn),

  q('SEC attachment (Form 201A)', 'co.sec.number', 'Line 1. SEC file number', 'b201a'),
  q('SEC attachment (Form 201A)', 'co.sec.asOf', 'Line 2. Date of the financial data', 'b201a'),
  q('SEC attachment (Form 201A)', 'co.sec.assets', 'Line 2a. Total assets ($)', 'b201a'),
  q('SEC attachment (Form 201A)', 'co.sec.debts', 'Line 2b. Total debts ($)', 'b201a'),
  ...[1, 2, 3, 4, 5].flatMap((n) => [
    q('SEC attachment (Form 201A)', `co.sec.${n}.kind`, `Line 2c. Debt security ${n}: kind`, 'b201a', { options: [['secured', 'Secured'], ['unsecured', 'Unsecured'], ['subordinated', 'Subordinated']] }),
    q('SEC attachment (Form 201A)', `co.sec.${n}.amount`, `Line 2c. Debt security ${n}: amount ($)`, 'b201a'),
    q('SEC attachment (Form 201A)', `co.sec.${n}.holders`, `Line 2c. Debt security ${n}: approximate number of holders`, 'b201a'),
  ]),
  q('SEC attachment (Form 201A)', 'co.sec.preferred', 'Line 2d. Number of shares of preferred stock', 'b201a'),
  q('SEC attachment (Form 201A)', 'co.sec.common', 'Line 2e. Number of shares of common stock', 'b201a'),
  q('SEC attachment (Form 201A)', 'co.sec.comments', 'Line 2. Comments', 'b201a'),
  q('SEC attachment (Form 201A)', 'co.sec.business', 'Line 3. Brief description of the business', 'b201a'),
  q('SEC attachment (Form 201A)', 'co.sec.owners', 'Line 4. Persons who own, control or hold 5% or more of the voting securities', 'b201a'),

  q('Declaration (Form 202)', 'co.declares', 'The declaration covers', 'b202', { options: [['all', 'All schedules and the summary; in Chapter 11 also the list of the 20 largest claims'], ['schedules', 'All schedules and the summary only'], ['list', 'The list of the 20 largest claims only']] }),
  q('Declaration (Form 202)', 'co.declares.other', 'Another document it covers', 'b202'),

  ...PROPERTY_QUESTIONS.flatMap((x) => [
    q('Property (Form 206A/B)', `co.ab.${x.number}`, `Line ${x.number}. ${x.label}`, 'b206ab', { ...yn, ...(x.when ? when(`co.ab.${x.when}`, 'yes') : {}) }),
    ...(RECENT[x.number] ? [['book', 'book value ($)'], ['method', 'valuation method'], ['current', 'current value ($)']].map(([k, label]) => q('Property (Form 206A/B)', `co.ab.${x.number}.${k}`, `Line ${x.number}. That property: ${label}`, 'b206ab', when(`co.ab.${x.number}`, 'yes'))) : []),
  ]),

  ...affairs,
  ...CONTROL.flatMap((blanks, i) => blanks.map((x) => q('Financial affairs, Part 13: the business', affairFact('28', i, x.key), `Line 28. Person in control now, ${i + 1}: ${x.label}`, 'b207'))),
  q('Financial affairs, Part 13: the business', 'co.sofa.28.more', 'Line 28. Further persons in control, with address, position and interest. Printed on an attachment', 'b207', { long: true }),
];

/** Questions written for individuals that the company forms ask in the same words. */
export const SHARED_WITH_COMPANY: Record<string, string> = {
  ...Object.fromEntries(['mailing.street', 'mailing.box', 'mailing.city', 'mailing.state', 'mailing.zip', 'prior.filed', 'prior.district', 'prior.when', 'prior.number', 'related.debtor', 'related.relationship', 'related.district', 'related.when', 'related.number', 'ch11.small', 'hazard.any', 'hazard.what'].map((k) => [k, 'b201'])),
  'related.pending': 'b201',
  'complete.AB': 'b206ab b206sum b201', 'complete.D': 'b206d b206sum b201 b204', 'complete.EF': 'b206ef b206sum b201 b204', 'complete.G': 'b206g', 'complete.H': 'b206h',
};

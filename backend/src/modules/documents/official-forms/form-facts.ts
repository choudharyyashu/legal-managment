/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * What the saved records of a matter say, in the shape an official form asks for it.
 *
 * A form is signed under penalty of perjury, so nothing is guessed: a name or address that cannot be split without
 * doubt stays out, and the person filling in the form types it.
 */

import { ANSWERS, readFormData } from '../../bankruptcy/bankruptcy-form-data.js';
import { creditorGroup } from '../../bankruptcy/bankruptcy.service.js';

import { questionFor } from './bankruptcy-questions.js';
import { isCompany } from './company-lines.js';
import type { FormSheet } from './form-sheet.js';
import type { BankruptcyData, BkClaim, BkItem } from './bankruptcy-values.js';

export type Facts = Record<string, string>;
export type Row = Record<string, string>;

export interface MatterFacts {
  facts: Facts;
  /** Role -> whose data was used, and which record it came from. */
  people: Record<string, string>;
  rows: Record<string, Row[]>;
  /** Saved entries the forms ask for in a detail that is not saved. */
  toPlace: Record<string, string[]>;
  notes: string[];
  bankruptcy?: BankruptcyData;
  immigration?: {
    /** The case and party records alone, before the answers. */
    records: Facts;
    source: Record<string, 'record' | 'answer'>;
    sheet: FormSheet;
  };
}

const ROLE_LABELS: Record<string, string> = {
  attorney: 'Attorney',
  firm: 'Law firm',
  client: 'Client',
  petitioner: 'Petitioner',
  beneficiary: 'Beneficiary or applicant',
  sponsor: 'Sponsor',
  household: 'Household member',
  debtor: 'Debtor',
  case: 'Court case',
};

const PART_LABELS: Record<string, string> = {
  name: 'full name',
  family: 'last name',
  given: 'first name',
  middle: 'middle name',
  company: 'organization name',
  street: 'street address',
  streetNumber: 'street number',
  streetName: 'street name',
  city: 'city',
  county: 'county',
  state: 'state',
  zip: 'ZIP code',
  country: 'country of the address',
  phone: 'phone',
  phoneArea: 'phone area code',
  phoneLocal: 'phone without area code',
  email: 'e-mail',
  birthDate: 'date of birth',
  birthCity: 'city of birth',
  birthCountry: 'country of birth',
  citizenship: 'citizenship',
  alienNumber: 'A-Number',
  uscisAccount: 'USCIS online account number',
  i94: 'I-94 number',
  admissionClass: 'class of admission',
  currentStatus: 'current immigration status',
  entryDate: 'date of last arrival',
  barNumber: 'bar number',
  barState: 'state of the bar number',
  number: 'number',
  chapter: 'chapter',
  district: 'district',
  districtRegion: 'part of the state, for example Northern',
  districtState: 'state of the district',
};

export function factLabel(fact: string): string {
  const asked = questionFor(fact);
  if (asked) return asked.label;
  const [role, part] = fact.split('.');
  return `${ROLE_LABELS[role] || role}: ${PART_LABELS[part] || part}`;
}

const text = (v: unknown): string => String(v ?? '').replace(/\s+/g, ' ').trim();
/** An older screen saved ****-0000 when no account number was typed. */
const lastFour = (account: unknown): string => (text(account) === '****-0000' ? '' : text(account).replace(/[^A-Za-z0-9]/g, '').slice(-4));

/** The saved case with its creditors, schedule entries, their details and the Chapter 13 plan. */
export function bankruptcyData(c: any): BankruptcyData {
  const { details } = readFormData((c.schedules || []).find((s: any) => s.scheduleCode === ANSWERS));
  const numberOr = (v: any) => (v === null || v === undefined ? null : Number(v));
  const placeOf = (x: any) => {
    const split = text(x.city) ? null : splitAddress(x.address);
    const place = split || { street: text(x.address), city: text(x.city), state: text(x.state), zip: text(x.zip) };
    return { ...place, complete: Object.values(place).every(Boolean) };
  };
  const claimOf = (x: any): BkClaim => ({
    id: x.id, name: text(x.creditorName), account: lastFour(x.accountNumber), claim: Number(x.claimAmount), collateral: text(x.collateralDescription), collateralValue: numberOr(x.collateralValue), kindText: text(x.claimType),
    group: x.isNoticeOnly ? 'notice' : creditorGroup(x.claimType).group, d: details[x.id] || {}, address: placeOf(x),
  });
  const itemOf = (s: any): BkItem => ({
    id: s.id, schedule: s.scheduleCode, description: text(s.description), value: Number(s.valueAmount), exempt: Number(s.exemptAmount || 0), law: text(s.statutoryExemptionLaw), d: details[s.id] || {},
  });
  const plan = c.chapter13Plan;
  return {
    claims: (c.creditors || []).map(claimOf),
    items: (c.schedules || []).filter((s: any) => s.scheduleCode !== ANSWERS).map(itemOf),
    householdSize: c.householdSize ?? null,
    monthlyGrossIncome: numberOr(c.monthlyGrossIncome),
    filingDate: c.filingDate ? new Date(c.filingDate) : null,
    plan: plan ? {
      months: plan.planMonths, priorityDebt: Number(plan.priorityDebt), securedPaid: Number(plan.securedArrears), attorneyFee: Number(plan.attorneyFeeBalance), unsecuredDebt: Number(plan.unsecuredDebt),
      percent: Number(plan.unsecuredDividendPct), feePct: Number(plan.trusteeFeePct), monthly: Number(plan.monthlyPayment),
    } : null,
  };
}

/** "Last, First Middle" and "First Last" are clear. Three words may hold a double surname, so those are left alone. */
export function splitName(name: unknown): { family: string; given: string; middle: string } | null {
  const full = text(name);
  const comma = full.match(/^([^,]+), ([^, ]+)(?: ([^,]+))?$/);
  if (comma) return { family: comma[1], given: comma[2], middle: comma[3] || '' };
  const words = full.split(' ');
  return words.length === 2 && !full.includes(',') ? { given: words[0], family: words[1], middle: '' } : null;
}

/** "Street, City, ST 12345". Any other form is left for a person. */
export function splitAddress(address: unknown): { street: string; city: string; state: string; zip: string } | null {
  const line = String(address ?? '').replace(/\s*[\r\n]+\s*/g, ', ').replace(/\s+/g, ' ').replace(/(, )+/g, ', ').trim();
  const m = line.match(/^(.+), ([^,\d]+),? ([A-Za-z]{2}),? (\d{5})(?:-\d{4})?(?:, (?:USA|US|United States))?$/);
  return m ? { street: m[1], city: m[2].trim(), state: m[3].toUpperCase(), zip: m[4] } : null;
}

const phoneDigits = (phone: unknown): string => {
  const digits = text(phone).replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return digits.length === 10 ? digits : '';
};
const usDate = (d: unknown): string => {
  if (!d) return '';
  const iso = new Date(d as any);
  return Number.isNaN(iso.getTime()) ? '' : `${iso.toISOString().slice(5, 7)}/${iso.toISOString().slice(8, 10)}/${iso.toISOString().slice(0, 4)}`;
};
const alienNumber = (v: unknown): string => {
  const digits = text(v).replace(/^A[#\s-]*/i, '').replace(/[\s-]/g, '');
  return /^\d{7,9}$/.test(digits) ? digits.padStart(9, '0') : '';
};
const money = (v: unknown): string => (v === null || v === undefined || v === '' ? '' : Number(v).toFixed(2));
const same = (a: unknown, b: unknown): boolean => Boolean(text(a)) && text(a).toLowerCase() === text(b).toLowerCase();
const isPerson = (clientType: unknown): boolean => /individual|person|natural/i.test(text(clientType));

/** Reads the matter, with its client, attorney, bankruptcyCase and immigrationCase, and the firm settings. */
export function matterFacts(matter: any, firm: any): MatterFacts {
  const out: MatterFacts = { facts: {}, people: {}, rows: {}, toPlace: {}, notes: [] };
  const put = (role: string, values: Record<string, string>) => {
    for (const [part, value] of Object.entries(values)) if (value) out.facts[`${role}.${part}`] = value;
  };
  const putName = (role: string, name: unknown) => {
    const parts = splitName(name);
    put(role, { name: text(name), ...(parts || {}) });
    if (!parts && text(name)) out.notes.push(`${ROLE_LABELS[role]}: "${text(name)}" could not be split into first, middle and last name. Type the parts.`);
  };
  const putAddress = (role: string, address: unknown) => {
    const parts = splitAddress(address);
    const street = parts?.street.match(/^(\d+[A-Za-z]?) (.+)$/);
    if (parts) put(role, { ...parts, country: 'United States', ...(street ? { streetNumber: street[1], streetName: street[2] } : {}) });
    else if (text(address)) out.notes.push(`${ROLE_LABELS[role]}: the saved address is not in the form "Street, City, ST 12345". Type it.`);
  };
  const putContact = (role: string, p: any) => {
    const phone = phoneDigits(p.phone);
    put(role, { phone, phoneArea: phone.slice(0, 3), phoneLocal: phone && `${phone.slice(3, 6)}-${phone.slice(6)}`, email: text(p.email) });
    putAddress(role, p.address);
  };

  const client = matter.client || {};
  const attorney = matter.responsibleAttorney || {};
  putName('attorney', attorney.name);
  putContact('attorney', { phone: attorney.phone || firm?.primaryPhone, email: attorney.email });
  put('firm', { name: text(firm?.firmName) });
  putAddress('firm', firm?.address);

  if (matter.immigrationCase) immigration();
  if (matter.bankruptcyCase) bankruptcy();
  return out;

  function putParty(role: string, p: any, source: string) {
    out.people[role] = `${text(p.name)} (${source})`;
    if (p.isCompany) put(role, { company: text(p.name) });
    else putName(role, p.name);
    // The client's own contact data completes a party that is the client.
    const own = same(p.name, client.name) ? client : {};
    putContact(role, { phone: p.phone || own.phone, email: p.email || own.email, address: p.address || own.address });
    put(role, {
      birthCountry: text(p.countryOfBirth),
      citizenship: text(p.citizenship || p.nationality),
      i94: text(p.i94Number).replace(/[\s-]/g, ''),
      entryDate: usDate(p.entryDate),
    });
  }

  function immigration() {
    const c = matter.immigrationCase;
    const parties: any[] = c.parties || [];
    const role = (p: any) => text(p.relationshipRole).toLowerCase();
    const only = (label: string, found: any[]) => {
      if (found.length > 1) out.notes.push(`More than one ${label} is saved (${found.map((p) => text(p.name)).join(', ')}). The first one is used.`);
      return found[0];
    };
    const beneficiaries = parties.filter((p) => /beneficiary|applicant/.test(role(p)) && !/derivative/.test(role(p)));
    const party =
      beneficiaries.find((p) => same(p.name, c.beneficiaryName)) || beneficiaries.find((p) => /principal/.test(role(p))) || (c.beneficiaryName ? null : only('beneficiary', beneficiaries));
    const petitioner = only('petitioner', parties.filter((p) => /petitioner|employer/.test(role(p))));
    const sponsor = only('sponsor', parties.filter((p) => /sponsor/.test(role(p))));
    const household = only('household member', parties.filter((p) => /household/.test(role(p))));

    // A petitioner may be a company; only the client's saved type tells which.
    const withType = (p: any) => ({ ...p, isCompany: same(p.name, client.name) && !isPerson(client.clientType) });

    if (party) putParty('beneficiary', party, 'immigration party');
    else if (c.beneficiaryName) putParty('beneficiary', { name: c.beneficiaryName }, 'immigration case');
    else if (!petitioner && isPerson(client.clientType)) putParty('beneficiary', client, 'the client; no beneficiary is saved');
    else out.notes.push('No beneficiary or applicant is saved on the immigration case.');

    // The case itself describes the beneficiary it names, or the only one there is.
    if (out.people.beneficiary && (!c.beneficiaryName || same(c.beneficiaryName, out.facts['beneficiary.name']))) {
      put('beneficiary', {
        birthDate: usDate(c.beneficiaryDob),
        alienNumber: alienNumber(c.alienRegistrationNum),
        uscisAccount: text(c.usCISOnlineAccountNum).replace(/[\s-]/g, ''),
        admissionClass: text(c.classOfAdmission),
        currentStatus: text(c.currentImmigrationStatus),
      });
      const missing = (part: string, value: string) => !out.facts[`beneficiary.${part}`] && put('beneficiary', { [part]: value });
      missing('birthCountry', text(c.countryOfBirth));
      missing('citizenship', text(c.countryOfCitizenship));
      missing('i94', text(c.i94Number).replace(/[\s-]/g, ''));
      if (text(c.alienRegistrationNum) && !out.facts['beneficiary.alienNumber']) out.notes.push('The saved A-Number does not have 7 to 9 digits. Type it.');
    }

    if (petitioner) putParty('petitioner', withType(petitioner), 'immigration party');
    else if (text(client.name) && out.people.beneficiary && !same(client.name, out.facts['beneficiary.name'])) putParty('petitioner', withType(client), 'the client; no petitioner is saved');
    if (sponsor) putParty('sponsor', sponsor, 'immigration party');
    else if (petitioner && !withType(petitioner).isCompany) putParty('sponsor', petitioner, 'the petitioner; no sponsor is saved');
    if (household) putParty('household', household, 'immigration party');

    if (text(client.name)) {
      putParty('client', { ...client, isCompany: !isPerson(client.clientType) }, 'client record');
      if (same(client.name, out.facts['beneficiary.name'])) {
        put('client', { alienNumber: out.facts['beneficiary.alienNumber'] || '', uscisAccount: out.facts['beneficiary.uscisAccount'] || '' });
      }
    }
  }

  function bankruptcy() {
    const c = matter.bankruptcyCase;
    // The name of a company has no first and last part.
    const company = isCompany(c.debtorType);
    if (company) put('debtor', { name: text(client.name) });
    else putName('debtor', client.name);
    putContact('debtor', client);
    out.people.debtor = `${text(client.name)} (client record)`;
    const district = text(c.courtDistrict).match(/^(?:(\w+) )?District of (.+)$/i);
    put('case', {
      number: text(c.caseNumber),
      chapter: text(c.chapter).match(/\b(7|11|12|13)\b/)?.[1] || '',
      district: text(c.courtDistrict),
      districtRegion: district?.[1] || '',
      districtState: district?.[2] || '',
    });
    const { facts: answers, details } = readFormData((c.schedules || []).find((s: any) => s.scheduleCode === ANSWERS));
    // What a record says counts more than an answer given to a form.
    out.facts = { ...answers, ...out.facts };
    if (!company && /joint|married|spouse/i.test(text(c.debtorType)) && answers['household.filing'] !== 'joint') {
      out.notes.push('This looks like a joint case. Choose “Married, filing together” and enter Debtor 2, or those fields stay open.');
    }

    const creditors: any[] = c.creditors || [];
    const row = (x: any): Row => {
      // The forms print only the last four digits of an account.
      const account = lastFour(x.accountNumber);
      const claim = Number(x.claimAmount);
      const split = text(x.city) ? null : splitAddress(x.address);
      const value = x.collateralValue === null || x.collateralValue === undefined ? null : Number(x.collateralValue);
      return {
        name: text(x.creditorName),
        street: split?.street || text(x.address),
        city: split?.city || text(x.city),
        state: split?.state || text(x.state),
        zip: split?.zip || text(x.zip),
        account,
        claim: money(x.claimAmount),
        collateral: text(x.collateralDescription),
        collateralValue: money(value),
        unsecured: value === null ? '' : money(Math.max(0, Math.round(claim * 100) - Math.round(value * 100)) / 100),
      };
    };
    const owed = creditors.filter((x) => !x.isNoticeOnly);
    const group = (g: string) => owed.filter((x) => creditorGroup(x.claimType).group === g).map(row);
    out.bankruptcy = bankruptcyData(c);
    const items = (code: string): any[] => (c.schedules || []).filter((s: any) => s.scheduleCode === code);
    const listed = (code: string) => items(code).map((s) => `${text(s.description)}: $${money(s.valueAmount)}`);

    // A car or a house is named by what it is; its description is "other information" of Schedule A/B, such as its condition.
    const known = (s: any): string => {
      const d = details[s.id] || {};
      const words = ['3', '4'].includes(d.line) ? [d.year, d.make, d.model] : d.line === '1' ? [[d.street, d.city].filter(Boolean).join(', ')] : [];
      return words.filter(Boolean).join(' ') || text(s.description);
    };
    // Schedule A/B numbers several homes or vehicles 3.1, 3.2 and so on.
    const lineOf = (s: any): string => {
      const line = s.scheduleCode === 'A/B' ? details[s.id]?.line : '';
      if (!['1', '3', '4'].includes(line)) return (line || '').split('-')[0];
      return `${line}.${items('A/B').filter((x) => details[x.id]?.line === line).findIndex((x) => x.id === s.id) + 1}`;
    };

    out.rows = {
      secured: group('secured'),
      priority: group('priority'),
      unsecured: group('unsecured'),
      notice: creditors.filter((x) => x.isNoticeOnly).map(row),
      exemptions: [...items('A/B'), ...items('C')]
        .filter((s) => Number(s.exemptAmount) > 0)
        .map((s) => ({
          key: [s.description, s.valueAmount, s.exemptAmount, s.statutoryExemptionLaw].map((v) => text(String(v ?? ''))).join('|'),
          description: known(s),
          line: lineOf(s),
          value: money(s.valueAmount),
          exempt: money(s.exemptAmount),
          hasExempt: 'yes',
          law: text(s.statutoryExemptionLaw),
        }))
        // The same exemption saved under A/B and again under C is one line on the form.
        .filter((r, i, all) => all.findIndex((x) => x.key === r.key) === i),
      companyNotice: creditors.filter((x) => x.isNoticeOnly && ['1', '2'].includes(details[x.id]?.part)).map(row),
      contracts: items('G').map((s) => ({ ...details[s.id], description: text(s.description) })),
      codebtors: items('H').map((s) => ({ ...details[s.id] })),
    };
    out.toPlace = {
      b106c: items('C').filter((s) => !(Number(s.exemptAmount) > 0)).map((s) => `${text(s.description)}: no exempt amount saved`),
      b106d: listed('D'),
      b106ef: listed('E/F'),
    };
  }
}

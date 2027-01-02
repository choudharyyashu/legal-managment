/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Form 104, the 20 largest unsecured claims of an individual Chapter 11 case. The names of its fields repeat from one
 * entry to another: the box "Yes" of entry 7 is the one of entry 3, and an amount of entry 10 is also a field beside
 * the signature. So the amounts and the boxes No and Yes are printed in their place, and the other fields are filled.
 */

import type { BankruptcyData, FormValues } from './bankruptcy-values.js';
import { largestClaims } from './company-forms.js';
import { LIEN_KINDS, PRIORITY_KINDS, UNSECURED_KINDS } from './bankruptcy-lines.js';

interface Entry {
  page: number;
  /** Name, number and street, second street line, city, state, ZIP code, contact, telephone, nature of the claim. */
  text: string[];
  /** Contingent, unliquidated, disputed, none of these. */
  states: string[];
  no: number;
  yes: number;
  /** Heights of the amount in the right column, and of total claim, value of the security and unsecured claim. */
  column: number;
  amounts: number[];
}
const ENTRIES: Entry[] = [
  { page: 1, text: ['Creditors Name', 'Number', 'Street 1', 'Street 2', 'Street 3', 'Street 4', 'Contact', 'Contact phone', 'What is the nature of the claim'], states: ['Contingent', 'Unliquidated', 'Disputed', 'None of the above apply'], no: 270.3, yes: 259.8, column: 360, amounts: [258.6, 243.7, 229.4] },
  { page: 1, text: ['Creditors Name_2', 'Number_2', 'Street 1_2', 'Street 2_2', 'Street 3_2', 'Street 4_2', 'Contact_2', 'Contact phone_2', 'What is the nature of the claim_2'], states: ['Contingent_2', 'Unliquidated_2', 'Disputed_2', 'None of the above apply_2'], no: 107.3, yes: 96.8, column: 195.2, amounts: [96.6, 81.7, 67.4] },
  { page: 2, text: ['Creditors Name_3', 'Number_3', 'Street', 'City', 'State', 'ZIP Code', 'Contact_3', 'Contact phone_3', 'What is the nature of the claim_3'], states: ['Contingent_3', 'Unliquidated_3', 'Disputed_3', 'None of the above apply_3'], no: 605.5, yes: 594.1, column: 684.5, amounts: [595.4, 583.6, 572.3] },
  { page: 2, text: ['Creditors Name_4', 'Number_4', 'Street_2', 'City_2', 'State_2', 'ZIP Code_2', 'Contact_4', 'Contact phone_4', 'As of the date you file the claim is Check all that apply'], states: ['Contingent_4', 'Unliquidated_4', 'Disputed_4', 'None of the above apply_4'], no: 476.2, yes: 465.7, column: 554.2, amounts: [465.1, 453.2, 442] },
  { page: 2, text: ['Creditors Name_5', 'Number_5', 'Street_3', 'City_3', 'State_3', 'ZIP Code_3', 'Contact_5', 'Contact phone_5', 'As of the date you file the claim is Check all that apply_2'], states: ['Contingent_5', 'Unliquidated_5', 'Disputed_5', 'None of the above apply_5'], no: 341.7, yes: 331.1, column: 419.6, amounts: [330.5, 318.7, 307.4] },
  { page: 2, text: ['Creditors Name_6', 'Number_6', 'Street_4', 'City_4', 'State_4', 'ZIP Code_4', 'Contact_6', 'Contact phone_6', 'As of the date you file the claim is Check all that apply_3'], states: ['Contingent_6', 'Unliquidated_6', 'Disputed_6', 'None of the above apply_6'], no: 210.6, yes: 200.2, column: 288.6, amounts: [199.6, 187.8, 176.5] },
  { page: 2, text: ['Creditors Name_7', 'Number_7', 'Street_5', 'City_5', 'State_5', 'ZIP Code_5', 'Contact_7', 'Contact phone_7', 'As of the date you file the claim is Check all that apply_4'], states: ['Contingent_7', 'Unliquidated_7', 'Disputed_7', 'None of the above apply_7'], no: 79.1, yes: 68.7, column: 160.4, amounts: [68, 56.2, 44.9] },
  { page: 3, text: ['Creditors Name_8', 'Number_8', 'Street_6', 'City_6', 'State_6', 'ZIP Code_6', 'Contact_8', 'Contact phone_8', 'As of the date you file the claim is Check all that apply_5'], states: ['Contingent_8', 'Unliquidated_8', 'Disputed_8', 'None of the above apply_8'], no: 616.9, yes: 606.5, column: 694.9, amounts: [605.9, 594.1, 582.8] },
  { page: 3, text: ['Creditors Name_9', 'Number_9', 'Street_7', 'City_7', 'State_7', 'ZIP Code_7', 'Contact_9', 'Contact phone_9', 'As of the date you file the claim is Check all that apply_6'], states: ['Contingent_9', 'Unliquidated_9', 'Disputed_9', 'None of the above apply_9'], no: 486.7, yes: 476.3, column: 564.7, amounts: [475.7, 463.8, 452.5] },
  { page: 3, text: ['Creditors Name_10', 'Number_10', 'Street_8', 'City_8', 'State_8', 'ZIP Code_8', 'Contact_10', 'Contact phone_10', 'As of the date you file the claim is Check all that apply_7'], states: ['Contingent_10', 'Unliquidated_10', 'Disputed_10', 'None of the above apply_10'], no: 356.5, yes: 346, column: 434.4, amounts: [345.4, 333.6, 322.3] },
  { page: 3, text: ['Creditors Name_11', 'Number_11', 'Street_9', 'City_9', 'State_9', 'ZIP Code_9', 'Contact_11', 'Contact phone_11', 'As of the date you file the claim is Check all that apply_8'], states: ['Contingent_11', 'Unliquidated_11', 'Disputed_11', 'None of the above apply_11'], no: 221.7, yes: 211.2, column: 299.6, amounts: [210.6, 198.8, 187.6] },
  { page: 3, text: ['Creditors Name_12', 'Number_12', 'Street_10', 'City_10', 'State_10', 'ZIP Code_10', 'Contact_12', 'Contact phone_12', 'As of the date you file the claim is Check all that apply_9'], states: ['Contingent_12', 'Unliquidated_12', 'Disputed_12', 'None of the above apply_12'], no: 94.2, yes: 83.8, column: 173.2, amounts: [84, 75.2, 67] },
  { page: 4, text: ['Creditors Name_13', 'Number_13', 'Street_11', 'City_11', 'State_11', 'ZIP Code_11', 'Contact_13', 'Contact phone_13', 'As of the date you file the claim is Check all that apply_10'], states: ['Contingent_13', 'Unliquidated_13', 'Disputed_13', 'None of the above apply_13'], no: 613.2, yes: 602.6, column: 691.1, amounts: [601.9, 590.2, 578.9] },
  { page: 4, text: ['Creditors Name_14', 'Number_14', 'Street_12', 'City_12', 'State_12', 'ZIP Code_12', 'Contact_14', 'Contact phone_14', 'As of the date you file the claim is Check all that apply_11'], states: ['Contingent_14', 'Unliquidated_14', 'Disputed_14', 'None of the above apply_14'], no: 479.7, yes: 469.3, column: 557.8, amounts: [468.6, 456.7, 445.4] },
  { page: 4, text: ['Creditors Name_15', 'Number_15', 'Street_13', 'City_13', 'State_13', 'ZIP Code_13', 'Contact_15', 'Contact phone_15', 'As of the date you file the claim is Check all that apply_12'], states: ['Contingent_15', 'Unliquidated_15', 'Disputed_15', 'None of the above apply_15'], no: 349.6, yes: 339.2, column: 427.6, amounts: [338.5, 326.6, 315.4] },
  { page: 4, text: ['Creditors Name_16', 'Number_16', 'Street_14', 'City_14', 'State_14', 'ZIP Code_14', 'Contact_16', 'Contact phone_16', 'As of the date you file the claim is Check all that apply_13'], states: ['Contingent_16', 'Unliquidated_16', 'Disputed_16', 'None of the above apply_16'], no: 215.1, yes: 204.7, column: 293, amounts: [204, 192.1, 180.8] },
  { page: 4, text: ['Creditors Name_17', 'Number_17', 'Street_15', 'City_15', 'State_15', 'ZIP Code_15', 'Contact_17', 'Contact phone_17', 'As of the date you file the claim is Check all that apply_14'], states: ['Contingent_17', 'Unliquidated_17', 'Disputed_17', 'None of the above apply_17'], no: 87.8, yes: 76.5, column: 165.7, amounts: [76.7, 61.9, 47.6] },
  { page: 5, text: ['Creditors Name_18', 'Number_18', 'Street 1_3', 'Street 2_3', 'Street 3_3', 'Street 4_3', 'Contact_18', 'Contact phone_18', 'What is the nature of the claim_4'], states: ['Contingent_18', 'Unliquidated_18', 'Disputed_18', 'None of the above apply_18'], no: 605.1, yes: 594.7, column: 685.7, amounts: [595.1, 583.2, 571.9] },
  { page: 5, text: ['Creditors Name_19', 'Number_19', 'Street 1_4', 'Street 2_4', 'Street 3_4', 'Street 4_4', 'Contact_19', 'Contact phone_19', 'What is the nature of the claim_5'], states: ['Contingent_19', 'Unliquidated_19', 'Disputed_19', 'None of the above apply_19'], no: 444.5, yes: 434, column: 526.8, amounts: [434.4, 422.6, 411.4] },
  { page: 5, text: ['Creditors Name_20', 'Number_20', 'Street 1_5', 'Street 2_5', 'Street 3_5', 'Street 4_5', 'Contact_20', 'Contact phone_20', 'What is the nature of the claim_6'], states: ['Contingent_20', 'Unliquidated_20', 'Disputed_20', 'None of the above apply_20'], no: 279.8, yes: 269.3, column: 368.4, amounts: [269.6, 257.9, 246.6] },
];
const KINDS = { secured: LIEN_KINDS, priority: PRIORITY_KINDS, unsecured: UNSECURED_KINDS };

export function largest104(f: Record<string, string>, bk: BankruptcyData, out: FormValues) {
  const { claims, open } = largestClaims(bk);
  claims.forEach(({ claim: c, deduction, unsecured }, i) => {
    const e = ENTRIES[i];
    const print = (x: number, y: number, text: string) => out.prints.push({ page: e.page, x, y, text, size: 8 });
    const kind = KINDS[c.group as keyof typeof KINDS].find(([v]) => v === c.d.kind);
    const nature = kind && kind[0] !== 'other' ? kind[1] : c.kindText;
    const a = c.address;
    [c.name, a.street, '', a.city, a.state, a.zip, c.d.contact, c.d.contactPhone, c.group === 'secured' ? `Deficiency: ${c.collateral || nature}` : nature].forEach((value, n) => {
      if (value) {
        out.values.set(e.text[n], value);
        out.labels.set(e.text[n], `Claim ${i + 1}: ${['name', 'street', '', 'city', 'state', 'ZIP code', 'contact', 'telephone of the contact', 'nature of the claim'][n]}`);
      }
    });
    if (!a.complete) open.push(`${c.name}: complete mailing address`);
    if (!c.d.contact || !c.d.contactPhone) open.push(`${c.name}: contact and its telephone`);
    const states = ['contingent', 'unliquidated', 'disputed'];
    states.forEach((k, n) => c.d[k] === 'yes' && out.values.set(e.states[n], true));
    if (states.every((k) => c.d[k] === 'no')) out.values.set(e.states[3], true);
    else if (states.some((k) => !c.d[k])) open.push(`${c.name}: is the claim ${states.filter((k) => !c.d[k]).join(', ')}?`);
    print(479, e.column + 3, unsecured.toFixed(2));
    print(230.6, (c.group === 'secured' ? e.yes : e.no) + 2, 'X');
    if (c.group === 'secured') [c.claim, deduction || 0, unsecured].forEach((value, n) => print(388, e.amounts[n] + 3, value.toFixed(2)));
  });
  out.open.push(...open);
  if (!claims.length) out.open.push('No unsecured claim is saved');
  if (f['complete.D'] !== 'yes' || f['complete.EF'] !== 'yes') out.open.push('Confirm that all claims are entered, or a larger claim may be missing');
}

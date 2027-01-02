/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * A blank USCIS form read once: its fields, which shared answer each one prints, and a question for every other field,
 * worded with the description the agency itself gives the field for screen readers.
 */

import type { FieldValue } from './form-filler.js';
import { formFields, openForm } from './form-filler.js';
import { IMMIGRATION_FIELDS } from './immigration-fields.js';

export interface SheetField {
  /** Full name in the PDF. */
  name: string;
  /** The last part of the name, unique on every form except N-400. */
  seg: string;
  page: number;
  kind: 'text' | 'choice' | 'box';
  box: string;
  readOnly: boolean;
  lines: boolean;
  maxLen: number;
  options: string[];
  tip: string;
  rect: number[];
  /** The blank form shows "0.00000000" here until Adobe Reader adds up. */
  zero?: boolean;
}

export interface FormQuestion {
  /** "<form>/<field>", so an answer belongs to one form only. */
  fact: string;
  group: string;
  label: string;
  page: number;
  /** One of these, each with the box it ticks; a list field has values of its own. */
  options?: Array<[value: string, label: string]>;
  fields: Record<string, string>;
  maxLength: number;
  /** A Social Security number: printed, never saved. */
  private?: true;
}

/** One numbered block of the form's Additional Information page. */
export interface ExtraSlot {
  page: string;
  part: string;
  item: string;
  text: string;
  room: number;
}

export interface FormSheet {
  key: string;
  fields: SheetField[];
  /** Shared fact -> fields that print it. */
  texts: Array<{ fact: string; field: string }>;
  picks: Array<{ fact: string; is: string; field: string }>;
  questions: FormQuestion[];
  extras: ExtraSlot[];
  /** Fields left for the signer. */
  signatures: SheetField[];
  overflow: Overflow[];
}

/** Entries of a list beyond the lines of the form go to its Additional Information page. */
export interface Overflow {
  /** For example "beneficiary.addr". */
  entry: string;
  from: number;
  page: string;
  part: string;
  item: string;
  label: string;
}

/** Finds fields by the last part of their name. A name that is not there, or is there twice, is an error in the map. */
export class FieldMap {
  readonly texts: FormSheet['texts'] = [];
  readonly picks: FormSheet['picks'] = [];
  readonly overflow: Overflow[] = [];
  readonly left = new Set<string>();
  constructor(private key: string, private fields: SheetField[]) {}

  /** "12:StartDate_1[0]" looks on page 12 only. Without [n] the first one is meant. */
  private one(at: string): SheetField {
    const [, page, seg] = /^(?:(\d+):)?(.+)$/.exec(at)!;
    const wanted = seg.endsWith(']') ? seg : `${seg}[0]`;
    const found = this.fields.filter((f) => f.seg === wanted && (!page || f.page === Number(page)));
    if (found.length !== 1) throw new Error(`${this.key}: ${found.length} fields are named ${at}`);
    return found[0];
  }

  /** The fact is printed in each of these fields. */
  t(fact: string, ...at: string[]): this {
    for (const a of at) this.texts.push({ fact, field: this.one(a).name });
    return this;
  }

  /** Family, given and middle name in fields that differ in that word only. */
  name(entry: string, ...at: [family: string, given: string, middle?: string]): this {
    ['family', 'given', 'middle'].forEach((p, i) => at[i] && this.t(`${entry}.${p}`, at[i]!));
    return this;
  }

  /** Every field of an address whose name starts this way. `only` leaves out other fields that start the same. */
  addr(entry: string, pattern: RegExp, page?: number, skip?: RegExp): this {
    const parts: Array<[string, RegExp]> = [
      ['careOf', /in_?care|careof|_co\[/i], ['country', /country/i], ['province', /province/i], ['postal', /postal/i], ['zip', /zip/i], ['unit', /apt|number\[|unitnum|_Number/i],
      ['street', /street/i], ['city', /city|town/i], ['state', /state/i],
    ];
    let count = 0;
    for (const f of this.fields) {
      if (!pattern.test(f.seg) || (page && f.page !== page) || skip?.test(f.seg)) continue;
      if (f.kind === 'box') {
        // The description comes first: on page 5 of Form I-765 the box printed "Flr." exports "STE".
        const unit = UNITS[/\b(apartment|suite|floor)\b[^a-z]*(?:\([a-z ]+\))?\W*$/i.exec(f.tip)?.[1].toLowerCase() || f.box.trim().toLowerCase()];
        if (unit) this.picks.push({ fact: `${entry}.unitType`, is: unit, field: f.name }), count++;
        continue;
      }
      const rest = f.seg.replace(pattern, '_');
      // "StreetNumberName" holds both words; the unit is the field that names no street.
      const part = /street/i.test(rest) ? 'street' : parts.find(([, r]) => r.test(rest))?.[0];
      if (part) this.texts.push({ fact: `${entry}.${part}`, field: f.name }), count++;
    }
    if (count < 4) throw new Error(`${this.key}: no address ${pattern} (${count})`);
    return this;
  }

  /** One of several boxes: the answer -> what the PDF calls that box. */
  pick(fact: string, at: string, boxes: Record<string, string>): this {
    const [, page, stem] = /^(?:(\d+):)?(.+)$/.exec(at)!;
    for (const [is, box] of Object.entries(boxes)) {
      const found = this.fields.filter((f) => f.kind === 'box' && f.seg.replace(/\[\d+\]$/, '') === stem && f.box.trim() === box && (!page || f.page === Number(page)));
      if (found.length !== 1) throw new Error(`${this.key}: ${found.length} boxes ${at} = ${box}`);
      this.picks.push({ fact, is, field: found[0].name });
    }
    return this;
  }

  /** Ticks this box when the fact says so. */
  box(fact: string, is: string, at: string): this {
    this.picks.push({ fact, is, field: this.one(at).name });
    return this;
  }

  /** The field of this kind on the same line of the page as another field. */
  beside(fact: string, pattern: RegExp, at: string): this {
    const middle = (f: SheetField) => (f.rect[1] + f.rect[3]) / 2;
    const anchor = this.one(at);
    const near = this.fields.filter((f) => f.page === anchor.page && pattern.test(f.seg) && Math.abs(middle(f) - middle(anchor)) < 9);
    if (near.length !== 1) throw new Error(`${this.key}: ${near.length} fields beside ${at}`);
    this.texts.push({ fact, field: near[0].name });
    return this;
  }

  /** The box whose description says this, where the PDF names all boxes alike. */
  saying(fact: string, is: string, stem: string, words: RegExp): this {
    const found = this.fields.filter((f) => f.kind === 'box' && f.seg.startsWith(`${stem}[`) && words.test(f.tip));
    if (found.length !== 1) throw new Error(`${this.key}: ${found.length} boxes say ${words}`);
    this.picks.push({ fact, is, field: found[0].name });
    return this;
  }

  /** The signer's number and name, which the form repeats on later pages. */
  again(fact: string, pattern: RegExp): this {
    const found = this.fields.filter((f) => pattern.test(f.seg));
    if (!found.length) throw new Error(`${this.key}: no fields ${pattern}`);
    for (const f of found) this.texts.push({ fact, field: f.name });
    return this;
  }

  more(entry: string, from: number, label: string, page: string, part: string, item: string): this {
    this.overflow.push({ entry, from, label, page, part, item });
    return this;
  }
}

/** What the page says where the hidden description of a box is cut short, or belongs to another question. Read from the forms. */
const PRINTED: Record<string, { label?: string; boxes?: string[]; names?: Record<string, string> }> = {
  'i-485/Pt2Line11_CB': {
    label: '10. When I last arrived in the United States',
    boxes: ['I was inspected at a port of entry and admitted', 'I was inspected at a port of entry and paroled', 'I came into the United States without admission or parole', 'Other'],
  },
  'i-129/P3Line1_Checkbox': { label: '1. The beneficiaries of this petition are', names: { yes: 'Named', no: 'Unnamed (H-2A or H-2B petitions only)' } },
  'i-129/P4Line8': { label: '8. Did you indicate you were filing a new petition in Part 2?', boxes: ['Yes', 'No'] },
  'i-129/ClassHLine5b_PassportorTravDoc[0]': { label: '5. Passport or travel document used at the time of H-1B registration: number' },
  'i-129/ClassHLine5b_CountryOfIssuance[0]': { label: '5. Passport or travel document used at the time of H-1B registration: country of issuance' },
  'i-129/ClassHLine5b_ExpDate[0]': { label: '5. Passport or travel document used at the time of H-1B registration: expiration date' },
  'i-129/HSec3Line1b': { label: 'H Classification Supplement, Section 3. 2. Will the training benefit the beneficiary in pursuing a career abroad?' },
  'i-129/SupHLine5#2': { label: '5. Are you requesting a restarting of the 3-year maximum period of stay limit in H-2A/H-2B status for any of your named beneficiaries because they were absent from the United States for an uninterrupted period of at least 60 days?' },
  'i-129/SupHLine8a': { label: '8. Did any of the H-2A/H-2B workers that you are requesting pay a prohibited fee related to the employment, or do they have an agreement to pay such a fee at a later date?' },
  'i-129/SupHLine16': { label: '16. Within the last 3 years, have you been the subject of a final USCIS denial or revocation decision on a prior H-2A or H-2B petition that included a finding of fraud or willful misrepresentation of a material fact?' },
  'i-129/SupHLine17': { label: '17. Within the last 3 years, have you been the subject of a final USCIS decision revoking the approval of a prior petition with one of the findings listed in Item Number 17?' },
  'i-129/SupHLine19': { label: '19. Within the last 3 years, have you been the subject of any other final administrative or judicial determination finding a violation of employment-related laws or regulations, including health and safety?' },
  'i-129/SupHLine20': { label: '20. The petitioner and each employer consent to allow Government access to all sites where the labor is performed and to housing sites for H-2A workers.' },
  'i-129/SupHLine21': { label: '21. The petitioner agrees to notify DHS within 2 workdays of the events listed in Item Number 21.' },
  'i-129/H1BSec2Line9': { label: '9. Do you currently employ a total of 25 or fewer full-time equivalent employees in the United States, including all affiliates or subsidiaries?', boxes: ['No', 'Yes'] },
  'i-129/LSec1Line12': { label: 'L Classification Supplement, Section 1. 12. Is the beneficiary coming to the United States to open a new office?' },
  'i-129/LSec1Line13a': { label: 'L Classification Supplement, Section 1. 13.a. If you are seeking L-1B specialized knowledge status: will the beneficiary be stationed primarily offsite (at the worksite of an employer other than the petitioner or its affiliate, subsidiary, or parent)?' },
  'i-129/OandPSuppLine8': { label: 'O and P Classifications Supplement, Section 1. 9. Is the required consultation or written advisory opinion being submitted with this petition?', boxes: ['No, copy of request attached', 'Yes', 'Not applicable'] },
  'i-129/R1Sec1Line7a': { label: 'R-1 Classification Supplement, Section 1. 7. The petitioner is willing and able to provide salaried or non-salaried compensation to the beneficiary.', boxes: ['Yes', 'No'] },
  'i-129/R1Sec1Line10a': { label: 'R-1 Classification Supplement, Section 1. 10. The offered position requires at least 20 hours of work per week.', boxes: ['Yes', 'No'] },
  'i-140/Pt7ItemNumber6_Checkbox': { label: 'Person One. 6. Is he or she applying for a visa abroad?' },
  'i-140/Pt7ItemNumber11_Checkbox': { label: 'Person Two. 11. Is he or she applying for adjustment of status?' },
  'i-140/Pt7ItemNumber12_Checkbox': { label: 'Person Two. 12. Is he or she applying for a visa abroad?' },
  'i-539/P3_checkbox1': { label: '3. Is this application based on a separate petition or application to provide your spouse, child, or parent an extension or change of status?', boxes: ['No', 'Yes, filed with this Form I-539', 'Yes, filed previously and pending with USCIS'] },
  'i-539/P4_checkbox19': { label: '14. Have you EVER been employed in the United States since last admitted or granted an extension or change of status?', boxes: ['No', 'Yes'] },
  'n-400/P5_Line6a_WhenB': { label: '6.a. When did your current spouse become a U.S. citizen?', boxes: ['By birth in the United States', 'Other'] },
  'n-400/P11_5b': { label: '5.b. Have you EVER advocated, or been a member of, involved in, or in any way associated with any group anywhere in the world that advocated, any of what Item Number 5.b. lists (opposition to all organized government, and so on)?' },
  'n-400/P11_Line8a': { label: '8.a. Have you EVER served in, been a member of, assisted (helped), or participated in any military or police unit?' },
  'n-400/P11_Line8b': { label: '8.b. Have you EVER served in, been a member of, assisted (helped), or participated in any armed group (a group that carries weapons)?' },
  'n-400/P11_Line9': { label: '9. Have you EVER worked, volunteered, or otherwise served in a place where people were detained (forced to stay), for example a prison, jail, prison camp, detention facility, or labor camp?' },
  'n-400/P11_Line26b': { label: '26.b. If you answered “Yes” to Item Number 26.a., are you scheduled to deploy outside the United States, including to a vessel, within the next 3 months?' },
  'n-400/P11_Line26d': { label: '26.d. If you answered “No” to Item Number 26.a., are you a former U.S. military service member who is currently residing outside of the U.S.?' },
  'i-589/CheckBox27': { label: 'Part A.II. 13. Child 2. Is this child in the U.S.? (Yes: complete Blocks 14 to 21.)' },
  'i-589/CheckBox37': { label: 'Part A.II. 13. Child 3. Is this child in the U.S.? (Yes: complete Blocks 14 to 21.)' },
  'i-589/ckboxyn3a': { label: 'Part B. 3.A. Have you or your family members ever belonged to or been associated with any organizations or groups in your home country?' },
  'i-918/P3_5b_chbxyes': { label: '5.b. Have you EVER committed, planned, threatened, or solicited funds for: seizing or detaining, and threatening to kill, injure, or continue to detain, another person in order to compel a third person to do or abstain from doing any act?' },
  'i-918/P3_6c_chbxyes': { label: '6.c. Have you EVER been a member of, or provided support to, a group that engaged in: seizing or detaining another person in order to compel a third person to do or abstain from doing any act?' },
  'i-918/P3_9_chbxyes': { label: '9. Have you EVER ordered, incited, called for, committed, assisted, helped with, or otherwise participated in the persecution of any person because of race, religion, nationality, membership in a particular social group, or political opinion?' },
  'i-918/P3_14b_chbxyes': { label: '14.b. Have you EVER been a member of, assisted in, or participated in any group, unit, or organization of any kind in which you or other persons used any type of weapon against any person or threatened to do so?' },
  'i-918/P3_14c_chbxyes': { label: '14.c. Have you EVER assisted or participated in selling or providing weapons to any person who to your knowledge used them against another person, or in transporting weapons to any such person?' },
  'i-918/P7_Line7_Extend': { label: '7.b. I am an attorney or accredited representative and my representation of the petitioner', boxes: ['Does not extend beyond the preparation of this petition', 'Extends beyond the preparation of this petition'] },
  'i-360/Pt13Line7b_extends': { label: '7.b. I am an attorney or accredited representative and my representation of the petitioner', boxes: ['Does not extend beyond the preparation of this petition', 'Extends beyond the preparation of this petition'] },
  'i-360/Pt8Line3b_Checkbox': { label: '3.B. You are not residing in the court-ordered placement because', boxes: ['You were adopted or placed in a permanent guardianship or another permanent living arrangement', 'You aged out of the jurisdiction of the juvenile court', 'Other, explained in Part 15'] },
  'i-485/Pt8Line25_Yes': { label: '25. Have you EVER been ordered punished by a judge or had conditions imposed on you that restrained your liberty (such as a prison sentence, suspended sentence, house arrest, parole, probation, or community service)?' },
  'i-485/Pt8Line28_Yes': { label: '28. Are you the spouse, son, or daughter of an alien who illicitly trafficked or aided in the trafficking of a controlled substance, and did you obtain, within the last 5 years, any benefit from this activity?' },
  'i-485/Pt8Line51_Yes': { label: '51. Have you EVER served in, been a member of, assisted (helped), or participated in any armed group (a group that carries weapons)?' },
  'i-485/Pt8Line55_Yes': { label: '55. Have you EVER used any person under 15 years of age to take part in hostilities, or attempted or worked with others to do so?' },
  'i-485/Pt9Line78a_Yes': { label: '76.a. Since April 1, 1997, have you EVER reentered or attempted to reenter the United States without being inspected and admitted or paroled after having been unlawfully present for more than one year in the aggregate?' },
  'i-129/P2Checkbox4': { names: { 'P2Checkbox4[0]': 'a. Notify the office in Part 4 so each beneficiary can obtain a visa or be admitted', 'P2Checkbox4[1]': 'b. Change the status and extend the stay of each beneficiary, now in the United States in another status', 'P2Checkbox4[2]': 'c. Extend the stay of each beneficiary, who now holds this status', 'P2Checkbox4[3]': 'd. Amend the stay of each beneficiary, who now holds this status', 'P2Checkbox4[4]': 'e. Extend the status of a nonimmigrant classification based on a free trade agreement', 'P2Checkbox4[5]': 'f. Change status to a nonimmigrant classification based on a free trade agreement' } },
  'i-129/SubHLine4_class': { names: { 'SubHLine4_class[2]': 'H-1B2 Exceptional services relating to a cooperative research and development project (Department of Defense)' } },
  'i-140/prt2PetitionType': { names: { 'prt2PetitionType[0]': 'E. A professional (at a minimum, possessing a bachelor’s degree or a foreign degree equivalent)', 'prt2PetitionType[4]': 'D. A member of the professions holding an advanced degree or an alien of exceptional ability' } },
  'n-400/Part1_Eligibility': { names: { 'Part1_Eligibility[0]': 'VAWA (spouse, former spouse, or child of a U.S. citizen)', 'Part1_Eligibility[1]': 'Spouse of U.S. citizen', 'Part1_Eligibility[2]': 'General provision', 'Part1_Eligibility[3]': 'Military service during period of hostilities', 'Part1_Eligibility[4]': 'At least one year of honorable military service at any time', 'Part1_Eligibility[5]': 'Other reason for filing not listed above', 'Part1_Eligibility[6]': 'Spouse of U.S. citizen in qualified employment outside the United States' } },
  'i-360/Pt2Line1': { names: { 'Pt2Line1[4]': 'Special Immigrant based on employment with the Panama Canal Company, Canal Zone Government, or U.S. Government in the Canal Zone', 'Pt2Line1[9]': 'Special Immigrant Afghanistan or Iraq National who worked with the U.S. Armed Forces as a translator', 'Pt2Line1[13]': 'Special Immigrant Iraq National who was employed by or on behalf of the U.S. Government', 'no': 'Special Immigrant Afghanistan National who was employed by or on behalf of the U.S. Government' } },
  'i-360/Pt6Line7a': { names: { 'Pt6Line7a[5]': 'The father was not in the military and was not a civilian employed abroad' } },
  'i-485/Pt2Line3a_CB': { names: { 'Pt2Line3a_CB[3]': 'Person admitted to the United States as a fiancé(e) or child of a fiancé(e)', 'Pt2Line3a_CB[4]': 'Widow or widower of a U.S. citizen', 'Pt2Line3a_CB[5]': 'Spouse, child, or parent of a deceased U.S. active-duty service member', 'Pt2Line3a_CB[6]': 'Unmarried son or daughter of a U.S. citizen, 21 years of age or older', 'Pt2Line3a_CB[7]': 'Married son or daughter of a U.S. citizen', 'Pt2Line3a_CB[8]': 'Brother or sister of a U.S. citizen', 'Pt2Line3a_CB[9]': 'Spouse of a lawful permanent resident', 'Pt2Line3a_CB[10]': 'Unmarried child under 21 of a lawful permanent resident', 'Pt2Line3a_CB[11]': 'Unmarried son or daughter, 21 or older, of a lawful permanent resident', 'Pt2Line3a_CB[12]': 'VAWA self-petitioning spouse', 'Pt2Line3a_CB[13]': 'VAWA self-petitioning child', 'Pt2Line3a_CB[14]': 'VAWA self-petitioning parent' } },
  'i-485/Pt2Line3c_CB': { names: { 'Pt2Line3c_CB[5]': 'Certain U.S. Armed Forces Members (Six and Six program)', 'Pt2Line3c_CB[7]': 'Certain Employee or Former Employee of the U.S. Government Abroad, DS-1884', 'Pt2Line3c_CB[8]': 'Other Religious Worker', 'Pt2Line3c_CB[9]': 'Minister of Religion' } },
  'i-485/Pt9Line56_CB': { names: { 'Pt9Line56_CB[1]': 'Refugee (Form I-590 or Form I-730)', 'Pt9Line56_CB[4]': 'Any category other than INA section 245(m), but in valid U nonimmigrant status', 'Pt9Line56_CB[12]': 'Any category other than INA section 245(l), but with a pending application for, or valid, T nonimmigrant status', 'Pt9Line56_CB[20]': 'American Indian Born in Canada (INA section 289) or the Texas Band of Kickapoo Indians' } },
  'i-485/Pt9Line56_CB#2': { names: { 'Pt9Line56_CB[22]': 'Spouse, Child, or Parent of a U.S. Active-Duty Service Member in the Armed Forces under the National Defense Authorization Act', 'Pt9Line56_CB[23]': 'I do not fall under any of the exempt categories listed above', 'Pt9Line56_CB[24]': 'Syrian National Adjusting Status under Public Law 106-378' } },
  'i-131/P4_Line7a': { names: { 'P4_Line7a[0]': 'To the U.S. address shown in Part 2, Item Number 3', 'P4_Line7a[1]': 'To a U.S. Embassy, U.S. Consulate, USCIS international field office, or DHS office abroad' } },
};

/** Boxes whose name and description belong to another question or to the other answer, by where they stand on the page. */
const MEANT: Record<string, [question: string, answer: 'yes' | 'no']> = {
  'i-129/HSec3Line1b_Yes[0]': ['HSec3Line1b', 'yes'], 'i-129/HSec3Line1b_No[0]': ['HSec3Line1b', 'no'],
  'i-129/LSec1Line12_Yes[0]': ['LSec1Line12', 'yes'], 'i-129/LSec1Line12_No[0]': ['LSec1Line12', 'no'],
  'i-129/LSec1Line12[1]': ['LSec1Line13a', 'yes'], 'i-129/LSec1Line12[0]': ['LSec1Line13a', 'no'],
};

/** Filled in by the officer or the judge, or a button of the PDF: nothing the firm answers. */
const NOT_OURS: Record<string, RegExp> = {
  'i-140': /^Button1\[/, 'n-400': /^(?:Button1|Part17USCISOfficer)\[/,
  'i-918supb': /^(?:Part2_|Pt2Line1_CertifyingAgency|Pt2Line2c_|Pt2Line3_|Pt2Line5_|StreetNumberName|AptSteFlrNumber|CityTown|P3_Line4c_Unit|Part5_|Part6_|P5_Line4_faxNumber|Pt1Line13_ApplicantSignature)/,
  'i-589': /^(?:TextField8\[0|TextField9\[0|DateTimeField2\[[3-6]|TextField22\[|TextField2[67]\[|DateTimeField(?:49|50)\[|CheckBox32\[|PG_CheckBox\[|TextField28\[0|TextField30\[0)/,
};

const UNITS: Record<string, string | undefined> = { apartment: 'apt', suite: 'ste', floor: 'flr', apt: 'apt', ste: 'ste', flr: 'flr' };

const clean = (tip: string): string => tip.replace(/\s+/g, ' ').trim();
const NOT_ASKED = /barcode|PDF417|#pageSet/i;

/** The wording of a field without the headings and the typing instructions around it. */
function labelOf(tip: string): string {
  const label = clean(tip)
    .replace(/Enter (?:the )?(?:date )?as (?:a )?(?:2|two|m ?m)[- ]?(?:digit|\/).*$/i, '')
    .replace(/Enter the 2-digit month.*$/i, '')
    .replace(/This is a drop-?down.*$/i, '')
    .replace(/\(?m ?m ?\/ ?d ?d ?\/ ?y ?y ?y ?y\)?/gi, '')
    .replace(/^Part \d+\. ?[^.]{3,140}\.\s*(?=\S)/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (label.length <= 300) return label;
  // The end names the field; what stands before it is an instruction for the whole block.
  const parts = label.split(/(?<=[.?:)]) (?=[A-Z0-9])/);
  let tail = parts.pop()!;
  while (parts.length && tail.length + parts[parts.length - 1].length < 300) tail = `${parts.pop()} ${tail}`;
  return tail;
}

/** What one box of several stands for. */
const meaningOf = (label: string): string => (/(?:^|[.?:)”"] ?|\b)(?:Select|Check)(?: this box)?(?: if| for)?:? (?!only|all|one)([^.?]{1,140})[.?]?\s*$/i.exec(label)?.[1] || label.split(/(?<=[.?]) (?=[A-Z])/).pop()!).trim().replace(/\.$/, '');

/** "Yes" or "No" as the description of the box, its name or its value has it; empty when the box says something else. */
function saidBy(f: SheetField): string {
  const label = labelOf(clean(f.tip)) || f.seg.replace(/\[\d+\]$/, '').replace(/_/g, ' ');
  const named = /_?(yes|no)\[\d+\]$/i.exec(f.seg)?.[1];
  return (/^(yes|no)\b/i.exec(meaningOf(label))?.[1] || (/\b(?:select|check) [a-z]/i.test(label) && !/select (?:yes|no|only|one)/i.test(label) ? '' : named || (/^(y|yes)$/i.test(f.box) ? 'yes' : /^(n|no)$/i.test(f.box) ? 'no' : ''))).toLowerCase();
}

/** The description of a box that ends with the question itself; others end with a note about the answer. */
const asks = (label: string): number => (/\?\s*(?:Select|Check)?\s*(?:Yes|No)\.?\s*$/i.test(label) ? 1 : 0);

function questionsOf(key: string, fields: SheetField[], used: Set<string>): FormQuestion[] {
  const repeated = new Set(fields.map((f) => f.seg).filter((s, i, all) => all.indexOf(s) !== i));
  // Some PDFs describe the Yes and the No box of a question with the same word, or with a note only. What the two boxes
  // export, Y and N, then tells them apart.
  const confused = new Set<string>();
  for (const yes of fields.filter((f) => f.kind === 'box' && /^(?:y|yes)$/i.test(f.box.trim()))) {
    const stem = (f: SheetField) => f.seg.replace(/\[\d+\]$/, '');
    const twins = fields.filter((f) => f.kind === 'box' && f.page === yes.page && stem(f) === stem(yes));
    const no = twins.find((f) => /^(?:n|no)$/i.test(f.box.trim()));
    if (twins.length === 2 && no && saidBy(yes) && saidBy(yes) === saidBy(no)) confused.add(yes.name).add(no.name);
  }
  const out: FormQuestion[] = [];
  const byStem = new Map<string, FormQuestion>();
  let group = '';
  let item = '';
  for (const f of fields) {
    const tip = clean(f.tip);
    const part = /^Part (\d+)\. ?([A-Z][^.]{3,110})/.exec(tip);
    if (part) group = `Part ${part[1]}. ${part[2].replace(/\s*\($/, '').replace(/\s*\(.*$/, '').trim()}`;
    const number = [...labelOf(tip).matchAll(/(?:^|[.)]\s+)(\d{1,2})\. ?(?:([A-Za-z])\.)?/g)].pop();
    if (number) item = `${number[1]}${number[2] ? `.${number[2]}` : ''}`;
    if (used.has(f.name) || NOT_OURS[key]?.test(f.seg)) continue;
    const label = labelOf(tip) || f.seg.replace(/\[\d+\]$/, '').replace(/_/g, ' ');
    const own = repeated.has(f.seg) ? `p${f.page}.${f.seg}` : f.seg;
    const base = { group: group || `Page ${f.page}`, page: f.page };
    const shown = item && !new RegExp(`(^|\\s)${item.split('.')[0]}\\.`).test(label) ? `${item}. ${label}` : label;
    if (f.kind !== 'box') {
      out.push({ ...base, fact: `${key}/${own}`, label: shown, fields: { '': f.name }, maxLength: f.maxLen || 2000, ...(f.kind === 'choice' ? { options: f.options.map((o): [string, string] => [o, o]) } : {}) });
      continue;
    }
    // Yes and No, or one of several: the boxes share a name and differ in its number.
    const yesNo = /_?(yes|no)(\[\d+\])$/i.exec(own);
    const meant = MEANT[`${key}/${f.seg}`];
    const stem = (meant ? meant[0] : yesNo ? own.slice(0, yesNo.index) : own.replace(/\[\d+\]$/, '')) + `@${f.page}`;
    const many = /all (?:that apply|applicable)/i.test(tip) || (byStem.get(stem)?.label || '').match(/all (?:that apply|applicable)/i);
    const meaning = meaningOf(label);
    const says = meant ? meant[1] : confused.has(f.name) ? (/^y/i.test(f.box.trim()) ? 'yes' : 'no') : saidBy(f);
    const value = says || own;
    const named = (v: string) => (/^(yes|no)$/.test(v) ? v[0].toUpperCase() + v.slice(1) : meaning);
    const before = byStem.get(stem);
    if (before && !many && !before.fields[value]) {
      before.fields[value] = f.name;
      before.options!.push([value, named(value)]);
      if (asks(label) > asks(before.label) || (asks(label) === asks(before.label) && labelOf(tip).length > before.label.length && /\?/.test(label))) before.label = shown;
      continue;
    }
    const q: FormQuestion = { ...base, fact: `${key}/${many ? own : stem.replace(/@\d+$/, '')}${before && !many ? `#${f.page}` : ''}`, label: shown, fields: { [value]: f.name }, options: [[value, named(value)]], maxLength: 120 };
    out.push(q);
    if (!before || many) byStem.set(stem, q);
  }
  for (const q of out) {
    const printed = PRINTED[q.fact];
    if (printed) {
      q.label = printed.label || q.label;
      if (printed.names) q.options = q.options!.map(([v, shown]) => [v, printed.names![v] || shown]);
      if (printed.boxes) q.options = q.options!.map(([v], i) => [v, printed.boxes![i]]);
    } else if (q.options?.length === 2 && q.options.some(([, shown]) => /^(?:yes|no)$/i.test(shown))) {
      // The other box carries a note to the signer ("If yes, proceed to Part 9"): it is the other answer.
      const settled = q.options.find(([, shown]) => /^(?:yes|no)$/i.test(shown))!;
      q.options = q.options.map((o) => (o === settled ? o : [o[0], /^yes$/i.test(settled[1]) ? 'No' : 'Yes']));
    }
    // A box that stands alone is ticked or not.
    if (q.options?.length === 1 && Object.keys(q.fields).length === 1 && !q.fields['']) {
      const field = Object.values(q.fields)[0];
      q.fields = { tick: field };
      q.options = [['tick', 'Tick this box']];
    }
  }
  const seen = new Map<string, number>();
  for (const q of out) {
    if (!q.options && /social security n/i.test(q.label)) q.private = true;
    const n = (seen.get(q.fact) || 0) + 1;
    seen.set(q.fact, n);
    if (n > 1) q.fact += `#${n}`;
  }
  return out;
}

function extrasOf(fields: SheetField[]): { slots: ExtraSlot[]; used: string[] } {
  const slots: ExtraSlot[] = [];
  const numbers = fields.filter((f) => f.kind === 'text' && /page_?number/i.test(f.seg + f.tip.slice(-60).replace(/ /g, '')) && f.maxLen > 0 && f.maxLen <= 4);
  for (const p of numbers) {
    const middle = (f: SheetField) => (f.rect[1] + f.rect[3]) / 2;
    const row = fields.filter((f) => f.page === p.page && f.kind === 'text' && Math.abs(middle(f) - middle(p)) < 8 && f.rect[0] > p.rect[0] && f.rect[0] - p.rect[0] < 230 && f.maxLen > 0 && f.maxLen <= 8).sort((a, b) => a.rect[0] - b.rect[0]);
    const text = fields
      .filter((f) => f.page === p.page && f.kind === 'text' && f.rect[3] - f.rect[1] > 30 && f.rect[3] < p.rect[3] && f.rect[0] < p.rect[2] + 60 && f.rect[2] > p.rect[0])
      .sort((a, b) => b.rect[3] - a.rect[3])[0];
    if (row.length < 2 || !text) continue;
    const size = Math.floor((text.rect[2] - text.rect[0]) / 5.4) * Math.floor((text.rect[3] - text.rect[1]) / 13);
    slots.push({ page: p.name, part: row[0].name, item: row[1].name, text: text.name, room: text.maxLen ? Math.min(text.maxLen, size) : size });
  }
  return { slots, used: slots.flatMap((s) => [s.page, s.part, s.item, s.text]) };
}

const sheets = new Map<string, Promise<FormSheet>>();

/** Reading a blank takes a second, and a blank never changes while the server runs. */
export function formSheet(key: string, blank: () => Promise<Buffer>): Promise<FormSheet> {
  let sheet = sheets.get(key);
  if (!sheet) {
    sheet = read(key, blank);
    sheets.set(key, sheet);
    sheet.catch(() => sheets.delete(key));
  }
  return sheet;
}

async function read(key: string, blank: () => Promise<Buffer>): Promise<FormSheet> {
  const doc = await openForm(await blank());
  let fields: SheetField[];
  try {
    fields = [...(await formFields(doc))].flatMap(([name, boxes]) =>
      boxes.slice(0, 1).map((a: any): SheetField => ({
        name, seg: name.split('.').pop()!, page: a.page,
        kind: a.checkBox || a.radioButton ? 'box' : a.combo || a.listBox ? 'choice' : 'text',
        box: String(a.exportValue ?? a.buttonValue ?? ''), readOnly: Boolean(a.readOnly), lines: Boolean(a.multiLine), maxLen: a.maxLen || 0,
        options: (a.options || []).map((o: any) => String(o.displayValue).trim()).filter(Boolean), tip: a.alternativeText || '', rect: a.rect,
        zero: /^0\.0{4,}$/.test(String([a.fieldValue].flat()[0] ?? '')),
      }))
    );
  } finally {
    await doc.destroy();
  }
  fields = fields.filter((f) => !NOT_ASKED.test(f.name) && f.rect[2] - f.rect[0] > 2);
  const map = new FieldMap(key, fields);
  IMMIGRATION_FIELDS[key]?.(map);
  const extras = extrasOf(fields);
  // The name and number of the signer are printed again, read-only, at the top of the additional pages.
  const stem = (f: SheetField) => f.seg.replace(/\[\d+\]$/, '');
  for (const f of fields) {
    if (!f.readOnly || f.kind !== 'text' || map.texts.some((t) => t.field === f.name)) continue;
    const first = fields.find((o) => stem(o) === stem(f) && o.page < f.page && !o.readOnly);
    for (const t of first ? map.texts.filter((x) => x.field === first.name && /\.(?:family|given|middle|alienNumber|company)$/.test(x.fact)) : []) map.texts.push({ fact: t.fact, field: f.name });
  }
  const signature = (f: SheetField) => f.kind === 'text' && !map.texts.some((t) => t.field === f.name) && (/signature|DateOfSig/i.test(f.seg) || /^[^.]{0,80}signature[^.]{0,20}\.?(?: Enter .*)?$/i.test(labelOf(f.tip).replace(/^(?:.*\. )?(?=\d{1,2}\.)/, '')));
  const signatures = fields.filter(signature);
  // Text the form fills in by itself, for the office of the agency, or repeats from an earlier page.
  const repeats = fields.filter((f) => f.readOnly && f.kind === 'text' && /read only field|pre-?populate/i.test(f.tip) && !map.texts.some((t) => t.field === f.name));
  const used = new Set([...map.texts.map((t) => t.field), ...map.picks.map((p) => p.field), ...map.left, ...extras.used, ...signatures.map((f) => f.name), ...repeats.map((f) => f.name)]);
  return { key, fields, texts: map.texts, picks: map.picks, questions: questionsOf(key, fields, used), extras: extras.slots, signatures, overflow: map.overflow };
}

/** What one answer to a question of this form puts into the PDF. */
export function answerValue(q: FormQuestion, value: string): [field: string, value: FieldValue] | null {
  if (!q.options || q.fields[''] !== undefined) return [q.fields[''], value];
  return q.fields[value] ? [q.fields[value], true] : null;
}

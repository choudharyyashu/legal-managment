/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * The official blank forms in assets/official-forms and the field of each form that a saved fact belongs in.
 *
 * The files are the unchanged PDFs of uscis.gov and uscourts.gov. To take in a new edition: replace the file, set the
 * edition, FORMS_CHECKED_ON and sha256 here, and run official-forms-mocked.test.ts, which reports every renamed field.
 */

/** The day the editions below were compared with the pages of each agency. */
export const FORMS_CHECKED_ON = { 'pa-imm': '2027-01-02', 'pa-bk': '2026-12-24' };

export interface OfficialForm {
  key: string;
  catalogId: string;
  number: string;
  practiceAreaId: 'pa-imm' | 'pa-bk';
  title: string;
  edition: string;
  /** The agency's own page, where the current edition is shown. */
  page: string;
  note?: string;
  sha256: string;
  /** The agency has named a day from which it accepts only a newer edition than this one. */
  superseded?: { on: string; by: string };
  /** Fact -> the field or fields that print it. USCIS forms have theirs in immigration-fields.ts. */
  fields: Record<string, string | string[]>;
  checks?: Array<{ fact: string; is: string; field: string }>;
  /** Saved entries that fill numbered lines: one slot per line, in order. */
  rows?: Array<{
    list: string;
    slots: Array<Record<string, string>>;
    /** Slots before this one are on a page that a further copy of the form does not repeat. */
    continuation?: number;
  }>;
  /** Carries a full Social Security number: handed out, never stored. */
  confidential?: true;
  /** The court publishes the PDF without fields. */
  flat?: true;
  /** Bankruptcy forms are for individuals unless this says otherwise. */
  debtor?: 'company' | 'any';
}

const numbered = (from: number, to: number, slot: (i: number) => Record<string, string>) => Array.from({ length: to - from + 1 }, (_, i) => slot(from + i));

/** Numbered lines of a form without fields: company-forms.ts prints them. */
const printed = (count: number) => Array.from({ length: count }, () => ({}));

export const OFFICIAL_FORMS: OfficialForm[] = [
  {
    key: 'g-28', catalogId: 'CAT-194', number: 'G-28', practiceAreaId: 'pa-imm',
    title: 'Notice of Entry of Appearance as Attorney or Accredited Representative',
    edition: '09/14/26', page: 'https://www.uscis.gov/g-28',
    note: 'USCIS accepts only the 09/14/26 edition from January 7, 2027. The client fields use the matter client.',
    sha256: '50c1864c8b8a858f4e3f3dfd3a204d55b25400c0b63209bb1fe8856e7ba35efd',
    fields: {},
  },
  {
    key: 'i-130', catalogId: 'CAT-195', number: 'I-130', practiceAreaId: 'pa-imm',
    title: 'Petition for Alien Relative',
    edition: '04/01/24', page: 'https://www.uscis.gov/i-130',
    sha256: '7fc733d4639995d6ad4798f1031464d044bd0da4233caa4ada886e79e762a88f',
    fields: {},
  },
  {
    key: 'i-130a', catalogId: 'CAT-196', number: 'I-130A', practiceAreaId: 'pa-imm',
    title: 'Supplemental Information for Spouse Beneficiary',
    edition: '04/01/24', page: 'https://www.uscis.gov/i-130a',
    note: 'Use this form only when the beneficiary is the spouse of the petitioner.',
    sha256: '1d2b2ca97b28abcd2c7e0d336396218b50d582c66450baddfbfda4ee7e779d18',
    fields: {},
  },
  {
    key: 'i-485', catalogId: 'CAT-197', number: 'I-485', practiceAreaId: 'pa-imm',
    title: 'Application to Register Permanent Residence or Adjust Status',
    edition: '09/18/26', page: 'https://www.uscis.gov/i-485',
    sha256: '796eefb646ae1be6a6bd4c3eb52d0798fb06a209a7ee5317b14cdfcaf10dce18',
    fields: {},
  },
  {
    key: 'i-765', catalogId: 'CAT-198', number: 'I-765', practiceAreaId: 'pa-imm',
    title: 'Application for Employment Authorization',
    edition: '08/21/25', page: 'https://www.uscis.gov/i-765',
    sha256: '9ac0eae287749d4c2dfa0a591f464cc2124c18647c10e999b59484f090e0dc7d',
    fields: {},
  },
  {
    key: 'i-131', catalogId: 'CAT-199', number: 'I-131', practiceAreaId: 'pa-imm',
    title: 'Application for Travel Documents, Parole Documents, and Arrival/Departure Records',
    edition: '04/22/26', page: 'https://www.uscis.gov/i-131',
    sha256: '023a46bcad4055bc1d4d1826ff5345bb612b37d84f0407c43689e03e9cd9da64',
    fields: {},
  },
  {
    key: 'i-864', catalogId: 'CAT-200', number: 'I-864', practiceAreaId: 'pa-imm',
    title: 'Affidavit of Support Under Section 213A of the INA',
    edition: '08/24/26', page: 'https://www.uscis.gov/i-864',
    sha256: 'ddf0b845399ef4ad252468f41820eddf8a726bb982d032bb6fc4a861f2c08130',
    fields: {},
  },
  {
    key: 'i-864a', catalogId: 'CAT-201', number: 'I-864A', practiceAreaId: 'pa-imm',
    title: 'Contract Between Sponsor and Household Member',
    edition: '08/24/26', page: 'https://www.uscis.gov/i-864a',
    sha256: 'c23716c28c02a95c163fa6778334a127fa0c0cb7831aba5edaaea4cdd7823293',
    fields: {},
  },
  {
    key: 'i-129', catalogId: 'CAT-202', number: 'I-129', practiceAreaId: 'pa-imm',
    title: 'Petition for a Nonimmigrant Worker',
    edition: '09/09/26', page: 'https://www.uscis.gov/i-129',
    sha256: '32c309d2585cb2818a3def7975541919b1b4c3e87a7c10823599af954567e8e1',
    fields: {},
  },
  {
    key: 'i-140', catalogId: 'CAT-203', number: 'I-140', practiceAreaId: 'pa-imm',
    title: 'Immigrant Petition for Alien Workers',
    edition: '06/07/24', page: 'https://www.uscis.gov/i-140',
    sha256: 'a3b850b99cf74edf751d0cdffe82dfcd19bfc089eaa29f9ab80765f2b5a08af9',
    fields: {},
  },
  {
    key: 'i-539', catalogId: 'CAT-204', number: 'I-539', practiceAreaId: 'pa-imm',
    title: 'Application to Extend/Change Nonimmigrant Status',
    edition: '08/28/24', page: 'https://www.uscis.gov/i-539',
    sha256: '1bc54433340995d37eaba60f6975ee501f4e4e635e1ff63eee8ad3f9ae1bd81f',
    fields: {},
  },
  {
    key: 'i-539a', catalogId: 'CAT-204', number: 'I-539A', practiceAreaId: 'pa-imm',
    title: 'Supplemental Information for Application to Extend/Change Nonimmigrant Status',
    edition: '08/28/24', page: 'https://www.uscis.gov/i-539',
    note: 'One for each co-applicant, filed with Form I-539.',
    sha256: 'b9e6ebd14072338b642bf5dba080f3532ec2671b7887f3694f417685b5cca885',
    fields: {},
  },
  {
    key: 'i-751', catalogId: 'CAT-205', number: 'I-751', practiceAreaId: 'pa-imm',
    title: 'Petition to Remove Conditions on Residence',
    edition: '04/01/24', page: 'https://www.uscis.gov/i-751',
    sha256: '064f773369f0bda068e3a4fbe1a1c6447a8830cfd6777a8d5a81148be5a36510',
    fields: {},
  },
  {
    key: 'n-400', catalogId: 'CAT-206', number: 'N-400', practiceAreaId: 'pa-imm',
    title: 'Application for Naturalization',
    edition: '01/30/26', page: 'https://www.uscis.gov/n-400',
    note: 'USCIS accepts only the 01/30/26 edition from January 19, 2027.',
    sha256: '83a57768d55a1a4372577e73c6a84e7c320ec138b0870f864f191ab7c8a4faf4',
    fields: {},
  },
  {
    key: 'i-589', catalogId: 'CAT-207', number: 'I-589', practiceAreaId: 'pa-imm',
    title: 'Application for Asylum and for Withholding of Removal',
    edition: '07/28/26', page: 'https://www.uscis.gov/i-589',
    sha256: '0972de7bf892d7bd15d6f790b85b51c8c26da36ff02a8b15c050563060491eff',
    fields: {},
  },
  {
    key: 'i-918', catalogId: 'CAT-208', number: 'I-918', practiceAreaId: 'pa-imm',
    title: 'Petition for U Nonimmigrant Status',
    edition: '01/20/25', page: 'https://www.uscis.gov/i-918',
    note: 'USCIS has said that a new edition is coming soon.',
    sha256: 'd2c19f08b18f2c1679252ea6f9674c7ca7889f727b3ad3ad5ed54776df284042',
    fields: {},
  },
  {
    key: 'i-918supa', catalogId: 'CAT-208', number: 'I-918 Supp. A', practiceAreaId: 'pa-imm',
    title: 'Supplement A, Petition for Qualifying Family Member of U-1 Recipient',
    edition: '01/20/25', page: 'https://www.uscis.gov/i-918',
    note: 'One for each qualifying family member, filed with Form I-918.',
    sha256: 'd6a7bfb53958be03f5fa41c2524d7749cc5c89eade1f2dd36717c478c246d7b7',
    fields: {},
  },
  {
    key: 'i-918supb', catalogId: 'CAT-208', number: 'I-918 Supp. B', practiceAreaId: 'pa-imm',
    title: 'Supplement B, U Nonimmigrant Status Certification',
    edition: '01/20/25', page: 'https://www.uscis.gov/i-918',
    note: 'The certifying agency completes and signs Parts 2 to 6. The firm fills in only the victim’s part.',
    sha256: 'a6e189a543c73013dd57062bcd7bb63c2678453dde985cb9a0b965f8be092460',
    fields: {},
  },
  {
    key: 'i-360', catalogId: 'CAT-209', number: 'I-360', practiceAreaId: 'pa-imm',
    title: 'Petition for Amerasian, Widow(er), or Special Immigrant',
    edition: '01/20/25', page: 'https://www.uscis.gov/i-360',
    note: 'Part 1 stays empty when the matter has no separate petitioner. Some self-petitioners must leave it empty or use a safe address.',
    sha256: 'cbe6fa2e031885452459be4870742dc84b6ec337f7c2696c8f2f94e91fbf4f38',
    fields: {},
  },
  {
    key: 'i-601', catalogId: 'CAT-210', number: 'I-601', practiceAreaId: 'pa-imm',
    title: 'Application for Waiver of Grounds of Inadmissibility',
    edition: '01/20/25', page: 'https://www.uscis.gov/i-601',
    sha256: 'cd90303dc9748151ddfce86f44dc3dbce2effa5d293b99d3f974a303e910da86',
    fields: {},
  },
  {
    key: 'b101', catalogId: 'CAT-159', number: 'B 101', practiceAreaId: 'pa-bk',
    title: 'Voluntary Petition for Individuals Filing for Bankruptcy',
    edition: '12/26', page: 'https://www.uscourts.gov/forms-rules/forms/voluntary-petition-individuals-filing-bankruptcy',
    sha256: '867ce4604177f0acb495b3bfb9e41f36aa4753e2a9c2ca2b69f260d78b00c4a3',
    fields: {
      'case.districtRegion': 'District',
      'case.districtState': 'State',
      'case.number': ['Case number (if known)', 'Case number if known', 'Case number if known_2', 'Case number if known_5', 'Case number if known_6', 'Case number if known_7', 'Case number if known_8', 'Case number if known_9'],
      'debtor.given': ['First name', 'First Name', 'First Name_2', 'First Name_3'],
      'debtor.middle': ['Middle name', 'Middle Name', 'Middle Name_2', 'Middle Name_3'],
      'debtor.family': ['Last name', 'Last Name', 'Last Name_2', 'Last Name_3'],
      'debtor.name': ['Debtor 1', 'Debtor 1_2', 'Debtor 1_3', 'Debtor 1_4'],
      'debtor.streetNumber': 'Number',
      'debtor.streetName': 'Street',
      'debtor.city': 'City',
      'debtor.state': 'State_2',
      'debtor.zip': 'ZIP Code',
      'debtor.county': 'County',
      'attorney.name': 'Printed name',
      'firm.name': 'Firm name',
      'firm.streetNumber': 'Number_7',
      'firm.streetName': 'Street_7',
      'firm.city': '1_3',
      'firm.state': 'State_8',
      'firm.zip': 'ZIP Code_7',
      'attorney.phone': 'Contact phone',
      'attorney.email': 'Email address',
      'attorney.barNumber': 'Bar number',
      'attorney.barState': 'State_9',
    },
    checks: [
      { fact: 'case.chapter', is: '7', field: 'Chapter 7' },
      { fact: 'case.chapter', is: '11', field: 'Chapter 11' },
      { fact: 'case.chapter', is: '12', field: 'Chapter 12' },
      { fact: 'case.chapter', is: '13', field: 'Chapter 13' },
    ],
  },
  {
    key: 'b106ab', catalogId: 'CAT-160', number: 'B 106A/B', practiceAreaId: 'pa-bk',
    title: 'Schedule A/B: Property',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/schedule-a-b-property-individuals',
    sha256: 'be67241975ab52fe8c46495a11e0ad3d565554ad8cc6879283ac17ee38cbe210',
    fields: {
      'debtor.name': 'Debtor 1',
      'case.number': 'Case number',
      'case.district': 'Bankruptcy District Information',
    },
  },
  {
    key: 'b106c', catalogId: 'CAT-161', number: 'B 106C', practiceAreaId: 'pa-bk',
    title: 'Schedule C: The Property You Claim as Exempt',
    edition: '12/26', page: 'https://www.uscourts.gov/forms-rules/forms/schedule-c-property-you-claim-exempt-individuals',
    sha256: 'e15e4a5f13de36399cc267ff02b98bd11c57e7bfca1a8bd57350a990e97d3f42',
    fields: {
      'debtor.name': ['Debtor 1', 'Debtor 1_2'],
      'case.number': ['Case number', 'Case number if known'],
      'case.districtRegion': 'United States Bankruptcy Court for the',
      'case.districtState': 'District of',
    },
    rows: [
      { list: 'exemptions', continuation: 3, slots: [
        { description: 'description', line: 'Schedule AB', value: 'undefined', exempt: 'undefined_2', hasExempt: 'undefined_3', law: '1' },
        { description: 'description_2', line: 'Schedule AB_2', value: 'undefined_4', exempt: 'undefined_5', hasExempt: 'undefined_6', law: '1_2' },
        { description: 'description_3', line: 'Line from', value: 'undefined_9', exempt: 'undefined_10', hasExempt: 'undefined_11', law: '1_3' },
        { description: 'description_4', line: 'Schedule AB_3', value: 'undefined_12', exempt: 'undefined_14', hasExempt: 'undefined_13', law: 'any applicable statutory limit 2' },
        { description: 'description_5', line: 'Schedule AB_4', value: 'undefined_16', exempt: 'undefined_17', hasExempt: 'undefined_18', law: '1_4' },
        { description: 'description_6', line: 'Line from_2', value: 'undefined_19', exempt: 'undefined_20', hasExempt: 'undefined_21', law: '1_5' },
        { description: 'description_7', line: 'Schedule AB_5', value: 'undefined_22', exempt: 'undefined_24', hasExempt: 'undefined_23', law: 'any applicable statutory limit 2_2' },
        { description: 'description_8', line: 'Schedule AB_6', value: 'undefined_26', exempt: 'undefined_27', hasExempt: 'undefined_28', law: '1_6' },
        { description: 'description_9', line: 'Line from_3', value: 'undefined_29', exempt: 'undefined_30', hasExempt: 'undefined_31', law: '1_7' },
        { description: 'description_10', line: 'Schedule AB_7', value: 'undefined_32', exempt: 'undefined_33', hasExempt: 'undefined_34', law: '1_8' },
        { description: 'description_11', line: 'Schedule AB_8', value: 'undefined_35', exempt: 'undefined_36', hasExempt: 'undefined_37', law: '1_9' },
        { description: 'description_12', line: 'Line from_4', value: 'undefined_38', exempt: 'undefined_39', hasExempt: 'undefined_40', law: '1_10' },
        { description: 'description_13', line: 'Schedule AB_9', value: 'undefined_41', exempt: 'undefined_43', hasExempt: 'undefined_42', law: 'any applicable statutory limit 2_4' },
      ] },
    ],
  },
  {
    key: 'b106d', catalogId: 'CAT-162', number: 'B 106D', practiceAreaId: 'pa-bk',
    title: 'Schedule D: Creditors Who Have Claims Secured by Property',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/schedule-d-creditors-who-hold-claims-secured-property-individuals',
    sha256: '0d0a009235bf4c70d5dd89c80616712c8c681537e49f17d7473e7367d608428b',
    fields: {
      'debtor.name': 'Debtor 1',
      'case.number': 'Case number',
      'case.district': 'Bankruptcy District Information',
    },
    rows: [
      { list: 'secured', continuation: 2, slots: [
        { name: 'Creditors Name', street: 'Street', city: '2', state: '3', zip: '4', account: 'account number', claim: 'undefined', collateralValue: 'undefined_2', unsecured: 'undefined_3', collateral: 'As of the date you file the claim is Check all that apply' },
        { name: 'Creditors Name_2', street: 'Street_2', city: '2_2', state: '3_2', zip: '4_2', account: 'account number 2', claim: 'undefined_5', collateralValue: 'undefined_6', unsecured: 'undefined_7', collateral: 'As of the date you file the claim is Check all that apply_2' },
        { name: 'Creditors Name_3', street: 'Street_3', city: '2_3', state: '3_3', zip: '4_3', account: 'account number 3', claim: 'undefined_10', collateralValue: 'undefined_13', unsecured: 'undefined_15', collateral: 'As of the date you file the claim is Check all that apply_3' },
        { name: 'Creditors Name_4', street: 'Street_4', city: '2_4', state: '3_4', zip: '4_4', account: 'account number 4', claim: 'undefined_14', collateralValue: 'undefined_17', unsecured: 'undefined_18', collateral: 'As of the date you file the claim is Check all that apply_4' },
        { name: 'Creditors Name_5', street: 'Street_5', city: '2_5', state: '3_5', zip: '4_5', account: 'account number 5', claim: 'undefined_20', collateralValue: 'undefined_22', unsecured: 'undefined_25', collateral: 'As of the date you file the claim is Check all that apply_5' },
      ] },
    ],
  },
  {
    key: 'b106ef', catalogId: 'CAT-163', number: 'B 106E/F', practiceAreaId: 'pa-bk',
    title: 'Schedule E/F: Creditors Who Have Unsecured Claims',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/schedule-e-f-creditors-who-have-unsecured-claims-individuals',
    sha256: 'a0a30542194b2b4ae3ded124b04b90c43df97df5062bf25690f5d3555060e0d6',
    fields: {
      'debtor.name': 'Debtor 1',
      'case.number': 'Case number',
      'case.district': 'Bankruptcy District Information',
    },
    rows: [
      { list: 'priority', continuation: 2, slots: [
        { name: 'Creditors Name', street: 'Street', city: '2', state: '3', zip: '4', account: 'account number', claim: 'undefined' },
        { name: 'Creditors Name_2', street: 'Street_2', city: '2_2', state: '3_2', zip: '4_2', account: 'account number 2', claim: 'undefined_5' },
        { name: 'Creditors Name_3', street: 'Street_3', city: '2_3', state: '3_3', zip: '4_3', account: 'account number 3', claim: 'undefined_10' },
        { name: 'Creditors Name_4', street: 'Street_4', city: '2_4', state: '3_4', zip: '4_4', account: 'account number 4', claim: 'undefined_14' },
        { name: 'Creditors Name_5', street: 'Street_5', city: '2_5', state: '3_5', zip: '4_5', account: 'account number 5', claim: 'undefined_20' },
      ] },
      { list: 'unsecured', continuation: 3, slots: [
        { name: 'Creditors Name_6', street: 'Street_6', city: 'City 4.1', state: 'State 4.1', zip: 'Zip 4.1', account: 'account number 6', claim: 'Total_26' },
        { name: 'Creditors Name_7', street: 'Street_7', city: 'City 4.2', state: 'State 4.2', zip: 'Zip 4.2', account: 'account number 7', claim: 'Total_27' },
        { name: 'Creditors Name_8', street: 'Street_8', city: 'City 4.3', state: 'State 4.3', zip: 'Zip 4.3', account: 'account number 8', claim: 'Total_28' },
        { name: 'Creditors Name_9', street: 'Street_9', city: 'City 4.4', state: 'State 4.4', zip: 'Zip 4.4', account: 'account number 9', claim: 'Total_29' },
        { name: 'Creditors Name_10', street: 'Street_10', city: 'City 4.5', state: 'State 4.5', zip: 'Zip 4.5', account: 'account number 10', claim: 'Total_30' },
        { name: 'Creditors Name_11', street: 'Street_11', city: 'City 4.6', state: 'State 4.6', zip: 'Zip 4.6', account: 'account number 11', claim: 'Total_31' },
      ] },
      { list: 'notice', continuation: 0, slots: [
        { name: 'Creditors Name_12', street: 'Street_12', city: 'City 5.1', state: 'State 5.1', zip: 'Zip 5.1', account: 'account number 12' },
        { name: 'Creditors Name_13', street: 'Street_13', city: 'City 5.2', state: 'State 5.2', zip: 'Zip 5.2', account: 'account number 13' },
        { name: 'Creditors Name_14', street: 'Street_14', city: 'City 5.3', state: 'State 5.3', zip: 'Zip 5.3', account: 'account number 14' },
        { name: 'Creditors Name_15', street: 'Street_15', city: 'City 5.4', state: 'State 5.4', zip: 'Zip 5.4', account: 'account number 15' },
        { name: 'Creditors Name_16', street: 'Street_16', city: 'City 5.5', state: 'State 5.5', zip: 'Zip 5.5', account: 'account number 16' },
        { name: 'Creditors Name_17', street: 'Street_17', city: 'City 5.6', state: 'State 5.6', zip: 'Zip 5.6', account: 'account number 17' },
        { name: 'Creditors Name_18', street: 'Street_18', city: 'City 5.7', state: 'State 5.7', zip: 'Zip 5.7', account: 'account number 18' },
      ] },
    ],
  },
  {
    key: 'b106g', catalogId: 'CAT-164', number: 'B 106G', practiceAreaId: 'pa-bk',
    title: 'Schedule G: Executory Contracts and Unexpired Leases',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/schedule-g-executory-contracts-and-unexpired-leases-individuals',
    sha256: '61ece0c241f110549349889be12a2ff140a15a8a8b5ba825bac2a5f284849880',
    fields: {
      'debtor.name': 'Debtor 1',
      'case.number': 'Case number',
      'case.district': 'Bankruptcy District Information',
    },
    rows: [
      { list: 'contracts', continuation: 5, slots: numbered(1, 13, (i) => ({ description: `Contact Info 2.${i}`, name: `Company Name 2.${i}`, street: `Street 2.${i}`, city: `City 2.${i}`, state: `State 2.${i}`, zip: `Zip 2.${i}` })) },
    ],
  },
  {
    key: 'b106h', catalogId: 'CAT-165', number: 'B 106H', practiceAreaId: 'pa-bk',
    title: 'Schedule H: Your Codebtors',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/schedule-h-your-codebtors-individuals',
    sha256: 'e20d32f18c2d3f80c75079dc821372ddc1ecfc8be228ad93a636b67a0778bdb8',
    fields: {
      'debtor.name': 'Debtor 1',
      'case.number': 'Case number',
      'case.district': 'Bankruptcy District Information',
    },
    rows: [
      { list: 'codebtors', continuation: 3, slots: numbered(1, 11, (i) => ({ name: `Codebtor Name 3.${i}`, street: `Codebtor Street 3.${i}`, city: `Codebtor City 3.${i}`, state: `Codebtor State 3.${i}`, zip: `Codebtor Zip 3.${i}` })) },
    ],
  },
  {
    key: 'b106i', catalogId: 'CAT-166', number: 'B 106I', practiceAreaId: 'pa-bk',
    title: 'Schedule I: Your Income',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/schedule-i-your-income-individuals',
    sha256: 'd0fbca7a9593220b3b7257844dfc0678d8628bcd818f522840325f6596945a2e',
    fields: {
      'debtor.name': 'Debtor 1',
      'case.number': 'Case number',
      'case.district': 'Bankruptcy District Information',
    },
  },
  {
    key: 'b106j', catalogId: 'CAT-167', number: 'B 106J', practiceAreaId: 'pa-bk',
    title: 'Schedule J: Your Expenses',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/schedule-j-your-expenses-individuals',
    sha256: '60c728d5136442b652942aacceffe11e1b8197dc0dfd4ccdeaf0e60c05f95dff',
    fields: {
      'debtor.name': 'Debtor 1',
      'case.number': 'Case number',
      'case.district': 'Bankruptcy District Information',
    },
  },
  {
    key: 'b106dec', catalogId: 'CAT-174', number: 'B 106Dec', practiceAreaId: 'pa-bk',
    title: 'Declaration About an Individual Debtor\'s Schedules',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/declaration-about-individual-debtors-schedules',
    sha256: '02d5e9fce22e437143779e219ae836b2271a487e6af7788b4c203bab5cb70b5c',
    fields: {
      'debtor.name': 'Debtor 1',
      'case.number': 'Case number',
      'case.district': 'Bankruptcy District Information',
    },
  },
  {
    key: 'b107', catalogId: 'CAT-168', number: 'B 107', practiceAreaId: 'pa-bk',
    title: 'Statement of Financial Affairs for Individuals Filing for Bankruptcy',
    edition: '04/25', page: 'https://www.uscourts.gov/forms-rules/forms/statement-financial-affairs-individuals-filing-bankruptcy',
    sha256: 'efdcb1446328c3cca29b3c2e424c1984a4ca185f79f0f20f43e1271cbdd9ed52',
    fields: {
      'debtor.name': 'Debtor 1',
      'case.number': 'Case number',
      'case.district': 'Bankruptcy District Information',
    },
  },
  {
    key: 'b108', catalogId: 'CAT-169', number: 'B 108', practiceAreaId: 'pa-bk',
    title: 'Statement of Intention for Individuals Filing Under Chapter 7',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/statement-intention-individuals-filing-under-chapter-7',
    note: 'Only for Chapter 7.',
    sha256: 'fe51d222d87f461b8695e3d9b7a061e768b2a75824511d167cfba736ca35e8fe',
    fields: {
      'debtor.name': 'Debtor 1',
      'case.number': 'Case number',
      'case.district': 'Bankruptcy District Information',
    },
    rows: [
      { list: 'secured', continuation: 0, slots: [
        { name: 'Creditors Name 1a', collateral: 'PropertyDescription 1a' },
        { name: 'Creditors Name 1b', collateral: 'PropertyDescription 1b' },
        { name: 'Creditors Name 1c', collateral: 'PropertyDescription 1c' },
        { name: 'Creditors Name 1d', collateral: 'PropertyDescription 1d' },
      ] },
    ],
  },
  {
    key: 'b122a-1', catalogId: 'CAT-170', number: 'B 122A-1', practiceAreaId: 'pa-bk',
    title: 'Chapter 7 Statement of Your Current Monthly Income',
    edition: '12/19', page: 'https://www.uscourts.gov/forms-rules/forms/chapter-7-statement-your-current-monthly-income-0',
    note: 'The income lines and the median are calculated from the means test answers. The attorney decides which figures count.',
    sha256: '555618ee62800998658dbc9ec8c19da24308b8296b6782e4cabc12e9560a11ea',
    fields: {
      'debtor.name': 'Debtor1.Name',
      'case.number': 'Case number1',
      'case.district': 'Bankruptcy District Information',
    },
  },
  {
    key: 'b122a-2', catalogId: 'CAT-170', number: 'B 122A-2', practiceAreaId: 'pa-bk',
    title: 'Chapter 7 Means Test Calculation',
    edition: '04/25', page: 'https://www.uscourts.gov/forms-rules/forms/chapter-7-means-test-calculation-0',
    note: 'Lines 1 to 4 are calculated. The attorney enters the IRS standards and the deductions.',
    sha256: '66881436f178c51443eabb6dd38c52d069f84de8f84f20df7419acd4f3fc14a0',
    fields: {
      'debtor.name': 'Debtor1.Name',
      'case.number': 'Case number1',
      'case.district': 'Bankruptcy District Information',
    },
  },
  {
    key: 'b122b', catalogId: 'CAT-170', number: 'B 122B', practiceAreaId: 'pa-bk',
    title: 'Chapter 11 Statement of Your Current Monthly Income',
    edition: '12/21', page: 'https://www.uscourts.gov/forms-rules/forms/chapter-11-statement-your-current-monthly-income',
    note: 'Individuals in Chapter 11, except under Subchapter V. The court publishes this form without fillable fields, so the income lines are printed on it.', flat: true,
    sha256: '4b586063e5993a95b7843b9e1508f5575c27580452148aaa941d59bfc396af41',
    fields: {},
  },
  {
    key: 'b122c-1', catalogId: 'CAT-170', number: 'B 122C-1', practiceAreaId: 'pa-bk',
    title: 'Chapter 13 Statement of Your Current Monthly Income and Calculation of Commitment Period',
    edition: '10/19', page: 'https://www.uscourts.gov/forms-rules/forms/chapter-13-statement-your-current-monthly-income-and-calculation-commitment-period-0',
    note: 'The income lines, the median and the commitment period are calculated from the means test answers. The attorney decides which figures count.',
    sha256: '97dfdda0e74b33d7c2d8466e6722651766526ca4dcb0ca80d8d4a127b8af0b73',
    fields: {
      'debtor.name': 'Debtor 1',
      'case.number': 'Case number',
      'case.district': 'Bankruptcy District Information',
    },
  },
  {
    key: 'b122c-2', catalogId: 'CAT-170', number: 'B 122C-2', practiceAreaId: 'pa-bk',
    title: 'Chapter 13 Calculation of Your Disposable Income',
    edition: '04/25', page: 'https://www.uscourts.gov/forms-rules/forms/chapter-13-calculation-your-disposable-income-0',
    note: 'Line 39 is calculated. The attorney enters the IRS standards and the deductions.',
    sha256: 'deebacf1bcec0ec80513a1abb10d9bcced9e9b2a020593b789694e1de568f1ec',
    fields: {
      'debtor.name': 'Debtor 1',
      'case.number': 'Case number',
      'case.district': 'Bankruptcy District Information',
    },
  },
  {
    key: 'b106sum', catalogId: 'CAT-159', number: 'B 106Sum', practiceAreaId: 'pa-bk',
    title: 'Summary of Your Assets and Liabilities and Certain Statistical Information',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/a-summary-your-assets-and-liabilities-and-certain-statistical-information-individuals',
    sha256: '8777cd40861b6f2b37bdc591a7ea68eb05bdf02841083702887c6d989ed98443',
    fields: {
      'debtor.name': 'Debtor 1',
      'case.number': 'Case number',
      'case.district': 'Bankruptcy District Information',
    },
  },
  {
    key: 'b106j-2', catalogId: 'CAT-167', number: 'B 106J-2', practiceAreaId: 'pa-bk',
    title: 'Schedule J-2: Expenses for Separate Household of Debtor 2',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/schedule-j-2-expenses-separate-household-debtor-2-individuals',
    note: 'Only when Debtor 2 keeps a separate household.',
    sha256: 'b623816f689e9062ad1a8bbef1f06855b02fedf1cd5a955ca09910469ab93a5b',
    fields: {
      'debtor.name': 'Debtor 1',
      'case.number': 'Case number',
      'case.district': 'Bankruptcy District Information',
    },
  },
  {
    key: 'b121', catalogId: 'CAT-159', number: 'B 121', practiceAreaId: 'pa-bk', confidential: true,
    title: 'Your Statement About Your Social Security Numbers',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/your-statement-about-your-social-security-numbers',
    note: 'Not part of the public case file. It is downloaded only: neither the numbers nor the filled-in PDF are stored.',
    sha256: '8d26040c50d11e04cd8177d1d84e3b90e1d10247e36dac29534064bbfde9adaa',
    fields: {
      'debtor.given': 'Debtor1.First name',
      'debtor.middle': 'Debtor1.Middle name',
      'debtor.family': 'Debtor1.Last name',
      'case.number': 'Case number1',
      'case.district': 'Bankruptcy District Information',
    },
  },
  {
    key: 'b2030', catalogId: 'CAT-159', number: 'B 2030', practiceAreaId: 'pa-bk', flat: true, debtor: 'any',
    title: 'Disclosure of Compensation of Attorney for Debtor',
    edition: '12/25', page: 'https://www.uscourts.gov/forms-rules/forms/disclosure-compensation-attorney-debtor-0',
    note: 'The court publishes this form without fillable fields. The heading and the amounts are printed on it.',
    sha256: 'b1acd2fa61bac496001be594da521d2fbb96af88ca0e81ce45926f06f1fb5d53',
    fields: {},
  },
  {
    key: 'b101a', catalogId: 'CAT-159', number: 'B 101A', practiceAreaId: 'pa-bk', flat: true,
    title: 'Initial Statement About an Eviction Judgment Against You',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/initial-statement-about-eviction-judgment-against-you-individuals',
    note: 'Only when the landlord has an eviction judgment. The court publishes it without fillable fields; the heading and the landlord are printed on it.',
    sha256: 'bf2f72c32c9a49074aa745e01e15b0a95cabdce1aced797e78225353dcc1ae58',
    fields: {},
  },
  {
    key: 'b101b', catalogId: 'CAT-159', number: 'B 101B', practiceAreaId: 'pa-bk',
    title: 'Statement About Payment of an Eviction Judgment Against You',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/statement-about-payment-eviction-judgment-against-you-individuals',
    note: 'Only after Form 101A, within 30 days after filing. The debtor chooses the statement that is true.',
    sha256: '23c03213502d99627980379b9102f405ea32b2b21866bf3978d8b838fb63017d',
    fields: {
      'debtor.name': 'Debtor 1',
      'case.number': 'Case number',
      'case.district': 'Bankruptcy District Information',
    },
  },
  {
    key: 'b103a', catalogId: 'CAT-159', number: 'B 103A', practiceAreaId: 'pa-bk',
    title: 'Application for Individuals to Pay the Filing Fee in Installments',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/application-individuals-pay-filing-fee-installments-0',
    note: 'Only when the fee is paid in installments. Page 2 is the order of the court and stays blank.',
    sha256: '0f25f8fc11c6b562c551c3efdf326672f9dc3c8f9c4ec5cb51ba38651ea6ba5b',
    fields: {
      'debtor.name': 'Debtor 1',
      'case.number': 'Case number',
      'case.district': 'Bankruptcy District Information',
    },
  },
  {
    key: 'b103b', catalogId: 'CAT-159', number: 'B 103B', practiceAreaId: 'pa-bk',
    title: 'Application to Have the Chapter 7 Filing Fee Waived',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/application-have-chapter-7-filing-fee-waived-0',
    note: 'Only for Chapter 7, when a waiver is asked for.',
    sha256: '87ff07050b06f648370a911183ae68daba982706f786d9b32211264e02586ba0',
    fields: {
      'debtor.name': 'Debtor 1',
      'case.number': 'Case number',
      'case.district': 'Bankruptcy District Information',
    },
  },
  {
    key: 'b122a-1supp', catalogId: 'CAT-170', number: 'B 122A-1Supp', practiceAreaId: 'pa-bk',
    title: 'Statement of Exemption from Presumption of Abuse Under § 707(b)(2)',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/statement-exemption-presumption-abuse-under-ss707b2-0',
    note: 'Only with Form 122A-1, when an exemption may apply.',
    sha256: '0ef03a8959740d59e9843ffd8c061b04f0bfe03d4e35409b9c6e7e5ff51df1cc',
    fields: {
      'debtor.name': 'Debtor1.Name',
      'case.number': 'Case number1',
      'case.district': 'Bankruptcy District Information',
    },
  },
  {
    key: 'b113', catalogId: 'CAT-171', number: 'B 113', practiceAreaId: 'pa-bk', flat: true,
    title: 'Chapter 13 Plan',
    edition: '12/17', page: 'https://www.uscourts.gov/forms-rules/forms/chapter-13-plan',
    note: 'The national form, which Utah Local Rule 2083-1(a) requires; the Utah court links to this file. It has no fillable fields, so the plan is printed on it. What does not fit goes to an attachment.',
    sha256: '633e8d822cc749e4e97994cf7b9a0c42958517782635286befab13e97a1bdbd1',
    fields: {},
  },
  {
    key: 'b104', catalogId: 'CAT-163', number: 'B 104', practiceAreaId: 'pa-bk',
    title: 'For Individual Chapter 11 Cases: List of Creditors Who Have the 20 Largest Unsecured Claims Against You and Are Not Insiders',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/individual-chapter-11-cases-list-creditors-who-have-20-largest-unsecured-claims-against-you-who-are',
    note: 'Only in an individual Chapter 11 case. The list is made from the saved claims: the unsecured part, without insiders, largest first.',
    sha256: 'dae66a52f792293d0a5d87a2c7e9a43eb4af4f260e85d8b5271d98149322dc70',
    fields: {
      'debtor.name': 'Debtor 1',
      'case.number': 'Case number',
      'case.district': 'Bankruptcy District Information',
    },
  },
  {
    key: 'b201', catalogId: 'CAT-159', number: 'B 201', practiceAreaId: 'pa-bk', flat: true, debtor: 'company',
    title: 'Voluntary Petition for Non-Individuals Filing for Bankruptcy',
    edition: '11/26', page: 'https://www.uscourts.gov/forms-rules/forms/voluntary-petition-non-individuals-filing-bankruptcy',
    note: 'For a company. The statements, the date and the signature on page 4 are for its authorized representative. The court publishes this form without fillable fields, so the answers are printed on it.',
    sha256: '3437c73d711a36cfbcdd5dcafba34fd85e40b6d4f4c5bf69caa8c54830d0fd96',
    fields: {},
  },
  {
    key: 'b201a', catalogId: 'CAT-159', number: 'B 201A', practiceAreaId: 'pa-bk', flat: true, debtor: 'company',
    title: 'Attachment to Voluntary Petition for Non-Individuals Filing for Bankruptcy Under Chapter 11',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/attachment-voluntary-petition-non-individuals-filing-bankruptcy-under-chapter-11',
    note: 'Only in Chapter 11, when the company files periodic reports with the Securities and Exchange Commission. The court publishes this form without fillable fields, so the answers are printed on it.',
    sha256: '413b14542b095fbaf1c29bc10e87823a99c6bc3c1388f9e0f7ad924b57762fbb',
    fields: {},
  },
  {
    key: 'b202', catalogId: 'CAT-174', number: 'B 202', practiceAreaId: 'pa-bk', flat: true, debtor: 'company',
    title: 'Declaration Under Penalty of Perjury for Non-Individual Debtors',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/declaration-under-penalty-perjury-non-individual-debtors',
    note: 'Signed by a person authorized to act for the company. The court publishes this form without fillable fields, so the answers are printed on it.',
    sha256: 'a4b5a4c972e6e8fafc760125d8e40332afbd4a741b1bb3109778282a54ede855',
    fields: {},
  },
  {
    key: 'b204', catalogId: 'CAT-163', number: 'B 204', practiceAreaId: 'pa-bk', flat: true, debtor: 'company',
    title: 'Chapter 11 or Chapter 9 Cases: List of Creditors Who Have the 20 Largest Unsecured Claims and Are Not Insiders',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/chapter-11-cases-list-creditors-who-have-20-largest-unsecured-claims-against-you-who-are-not',
    note: 'Only in Chapter 11. The list is made from the saved claims: the unsecured part, without insiders, largest first. The court publishes this form without fillable fields, so the answers are printed on it.',
    sha256: '83da5e8355b60a776f24cbd08e1799883f07f5dfd246c05eb092a5594949d9c8',
    fields: {},
  },
  {
    key: 'b206sum', catalogId: 'CAT-159', number: 'B 206Sum', practiceAreaId: 'pa-bk', flat: true, debtor: 'company',
    title: 'Summary of Assets and Liabilities for Non-Individuals',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/a-summary-your-assets-and-liabilities-non-individuals',
    note: 'The court publishes this form without fillable fields, so the answers are printed on it.',
    sha256: '1db4595a98a5c2863e893c3ca6b2ef4b55cdcbcedec531f31c8c602f60975ef4',
    fields: {},
  },
  {
    key: 'b206ab', catalogId: 'CAT-160', number: 'B 206A/B', practiceAreaId: 'pa-bk', flat: true, debtor: 'company',
    title: 'Schedule A/B: Assets, Real and Personal Property (Non-Individuals)',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/schedule-a-b-property-non-individuals',
    note: 'Entries that do not fit are printed on an attachment and counted in the totals. The court publishes this form without fillable fields, so the answers are printed on it.',
    sha256: 'd1e06887cf6246816c8d563538c3e54e1b49cba1283dfea5803ad64ccc608124',
    fields: {},
  },
  {
    key: 'b206d', catalogId: 'CAT-162', number: 'B 206D', practiceAreaId: 'pa-bk', flat: true, debtor: 'company',
    title: 'Schedule D: Creditors Who Have Claims Secured by Property (Non-Individuals)',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/schedule-d-creditors-who-have-claims-secured-property-non-individuals',
    note: 'The court publishes this form without fillable fields, so the answers are printed on it.',
    sha256: 'dff3507e6755542aa7654f53bf4af395d224a30957fcd5b624aae9a6988ef3f5',
    fields: {},
    rows: [{ list: 'secured', slots: printed(4), continuation: 2 }],
  },
  {
    key: 'b206ef', catalogId: 'CAT-163', number: 'B 206E/F', practiceAreaId: 'pa-bk', flat: true, debtor: 'company',
    title: 'Schedule E/F: Creditors Who Have Unsecured Claims (Non-Individuals)',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/schedule-e-f-creditors-who-have-unsecured-claims-non-individuals',
    note: 'The court publishes this form without fillable fields, so the answers are printed on it.',
    sha256: 'b8cf2201a835ea93f89702bbdcbf0a1bca595292289fbcfab874a36cb734d242',
    fields: {},
    rows: [{ list: 'priority', slots: printed(7), continuation: 3 }, { list: 'unsecured', slots: printed(11), continuation: 6 }, { list: 'companyNotice', slots: printed(26), continuation: 12 }],
  },
  {
    key: 'b206g', catalogId: 'CAT-164', number: 'B 206G', practiceAreaId: 'pa-bk', flat: true, debtor: 'company',
    title: 'Schedule G: Executory Contracts and Unexpired Leases (Non-Individuals)',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/schedule-g-executory-contracts-and-unexpired-leases-non-individuals',
    note: 'The court publishes this form without fillable fields, so the answers are printed on it.',
    sha256: '04bdb202417d40a11d8276fe1ac1e50562e3513a7d3f285818698dce04bb1778',
    fields: {},
    rows: [{ list: 'contracts', slots: printed(12), continuation: 5 }],
  },
  {
    key: 'b206h', catalogId: 'CAT-165', number: 'B 206H', practiceAreaId: 'pa-bk', flat: true, debtor: 'company',
    title: 'Schedule H: Codebtors (Non-Individuals)',
    edition: '12/15', page: 'https://www.uscourts.gov/forms-rules/forms/schedule-h-your-codebtors-non-individuals',
    note: 'The court publishes this form without fillable fields, so the answers are printed on it.',
    sha256: '18cbb68c1015627c03737240b1ae8b064e060af0119c1e862c21be28f4fc19df',
    fields: {},
    rows: [{ list: 'codebtors', slots: printed(14), continuation: 6 }],
  },
  {
    key: 'b207', catalogId: 'CAT-168', number: 'B 207', practiceAreaId: 'pa-bk', flat: true, debtor: 'company',
    title: 'Statement of Financial Affairs for Non-Individuals Filing for Bankruptcy',
    edition: '04/25', page: 'https://www.uscourts.gov/forms-rules/forms/statement-financial-affairs-non-individuals-filing-bankruptcy',
    note: 'Entries beyond the lines of the form are printed on an attachment. The court publishes this form without fillable fields, so the answers are printed on it.',
    sha256: '7580cf8871e184414b79063634ab42aeafc64d3397a0bf505ca1df93898fbd63',
    fields: {},
  },
];

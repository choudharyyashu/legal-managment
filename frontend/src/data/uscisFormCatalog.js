// The 20 USCIS forms that the program fills in, and the court form EOIR-42B for reference only.
// filingFee is the paper fee; onlineFee is null when the form is not filed online with USCIS.
// Editions are the same as in backend/src/modules/documents/official-forms/form-library.ts (a backend test checks this).

const USCIS_FEE_SOURCE = {
  label: 'USCIS Form G-1055, edition 11/30/26',
  url: 'https://www.uscis.gov/g-1055',
  checkedOn: 'January 2, 2027',
};
const EOIR_FEE_SOURCE = {
  label: 'EOIR Forms & Fees page',
  url: 'https://www.justice.gov/eoir/eoir-forms',
  checkedOn: 'January 2, 2027',
};

export const USCIS_STANDARD_FORMS = [
  {
    id: 'FORM-I-130',
    code: 'I-130',
    title: 'Petition for Alien Relative',
    agency: 'USCIS',
    category: 'Family-Based Immigrant',
    editionDate: '04/01/24',
    filingFee: 675,
    onlineFee: 625,
    biometricsFee: 0,
    onlineFilingAvailable: true,
    feeNote: '',
    description: 'Establishes qualifying family relationship for immediate relatives and family preference categories.',
    mandatoryAttachments: [
      'Proof of petitioner U.S. citizenship or lawful permanent residence (Passport/Birth Cert/Form I-551)',
      'Proof of bona fide marital relationship or parent-child civil birth record',
      'Passport-style 2x2 color photographs of petitioner and beneficiary',
      'Certified translation affidavit for all non-English foreign records'
    ]
  },
  {
    id: 'FORM-I-485',
    code: 'I-485',
    title: 'Application to Register Permanent Residence or Adjust Status',
    agency: 'USCIS',
    category: 'Adjustment of Status (Green Card)',
    editionDate: '09/18/26',
    filingFee: 1440,
    onlineFee: 1390,
    biometricsFee: 0,
    onlineFilingAvailable: true,
    feeNote: 'Under 14 and filing with a parent: $950 on paper, $900 online. Some categories pay nothing.',
    description: 'Application for foreign nationals physically present in the United States to obtain Lawful Permanent Resident status.',
    mandatoryAttachments: [
      'Copy of Form I-94 Arrival-Departure Record with valid class of admission',
      'Certified copy of applicant birth certificate with English translation',
      'Form I-693 Report of Immigration Medical Examination (Sealed Envelope)',
      'Form I-864 Affidavit of Support with petitioner Federal Tax Transcripts (IRS 1040 / W-2)',
      'Government-issued identity document with photograph'
    ]
  },
  {
    id: 'FORM-I-765',
    code: 'I-765',
    title: 'Application for Employment Authorization (EAD)',
    agency: 'USCIS',
    category: 'Employment Authorization',
    editionDate: '08/21/25',
    filingFee: 520,
    onlineFee: 470,
    biometricsFee: 0,
    onlineFilingAvailable: true,
    feeNote: '$260 when a Form I-485 filed with a fee on or after April 1, 2024 is still pending. TPS, parole and asylum categories have an additional fee under Public Law 119-21. Some categories pay nothing.',
    description: 'Requests work authorization document for eligible adjustment applicants, DACA recipients, or asylum seekers.',
    mandatoryAttachments: [
      'Two identical 2x2 color passport photos taken within 30 days',
      'Copy of Form I-485 filing receipt notice (if filing concurrently or pending adjustment)',
      'Copy of prior Employment Authorization Card (front and back) if previously issued'
    ]
  },
  {
    id: 'FORM-I-131',
    code: 'I-131',
    title: 'Application for Travel Documents (Advance Parole / Reentry Permit)',
    agency: 'USCIS',
    category: 'Travel Authorization',
    editionDate: '04/22/26',
    filingFee: 630,
    onlineFee: 580,
    biometricsFee: 0,
    onlineFilingAvailable: true,
    feeNote: 'Online filing is open only for some categories, such as advance parole with a pending Form I-485; a reentry permit is filed on paper. Some categories pay nothing. Parole can bring an additional fee at the port of entry.',
    description: 'Enables pending adjustment applicants to travel internationally without abandoning their pending green card application.',
    mandatoryAttachments: [
      'Copy of official photo identity document (foreign passport or driver license)',
      'Copy of Form I-485 receipt notice confirming pending adjustment status',
      'Statement outlining emergent or business justification for international travel'
    ]
  },
  {
    id: 'FORM-I-864',
    code: 'I-864',
    title: 'Affidavit of Support Under Section 213A of the INA',
    agency: 'USCIS',
    category: 'Financial Affidavit & Public Charge',
    editionDate: '08/24/26',
    filingFee: 0,
    onlineFee: null,
    biometricsFee: 0,
    onlineFilingAvailable: false,
    feeNote: '',
    description: 'Legally binding contract with U.S. Government establishing that sponsor maintains beneficiary at >= 125% HHS poverty line.',
    mandatoryAttachments: [
      'IRS Tax Return Transcripts for the most recent federal tax year',
      'Form W-2s / 1099s confirming current sustained employment',
      'Proof of sponsor U.S. citizenship or lawful permanent resident status',
      'Evidence of liquid assets if income is below 125% HHS poverty line threshold'
    ]
  },
  {
    id: 'FORM-G-28',
    code: 'G-28',
    title: 'Notice of Entry of Appearance as Attorney or Accredited Representative',
    agency: 'USCIS',
    category: 'Legal Representation',
    editionDate: '09/14/26',
    editionNote: 'The only edition accepted from January 7, 2027.',
    filingFee: 0,
    onlineFee: 0,
    biometricsFee: 0,
    onlineFilingAvailable: true,
    feeNote: '',
    description: 'Notifies Department of Homeland Security that Heugly & Bludworth represents client in immigration proceeding.',
    mandatoryAttachments: [
      'Utah State Bar license confirmation and Bar Number for responsible partner',
      'Original signatures of attorney, petitioner, and foreign national beneficiary'
    ]
  },
  {
    id: 'FORM-N-400',
    code: 'N-400',
    title: 'Application for Naturalization',
    agency: 'USCIS',
    category: 'Citizenship',
    editionDate: '01/30/26',
    editionNote: 'The only edition accepted from January 19, 2027.',
    filingFee: 760,
    onlineFee: 710,
    biometricsFee: 0,
    onlineFilingAvailable: true,
    feeNote: 'Reduced fee with an approved request: $380, on paper. No fee for qualifying military applicants.',
    description: 'Application for lawful permanent residents to naturalize and become United States Citizens.',
    mandatoryAttachments: [
      'Copy of Lawful Permanent Resident card (Form I-551 Green Card)',
      'Proof of marital union (if applying under 3-year expedited spouse rule)',
      'Certified disposition records for any civil citations or traffic violations'
    ]
  },
  {
    id: 'FORM-I-130A',
    code: 'I-130A',
    title: 'Supplemental Information for Spouse Beneficiary',
    agency: 'USCIS',
    category: 'Family-Based Immigrant',
    editionDate: '04/01/24',
    filingFee: 0,
    onlineFee: null,
    biometricsFee: 0,
    onlineFilingAvailable: false,
    feeNote: 'No fee of its own; it goes with Form I-130.',
    description: 'Addresses, parents and employment of a beneficiary who is the spouse of the petitioner.',
    mandatoryAttachments: [
      'No separate evidence; it goes with Form I-130'
    ]
  },
  {
    id: 'FORM-I-864A',
    code: 'I-864A',
    title: 'Contract Between Sponsor and Household Member',
    agency: 'USCIS',
    category: 'Financial Affidavit & Public Charge',
    editionDate: '08/24/26',
    filingFee: 0,
    onlineFee: null,
    biometricsFee: 0,
    onlineFilingAvailable: false,
    feeNote: '',
    description: 'A household member adds their income to the sponsor’s Form I-864.',
    mandatoryAttachments: [
      'Household member’s federal tax return or IRS transcript of the latest tax year',
      'Proof that the household member lives with the sponsor, or of the relationship'
    ]
  },
  {
    id: 'FORM-I-129',
    code: 'I-129',
    title: 'Petition for a Nonimmigrant Worker',
    agency: 'USCIS',
    category: 'Employment-Based Nonimmigrant',
    editionDate: '09/09/26',
    filingFee: 1015,
    onlineFee: 965,
    biometricsFee: 0,
    onlineFilingAvailable: true,
    feeNote: 'For E, TN, H-3, P and Q. Other classes differ: H-1B $780 or $730 online, L $1,385 or $1,335, O $1,055 or $1,005, H-2A and H-2B $530 to $1,090, R $510. Small employers and nonprofits pay less. The Asylum Program Fee ($600, $300 or $0) and fees of the class are added.',
    description: 'An employer asks for a temporary worker. The supplement of the class is part of the form.',
    mandatoryAttachments: [
      'Supplement for the class',
      'Copy of the worker’s passport, Form I-94 and earlier approval notices',
      'Proof of qualifications',
      'For H-1B: certified Labor Condition Application (Department of Labor, separate filing)'
    ]
  },
  {
    id: 'FORM-I-140',
    code: 'I-140',
    title: 'Immigrant Petition for Alien Workers',
    agency: 'USCIS',
    category: 'Employment-Based Immigrant',
    editionDate: '06/07/24',
    filingFee: 715,
    onlineFee: 665,
    biometricsFee: 0,
    onlineFilingAvailable: true,
    feeNote: 'The Asylum Program Fee is added: $600, $300 for a small employer or self-petitioner, $0 for a nonprofit.',
    description: 'An employer or the worker asks for an employment-based immigrant category.',
    mandatoryAttachments: [
      'Labor certification, when the category needs one (Department of Labor, separate filing)',
      'Proof that the employer can pay the wage',
      'Proof of education and experience'
    ]
  },
  {
    id: 'FORM-I-539A',
    code: 'I-539A',
    title: 'Supplemental Information for Application to Extend/Change Nonimmigrant Status',
    agency: 'USCIS',
    category: 'Nonimmigrant Status',
    editionDate: '08/28/24',
    filingFee: 0,
    onlineFee: null,
    biometricsFee: 0,
    onlineFilingAvailable: false,
    feeNote: 'No separate fee; filed with Form I-539.',
    description: 'Information about each co-applicant who asks for the same status as the applicant.',
    mandatoryAttachments: [
      'Copy of the co-applicant’s passport and Form I-94',
      'The co-applicant’s signature in ink and the date'
    ]
  },
  {
    id: 'FORM-I-539',
    code: 'I-539',
    title: 'Application to Extend/Change Nonimmigrant Status',
    agency: 'USCIS',
    category: 'Nonimmigrant Status',
    editionDate: '08/28/24',
    filingFee: 470,
    onlineFee: 420,
    biometricsFee: 0,
    onlineFilingAvailable: true,
    feeNote: 'No fee for A, G, NATO, T and U status and some UN observers.',
    description: 'A visitor, student or other nonimmigrant asks for more time or another status.',
    mandatoryAttachments: [
      'Copy of Form I-94 and passport of each applicant',
      'Proof of funds for the longer stay',
      'Form I-539A for each co-applicant, filled in this program'
    ]
  },
  {
    id: 'FORM-I-751',
    code: 'I-751',
    title: 'Petition to Remove Conditions on Residence',
    agency: 'USCIS',
    category: 'Conditional Residence',
    editionDate: '04/01/24',
    filingFee: 750,
    onlineFee: 700,
    biometricsFee: 0,
    onlineFilingAvailable: true,
    feeNote: 'No fee for a waiver based on battery or extreme cruelty.',
    description: 'A conditional resident asks for the conditions to be removed.',
    mandatoryAttachments: [
      'Copy of both sides of the resident card',
      'Proof that the marriage is genuine, from the wedding until now',
      'For a waiver: the divorce decree or other proof'
    ]
  },
  {
    id: 'FORM-I-589',
    code: 'I-589',
    title: 'Application for Asylum and for Withholding of Removal',
    agency: 'USCIS',
    category: 'Humanitarian / Asylum',
    editionDate: '07/28/26',
    filingFee: 100,
    onlineFee: 100,
    biometricsFee: 0,
    onlineFilingAvailable: true,
    feeNote: 'The $100 is the additional fee of Public Law 119-21 for the principal applicant; USCIS asks for a yearly $105 later. Some class members are exempt.',
    description: 'Asylum before USCIS. In removal proceedings the form goes to the immigration court instead.',
    mandatoryAttachments: [
      'Copies of every passport and travel document',
      'Proof of identity and family relationship',
      'The applicant’s statement and evidence of harm or fear'
    ]
  },
  {
    id: 'FORM-I-918',
    code: 'I-918',
    title: 'Petition for U Nonimmigrant Status',
    agency: 'USCIS',
    category: 'Humanitarian / Victims of Crime',
    editionDate: '01/20/25',
    editionNote: 'USCIS has said that a new edition is coming soon.',
    filingFee: 0,
    onlineFee: null,
    biometricsFee: 0,
    onlineFilingAvailable: false,
    feeNote: '',
    description: 'A victim of a qualifying crime who helps the authorities asks for U status.',
    mandatoryAttachments: [
      'Supplement B, completed and signed by the certifying agency',
      'The petitioner’s signed statement',
      'Supplement A for each family member, filled in this program'
    ]
  },
  {
    id: 'FORM-I-918-SUPP-A',
    code: 'I-918 Supp. A',
    title: 'Supplement A, Petition for Qualifying Family Member of U-1 Recipient',
    agency: 'USCIS',
    category: 'Humanitarian / Victims of Crime',
    editionDate: '01/20/25',
    filingFee: 0,
    onlineFee: null,
    biometricsFee: 0,
    onlineFilingAvailable: false,
    feeNote: 'No separate fee; filed with Form I-918.',
    description: 'A qualifying family member of a victim who asks for U status together with the victim.',
    mandatoryAttachments: [
      'Copy of the family member’s identity document and birth certificate',
      'The family member’s signature in ink and the date'
    ]
  },
  {
    id: 'FORM-I-918-SUPP-B',
    code: 'I-918 Supp. B',
    title: 'Supplement B, U Nonimmigrant Status Certification',
    agency: 'USCIS',
    category: 'Humanitarian / Victims of Crime',
    editionDate: '01/20/25',
    filingFee: 0,
    onlineFee: null,
    biometricsFee: 0,
    onlineFilingAvailable: false,
    feeNote: 'No fee; the certifying agency completes it.',
    description: 'The certifying agency states that the victim has been, is being or is likely to be helpful in the investigation or prosecution.',
    mandatoryAttachments: [
      'Completed and signed by the certifying agency; the firm fills in only the victim’s part',
      'Filed with Form I-918'
    ]
  },
  {
    id: 'FORM-I-360',
    code: 'I-360',
    title: 'Petition for Amerasian, Widow(er), or Special Immigrant',
    agency: 'USCIS',
    category: 'Special Immigrant',
    editionDate: '01/20/25',
    filingFee: 515,
    onlineFee: null,
    biometricsFee: 0,
    onlineFilingAvailable: false,
    feeNote: 'No fee for VAWA self-petitioners, Amerasians and some military and translator cases. A special immigrant juvenile pays only the $250 of Public Law 119-21.',
    description: 'Widows and widowers, religious workers, juveniles, VAWA self-petitioners and other special immigrants.',
    mandatoryAttachments: [
      'Proof for the class that is claimed',
      'For a religious worker: the employer’s attestation in the form',
      'For a juvenile: the order of the juvenile court'
    ]
  },
  {
    id: 'FORM-I-601',
    code: 'I-601',
    title: 'Application for Waiver of Grounds of Inadmissibility',
    agency: 'USCIS',
    category: 'Waiver',
    editionDate: '01/20/25',
    filingFee: 1050,
    onlineFee: null,
    biometricsFee: 0,
    onlineFilingAvailable: false,
    feeNote: 'No fee for some groups, such as VAWA, T and U applicants.',
    description: 'Asks for a waiver of a ground of inadmissibility.',
    mandatoryAttachments: [
      'Proof of the relationship to the qualifying relative',
      'Proof of extreme hardship',
      'Court and medical records for the ground'
    ]
  },
  {
    id: 'FORM-EOIR-42B',
    code: 'EOIR-42B',
    title: 'Application for Cancellation of Removal and Adjustment for Nonpermanent Residents',
    agency: 'EOIR',
    referenceOnly: true,
    category: 'Immigration Court Defense',
    editionDate: 'Revised February 2025',
    feeSource: EOIR_FEE_SOURCE,
    filingFee: 1690,
    onlineFee: null,
    biometricsFee: 30,
    onlineFilingAvailable: false,
    feeNote: 'Court fee, paid through the EOIR Payment Portal. Biometrics are charged for each person. Registered users can file it in the ECAS Case Portal.',
    description: 'Defense against deportation before Executive Office for Immigration Review (EOIR) Immigration Judges.',
    mandatoryAttachments: [
      'Proof of 10 years continuous physical presence in the United States prior to NTA',
      'Evidence of qualifying U.S. Citizen or LPR spouse, parent, or child',
      'Documentation of exceptional and extremely unusual hardship to qualifying relatives'
    ]
  }
];

export const getFormByCode = (code) => USCIS_STANDARD_FORMS.find(f => f.code === code);

export const feeSourceOf = (form) => form?.feeSource || USCIS_FEE_SOURCE;

const dollars = (amount) => `$${amount.toLocaleString('en-US')}`;

/** For example "$675 on paper, $625 online". */
export const describeFee = (form) => {
  if (!form) return '';
  const biometrics = form.biometricsFee > 0 ? ` + ${dollars(form.biometricsFee)} biometrics` : '';
  if (!form.filingFee) return `No fee ($0)${biometrics}`;
  if (form.onlineFee === null) return `${dollars(form.filingFee)}${biometrics}`;
  return `${dollars(form.filingFee)} on paper, ${dollars(form.onlineFee)} online${biometrics}`;
};

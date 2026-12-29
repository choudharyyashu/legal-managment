/**
 * Layout of the 300 catalog templates (version 2.1).
 *
 * Source: the `fields` list each document has in document-automation-catalog.json and its entry in catalog-specs.ts.
 * Every listed field becomes a labelled line, filled from a matter record where the software holds that fact, and
 * otherwise a required input. The catalog's own rule is "Flag unresolved values and prevent release; do not invent
 * defaults", so an empty required field prints as [MISSING: ...] and blocks approval.
 *
 * This file holds no legal wording. Each section that needs it is a required slot. It is filled by a template version
 * an attorney approved, or by an attorney in one draft. Until then the document cannot be approved.
 */

import { CATALOG_SPECS, DocumentSpec, SectionSpec } from './catalog-specs.js';

export const CATALOG_CONTENT_VERSION = 'v2.1';

export interface CatalogItemSpec {
  catalogId: string;
  title: string;
  fields: string;
  practiceAreaId: string;
}

export interface FieldMappingSpec {
  placeholderTag: string;
  sourceEntity: string;
  sourceField: string;
  isRequired: boolean;
  formattingRule: string;
}

type Binding = { entity: string; field: string; rule?: string };

const b = (path: string, rule?: string): Binding => {
  const [entity, field] = path.split('.');
  return { entity, field, rule };
};

/** Phrases that mean the same thing in every practice area. */
const COMMON: Record<string, Binding> = {
  client: b('Client.name'),
  clients: b('Client.name'),
  matter: b('Matter.title'),
  attorney: b('ResponsibleAttorney.name'),
  'responsible attorney': b('ResponsibleAttorney.name'),
  counsel: b('ResponsibleAttorney.name'),
  team: b('Records.team'),
  'contact methods': b('Records.contactMethods'),
  court: b('Court.name'),
  caption: b('Matter.title'),
  parties: b('Records.parties'),
  'related parties': b('Records.relatedParties'),
  'initial tasks': b('Records.openTasks'),
  'outstanding tasks': b('Records.openTasks'),
  'pending items': b('Records.openTasks'),
  rates: b('Records.feeTerms'),
  'fee terms': b('Records.feeTerms'),
  'fee arrangement': b('Records.feeTerms'),
  invoices: b('Records.openInvoices'),
  'trust account': b('TrustLedger.ledgerCode'),
  'client balance': b('TrustLedger.balanceFormatted'),
  'current funds': b('TrustLedger.balanceFormatted'),
  'available client funds': b('TrustLedger.balanceFormatted'),
};

/** Phrases whose meaning depends on the practice area. */
const BY_AREA: Record<string, Record<string, Binding>> = {
  'pa-pi': {
    accident: b('Records.incidentSummary'),
    incident: b('Records.incidentSummary'),
    'incident time and place': b('Records.incidentSummary'),
    'report number': b('Incident.reportNumber'),
    agency: b('Incident.policeAgency'),
    mechanism: b('Incident.description'),
    insured: b('Insurance.insuredName'),
    insurer: b('Insurance.carrierName'),
    carrier: b('Insurance.carrierName'),
    adjuster: b('Insurance.adjusterName'),
    'claim number': b('Insurance.claimNumber'),
    'claim reference': b('Insurance.claimNumber'),
    claim: b('Insurance.claimNumber'),
    policy: b('Insurance.policyNumber'),
    provider: b('MedicalProvider.name'),
    providers: b('Records.providers'),
    patient: b('Client.name'),
    'service dates': b('MedicalProvider.treatmentDates'),
    'treatment dates': b('MedicalProvider.treatmentDates'),
    injuries: b('Records.injuries'),
    employer: b('WageLoss.employerName'),
    earnings: b('WageLoss.totalLostWages', 'CURRENCY_USD'),
    expenses: b('Records.caseExpenses'),
    liens: b('Records.liens'),
    lienholder: b('Records.lienholders'),
    'gross recovery': b('Settlement.grossRecoveryFormatted'),
    recovery: b('Settlement.grossRecoveryFormatted'),
    payoffs: b('Settlement.totalLiensFormatted'),
    net: b('Settlement.netClientRecoveryFormatted'),
    'projected net': b('Settlement.netClientRecoveryFormatted'),
    'projected net recovery': b('Settlement.netClientRecoveryFormatted'),
    'statement version': b('Settlement.versionNumber'),
  },
  'pa-bk': {
    chapter: b('Bankruptcy.chapter'),
    trustee: b('Bankruptcy.trusteeName'),
    debtor: b('Client.name'),
    debtors: b('Client.name'),
    'debtor type': b('Bankruptcy.debtorType'),
    creditors: b('Records.creditors'),
    income: b('Bankruptcy.monthlyGrossIncome', 'CURRENCY_USD'),
    'household income': b('Bankruptcy.monthlyGrossIncome', 'CURRENCY_USD'),
    'meeting details': b('Bankruptcy.meeting341Date', 'DATE_LONG'),
  },
  'pa-imm': {
    category: b('Immigration.visaCategory'),
    'selected category': b('Immigration.visaCategory'),
    'case type': b('Immigration.visaCategory'),
    beneficiary: b('Immigration.beneficiaryName'),
    participants: b('Records.immigrationParties'),
  },
  'pa-civ': {
    judge: b('Court.judge'),
    requests: b('Records.discoveryRequests'),
  },
  'pa-prob': {
    decedent: b('Probate.decedentName'),
    estate: b('Probate.decedentName'),
    fiduciary: b('Probate.personalRepName'),
    'proposed fiduciary': b('Probate.personalRepName'),
    heirs: b('Records.beneficiaries'),
    beneficiaries: b('Records.beneficiaries'),
    assets: b('Records.estateAssets'),
    inventory: b('Records.estateAssets'),
  },
  'pa-fam': {
    custody: b('FamilyLaw.custodyArrangement'),
    parenting: b('FamilyLaw.custodyArrangement'),
    support: b('Records.familySupport'),
    'existing order': b('Records.familyOrders'),
    orders: b('Records.familyOrders'),
    'entered orders': b('Records.familyOrders'),
  },
  'pa-crim': {
    defendant: b('Criminal.defendantName'),
    charges: b('Records.charges'),
    counts: b('Records.charges'),
    prosecutor: b('Criminal.prosecutingAgency'),
    court: b('Criminal.courtJurisdiction'),
  },
  'pa-app': {
    'appellate court': b('Appeals.appellateCourt'),
    'proposed schedule': b('Appeals.openingBriefDeadline', 'DATE_LONG'),
  },
  'pa-evict': {
    property: b('Evictions.propertyAddress'),
    parties: b('Records.evictionParties'),
    rent: b('Evictions.monthlyRent', 'CURRENCY_USD'),
    ledger: b('Evictions.outstandingBalance', 'CURRENCY_USD'),
  },
};

const SIGNATURES = new Set(['signature', 'signatures', 'signatory', 'execution', 'execution requirements']);
const REPORTING = new Set(['conditional questions', 'evidence prompts', 'client answers']);

export const slugOf = (phrase: string): string =>
  phrase
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const tagOf = (x: Binding) => `{{${x.entity === 'ResponsibleAttorney' ? 'Attorney' : x.entity}.${capital(x.field)}}}`;

/** One labelled line of a document. */
interface Line {
  label: string;
  bind: Binding;
  required?: boolean;
}
type Part =
  | string
  | Line
  /** Shown only when the named flag is true, or only when it is not. */
  | { when: string; not?: boolean; parts: Part[] }
  | { section: SectionSpec };

const line = (label: string, path: string, rule?: string, required = true): Line => ({ label, bind: b(path, rule), required });
const optional = (label: string, path: string, rule?: string): Line => line(label, path, rule, false);
/** A fact the software has no record for: it must be typed in when the draft is made. */
const input = (label: string, key: string, rule?: string, required = true): Line => ({
  label,
  bind: b(`CustomField.${key}`, rule),
  required,
});

const CLIENT_SIGNATURE = ['', 'Client signature: ___________________________    Date: _______________'];

const PI_INCIDENT: Part[] = [
  line('Date of accident', 'Incident.accidentDate', 'DATE_LONG'),
  optional('Type', 'Incident.accidentType'),
  optional('Location', 'Incident.incidentLocation'),
];
const SETTLEMENT_FIGURES: Part[] = [
  line('Statement version', 'Settlement.versionNumber'),
  line('Gross settlement', 'Settlement.grossRecoveryFormatted'),
  line('Attorney fee', 'Settlement.attorneyFeeFormatted'),
  line('Case expenses', 'Settlement.totalExpensesFormatted'),
  line('Medical liens and payoffs', 'Settlement.totalLiensFormatted'),
  line('Client advances', 'Settlement.totalAdvancesFormatted'),
  line('Other deductions', 'Settlement.otherDeductionsFormatted'),
  line('Net to client', 'Settlement.netClientRecoveryFormatted'),
];

/** The documents with their own layout. */
const PRIORITY: Record<string, { to?: string; parts: Part[] }> = {
  'CAT-001': {
    to: '{{Client.Name}}',
    parts: [
      'APPOINTMENT',
      input('Date', 'consultation_date', 'DATE_LONG'),
      input('Time', 'consultation_time'),
      input('Location', 'consultation_location'),
      line('Attorney', 'ResponsibleAttorney.name'),
      { when: 'is_rescheduled', parts: ['This replaces the appointment confirmed earlier.', input('Reason for the change', 'reschedule_reason', undefined, false)] },
      '',
      'CONTACT ON FILE',
      line('Contact details', 'Records.contactMethods'),
      '',
      'HOW TO PREPARE',
      input('Instructions', 'preparation_instructions'),
    ],
  },
  'CAT-002': {
    parts: [
      'PROSPECTIVE CLIENT',
      line('Name', 'Client.name'),
      line('Contact details', 'Records.contactMethods'),
      line('Practice area', 'PracticeArea.name', undefined, false),
      { when: 'isContingency', parts: ['Fee basis: Contingency Fee Arrangement'] },
      { when: 'isHourly', parts: ['Fee basis: Hourly Fee Arrangement'] },
      { when: 'isFlatFee', parts: ['Fee basis: Flat Fee Arrangement'] },
      { when: 'isFeeUndecided', parts: ['Fee basis: not agreed yet'] },
      '',
      'OTHER PEOPLE INVOLVED',
      line('Known to us', 'Records.parties'),
      'Anyone else (name and role): ______________________________________________',
      '',
      {
        when: 'is_personal_injury',
        parts: [
          'ABOUT THE INJURY',
          'Date of accident: {{PiIntake.AccidentDate}}',
          'Type of accident: {{PiIntake.AccidentType}}',
          'Location: {{PiIntake.AccidentLocation}}',
          'What happened: {{PiIntake.IncidentDescription}}',
          'Known injuries: {{PiIntake.KnownInjuries}}',
          'Doctors and hospitals: {{PiIntake.TreatingProviders}}',
          'Other side\'s insurance company: {{PiIntake.InsuranceCompany}}',
          'Insured person: {{PiIntake.InsuredName}}',
          'Claim number: {{PiIntake.ClaimNumber}}',
          'Photos, video or other evidence: {{PiIntake.KnownEvidence}}',
          'Employer and work missed: ______________________________________________',
        ],
      },
      {
        when: 'is_family_law',
        parts: [
          'ABOUT THE FAMILY',
          'Date of marriage: ____________________    Date of separation: ____________________',
          'Children (name and age): ______________________________________________',
          'Current parenting arrangement: ______________________________________________',
          'Existing court orders: ______________________________________________',
        ],
      },
      {
        when: 'is_estate_probate',
        parts: [
          'ABOUT THE ESTATE',
          'Name of the person who died: ______________________________________________',
          'Date of death: ____________________    County: ____________________',
          'Is there a will or trust? ____________________',
          'Heirs and beneficiaries: ______________________________________________',
          'Main assets: ______________________________________________',
        ],
      },
      {
        when: 'isOtherPracticeArea',
        parts: [
          'ABOUT YOUR SITUATION',
          'What happened and when: ______________________________________________',
          'Court and case number, if any: ______________________________________________',
          'Dates or deadlines you know of: ______________________________________________',
          'Documents you have: ______________________________________________',
        ],
      },
      ...CLIENT_SIGNATURE,
    ],
  },
  // The text of these two is in AutomationCatalogService; the fields it prints are listed here.
  'CAT-143': {
    parts: [
      line('Gross recovery', 'Settlement.grossRecoveryFormatted', 'CURRENCY_USD'),
      line('Attorney fee', 'Settlement.attorneyFeeFormatted', 'CURRENCY_USD'),
      line('Expenses', 'Settlement.totalExpensesFormatted', 'CURRENCY_USD'),
      line('Lien payoffs', 'Settlement.totalLiensFormatted', 'CURRENCY_USD'),
      line('Reserves and other deductions', 'Settlement.otherDeductionsFormatted', 'CURRENCY_USD', false),
      line('Net to the client', 'Settlement.netClientRecoveryFormatted', 'CURRENCY_USD'),
    ],
  },
  'CAT-144': {
    parts: [
      line('Payor', 'TrustLedger.payorName'),
      line('Trust ledger', 'TrustLedger.ledgerCode'),
      line('Deposit received', 'TrustLedger.depositAmountFormatted', 'CURRENCY_USD'),
      line('Ledger balance', 'TrustLedger.balanceFormatted', 'CURRENCY_USD'),
      line('Availability of the funds', 'TrustLedger.availabilityStatus'),
      line('Gross recovery', 'Settlement.grossRecoveryFormatted', 'CURRENCY_USD'),
      line('Attorney fee', 'Settlement.attorneyFeeFormatted', 'CURRENCY_USD'),
      line('Expenses', 'Settlement.totalExpensesFormatted', 'CURRENCY_USD'),
      line('Lien payoffs', 'Settlement.totalLiensFormatted', 'CURRENCY_USD'),
      line('Net to the client', 'Settlement.netClientRecoveryFormatted', 'CURRENCY_USD'),
    ],
  },
  'CAT-003': {
    parts: [
      'SEARCH',
      input('Terms searched', 'queried_terms'),
      input('Sources read', 'searched_sources'),
      { when: 'scan_incomplete', parts: [input('NOT READ (search is incomplete)', 'unread_sources')] },
      line('Related parties on file', 'Records.relatedParties', undefined, false),
      '',
      'POSSIBLE MATCHES',
      input('Matches', 'match_list'),
      '',
      'REVIEW',
      input('Result', 'conflict_status'),
      input('Reviewer', 'reviewer_name', undefined, false),
      input('Reviewer notes', 'reviewer_notes', undefined, false),
      { when: 'unresolved_conflict', parts: ['An attorney has not cleared this search.'] },
    ],
  },
  'CAT-010': {
    to: '{{Client.Name}}',
    parts: [
      'YOUR LEGAL TEAM',
      line('Team', 'Records.team'),
      '',
      'HOW TO REACH US',
      'Phone: {{Firm.Phone}}    Email: {{Firm.Email}}',
      'Address: {{Firm.Address}}',
      '',
      'YOUR CONTACT DETAILS ON FILE',
      line('Contact details', 'Records.contactMethods'),
      '',
      'QUESTIONNAIRE',
      line('Status', 'Records.questionnaireStatus'),
      '',
      'NEXT STEPS',
      line('First tasks', 'Records.openTasks'),
    ],
  },
  'CAT-096': {
    to: '{{Insurance.CarrierName}}\nAttention: {{Insurance.AdjusterName}}',
    parts: [
      'CLAIM',
      line('Our client', 'Client.name'),
      line('Your insured', 'Insurance.insuredName'),
      line('Insurance company', 'Insurance.carrierName'),
      line('Adjuster', 'Insurance.adjusterName'),
      line('Claim number', 'Insurance.claimNumber'),
      optional('Policy number', 'Insurance.policyNumber'),
      ...PI_INCIDENT,
      { when: 'hasPoliceReport', parts: [optional('Police report', 'Records.policeReport')] },
    ],
  },
  'CAT-112': {
    to: '{{MedicalProvider.Name}}\n{{MedicalProvider.Address}}',
    parts: [
      'PATIENT AND PROVIDER',
      line('Patient', 'Client.name'),
      line('Provider', 'MedicalProvider.name'),
      line('Provider address', 'MedicalProvider.address'),
      input('Records covered', 'authorized_scope'),
      line('Treatment dates', 'MedicalProvider.treatmentDates'),
    ],
  },
  'CAT-113': {
    to: '{{MedicalProvider.Name}}\n{{MedicalProvider.Address}}',
    parts: [
      'We represent the patient named below. Please send us the records listed in this letter.',
      '',
      'REQUEST',
      line('Patient', 'Client.name'),
      line('Provider', 'MedicalProvider.name'),
      line('Provider address', 'MedicalProvider.address'),
      line('Service dates', 'MedicalProvider.treatmentDates'),
      input('Records requested', 'requested_components'),
      'Send to: {{Firm.Name}}, {{Firm.Address}}, fax {{Firm.Fax}}, email {{Firm.Email}}',
      line('Signed authorization', 'Records.authorizationStatus'),
    ],
  },
  'CAT-116': {
    to: '{{MedicalProvider.Name}}\n{{MedicalProvider.Address}}',
    parts: [
      'The records you sent for the patient named below are not complete. Please send the missing items listed in this letter.',
      '',
      'ORIGINAL REQUEST',
      line('Patient', 'Client.name'),
      input('Request date', 'initial_request_date', 'DATE_LONG'),
      input('Days since the request', 'days_overdue', undefined, false),
      '',
      'MISSING ITEMS',
      input('Still needed', 'missing_records_summary'),
      input('Notes', 'follow_up_notes', undefined, false),
    ],
  },
  'CAT-130': {
    to: '{{Demand.RecipientCarrier}}\nAttention: {{Insurance.AdjusterName}}',
    parts: [
      'CLAIM',
      line('Our client', 'Client.name'),
      line('Recipient', 'Demand.recipientCarrier'),
      line('Claim number', 'Demand.claimNumber'),
      ...PI_INCIDENT,
      '',
      'DEMAND',
      line('Amount demanded', 'Demand.demandedAmount', 'CURRENCY_USD'),
      line('Response due', 'Demand.deadlineDate', 'DATE_LONG'),
      input('How to respond', 'response_instructions'),
      '',
      { when: 'hasSpecials', parts: ['DAMAGES ON FILE', optional('Medical bills', 'Specials.totalMedicalBilled', 'CURRENCY_USD'), optional('Lost wages', 'Specials.totalLostWages', 'CURRENCY_USD'), optional('Future medical', 'Specials.totalFutureMedical', 'CURRENCY_USD')] },
    ],
  },
  'CAT-140': {
    to: '{{CustomField.Lienholder}}',
    parts: [
      'Please confirm in writing that the payoff terms below are correct.',
      '',
      'PROPOSED PAYOFF',
      line('Our client', 'Client.name'),
      input('Lienholder', 'Lienholder'),
      input('Agreed amount', 'AgreedAmount'),
      input('Release terms', 'ReleaseTerms'),
      input('Payment instructions', 'PaymentInstructions'),
      '',
      'Confirmed by (name and title): ______________________________    Date: _______________',
    ],
  },
  'CAT-145': {
    to: '{{Client.Name}}',
    parts: ['SETTLEMENT FIGURES', ...SETTLEMENT_FIGURES, '', { when: 'hasSettlementLiens', parts: ['PAYMENTS TO LIENHOLDERS', line('Liens', 'Records.liens')] }],
  },
  'CAT-146': {
    to: '{{CustomField.Lienholder}}',
    parts: [
      'Our payment is described below. Please send us a signed receipt.',
      '',
      'PAYMENT',
      line('Our client', 'Client.name'),
      input('Payee', 'Lienholder'),
      input('Amount', 'AgreedAmount'),
      input('Claim or account', 'lien_claim_reference'),
      input('Payment reference', 'payment_reference'),
      input('Release requested', 'ReleaseTerms'),
      '',
      'Received by (name and title): ______________________________    Date: _______________',
    ],
  },
  'CAT-150': {
    to: '{{Client.Name}}',
    parts: [
      'This letter gives the final accounting for your matter.',
      '',
      'FINAL ACCOUNTING',
      ...SETTLEMENT_FIGURES,
      '',
      'PAYMENTS MADE',
      line('Payments', 'Records.settlementPayments'),
      '',
      'WHAT REMAINS',
      line('Open tasks', 'Records.openTasksOrNone'),
      input('Remaining obligations', 'remaining_obligations'),
      input('Your records', 'records_instructions'),
    ],
  },
  'CAT-180': {
    to: '{{Bankruptcy.TrusteeName}}',
    parts: [
      'The documents listed below are enclosed.',
      '',
      'CASE',
      line('Debtor', 'Client.name'),
      line('Trustee', 'Bankruptcy.trusteeName'),
      line('Chapter', 'Bankruptcy.chapter'),
      line('Case number', 'Bankruptcy.caseNumber'),
      '',
      'PRODUCTION',
      input('Your request', 'trustee_request'),
      input('Request date', 'request_date', 'DATE_LONG'),
      input('Documents enclosed', 'selected_documents'),
      input('Not included, and why', 'exclusions'),
      input('Delivery', 'delivery_instructions'),
    ],
  },
  'CAT-220': {
    to: '{{Client.Name}}',
    parts: [
      'CASE',
      line('Category', 'Immigration.visaCategory'),
      line('Beneficiary', 'Immigration.beneficiaryName'),
      optional('Receipts', 'Records.immigrationReceipts'),
      '',
      'DECISION',
      input('Decision', 'decision'),
      input('Decision date', 'decision_date', 'DATE_LONG'),
      input('Valid until', 'validity'),
      input('Conditions', 'conditions'),
      '',
      'NEXT STEPS',
      input('Remaining actions', 'remaining_actions'),
      input('What you need to do', 'client_instructions'),
    ],
  },
  'CAT-250': {
    parts: [
      'CASE',
      line('Party', 'Client.name'),
      line('Court', 'Court.name'),
      line('Case number', 'FamilyLaw.courtDocketNumber'),
      optional('Support on file', 'Records.familySupport'),
      '',
      'FINANCIAL INFORMATION',
      input('Income', 'income'),
      input('Expenses', 'expenses_detail'),
      input('Assets', 'assets'),
      input('Debts', 'debts'),
      input('Supporting documents', 'supporting_documents'),
    ],
  },
  'CAT-300': {
    to: '{{Client.Name}}',
    parts: [
      'CASE',
      input('Tenant', 'tenant_name'),
      input('Property', 'property_address'),
      input('Possession outcome', 'possession_outcome'),
      '',
      'JUDGMENT AND PAYMENTS',
      input('Judgment amount', 'judgment_amount', 'CURRENCY_USD'),
      input('Payments received', 'total_collected', 'CURRENCY_USD'),
      input('Balance', 'outstanding_balance', 'CURRENCY_USD'),
      { when: 'is_full_satisfaction', parts: ['Our records show the judgment as paid in full.'] },
      { when: 'has_balance_due', parts: ['Our records show a balance still owed. The judgment is not satisfied.'] },
      '',
      'WHAT REMAINS',
      line('Open tasks', 'Records.openTasksOrNone'),
      input('Notes', 'closure_review_notes', undefined, false),
    ],
  },
};

export function specOf(item: { catalogId: string }): DocumentSpec {
  const spec = CATALOG_SPECS[item.catalogId];
  if (!spec) throw new Error(`No specification for ${item.catalogId}`);
  return spec;
}

/** Documents that collect or report information: they keep the AI note after approval. Letters, filings and agreements do not. */
export function carriesAiNote(templateCode?: string | null): boolean {
  const spec = CATALOG_SPECS[templateCode || ''];
  return Boolean(spec) && (['questionnaire', 'checklist', 'worksheet'].includes(spec.kind) || (spec.kind === 'report' && spec.to === 'internal'));
}

export const sectionsOf = (item: { catalogId: string }): SectionSpec[] => specOf(item).sections || [];

/** The wording the firm must supply before this document can be approved, or null when it needs none. */
export function requiredWording(item: { catalogId: string }): string | null {
  return sectionsOf(item).map((x) => x.title).join('; ') || null;
}

/** Versions the software made from the catalog itself; every other version was made by the firm. */
export const CATALOG_MADE = /^(Initial (automated )?catalog|Materialized from|Catalog content v)/i;

/**
 * The sections an early catalog version leaves out. Those versions have no place for the firm's wording, so nothing in
 * them says that it is missing. A version the firm made itself carries the firm's own text and is not listed here.
 */
export function wordingLeftOut(
  templateCode: string | null | undefined,
  version: { changeSummary?: string | null; fieldMappings?: Array<{ sourceEntity: string }> } | null | undefined
): SectionSpec[] {
  const spec = CATALOG_SPECS[templateCode || ''];
  if (!spec?.sections?.length || !CATALOG_MADE.test(version?.changeSummary || '')) return [];
  return (version?.fieldMappings || []).some((x) => x.sourceEntity === 'Content') ? [] : spec.sections;
}

export const LEFT_OUT_HELP =
  'This template is an early version with no place for the firm\'s wording. Publish the current catalog templates, then make the document again.';

const sectionBinding = (x: SectionSpec): Binding => ({ entity: 'Content', field: x.key });

/** Dates and amounts typed in by staff are printed in the firm's format; any other text is printed as typed. */
const ruleFor = (key: string): string | undefined =>
  /(^|_)(date|deadline)$/.test(key) ? 'DATE_LONG' : /(^|_)(amount|balance)$/.test(key) ? 'CURRENCY_USD' : undefined;

const BLANK_LINE = '______________________________________________';
const ADDRESSED = new Set(['letter', 'notice', 'memo', 'packet', 'receipt', 'authorization', 'financial']);

/** Who the document goes to: the lines above the reference, and the fields they need. */
function addressBlock(item: CatalogItemSpec, spec: DocumentSpec, phrases: string[]): { top: Part[]; line?: Line } {
  const top = (...parts: Part[]) => ({ top: ADDRESSED.has(spec.kind) ? parts : [] });
  const bare = (path: string, required = true): Line => ({ label: '', bind: b(path), required });
  switch (spec.to) {
    case 'client':
      return top(bare('Client.name'), bare('Client.address', false));
    case 'insurer':
      return top(bare('Insurance.carrierName'), optional('Attention', 'Insurance.adjusterName'));
    case 'provider':
      return top(bare('MedicalProvider.name'), bare('MedicalProvider.address'));
    case 'trustee':
      return top(bare('Bankruptcy.trusteeName'));
    case 'other': {
      const label = spec.recipient || 'Recipient';
      const names = [label.toLowerCase(), ...label.toLowerCase().split(' or '), label.toLowerCase().split(' ').pop()!, 'recipient', 'recipients'];
      const own = phrases.find((p) => names.includes(p));
      const bind = own ? bindingFor(item, own) : b('CustomField.recipient_name');
      if (!ADDRESSED.has(spec.kind)) return { top: [], line: own ? undefined : { label, bind, required: true } };
      return top({ label: '', bind, required: true }, bare('CustomField.recipient_address', false));
    }
    default:
      return { top: [] };
  }
}

function bindingFor(item: CatalogItemSpec, phrase: string): Binding {
  const key = phrase.toLowerCase();
  const slug = slugOf(phrase);
  return (BY_AREA[item.practiceAreaId] || {})[key] || COMMON[key] || b(`CustomField.${slug}`, ruleFor(slug));
}

const phrasesOf = (item: CatalogItemSpec): string[] => item.fields.split(',').map((p) => p.trim()).filter(Boolean);

/** The catalog field that names the court, when the document has one. */
const courtPhrase = (item: CatalogItemSpec): string | undefined =>
  specOf(item).to === 'court' ? phrasesOf(item).find((p) => /^(appellate )?court$/i.test(p)) : undefined;

const LISTS_ATTACHMENTS = /(^| )(files|exhibits|attachments|enclosures|documents|evidence)$/i;

function genericParts(item: CatalogItemSpec, spec: DocumentSpec): Part[] {
  const parts: Part[] = ['DETAILS'];
  const inSection = new Set((spec.sections || []).flatMap((x) => x.replaces));
  const court = courtPhrase(item)?.toLowerCase();
  const phrases = phrasesOf(item);
  const seen = new Set<string>();
  const { line: recipient } = addressBlock(item, spec, phrases.map((p) => p.toLowerCase()));
  if (recipient) parts.push(recipient);
  for (const phrase of phrases) {
    const key = phrase.toLowerCase();
    // Printed elsewhere: as a section, in the signature block or in the reference lines.
    if (key === court || inSection.has(key) || SIGNATURES.has(key) || ['client', 'clients', 'matter', 'caption'].includes(key)) continue;
    const label = capital(phrase);
    if (REPORTING.has(key)) {
      parts.push(`${label}: ${BLANK_LINE}`);
      continue;
    }
    const bind = bindingFor(item, phrase);
    const tag = tagOf(bind);
    if (seen.has(tag)) continue;
    seen.add(tag);
    if (spec.kind === 'questionnaire') {
      // A question: what the file already holds is shown, anything else is left open for the answer.
      const name = tag.slice(2, -2);
      parts.push({ label, bind, required: false }, { when: name, not: true, parts: [`${label}: ${BLANK_LINE}`] });
    } else parts.push({ label, bind, required: true });
  }
  if (parts.length === 1) parts.pop();
  const listed = phrases.join(' ').toLowerCase();
  const missing = (spec.attach || []).filter((a) => !listed.includes(a.toLowerCase()));
  if (missing.length && !phrases.some((p) => LISTS_ATTACHMENTS.test(p))) parts.push('', input('Attached documents', 'attached_documents'));
  return parts;
}

function signatureParts(spec: DocumentSpec): Part[] {
  const out: Part[] = [];
  const roles = spec.sign || [];
  if (roles.some((r) => r !== 'Attorney')) out.push('', 'SIGNATURES');
  for (const role of roles) {
    if (role === 'Attorney') out.push('', 'Attorney signature: ___________________________    Date: _______________', '{{Attorney.Name}}', '{{Firm.Name}}');
    else if (role === 'Client') out.push('', 'Client signature: ___________________________    Date: _______________', '{{Client.Name}}');
    else out.push('', `${role} (name): ______________________________________`, 'Signature: ___________________________    Date: _______________');
  }
  if (!roles.includes('Attorney')) out.push('', '{{Attorney.Name}}', '{{Firm.Name}}');
  return out;
}

/** Text the firm approved for the sections that are the same in every matter, by section key. */
export type FirmText = Record<string, string>;

function layoutOf(item: CatalogItemSpec): Part[] {
  const own = PRIORITY[item.catalogId];
  const spec = specOf(item);
  const sections = spec.sections || [];
  const parts: Part[] = ['{{CurrentDate.Long}}', ''];
  if (own?.to) parts.push(...own.to.split('\n'), '');
  else if (!own) {
    const { top } = addressBlock(item, spec, phrasesOf(item).map((p) => p.toLowerCase()));
    if (top.length) parts.push(...top, '');
  }
  if (spec.to === 'court') {
    // A court paper carries the case, not the firm's own file number.
    const court = own ? undefined : courtPhrase(item);
    parts.push(
      ...(own ? [] : [court ? { label: 'Court', bind: bindingFor(item, court), required: true } : optional('Court', 'Court.name'), optional('Case number', 'Court.caseDocketNumber')]),
      'Case: {{Matter.Title}}',
      'Filed for: {{Client.Name}}',
      ''
    );
  } else parts.push('Client: {{Client.Name}}', 'Matter: {{Matter.Title}} ({{Matter.MatterNumber}})', '');
  parts.push(...(own ? own.parts : genericParts(item, spec)));
  for (const x of sections) parts.push('', { section: x });
  parts.push(...(sections.length ? signatureParts(spec) : ['', '{{Attorney.Name}}', '{{Firm.Name}}']));
  return parts;
}

/** The plain text of a template, with {{tags}}. Headings are the lines in capitals. */
export function catalogTemplateText(item: CatalogItemSpec, firmText: FirmText = {}): string {
  const out: string[] = [];
  let slots = 0;
  const write = (parts: Part[]) => {
    for (const p of parts) {
      if (typeof p === 'string') out.push(p);
      else if ('section' in p) {
        const { key, title, perMatter } = p.section;
        const heading = title.toUpperCase();
        if (!perMatter && firmText[key]) {
          out.push(heading, ...firmText[key].split(/\r?\n/));
          continue;
        }
        const name = tagOf(sectionBinding(p.section)).slice(2, -2);
        // An attorney may give one text for all open sections; it is printed once, where the first one stands.
        if (slots++ === 0) out.push('{{#singleWording}}', '{{Content.ApprovedWording}}', '{{/singleWording}}');
        out.push(
          '{{^singleWording}}', heading,
          `{{#${name}}}`, `{{${name}}}`, `{{/${name}}}`,
          `{{^${name}}}`, `[FIRM-APPROVED WORDING REQUIRED: ${title}]`, `{{/${name}}}`,
          '{{/singleWording}}'
        );
      } else if ('when' in p) {
        out.push(`{{${p.not ? '^' : '#'}${p.when}}}`);
        write(p.parts);
        out.push(`{{/${p.when}}}`);
      } else if (p.required === false) {
        // An optional line disappears when there is nothing to show.
        const tag = tagOf(p.bind);
        out.push(`{{#${tag.slice(2, -2)}}}`, p.label ? `${p.label}: ${tag}` : tag, `{{/${tag.slice(2, -2)}}}`);
      } else out.push(p.label ? `${p.label}: ${tagOf(p.bind)}` : tagOf(p.bind));
    }
  };
  write(layoutOf(item));
  return out.join('\n');
}

/**
 * Facts a person writes, although the template names a matter record. These letters leave the firm, and the matter's
 * open tasks are the firm's internal work, so they are never copied into them.
 */
const STAFF_WRITTEN: Record<string, Record<string, string>> = {
  'CAT-010': { 'records.opentasks': 'first_tasks' },
  'CAT-147': { 'records.opentasks': 'outstanding_tasks' },
  'CAT-150': { 'records.opentasksornone': 'open_tasks' },
  'CAT-300': { 'records.opentasksornone': 'open_tasks' },
};

/** The input that replaces this record field in this document, or null when the record itself is printed. */
export const staffWrittenInput = (templateCode: string | null | undefined, entity: string, field: string): string | null =>
  STAFF_WRITTEN[templateCode || '']?.[`${entity}.${field}`.toLowerCase()] || null;

/** Lines this document needs from staff that nobody has typed. An older draft can still show the firm's task list there. */
export function staffLinesNotWritten(
  templateCode: string | null | undefined,
  fieldMappings: Array<{ sourceEntity: string; sourceField: string }> | null | undefined,
  inputs: Record<string, any>
): string[] {
  const keys = (fieldMappings || []).map((x) => staffWrittenInput(templateCode, x.sourceEntity, x.sourceField));
  return [...new Set(keys)].filter((key): key is string => Boolean(key) && !String(inputs[key as string] ?? '').trim());
}

export function catalogFieldMappings(item: CatalogItemSpec, firmText: FirmText = {}): FieldMappingSpec[] {
  const rows = new Map<string, FieldMappingSpec>();
  const add = (bind: Binding, required: boolean) => {
    const tag = tagOf(bind);
    const had = rows.get(tag.toLowerCase());
    if (had) {
      had.isRequired ||= required;
      return;
    }
    rows.set(tag.toLowerCase(), {
      placeholderTag: tag,
      sourceEntity: bind.entity,
      sourceField: bind.field,
      isRequired: required,
      formattingRule: bind.rule || 'NONE',
    });
  };
  for (const path of ['Client.name', 'Matter.matterNumber', 'Matter.title', 'ResponsibleAttorney.name']) add(b(path), true);
  // A line inside a conditional block is only needed when that block is shown, so it never blocks by itself.
  const walk = (parts: Part[], conditional: boolean) => {
    for (const p of parts) {
      if (typeof p === 'string') continue;
      if ('section' in p) {
        if (p.section.perMatter || !firmText[p.section.key]) add(sectionBinding(p.section), true);
      } else if ('when' in p) walk(p.parts, true);
      else add(p.bind, !conditional && p.required !== false);
    }
  };
  walk(layoutOf(item), false);
  return [...rows.values()];
}

export interface FieldRequirement {
  /** For an input: the name to send it under. For a record field: where the software reads it. */
  key: string;
  label: string;
  source: 'record' | 'input';
  type: 'text' | 'date' | 'currency';
  required: boolean;
}

/** What a person must have ready to finish this document, from the same layout the template is built from. */
export function catalogRequirements(item: CatalogItemSpec): FieldRequirement[] {
  const labels = new Map<string, string>();
  const walk = (parts: Part[]) => {
    for (const p of parts) {
      if (typeof p === 'string' || 'section' in p) continue;
      if ('when' in p) walk(p.parts);
      else if (p.label && !labels.has(tagOf(p.bind).toLowerCase())) labels.set(tagOf(p.bind).toLowerCase(), p.label);
    }
  };
  walk(layoutOf(item));
  const recipient = specOf(item).recipient || 'Recipient';
  const words = (x: string) => x.replace(/Formatted$/, '').replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return catalogFieldMappings(item)
    .filter((x) => x.sourceEntity !== 'Content')
    .map((x): FieldRequirement => {
      const written = staffWrittenInput(item.catalogId, x.sourceEntity, x.sourceField);
      const isInput = Boolean(written) || x.sourceEntity === 'CustomField';
      return {
        key: written ? written : isInput ? x.sourceField : `${x.sourceEntity}.${x.sourceField}`,
        label:
          labels.get(x.placeholderTag.toLowerCase()) ||
          (/^recipient_(name|address)$/.test(x.sourceField)
            ? `${recipient} (${x.sourceField.slice(10)})`
            : capital((isInput ? words(x.sourceField) : `${words(x.sourceEntity)} ${words(x.sourceField)}`).replace(/^(\w+) \1\b/, '$1'))),
        source: isInput ? 'input' : 'record',
        type: x.formattingRule.startsWith('DATE') ? 'date' : x.formattingRule === 'CURRENCY_USD' ? 'currency' : 'text',
        required: x.isRequired,
      };
    });
}

const ALWAYS_AVAILABLE = [
  'Client.Name', 'Matter.Title', 'Matter.MatterNumber', 'Attorney.Name', 'Firm.Name', 'Firm.Address', 'Firm.Phone',
  'Firm.Fax', 'Firm.Email', 'CurrentDate.Long',
];

/** Fields an attorney may name in approved wording as {{Field}}; any other braces would print as raw text or fail. */
export function wordingTags(item: CatalogItemSpec): string[] {
  const own = catalogFieldMappings(item).filter((x) => x.sourceEntity !== 'Content').map((x) => x.placeholderTag.slice(2, -2));
  return [...new Set([...ALWAYS_AVAILABLE, ...own])];
}

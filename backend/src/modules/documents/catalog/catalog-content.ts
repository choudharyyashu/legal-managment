/**
 * Content of the 300 catalog templates (version 2.0).
 *
 * Source: the `fields` list each document has in document-automation-catalog.json. Every listed field becomes a
 * labelled line, filled from a matter record where the software holds that fact, and otherwise a required input.
 * The catalog's own rule is "Flag unresolved values and prevent release; do not invent defaults", so an empty
 * required field prints as [MISSING: ...] and blocks approval.
 *
 * This file holds no legal wording. The catalog says of every document: "Approved source ... not yet supplied".
 * Where a document needs such wording it has a required Content.approvedWording slot, listed in
 * docs/audits/DOCUMENT_CONTENT_REQUIREMENTS.md, and it stays unapprovable until the firm supplies the text.
 */

export const CATALOG_CONTENT_VERSION = 'v2.0';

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
  /** Shown only when the named flag is true. */
  | { when: string; parts: Part[] };

const line = (label: string, path: string, rule?: string, required = true): Line => ({ label, bind: b(path, rule), required });
const optional = (label: string, path: string, rule?: string): Line => line(label, path, rule, false);
/** A fact the software has no record for: it must be typed in when the draft is made. */
const input = (label: string, key: string, rule?: string, required = true): Line => ({
  label,
  bind: b(`CustomField.${key}`, rule),
  required,
});

const WORDING = (what: string): Part[] => [
  '',
  { label: '', bind: b('Content.approvedWording'), required: true },
  { when: 'wordingMissing', parts: [`[FIRM-APPROVED WORDING REQUIRED: ${what}]`] },
];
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

/** The documents with their own layout. `needs` names the wording the firm must still supply; null = none. */
const PRIORITY: Record<string, { needs: string | null; to?: string; parts: Part[] }> = {
  'CAT-001': {
    needs: null,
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
    needs: null,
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
  'CAT-003': {
    needs: null,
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
    needs: null,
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
    needs: 'Statement of representation, instructions on contact with the client, and preservation or disclosure requests',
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
    needs: 'Medical records authorization that meets the applicable privacy rules (scope, expiry, right to revoke)',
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
    needs: null,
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
    needs: null,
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
    needs: 'Settlement demand, basis of liability, release offered and consequences of no response',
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
    needs: null,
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
    needs: 'Client approval of the settlement and authorization to pay out the funds',
    to: '{{Client.Name}}',
    parts: ['SETTLEMENT FIGURES', ...SETTLEMENT_FIGURES, '', { when: 'hasSettlementLiens', parts: ['PAYMENTS TO LIENHOLDERS', line('Liens', 'Records.liens')] }, ...CLIENT_SIGNATURE],
  },
  'CAT-146': {
    needs: null,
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
    needs: null,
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
    needs: null,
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
    needs: null,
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
    needs: 'Current official court form for the financial declaration, including its declaration and signature text',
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
    needs: null,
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

export const PRIORITY_CATALOG_IDS = Object.keys(PRIORITY);

/** The wording the firm must supply before this document can be approved, or null when it needs none. */
export function requiredWording(item: CatalogItemSpec): string | null {
  if (['CAT-143', 'CAT-144'].includes(item.catalogId)) return null;
  const own = PRIORITY[item.catalogId];
  return own ? own.needs : item.title;
}

function genericParts(item: CatalogItemSpec): Part[] {
  const area = BY_AREA[item.practiceAreaId] || {};
  const parts: Part[] = ['DETAILS'];
  let signed = false;
  const seen = new Set<string>();
  for (const phrase of item.fields.split(',').map((f) => f.trim()).filter(Boolean)) {
    const key = phrase.toLowerCase();
    if (SIGNATURES.has(key)) {
      signed = true;
      continue;
    }
    if (REPORTING.has(key)) {
      parts.push(`${capital(phrase)}: ______________________________________________`);
      continue;
    }
    const bind = area[key] || COMMON[key] || b(`CustomField.${slugOf(phrase)}`);
    const tag = tagOf(bind);
    if (seen.has(tag)) continue;
    seen.add(tag);
    parts.push({ label: capital(phrase), bind, required: true });
  }
  if (signed) parts.push(...CLIENT_SIGNATURE);
  return parts;
}

function partsFor(item: CatalogItemSpec): Part[] {
  const own = PRIORITY[item.catalogId];
  const parts = own ? own.parts : genericParts(item);
  const needs = requiredWording(item);
  if (!needs) return parts;
  // Wording goes before the signature lines.
  const at = parts.findIndex((p) => typeof p === 'string' && p.startsWith('Client signature:'));
  return at === -1 ? [...parts, ...WORDING(needs)] : [...parts.slice(0, at), ...WORDING(needs), '', ...parts.slice(at)];
}

/** The plain text of a template, with {{tags}}. Headings are the lines in capitals. */
export function catalogTemplateText(item: CatalogItemSpec): string {
  const own = PRIORITY[item.catalogId];
  const out: string[] = ['{{CurrentDate.Long}}', ''];
  if (own?.to) out.push(...own.to.split('\n'), '');
  out.push('Client: {{Client.Name}}', 'Matter: {{Matter.Title}} ({{Matter.MatterNumber}})', '');
  const write = (parts: Part[]) => {
    for (const p of parts) {
      if (typeof p === 'string') out.push(p);
      else if ('when' in p) {
        out.push(`{{#${p.when}}}`);
        write(p.parts);
        out.push(`{{/${p.when}}}`);
      } else if (p.required === false) {
        // An optional line disappears when there is nothing to show.
        const tag = tagOf(p.bind);
        out.push(`{{#${tag.slice(2, -2)}}}`, `${p.label}: ${tag}`, `{{/${tag.slice(2, -2)}}}`);
      } else out.push(p.label ? `${p.label}: ${tagOf(p.bind)}` : tagOf(p.bind));
    }
  };
  write(partsFor(item));
  out.push('', '{{Attorney.Name}}', '{{Firm.Name}}');
  return out.join('\n');
}

export function catalogFieldMappings(item: CatalogItemSpec): FieldMappingSpec[] {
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
      if ('when' in p) walk(p.parts, true);
      else add(p.bind, !conditional && p.required !== false);
    }
  };
  walk(partsFor(item), false);
  return [...rows.values()];
}

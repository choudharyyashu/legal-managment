/**
 * Turns a matter's stored records into the text lines documents print.
 *
 * Every value comes from a record. When there is no record the value is null, so the field is reported as missing
 * instead of being filled with a guess.
 */
import { resolveApprovedLienCents, centsToDollars } from '../../personal-injury/settlement-calculator.util.js';
import { stripPiMetadataBlock } from '../../related-parties/related-party.service.js';

export const FIRM_TIME_ZONE = 'America/Denver';

/** Date-only values are stored as midnight UTC (or typed as YYYY-MM-DD); they must not move to the day before. */
export function dateParts(value: any): { year: number; month: number; day: number } | null {
  const text = typeof value === 'string' ? value.trim() : '';
  const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (plain) return { year: Number(plain[1]), month: Number(plain[2]), day: Number(plain[3]) };
  const date = new Date(value);
  if (isNaN(date.getTime())) return null;
  if (date.getTime() % 86_400_000 === 0) {
    return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
  }
  const local = new Intl.DateTimeFormat('en-US', {
    timeZone: FIRM_TIME_ZONE,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(date);
  const part = (type: string) => Number(local.find((p) => p.type === type)?.value);
  return { year: part('year'), month: part('month'), day: part('day') };
}

export function longDate(value: any): string {
  const p = value ? dateParts(value) : null;
  if (!p) return value ? String(value) : '';
  return new Date(Date.UTC(p.year, p.month - 1, p.day)).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

const usd = (v: any) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(v || 0));
const has = (v: any) => v !== null && v !== undefined && v !== '';
const join = (items: any[], sep = ', ') => items.filter(has).join(sep) || null;
const list = (items: Array<string | null>) => join(items, '\n');
const same = (a: any, b: any) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

const ROLE_LABELS: Record<string, string> = {
  super_admin: 'Administrator',
  attorney: 'Attorney',
  paralegal: 'Paralegal',
  billing: 'Billing',
};

function feeTerms(m: any): string | null {
  if (m.billingType === 'Contingency') {
    return has(m.contingencyPercentage) ? `Contingency fee, ${Number(m.contingencyPercentage)}% of the recovery` : null;
  }
  if (m.billingType === 'Hourly') return Number(m.hourlyRate) > 0 ? `Hourly, ${usd(m.hourlyRate)} per hour` : null;
  if (m.billingType === 'Flat Fee') return Number(m.flatFeeAmount) > 0 ? `Flat fee, ${usd(m.flatFeeAmount)}` : null;
  return null;
}

export function treatmentDates(provider: any): string | null {
  if (!provider?.treatmentStartDate) return null;
  return provider.treatmentEndDate
    ? `${longDate(provider.treatmentStartDate)} to ${longDate(provider.treatmentEndDate)}`
    : `From ${longDate(provider.treatmentStartDate)}`;
}

const PAYMENT_LABELS: Record<string, string> = {
  ATTORNEY_FEE: 'Attorney fee',
  LITIGATION_COSTS: 'Case expenses',
  LIEN_PAYOFF: 'Lien payoff',
  CLIENT_ADVANCES: 'Client advances',
  OTHER_DEDUCTIONS: 'Other deductions',
  CLIENT_NET: 'Payment to client',
};
/** The lines of one payout are saved at the same moment, so the time alone leaves their order to chance. */
const PAYOUT_ORDER = Object.keys(PAYMENT_LABELS);
const inPayoutOrder = (lines: any[]) =>
  [...lines].sort((a, b) => PAYOUT_ORDER.indexOf(a.disbursementRole) - PAYOUT_ORDER.indexOf(b.disbursementRole) || String(a.payeeName).localeCompare(String(b.payeeName)));

export function buildRecords(
  m: any,
  used: { provider: any; settlementVersion: any }
): Record<string, string | null> {
  const client = m.client || {};
  const incident = m.incidents?.[0];
  const probate = m.probateCase || {};
  const family = m.familyLawCase || {};
  const eviction = m.evictionsCase || {};
  const related: any[] = m.relatedParties || [];
  const intake = m.originatingIntakes?.[0] || {};

  const team: string[] = [];
  if (m.responsibleAttorney?.name) {
    team.push(`${m.responsibleAttorney.name} (${m.responsibleAttorney.title || 'Responsible attorney'})`);
  }
  for (const s of m.staffAssignments || []) {
    if (s.user?.name && s.userId !== m.responsibleAttorneyId) {
      team.push(`${s.user.name} (${s.assignmentRole || ROLE_LABELS[s.user.role] || 'Staff'})`);
    }
  }

  const people = new Map<string, string>();
  const addPerson = (name: any, role: any) => {
    const key = String(name || '').trim().toLowerCase();
    if (key && !people.has(key)) people.set(key, `${String(name).trim()} (${role})`);
  };
  addPerson(client.name, 'Client');
  for (const p of related) addPerson(p.name, p.roleLabel || 'Related party');
  if (intake.adverseParties && !related.length) addPerson(intake.adverseParties, 'Adverse party');

  const openTasks = (m.tasks || []).filter((t: any) => !/^Review Document Draft/i.test(t.title));
  const tasks = list(openTasks.map((t: any) => `${t.title}${t.dueDate ? ` (due ${longDate(t.dueDate)})` : ''}`));

  const activeExpenses = (m.expenses || []).filter(
    (e: any) => !['DRAFT', 'VOID', 'VOIDED', 'REJECTED', 'DELETED'].includes(String(e.status || '').toUpperCase())
  );
  const request =
    (m.medicalRecordRequests || []).find((r: any) => used.provider?.id && r.providerId === used.provider.id) || null;
  const payments = used.settlementVersion?.executionRecord?.lines || [];

  return {
    team: list(team),
    contactMethods: join([client.phone, client.email, client.address]),
    parties: people.size > 1 ? list([...people.values()]) : null,
    relatedParties: list(related.map((p) => `${p.name} (${p.roleLabel || 'Related party'})`)),
    openTasks: tasks,
    openTasksOrNone: Array.isArray(m.tasks) ? tasks || 'None on file' : null,
    feeTerms: feeTerms(m),
    openInvoices: list(
      (m.invoices || [])
        .filter((i: any) => Number(i.balanceDue) > 0 && !/void|draft|cancel/i.test(i.status))
        .map((i: any) => `${i.invoiceNumber}: ${usd(i.balanceDue)} due ${longDate(i.dueDate)}`)
    ),
    questionnaireStatus: m.documentDrafts
      ? m.documentDrafts[0]
        ? `Prepared ${longDate(m.documentDrafts[0].createdAt)} (${m.documentDrafts[0].status})`
        : 'No questionnaire on file'
      : null,
    incidentSummary: incident
      ? join([
          incident.accidentType,
          incident.incidentDate ? `on ${longDate(incident.incidentDate)}` : null,
          incident.incidentTime ? `at ${incident.incidentTime}` : null,
          incident.incidentLocation ? `at ${incident.incidentLocation}` : null,
        ], ' ')
      : null,
    policeReport: join([incident?.policeAgency, incident?.reportNumber ? `report ${incident.reportNumber}` : null]),
    providers: list((m.medicalProviders || []).map((p: any) => join([p.providerName, treatmentDates(p)]))),
    injuries: list(
      (m.damagesRecords || []).map((d: any) => join([d.injuryCategory, d.anatomicalLocation, d.severityGrade]))
    ),
    caseExpenses: list(
      activeExpenses.map((e: any) => `${e.description || e.vendorName || e.category || e.expenseCode}: ${usd(e.amount)}`)
    ),
    liens: list(
      (m.liens || [])
        .filter((l: any) => !['WAIVED', 'REJECTED', 'VOID', 'EXCLUDED'].includes(String(l.status || '').toUpperCase()))
        .map((l: any) => `${l.lienholderName}: ${usd(lienPayoff(l))} (${l.status})`)
    ),
    lienholders: list((m.liens || []).map((l: any) => l.lienholderName)),
    creditors: list(
      (m.bankruptcyCase?.creditors || []).map((c: any) => `${c.creditorName} (${c.claimType}): ${usd(c.claimAmount)}`)
    ),
    immigrationParties: list(
      (m.immigrationCase?.parties || []).map((p: any) => `${p.name} (${p.relationshipRole})`)
    ),
    immigrationReceipts: list(
      (m.immigrationCase?.receipts || []).map((r: any) => `${r.formType} ${r.receiptNumber}: ${r.currentStatus}`)
    ),
    discoveryRequests: list(
      (m.litigationCase?.discoveryRequests || []).map(
        (d: any) => `${d.title} (${d.category}), due ${longDate(d.dueDate)}, ${d.status}`
      )
    ),
    beneficiaries: list(
      (probate.beneficiaries || []).map((x: any) =>
        [`${x.name} (${x.relationship})`, has(x.sharePercent) ? `${Number(x.sharePercent)}%` : null, x.specificGift]
          .filter(has)
          .join(', ')
      )
    ),
    estateAssets: list(
      (probate.assets || []).map((x: any) => `${x.description} (${x.assetType}): ${usd(x.appraisalValue ?? x.estimatedValue)}`)
    ),
    familySupport: join([
      has(family.monthlyChildSupport) ? `Child support ${usd(family.monthlyChildSupport)} per month` : null,
      has(family.monthlyAlimony) ? `Alimony ${usd(family.monthlyAlimony)} per month` : null,
    ]),
    familyOrders: list(
      (family.orders || []).map((o: any) =>
        join([`${o.orderTitle} (${o.status})`, o.entryDate ? `entered ${longDate(o.entryDate)}` : null, o.summaryTerms])
      )
    ),
    charges: list(
      (m.criminalCase?.charges || []).map(
        (c: any) => `Count ${c.countNumber}: ${c.chargeTitle}, ${c.statuteCode} (${c.severityClass})`
      )
    ),
    evictionParties: join([
      eviction.landlordName ? `${eviction.landlordName} (Landlord)` : null,
      eviction.tenantName ? `${eviction.tenantName} (Tenant)` : null,
    ]),
    authorizationStatus: request
      ? request.authorizationSigned
        ? `Enclosed, signed ${longDate(request.authorizationDate)}`.replace(/, signed $/, '')
        : null
      : null,
    settlementPayments: list(
      inPayoutOrder(payments).filter((p: any) => p.disbursementRole !== 'GROSS_DEPOSIT').map((p: any) => {
        const label = PAYMENT_LABELS[p.disbursementRole] || 'Payment';
        const payee = p.payeeName && !same(p.payeeName, label) ? `${label} to ${p.payeeName}` : label;
        return `${payee}: ${usd(p.amount)}`;
      })
    ),
  };
}

/** The payoff of one lien under the shared settlement rule. A lien already paid still shows what was paid. */
export function lienPayoff(lien: any): number {
  const paid = /^PAID/i.test(String(lien?.status || ''));
  return centsToDollars(resolveApprovedLienCents(paid ? { ...lien, status: 'NEGOTIATED' } : lien));
}

const BLANK = '______________________________';
const PI_KEYS = [
  'accidentDate', 'accidentType', 'accidentLocation', 'incidentDescription', 'knownInjuries', 'treatingProviders',
  'insuranceCompany', 'insuredName', 'claimNumber', 'knownEvidence',
];

/** The injury answers given at intake; a line to write on where there is no answer yet. */
export function buildPiIntake(m: any): Record<string, string> {
  const { piData } = stripPiMetadataBlock(m.originatingIntakes?.[0]?.matterSummary);
  return Object.fromEntries(
    PI_KEYS.map((k) => {
      const v = String(piData?.[k] ?? '').trim();
      return [k, v ? (k === 'accidentDate' ? longDate(v) : v) : BLANK];
    })
  );
}

export function practiceFlags(m: any): Record<string, boolean> {
  const id = String(m.practiceAreaId || m.practiceArea?.id || '').toLowerCase();
  const name = String(m.practiceArea?.name || '').toLowerCase();
  const pi = id === 'pa-pi' || name.includes('injury');
  const fam = id === 'pa-fam' || name.includes('family');
  const prob = id === 'pa-prob' || name.includes('probate');
  return {
    is_personal_injury: pi,
    is_family_law: fam,
    is_estate_probate: prob,
  };
}

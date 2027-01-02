/**
 * The path of a case in each practice area: the events that are recorded, the dates that follow from them, the extra
 * record lists, and what must be on record before the matter is closed.
 *
 * Only data and plain functions. Nothing here may import a service: closing a matter reads this file.
 */
import { bool, date, FieldSpecs, int, longText, money, REQUIRED, text } from './field-specs.js';
import { Span } from './court-days.js';

export type AreaId = 'pa-pi' | 'pa-bk' | 'pa-imm' | 'pa-civ' | 'pa-prob' | 'pa-fam' | 'pa-crim' | 'pa-app' | 'pa-evict';

export interface EventConfig {
  id: string;
  label: string;
  /** Groups the events on the screen; for probate these are the seven stages. */
  stage: string;
  /** The column of the case record that holds this date. Without one it is kept with the case path. */
  column?: string;
  /** The fact cannot be recorded without saying this, for example which order is appealed. */
  detail?: string;
  /** Cannot be earlier than these events. */
  after?: string[];
  /** The date can lie ahead (a hearing that is set). Everything else has already happened. */
  planned?: boolean;
}

/** Something a date counts from: an event, or one row of a list. */
export interface Anchor {
  key: string;
  day: string;
  /** Names the row in the title of the deadline. */
  label?: string;
  done?: string | null;
  /** Takes the place of the rule's own length of time. */
  span?: Span;
}

export interface DeadlineRule {
  id: string;
  title: string;
  /** The event it counts from, or rows: one deadline for each. */
  from: string | ((facts: Facts) => Anchor[]);
  fromLabel?: string;
  span: Span;
  /** The event that shows it was done. */
  done?: string;
  /** The end of a waiting period: the event may come on that day ('on') or only after it ('after'), never before. */
  earliest?: 'on' | 'after';
  source: string;
  /** True: a rule of court or a statute. False: a working interval of the office. */
  legal: boolean;
  /** Something the reviewing attorney has to weigh. */
  caution?: string;
  role: 'attorney' | 'paralegal' | 'billing';
  priority?: 'Urgent' | 'High' | 'Medium';
  /** Column of the case record that receives the date once an attorney has confirmed it. */
  column?: string;
  when?: (facts: Facts) => boolean;
}

export interface ListConfig {
  id: string;
  label: string;
  fields: FieldSpecs;
  /** Column that sorts the list. */
  sort: string;
  /** People who keep the books may write to it too. */
  money?: boolean;
  check?: (row: any, facts: Facts) => [field: string, message: string] | null;
  /** Columns of the case record that follow from the list. */
  sync?: (rows: any[]) => Record<string, any>;
}

export interface AreaConfig {
  name: string;
  /** The table with the case details, and what is read with it. */
  model?: string;
  include?: Record<string, any>;
  events: EventConfig[];
  rules: DeadlineRule[];
  lists: ListConfig[];
  /** What is still missing before the case can be called finished. */
  closing: (facts: Facts) => string[];
  totals?: (facts: Facts) => Record<string, number | string | boolean | null>;
}

/** Everything recorded about a case. */
export interface Facts {
  events: Record<string, { date: string; detail?: string }>;
  lists: Record<string, any[]>;
  case: any | null;
  /** Depositions on the calendar. */
  depositions: any[];
  liens: any[];
  settlements: any[];
}

export const dayOf = (value: any): string => (!value ? '' : value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10));
const cents = (value: any) => Math.round(Number(value || 0) * 100);
const dollars = (value: number) => `$${(value / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const sum = (rows: any[], pick: (row: any) => number) => rows.reduce((total, row) => total + pick(row), 0);
const missing = (facts: Facts, needed: Record<string, string>) =>
  Object.entries(needed).filter(([event]) => !facts.events[event]).map(([, message]) => message);
const rows = (facts: Facts, name: string): any[] => facts.case?.[name] || [];
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A reversal takes back the entry it names, so both count as nothing. */
const signed = (row: any, adds: string[], takes: string[]) =>
  adds.includes(row.entryType) ? cents(row.amount) : takes.includes(row.entryType) ? -cents(row.amount) : 0;

/** The rent ledger and the judgment of an eviction. */
export function evictionTotals(facts: Facts) {
  const rent = sum(facts.lists.rentLedger || [], (r) => signed(r, ['Rent charge', 'Late fee', 'Other charge', 'Payment reversed'], ['Payment', 'Credit']));
  const judgment = sum(facts.lists.judgments || [], (j) => cents(j.rent) + cents(j.damages) + cents(j.costs) + cents(j.attorneyFees));
  const collected = sum(facts.lists.collections || [], (c) => signed(c, ['Payment', 'Garnishment', 'Other recovery'], ['Payment reversed']));
  return {
    rentBalance: rent / 100,
    judgmentTotal: judgment / 100,
    collectedTotal: collected / 100,
    judgmentBalance: (judgment - collected) / 100,
  };
}

const ANSWER_21: Span = { days: 21 };
const CHECK_COUNT = 'The number of days could not be checked against the current rule. Check it before relying on this date.';

const appeals: AreaConfig = {
  name: 'Appeals',
  model: 'appealsCase',
  events: [
    { id: 'order', label: 'Order or judgment entered', stage: 'Order', detail: 'Which order or judgment is appealed' },
    { id: 'notice', label: 'Notice of appeal filed', stage: 'Notice', column: 'noticeOfAppealDate', after: ['order'] },
    { id: 'docketing', label: 'Docketing statement filed', stage: 'Notice', after: ['notice'] },
    { id: 'transcript', label: 'Transcript ordered', stage: 'Record', after: ['notice'] },
    { id: 'briefing', label: "Clerk's notice that the record is filed (Rule 13)", stage: 'Record', after: ['notice'] },
    { id: 'openingBrief', label: "Appellant's brief served", stage: 'Briefing', after: ['notice'] },
    { id: 'appelleeBrief', label: "Appellee's brief served", stage: 'Briefing', after: ['openingBrief'] },
    { id: 'replyBrief', label: 'Reply brief served', stage: 'Briefing', after: ['appelleeBrief'] },
    { id: 'argument', label: 'Oral argument', stage: 'Briefing', column: 'oralArgumentDate', after: ['notice'], planned: true },
    { id: 'decision', label: 'Decision issued', stage: 'Decision', detail: 'What the court decided', after: ['notice'] },
    { id: 'rehearing', label: 'Petition for rehearing decided', stage: 'Decision', after: ['decision'] },
    { id: 'remittitur', label: 'Remittitur (mandate) issued', stage: 'Mandate', after: ['decision'] },
  ],
  rules: [
    { id: 'app-notice', title: 'File the notice of appeal', from: 'order', span: { days: 30 }, done: 'notice', source: 'Utah R. App. P. 4(a)', legal: true, role: 'attorney', priority: 'Urgent', caution: 'Some orders have a shorter time (10 days in an eviction). A timely post-judgment motion moves the start.' },
    { id: 'app-docketing', title: 'File the docketing statement', from: 'notice', span: { days: 21 }, done: 'docketing', source: 'Utah R. App. P. 9', legal: true, role: 'attorney', priority: 'High' },
    { id: 'app-transcript', title: 'Order the transcript', from: 'docketing', span: { days: 21 }, done: 'transcript', source: 'Utah R. App. P. 11', legal: true, role: 'paralegal', priority: 'High' },
    { id: 'app-opening', title: "Appellant's brief is due", from: 'briefing', span: { days: 40 }, done: 'openingBrief', source: 'Utah R. App. P. 26(a)', legal: true, role: 'attorney', priority: 'Urgent', column: 'openingBriefDeadline' },
    { id: 'app-appellee', title: "Appellee's brief is due", from: 'openingBrief', span: { days: 30 }, done: 'appelleeBrief', source: 'Utah R. App. P. 26(a)', legal: true, role: 'attorney', priority: 'Urgent' },
    { id: 'app-reply', title: 'Reply brief is due', from: 'appelleeBrief', span: { days: 30 }, done: 'replyBrief', source: 'Utah R. App. P. 26(a)', legal: true, role: 'attorney', priority: 'High', column: 'replyBriefDeadline', caution: 'When argument is set less than 35 days after the appellee’s brief, the reply is due five days before argument.' },
    { id: 'app-rehearing', title: 'Decide on a petition for rehearing', from: 'decision', span: { days: 14 }, done: 'rehearing', source: 'Utah R. App. P. 35', legal: true, role: 'attorney', priority: 'Urgent' },
    { id: 'app-certiorari', title: 'Decide on a petition for certiorari', from: (f) => (f.events.rehearing || f.events.decision ? [{ key: '', day: (f.events.rehearing || f.events.decision).date, done: f.events.remittitur?.date }] : []), fromLabel: 'the final decision of the Court of Appeals', span: { days: 30 }, source: 'Utah R. App. P. 48', legal: true, role: 'attorney', priority: 'Urgent', caution: CHECK_COUNT, when: (f) => !/supreme/i.test(f.case?.appellateCourt || '') },
    { id: 'app-remittitur', title: 'Check whether the remittitur has issued', from: 'decision', span: { days: 45 }, done: 'remittitur', source: 'Office follow-up', legal: false, role: 'paralegal' },
  ],
  lists: [],
  closing: (f) => missing(f, { decision: 'No decision is recorded', remittitur: 'No remittitur (mandate) is recorded' }),
};

const probate: AreaConfig = {
  name: 'Probate',
  model: 'probateCase',
  include: { beneficiaries: true, assets: true, creditorClaims: true, accountEntries: true },
  events: [
    { id: 'petition', label: 'Petition or application filed', stage: '1. Appointment' },
    { id: 'appointment', label: 'Personal representative appointed, letters issued', stage: '1. Appointment', after: ['petition'] },
    { id: 'heirsTold', label: 'Heirs and devisees told of the appointment', stage: '2. Notices', after: ['appointment'] },
    { id: 'published', label: 'Notice to creditors first published', stage: '2. Notices', after: ['appointment'] },
    { id: 'claimsReviewed', label: 'All claims reviewed and answered', stage: '3. Claims', after: ['published'] },
    { id: 'inventory', label: 'Inventory completed', stage: '4. Inventory', after: ['appointment'] },
    { id: 'taxes', label: 'Tax returns filed or not needed', stage: '5. Accounting', after: ['appointment'] },
    { id: 'accounting', label: 'Final accounting delivered', stage: '5. Accounting', after: ['inventory'] },
    { id: 'distributionApproved', label: 'Distribution plan approved', stage: '6. Distribution', after: ['accounting'] },
    { id: 'distributed', label: 'Distribution made, receipts signed', stage: '6. Distribution', after: ['distributionApproved'] },
    { id: 'closingFiled', label: 'Closing statement or petition filed', stage: '7. Closing', after: ['distributed'] },
    { id: 'discharge', label: 'Personal representative discharged', stage: '7. Closing', detail: 'Order of discharge, or how the appointment ended', after: ['closingFiled'] },
  ],
  rules: [
    { id: 'pro-heirs', title: 'Tell the heirs and devisees of the appointment', from: 'appointment', span: { days: 30 }, done: 'heirsTold', source: 'Utah Code Title 75, Chapter 3, Part 7', legal: true, role: 'paralegal', priority: 'High', caution: CHECK_COUNT },
    { id: 'pro-inventory', title: 'Complete the inventory', from: 'appointment', span: { months: 3 }, done: 'inventory', source: 'Utah Code § 75-3-705', legal: true, role: 'attorney', priority: 'High', caution: 'This section was amended in 2025.' },
    { id: 'pro-claims-end', title: 'Last day for creditors to present claims', from: 'published', span: { months: 3 }, source: 'Utah Code § 75-3-801', legal: true, role: 'paralegal', priority: 'High', column: 'noticeDeadline', done: 'claimsReviewed', caution: 'Creditors who were written to directly can have longer.' },
    { id: 'pro-claims-answer', title: 'Answer every claim: a claim that is not answered counts as allowed', from: 'published', span: { months: 3, days: 60 }, done: 'claimsReviewed', source: 'Utah Code § 75-3-806', legal: true, role: 'attorney', priority: 'Urgent' },
    { id: 'pro-closing', title: 'Check whether the estate can be closed', from: 'appointment', span: { months: 6 }, done: 'closingFiled', earliest: 'on', source: 'Utah Code § 75-3-1003', legal: true, role: 'attorney', caution: CHECK_COUNT },
  ],
  lists: [],
  closing: (f) => {
    const out = missing(f, {
      appointment: 'No appointment is recorded',
      inventory: 'The inventory is not recorded as completed',
      accounting: 'No final accounting is recorded',
      distributed: 'The distribution is not recorded as made',
      discharge: 'The discharge of the personal representative is not recorded',
    });
    const open = rows(f, 'creditorClaims').filter((c) => ['Received', 'Under Review'].includes(c.status)).length;
    const unpaid = rows(f, 'creditorClaims').filter((c) => ['Allowed', 'Partially Allowed'].includes(c.status) && cents(c.paidAmount) < cents(c.allowedAmount ?? c.claimAmount)).length;
    if (open) out.push(`${count(open, 'creditor claim has', 'creditor claims have')} no decision`);
    if (unpaid) out.push(`${count(unpaid, 'allowed claim is', 'allowed claims are')} not fully paid`);
    const balance = sum(rows(f, 'accountEntries'), (e) => (['DISBURSEMENT', 'DISTRIBUTION', 'LOSS'].includes(e.entryType) ? -cents(e.amount) : cents(e.amount)));
    if (balance) out.push(`The estate account shows ${dollars(balance)} instead of zero`);
    return out;
  },
};

const family: AreaConfig = {
  name: 'Family Law',
  model: 'familyLawCase',
  include: { orders: true },
  events: [
    { id: 'petition', label: 'Petition filed', stage: 'Petition' },
    { id: 'served', label: 'Petition served', stage: 'Petition', after: ['petition'] },
    { id: 'answer', label: 'Answer filed', stage: 'Petition', after: ['petition'] },
    { id: 'mediation', label: 'Mediation', stage: 'Mediation', column: 'mediationDate', planned: true },
    { id: 'settlement', label: 'Stipulation signed', stage: 'Decree', after: ['petition'] },
    { id: 'decree', label: 'Decree entered', stage: 'Decree', after: ['petition'] },
  ],
  rules: [
    { id: 'fam-answer', title: 'Answer to the petition is due', from: 'served', span: ANSWER_21, done: 'answer', source: 'Utah R. Civ. P. 12(a)', legal: true, role: 'attorney', priority: 'High', caution: '30 days when the other party was served outside Utah.' },
    { id: 'fam-disclosure', title: 'Serve the financial declaration and disclosures', from: 'answer', span: { days: 14 }, source: 'Utah R. Civ. P. 26.1', legal: true, role: 'paralegal', priority: 'High' },
    { id: 'fam-disclosure-row', title: 'Financial disclosure is due', from: (f) => (f.lists.disclosures || []).filter((d) => d.dueDate).map((d) => ({ key: d.id, day: d.dueDate, label: `${d.party}, ${d.documentType}`, done: d.receivedDate })), fromLabel: 'the due date in the disclosure list', span: { days: 0 }, source: 'Disclosure list', legal: false, role: 'paralegal', priority: 'High' },
    { id: 'fam-waiting', title: 'The waiting period for a decree ends', from: 'petition', span: { days: 30 }, done: 'decree', earliest: 'on', source: 'Utah Code § 81-4-402', legal: true, role: 'attorney', when: (f) => /divorce|dissolution/i.test(f.case?.caseType || '') },
    { id: 'fam-qdro', title: 'Finish retirement orders and transfers under the decree', from: 'decree', span: { days: 30 }, source: 'Office follow-up', legal: false, role: 'paralegal' },
  ],
  lists: [
    {
      id: 'parties', label: 'Party', sort: 'role',
      fields: {
        name: text(200, REQUIRED),
        role: text(50, { required: true, oneOf: ['Petitioner', 'Respondent', 'Guardian ad litem', 'Intervenor', 'Other'] }),
        isClient: bool(), attorneyName: text(200), contact: text(255), notes: longText(),
      },
    },
    {
      id: 'children', label: 'Child', sort: 'birthDate',
      fields: { name: text(200, REQUIRED), birthDate: date(REQUIRED), livesWith: text(100, REQUIRED), parentTime: longText(), notes: longText() },
      check: (c) => (c.birthDate > new Date().toISOString().slice(0, 10) ? ['birthDate', 'cannot be in the future'] : null),
    },
    {
      id: 'disclosures', label: 'Financial disclosure', sort: 'dueDate',
      fields: {
        party: text(50, { required: true, oneOf: ['Petitioner', 'Respondent'] }),
        documentType: text(100, { required: true, oneOf: ['Financial declaration', 'Pay records', 'Tax returns', 'Bank statements', 'Retirement statements', 'Property and debt records', 'Other'] }),
        dueDate: date(), servedDate: date(), receivedDate: date(),
        status: text(30, { required: true, oneOf: ['Needed', 'Requested', 'Received', 'Served', 'Incomplete', 'Not applicable'] }),
        notes: longText(),
      },
      check: (d) =>
        d.status === 'Received' && !d.receivedDate ? ['receivedDate', 'is needed when the status is Received']
        : d.status === 'Served' && !d.servedDate ? ['servedDate', 'is needed when the status is Served']
        : null,
    },
  ],
  closing: (f) => {
    const out: string[] = [];
    const decree = f.events.decree || rows(f, 'orders').some((o) => /decree/i.test(`${o.orderType} ${o.orderTitle}`) && o.entryDate);
    if (!decree) out.push('No decree or final order is recorded');
    for (const role of ['Petitioner', 'Respondent']) if (!(f.lists.parties || []).some((p) => p.role === role)) out.push(`The ${role.toLowerCase()} is not in the list of parties`);
    if (f.case?.hasMinorChildren && !f.lists.children?.length) out.push('The case has minor children, but none is listed');
    const open = (f.lists.disclosures || []).filter((d) => ['Needed', 'Requested', 'Incomplete'].includes(d.status)).length;
    if (open) out.push(`${count(open, 'financial disclosure is', 'financial disclosures are')} still open`);
    return out;
  },
};

const criminal: AreaConfig = {
  name: 'Criminal Defense',
  model: 'criminalCase',
  include: { charges: true, pleaOffers: true, discoveryItems: true },
  events: [
    { id: 'arrest', label: 'Arrest or summons', stage: 'Charges' },
    { id: 'information', label: 'Information or indictment filed', stage: 'Charges' },
    { id: 'arraignment', label: 'Arraignment', stage: 'First hearings', column: 'arraignmentDate', planned: true },
    { id: 'preliminary', label: 'Preliminary hearing', stage: 'First hearings', column: 'preliminaryHearingDate', planned: true },
    { id: 'discoveryRequest', label: 'Discovery requested', stage: 'Discovery and motions' },
    { id: 'discoveryReceived', label: 'Discovery received from the prosecution', stage: 'Discovery and motions' },
    { id: 'trial', label: 'Trial', stage: 'Plea or trial', column: 'trialDate', planned: true },
    { id: 'outcome', label: 'Plea entered or verdict returned', stage: 'Plea or trial', detail: 'Plea or verdict on each count' },
    { id: 'sentence', label: 'Sentence entered', stage: 'Disposition', after: ['outcome'] },
    { id: 'dismissal', label: 'Case dismissed or acquitted', stage: 'Disposition', detail: 'How the case ended' },
  ],
  rules: [
    { id: 'cri-discovery', title: 'Follow up on the discovery request', from: 'discoveryRequest', span: { days: 14 }, done: 'discoveryReceived', source: 'Office follow-up', legal: false, role: 'paralegal' },
    { id: 'cri-plea', title: 'Plea offer expires', from: (f) => rows(f, 'pleaOffers').filter((o) => o.expiresOn).map((o) => ({ key: o.id, day: dayOf(o.expiresOn), label: `offer of ${dayOf(o.offerDate)}`, done: ['Open'].includes(o.status) ? null : dayOf(o.clientDecisionOn) || dayOf(o.expiresOn) })), fromLabel: 'the expiry date of the offer', span: { days: 0 }, source: 'Plea offer', legal: false, role: 'attorney', priority: 'Urgent' },
    { id: 'cri-motion-response', title: 'Response to a motion is due', from: (f) => (f.lists.motions || []).filter((m) => m.responseDueDate).map((m) => ({ key: m.id, day: m.responseDueDate, label: m.title, done: m.rulingDate })), fromLabel: 'the date in the motion list', span: { days: 0 }, source: 'Motion list', legal: false, role: 'attorney', priority: 'High' },
    { id: 'cri-trial-motions', title: 'Last check on motions before trial', from: 'trial', span: { days: -28 }, done: 'outcome', source: 'Office work plan', legal: false, role: 'attorney', priority: 'High', caution: 'The court’s order or Utah R. Crim. P. 12 can set an earlier date.' },
    { id: 'cri-sentence', title: 'Last day for sentencing', from: 'outcome', span: { days: 45 }, done: 'sentence', source: 'Utah R. Crim. P. 22(a)', legal: true, role: 'attorney', priority: 'High', caution: 'Not earlier than two days after the plea or verdict. The court can set another date when the defendant agrees.', when: (f) => !f.events.dismissal },
    { id: 'cri-new-trial', title: 'Decide on a motion for a new trial', from: 'sentence', span: { days: 14 }, source: 'Utah R. Crim. P. 24', legal: true, role: 'attorney', priority: 'Urgent' },
    { id: 'cri-appeal', title: 'Decide on an appeal', from: 'sentence', span: { days: 30 }, source: 'Utah R. App. P. 4(a)', legal: true, role: 'attorney', priority: 'Urgent' },
  ],
  lists: [
    {
      id: 'custody', label: 'Custody entry', sort: 'effectiveDate',
      fields: {
        effectiveDate: date(REQUIRED),
        custodyStatus: text(50, { required: true, oneOf: ['In custody', 'Released on bail', 'Released on own recognizance', 'Supervised release', 'Not arrested', 'Serving sentence', 'Released'] }),
        place: text(200), bailAmount: money(), conditions: longText(), notes: longText(),
      },
      sync: (list) => {
        const last = list[list.length - 1];
        return last ? { custodyStatus: last.custodyStatus, ...(last.bailAmount != null ? { bailAmount: last.bailAmount } : {}) } : {};
      },
    },
    {
      id: 'motions', label: 'Motion', sort: 'filedDate',
      fields: {
        title: text(255, REQUIRED), filedBy: text(50, { required: true, oneOf: ['Defense', 'Prosecution'] }),
        filedDate: date(), responseDueDate: date(), hearingDate: date(),
        ruling: text(50, { oneOf: ['Pending', 'Granted', 'Granted in part', 'Denied', 'Withdrawn'] }), rulingDate: date(), notes: longText(),
      },
      check: (m) =>
        m.ruling && m.ruling !== 'Pending' && !m.rulingDate ? ['rulingDate', 'is needed once there is a ruling']
        : m.filedDate && m.rulingDate && m.rulingDate < m.filedDate ? ['rulingDate', 'cannot be before the motion was filed']
        : null,
    },
    {
      id: 'sentences', label: 'Sentence', sort: 'sentenceDate',
      fields: {
        countNumber: int(REQUIRED), sentenceDate: date(REQUIRED), jailOrPrison: text(200), probation: text(200),
        fine: money(), restitution: money(), conditions: longText(), completedOn: date(),
      },
      check: (s, f) => (rows(f, 'charges').some((c) => c.countNumber === s.countNumber) ? null : ['countNumber', 'is not one of the recorded charges']),
    },
  ],
  closing: (f) => {
    const out: string[] = [];
    const charges = rows(f, 'charges');
    const open = charges.filter((c) => !String(c.disposition || '').trim() || /pending|awaiting/i.test(c.disposition)).length;
    if (!charges.length) out.push('No charge is recorded');
    if (open) out.push(`${count(open, 'charge has', 'charges have')} no disposition`);
    if (!f.events.dismissal && !f.events.sentence) out.push('Neither a sentence nor a dismissal is recorded');
    const motions = (f.lists.motions || []).filter((m) => !m.ruling || m.ruling === 'Pending').length;
    if (motions) out.push(`${count(motions, 'motion has', 'motions have')} no ruling`);
    return out;
  },
};

const NOTICE_REASONS = ['Nonpayment of rent', 'Breach of the lease', 'Nuisance or unlawful act', 'End of the lease term', 'Other'];

const eviction: AreaConfig = {
  name: 'Evictions',
  model: 'evictionsCase',
  events: [
    { id: 'noticeServed', label: 'Notice served on the tenant', stage: 'Notice', column: 'noticeServedDate' },
    { id: 'complaint', label: 'Complaint filed', stage: 'Court', after: ['noticeServed'] },
    { id: 'summons', label: 'Summons issued', stage: 'Court', column: 'summonsIssuedDate', after: ['noticeServed'] },
    { id: 'summonsServed', label: 'Summons and complaint served', stage: 'Court', after: ['complaint'] },
    { id: 'answer', label: 'Answer filed', stage: 'Court', after: ['summonsServed'] },
    { id: 'hearing', label: 'Occupancy hearing', stage: 'Court', column: 'occupancyHearingDate', after: ['complaint'], planned: true },
    { id: 'writ', label: 'Order of restitution issued', stage: 'Possession', column: 'writOfRestitutionDate', after: ['complaint'] },
    { id: 'writServed', label: 'Order of restitution served', stage: 'Possession', after: ['writ'] },
    { id: 'possession', label: 'Possession returned to the landlord', stage: 'Possession', detail: 'How: moved out, keys returned, or removed by the constable', after: ['noticeServed'] },
    { id: 'dismissal', label: 'Case dismissed or settled', stage: 'Judgment', detail: 'Terms of the dismissal or settlement' },
  ],
  rules: [
    { id: 'evi-notice', title: 'The notice period ends; the complaint can be filed after it', from: (f) => (f.lists.notices || []).filter((n) => n.servedDate && n.reliedOn).map((n) => ({ key: n.id, day: n.servedDate, label: n.noticeType, done: f.events.complaint?.date, span: n.businessDays ? { courtDays: n.noticeDays } : { days: n.noticeDays } })), fromLabel: 'service of the notice', span: { courtDays: 3 }, earliest: 'after', source: 'Utah Code § 78B-6-802', legal: true, role: 'attorney', priority: 'High', caution: 'Nonpayment of rent: three business days. Check the days for any other reason.' },
    { id: 'evi-answer', title: "The tenant's answer is due", from: 'summonsServed', span: { courtDays: 3 }, done: 'answer', source: 'Utah Code § 78B-6-807', legal: true, role: 'paralegal', priority: 'High', caution: 'The court can set another number of days in the summons.' },
    { id: 'evi-hearing', title: 'Last day for an occupancy hearing that was asked for', from: 'answer', span: { courtDays: 10 }, done: 'hearing', source: 'Utah Code § 78B-6-810', legal: true, role: 'attorney', priority: 'High' },
    { id: 'evi-vacate', title: 'The tenant must have moved out', from: 'writServed', span: { days: 3 }, done: 'possession', source: 'Utah Code § 78B-6-812', legal: true, role: 'paralegal', priority: 'Urgent', caution: 'The order itself can give a shorter or longer time.' },
    { id: 'evi-appeal', title: 'Last day to appeal the judgment', from: (f) => (f.lists.judgments || []).map((j) => ({ key: j.id, day: j.judgmentDate, label: j.judgmentType })), fromLabel: 'entry of the judgment', span: { days: 10 }, source: 'Utah R. App. P. 4(a)', legal: true, role: 'attorney', priority: 'High' },
  ],
  lists: [
    {
      id: 'notices', label: 'Notice', sort: 'servedDate',
      fields: {
        noticeType: text(100, REQUIRED), reason: text(50, { required: true, oneOf: NOTICE_REASONS }),
        noticeDays: int(REQUIRED), businessDays: bool(), reliedOn: bool(),
        servedDate: date(), servedBy: text(200), serviceMethod: text(100, { oneOf: ['Personal delivery', 'Certified or registered mail', 'Left with a suitable person and mailed', 'Posted on the premises', 'Other'] }),
        proofOfService: text(255), notes: longText(),
      },
      check: (n) =>
        n.noticeDays < 1 ? ['noticeDays', 'must be one day or more']
        : n.reason === 'Nonpayment of rent' && (n.noticeDays < 3 || (n.noticeDays === 3 && !n.businessDays)) ? ['noticeDays', 'must be at least 3 business days for nonpayment of rent (Utah Code § 78B-6-802)']
        : n.reliedOn && !(n.servedDate && n.serviceMethod && n.servedBy) ? ['servedDate', 'the date, the way and the person of service are needed for the notice the case relies on']
        : null,
      sync: (list) => {
        const used = list.filter((n) => n.reliedOn).pop();
        return used ? { noticeType: used.noticeType, noticeServedDate: used.servedDate } : {};
      },
    },
    {
      id: 'rentLedger', label: 'Rent ledger entry', sort: 'entryDate', money: true,
      fields: {
        entryDate: date(REQUIRED), entryType: text(30, { required: true, oneOf: ['Rent charge', 'Late fee', 'Other charge', 'Payment', 'Credit', 'Payment reversed'] }),
        description: text(255, REQUIRED), amount: money(REQUIRED), reference: text(100),
      },
      check: (r, f) => {
        if (!(r.amount > 0)) return ['amount', 'must be more than zero'];
        return r.entryType === 'Payment' ? duplicate(r, f.lists.rentLedger) : r.entryType === 'Payment reversed' ? reversal(r, f.lists.rentLedger) : null;
      },
      sync: (list) => {
        const balance = evictionTotals({ lists: { rentLedger: list } } as any).rentBalance;
        return list.length ? { outstandingBalance: Math.max(0, balance) } : {};
      },
    },
    {
      id: 'judgments', label: 'Judgment', sort: 'judgmentDate',
      fields: {
        judgmentDate: date(REQUIRED), judgmentType: text(50, { required: true, oneOf: ['Default', 'After hearing', 'After trial', 'By agreement'] }),
        rent: money(REQUIRED), damages: money(), costs: money(), attorneyFees: money(), interestRate: money({ max: 100 }), notes: longText(),
      },
    },
    {
      id: 'collections', label: 'Collection entry', sort: 'entryDate', money: true,
      fields: {
        entryDate: date(REQUIRED), entryType: text(30, { required: true, oneOf: ['Payment', 'Garnishment', 'Other recovery', 'Payment reversed'] }),
        amount: money(REQUIRED), reference: text(100, REQUIRED), notes: longText(),
      },
      check: (c, f) => {
        if (!(c.amount > 0)) return ['amount', 'must be more than zero'];
        if (!f.lists.judgments?.length) return ['entryDate', 'record the judgment first'];
        if (c.entryType === 'Payment reversed') return reversal(c, f.lists.collections);
        const others = (f.lists.collections || []).filter((x) => x.id !== c.id);
        const left = cents(evictionTotals({ ...f, lists: { ...f.lists, collections: others } }).judgmentBalance);
        return cents(c.amount) > left ? ['amount', `is more than the ${dollars(left)} still owed on the judgment`] : duplicate(c, f.lists.collections);
      },
    },
  ],
  totals: evictionTotals,
  closing: (f) => {
    const out: string[] = [];
    if (!f.events.possession && !f.events.dismissal) out.push('It is not recorded that the landlord has possession again');
    if (!f.lists.judgments?.length && !f.events.dismissal) out.push('Neither a judgment nor a dismissal is recorded');
    const left = cents(evictionTotals(f).judgmentBalance);
    if (left > 0) out.push(`${dollars(left)} of the judgment is not collected`);
    return out;
  },
};

/** The same reference on the same kind of entry is the same payment entered twice. */
function duplicate(row: any, list: any[] = []): [string, string] | null {
  const ref = String(row.reference || '').trim().toLowerCase();
  const same = ref && list.some((x) => x.id !== row.id && x.entryType === row.entryType && String(x.reference || '').trim().toLowerCase() === ref);
  return same ? ['reference', 'is already used by another payment'] : null;
}
function reversal(row: any, list: any[] = []): [string, string] | null {
  const ref = String(row.reference || '').trim().toLowerCase();
  const same = list.filter((x) => x.id !== row.id && ref && String(x.reference || '').trim().toLowerCase() === ref);
  const paid = same.find((x) => x.entryType !== 'Payment reversed' && cents(x.amount) === cents(row.amount));
  if (!paid) return ['reference', 'must be the reference of a payment of the same amount'];
  return same.some((x) => x.entryType === 'Payment reversed') ? ['reference', 'this payment is already reversed'] : null;
}

const civil: AreaConfig = {
  name: 'Civil Litigation',
  model: 'litigationCase',
  include: { serviceParties: true, discoveryRequests: true, pleadings: true, judgments: true },
  events: [
    { id: 'complaint', label: 'Complaint filed', stage: 'Pleadings', column: 'filingDate' },
    { id: 'answer', label: 'First answer filed', stage: 'Pleadings', after: ['complaint'] },
    { id: 'disclosuresServed', label: 'Our initial disclosures served', stage: 'Discovery' },
    { id: 'factDiscovery', label: 'Fact discovery closes', stage: 'Discovery', column: 'discoveryCutoffDate', planned: true },
    { id: 'trial', label: 'Trial', stage: 'Trial', column: 'trialDate', planned: true },
    { id: 'pretrialServed', label: 'Our pretrial disclosures served', stage: 'Trial' },
    { id: 'dismissal', label: 'Case dismissed or settled', stage: 'End', detail: 'Terms of the dismissal or settlement' },
  ],
  rules: [
    { id: 'civ-service', title: 'Serve the summons and complaint', from: (f) => (f.events.complaint ? rows(f, 'serviceParties').map((p) => ({ key: p.id, day: f.events.complaint.date, label: p.partyName, done: dayOf(p.serviceDate) })) : []), fromLabel: 'filing of the complaint', span: { days: 120 }, source: 'Utah R. Civ. P. 4(b)', legal: true, role: 'paralegal', priority: 'Urgent' },
    { id: 'civ-answer', title: 'Answer is due', from: (f) => rows(f, 'serviceParties').filter((p) => p.serviceDate).map((p) => ({ key: p.id, day: dayOf(p.serviceDate), label: p.partyName, done: /answer|filed|respond|default/i.test(p.responseStatus || '') ? dayOf(f.events.answer?.date) || dayOf(p.responseDueDate) || dayOf(p.serviceDate) : null })), fromLabel: 'service on the party', span: ANSWER_21, source: 'Utah R. Civ. P. 12(a)', legal: true, role: 'attorney', priority: 'Urgent', caution: '30 days when the party was served outside Utah; other time applies after a waiver.' },
    { id: 'civ-disclosures-plaintiff', title: 'Initial disclosures: plaintiff', from: 'answer', span: { days: 14 }, done: 'disclosuresServed', source: 'Utah R. Civ. P. 26(a)(2)', legal: true, role: 'paralegal', priority: 'High' },
    { id: 'civ-disclosures-defendant', title: 'Initial disclosures: defendant', from: 'answer', span: { days: 42 }, done: 'disclosuresServed', source: 'Utah R. Civ. P. 26(a)(2)', legal: true, role: 'paralegal', priority: 'High', caution: CHECK_COUNT },
    { id: 'civ-discovery', title: 'Discovery response is due', from: (f) => rows(f, 'discoveryRequests').filter((d) => d.dueDate && !/privilege log/i.test(d.category)).map((d) => ({ key: d.id, day: dayOf(d.dueDate), label: d.title, done: dayOf(d.completedDate) })), fromLabel: 'the due date in the discovery list', span: { days: 0 }, source: 'Discovery list', legal: false, role: 'paralegal', priority: 'High' },
    { id: 'civ-pleading', title: 'Response to a filing is due', from: (f) => rows(f, 'pleadings').filter((p) => p.responseDueDate).map((p) => ({ key: p.id, day: dayOf(p.responseDueDate), label: p.title, done: /responded|ruled|granted|denied|decided|closed/i.test(p.status) ? dayOf(p.responseDueDate) : null })), fromLabel: 'the response date in the pleadings list', span: { days: 0 }, source: 'Pleadings list', legal: false, role: 'attorney', priority: 'High' },
    { id: 'civ-dep-notice', title: 'Serve the deposition notice and book the reporter', from: (f) => deposition(f), fromLabel: 'the deposition', span: { days: -14 }, source: 'Office work plan', legal: false, role: 'paralegal', priority: 'High' },
    { id: 'civ-dep-outline', title: 'Finish the deposition outline and exhibits', from: (f) => deposition(f), fromLabel: 'the deposition', span: { days: -5 }, source: 'Office work plan', legal: false, role: 'attorney', priority: 'High' },
    { id: 'civ-dep-transcript', title: 'Get the transcript and ask the witness to review it', from: (f) => deposition(f, false), fromLabel: 'the deposition', span: { days: 21 }, source: 'Office work plan', legal: false, role: 'paralegal' },
    { id: 'civ-cutoff', title: 'Fact discovery closes', from: 'factDiscovery', span: { days: 0 }, source: 'Court schedule', legal: false, role: 'attorney', priority: 'High' },
    { id: 'civ-pretrial', title: 'Serve pretrial disclosures', from: 'trial', span: { days: -28 }, done: 'pretrialServed', source: 'Utah R. Civ. P. 26(a)(5)', legal: true, role: 'attorney', priority: 'Urgent', caution: 'A scheduling order can set an earlier date.' },
    { id: 'civ-objections', title: 'Object to exhibits and designate counter-testimony', from: 'trial', span: { days: -14 }, source: 'Utah R. Civ. P. 26(a)(5)', legal: true, role: 'attorney', priority: 'Urgent', caution: 'A scheduling order can set an earlier date.' },
    { id: 'civ-appeal', title: 'Last day to appeal', from: (f) => rows(f, 'judgments').map((j) => ({ key: j.id, day: dayOf(j.judgmentDate), label: j.judgmentTitle })), fromLabel: 'entry of the judgment', span: { days: 30 }, source: 'Utah R. App. P. 4(a)', legal: true, role: 'attorney', priority: 'Urgent' },
  ],
  lists: [],
  closing: (f) => {
    const out: string[] = [];
    if (!rows(f, 'judgments').length && !f.events.dismissal) out.push('Neither a judgment nor a dismissal is recorded');
    const open = rows(f, 'discoveryRequests').filter((d) => !d.completedDate && !/complete|withdrawn|privilege/i.test(`${d.status} ${d.category}`)).length;
    if (open && !f.events.dismissal) out.push(`${count(open, 'discovery request is', 'discovery requests are')} still open`);
    return out;
  },
};
function deposition(f: Facts, before = true): Anchor[] {
  const today = new Date().toISOString().slice(0, 10);
  return f.depositions.map((d) => ({ key: d.id, day: d.day, label: d.title.replace(/^Deposition: /, ''), done: before && d.day < today ? d.day : null }));
}

const PAID_LIEN = ['PAID', 'PAID & SATISFACTION RELEASED', 'WAIVED', 'REJECTED', 'VOID', 'EXCLUDED'];
const noPath = { events: [], rules: [], lists: [] };

export const AREAS: Record<AreaId, AreaConfig> = {
  'pa-pi': {
    // An injury claim that is filed in court follows the same court path as any civil case.
    ...civil,
    name: 'Personal Injury',
    closing: (f) => {
      const out: string[] = [];
      const open = f.liens.filter((l) => !PAID_LIEN.includes(String(l.status).toUpperCase())).length;
      if (open) out.push(`${count(open, 'lien is', 'liens are')} not recorded as paid, waived or rejected`);
      if (f.settlements.length && !f.settlements.some((s) => s.paid)) out.push('The settlement has not been paid out');
      return out;
    },
  },
  'pa-bk': {
    name: 'Bankruptcy',
    model: 'bankruptcyCase',
    ...noPath,
    closing: (f) => (f.case && !f.case.dischargeDate && !/dismiss|discharge|closed|converted/i.test(f.case.status) ? ['Neither a discharge nor a dismissal is recorded'] : []),
  },
  'pa-imm': {
    name: 'Immigration',
    model: 'immigrationCase',
    include: { receipts: true },
    ...noPath,
    closing: (f) => {
      const open = rows(f, 'receipts').filter((r) => !r.decisionDate).length;
      if (open) return [`${count(open, 'USCIS receipt has', 'USCIS receipts have')} no decision date`];
      return f.case && !rows(f, 'receipts').length && !/approved|denied|withdrawn|closed/i.test(f.case.status) ? ['No filing and no outcome is recorded'] : [];
    },
  },
  'pa-civ': civil,
  'pa-prob': probate,
  'pa-fam': family,
  'pa-crim': criminal,
  'pa-app': appeals,
  'pa-evict': eviction,
};

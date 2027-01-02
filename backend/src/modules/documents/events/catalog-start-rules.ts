/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * How each of the 300 catalog documents is started.
 *
 * - BUILT_IN: started by code that sends the document's own event (booking, payment, demand, closure ...).
 * - RECORD:   started when a saved record first shows the fact the trigger names (a witness is added, a trial date is set).
 * - DATE:     started by a date or an interval. Off until the firm switches it on, see catalog-date-triggers.ts.
 * - STEP:     the trigger is a decision or a piece of work that no saved record proves ("Filing action authorized").
 *             A person records it on the matter. It is never guessed from other data.
 *
 * Every start only makes a draft with a review task. Nothing is approved or sent from here.
 */

// Imported by the services that save records, so this file must not import a service itself.

export type StartKind = 'BUILT_IN' | 'RECORD' | 'DATE' | 'STEP';

export interface RecordContext {
  /** The case the record belongs to, where it is an entry of one. */
  parent?: any;
  clientName?: string;
  opposingNames?: string[];
}

export interface RecordRule {
  id: string;
  model: string;
  /** Shown to staff: what starts the document. */
  when: string;
  /** True once the record shows the fact. The document starts when this turns true, not on every save. */
  fact?: (record: any, context: RecordContext) => boolean;
  /** Or: starts when one of these fields changes (and when the record is created). */
  changes?: string[];
  /** The fact can happen again on a matter (another offer, another payment), so a finished draft does not stop a new one. */
  repeat?: boolean;
  /** The rule compares names with the client and the opposing parties. */
  needsParties?: boolean;
}

const has = (value: any) => value !== null && value !== undefined && String(value).trim() !== '';
const amount = (value: any) => Number(value || 0);
const like = (pattern: RegExp, ...values: any[]) => pattern.test(values.filter(has).join(' '));
const always = () => true;
const ahead = (value: any) => has(value) && new Date(value).getTime() > Date.now();

/** Free text such as "John Doe (Defendant)" names a person when it holds the whole name. */
export function namesParty(text: any, name: any): boolean {
  const clean = (v: any) => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const [a, b] = [clean(text), clean(name)];
  return b.length > 2 && ` ${a} `.includes(` ${b} `);
}
const byOpponent = (party: any, c: RecordContext) => (c.opposingNames || []).some((name) => namesParty(party, name));
const incoming = (category: RegExp) => (r: any, c: RecordContext) =>
  like(category, r.category, r.title) &&
  !namesParty(r.propoundingParty, c.clientName) &&
  (namesParty(r.respondingParty, c.clientName) || byOpponent(r.propoundingParty, c));
const ownComplaintDraft = (r: any, c: RecordContext) =>
  like(/complaint/i, r.pleadingType) &&
  !like(/amended|third|cross|counter|answer/i, r.pleadingType, r.title) &&
  r.status === 'Draft' &&
  !has(r.filedDate) &&
  !byOpponent(r.filingParty, c);
const eventOf = (...types: string[]) => (r: any) => types.includes(r.eventType) && ahead(r.startTime);
const eventNamed = (pattern: RegExp) => (r: any) => like(pattern, r.title) && r.eventType !== 'Filing Deadline' && ahead(r.startTime);
const visa = (pattern: RegExp) => (r: any) => like(pattern, r.visaCategory);
const NON_IMMIGRANT = /non-?immigrant|\bH-?1B|\bL-?1|\bO-?1/i;
const vendorFor = (pattern: RegExp) => (r: any) => like(pattern, r.serviceScope, r.vendor?.category) && r.status !== 'CANCELLED';

const rule = (id: number, model: string, when: string, rest: Omit<RecordRule, 'id' | 'model' | 'when'>): RecordRule => ({
  id: `CAT-${String(id).padStart(3, '0')}`,
  model,
  when,
  ...rest,
});

export const RECORD_RULES: RecordRule[] = [
  // ---- Every practice area ----
  rule(4, 'matter', 'A matter is saved with a billing type other than contingency', {
    fact: (r) => has(r.billingType) && r.billingType !== 'Contingency',
  }),
  rule(5, 'matter', 'A matter is saved with contingency billing', { fact: (r) => r.billingType === 'Contingency' }),
  rule(11, 'task', 'A document request is added for the client', { fact: (r) => like(/\[DOC_REQ\]/, r.description), repeat: true }),
  rule(14, 'calendarEvent', 'A hearing, trial, deposition, mediation or client conference is put on the calendar', {
    fact: eventOf('Hearing', 'Trial', 'Deposition', 'Mediation', 'Client Conference'),
    repeat: true,
  }),
  rule(29, 'trustRequest', 'A trust payment whose purpose is a refund is approved', {
    fact: (r) => r.status === 'PAID' && r.requestType === 'DISBURSEMENT' && like(/refund/i, r.purpose),
    repeat: true,
  }),

  // ---- Civil litigation ----
  rule(32, 'litigationHold', 'The first recipient of a litigation hold is added', { fact: always }),
  rule(33, 'litigationHold', 'A recipient of a litigation hold is added', { fact: always, repeat: true }),
  rule(36, 'relatedParty', 'A witness is added to the related parties', {
    fact: (r) => like(/witness/i, r.roleId, r.roleLabel) && !like(/expert/i, r.roleId, r.roleLabel),
    repeat: true,
  }),
  rule(36, 'trialNotebookItem', 'A witness is added to the trial notebook', { fact: (r) => like(/^witness/i, r.section), repeat: true }),
  rule(41, 'pleadingRecord', 'The firm adds a draft complaint to the pleadings', { fact: ownComplaintDraft, needsParties: true }),
  rule(42, 'pleadingRecord', 'The firm adds a draft complaint to the pleadings', { fact: ownComplaintDraft, needsParties: true }),
  rule(43, 'litigationServiceParty', 'A party to be served is added', { fact: always, repeat: true }),
  rule(44, 'litigationServiceParty', 'Waiver or acknowledgment is chosen as the way of service', {
    fact: (r) => like(/waiver|acknowledg/i, r.serviceMethod),
    repeat: true,
  }),
  rule(45, 'litigationServiceParty', 'A service attempt or its result is recorded', {
    fact: (r) => amount(r.attemptsCount) > 0 || ['Attempted', 'Served', 'Failed'].includes(r.status),
    repeat: true,
  }),
  rule(54, 'courtHearing', 'A scheduling conference is recorded', { fact: (r) => like(/scheduling|case management/i, r.hearingType) }),
  rule(54, 'calendarEvent', 'A scheduling conference is put on the calendar', { fact: eventNamed(/scheduling conference|case management/i) }),
  rule(61, 'discoveryRequest', 'Interrogatories to the client are recorded', { fact: incoming(/interrogator/i), repeat: true, needsParties: true }),
  rule(62, 'discoveryRequest', 'Production requests to the client are recorded', { fact: incoming(/production/i), repeat: true, needsParties: true }),
  rule(63, 'discoveryRequest', 'Requests for admission to the client are recorded', { fact: incoming(/admission/i), repeat: true, needsParties: true }),
  rule(67, 'discoveryRequest', 'A withheld document is entered in the privilege log', { fact: (r) => like(/privilege log/i, r.category), repeat: true }),
  rule(80, 'calendarEvent', 'A deposition is put on the calendar', { fact: eventOf('Deposition'), repeat: true }),
  rule(84, 'pleadingRecord', 'A motion filed by an opposing party is recorded', {
    fact: (r, c) => like(/motion/i, r.pleadingType) && byOpponent(r.filingParty, c),
    repeat: true,
    needsParties: true,
  }),
  rule(88, 'courtHearing', 'A hearing is recorded', { fact: (r) => ahead(r.hearingDate), repeat: true }),
  rule(88, 'calendarEvent', 'A hearing is put on the calendar', { fact: eventOf('Hearing'), repeat: true }),
  rule(89, 'calendarEvent', 'A mediation is put on the calendar', { fact: eventOf('Mediation') }),
  rule(91, 'litigationCase', 'A trial date is set', { fact: (r) => has(r.trialDate) }),
  rule(91, 'calendarEvent', 'A trial is put on the calendar', { fact: eventOf('Trial') }),
  rule(95, 'litigationJudgment', 'Enforcement of a judgment is started', {
    fact: (r) => ['Abstract Recorded', 'Writ Issued', 'Garnishment Active'].includes(r.enforcementStatus),
  }),

  // ---- Personal injury ----
  rule(97, 'insurancePolicy', "A policy covering the client's own side is added", {
    fact: (r) => like(/1st party|first party|\bPIP\b|\bUI?M\b|uninsured|underinsured|med(ical)? ?pay/i, r.coverageType),
    repeat: true,
  }),
  rule(98, 'medicalProvider', 'A treating provider is added', { fact: always, repeat: true }),
  rule(100, 'matter', 'A personal injury matter is opened', { fact: always }),
  rule(101, 'incident', 'The accident details are saved', { fact: always }),
  rule(102, 'insurancePolicy', 'An insurance policy is added', { fact: always, repeat: true }),
  rule(103, 'insurancePolicy', 'A policy is saved without its number or limits', { fact: (r) => !has(r.policyNumber) || !has(r.policyLimits) }),
  rule(105, 'incident', 'The investigating police agency is saved', { fact: (r) => has(r.policeAgency) }),
  rule(110, 'relatedParty', 'A witness is added to the related parties', {
    fact: (r) => like(/witness/i, r.roleId, r.roleLabel) && !like(/expert/i, r.roleId, r.roleLabel),
    repeat: true,
  }),
  rule(114, 'medicalBill', 'A treatment bill is added', { fact: always }),
  rule(119, 'vendorAssignment', 'A record retrieval vendor is assigned', { fact: vendorFor(/retriev/i), repeat: true }),
  rule(120, 'vendorAssignment', 'A medical chronology vendor is assigned', { fact: vendorFor(/chronolog/i), repeat: true }),
  rule(121, 'vendorAssignment', 'A medical bill reviewer is assigned', { fact: vendorFor(/bill(ing)?\b.*(review|audit)|(review|audit).*\bbill/i), repeat: true }),
  rule(122, 'vendorAssignment', 'An accident reconstruction expert is assigned', { fact: vendorFor(/reconstruct/i), repeat: true }),
  rule(123, 'medicalRecordRequest', 'Medical records are received', { fact: (r) => r.status === 'Received', repeat: true }),
  rule(124, 'medicalBill', 'A treatment bill or its payments change', { changes: ['totalBilled', 'cachedBalanceOwed'], repeat: true }),
  rule(127, 'damages', 'Future treatment is marked as expected', { fact: (r) => r.futureTreatmentProjected === true }),
  rule(129, 'demandPackage', 'The demand readiness checklist is saved', { changes: ['checklistState'], repeat: true }),
  rule(131, 'demandPackage', 'A demand package is started', { fact: always, repeat: true }),
  rule(135, 'demandPackage', 'An offer or response of the insurer is recorded', {
    fact: (r) => has(r.counterOfferAmount) || has(r.responseReceivedDate),
    repeat: true,
  }),
  rule(137, 'lien', 'A possible lienholder is added without an amount', { fact: (r) => amount(r.assertedAmount) <= 0, repeat: true }),
  rule(138, 'lien', 'A lien is added with the amount claimed', { fact: (r) => amount(r.assertedAmount) > 0, repeat: true }),
  rule(141, 'settlement', 'A settlement calculation is saved', { fact: always }),
  rule(148, 'incident', 'The accident is saved as a wrongful death', { fact: (r) => like(/wrongful death/i, r.accidentType) }),

  // ---- Bankruptcy ----
  rule(152, 'bankruptcyCase', 'The bankruptcy details are saved with a chapter', { fact: (r) => has(r.chapter) }),
  rule(153, 'bankruptcyCase', 'The bankruptcy details are saved', { fact: always }),
  rule(155, 'bankruptcyScheduleItem', 'A household expense (Schedule J) is entered', { fact: (r) => r.scheduleCode === 'J' }),
  rule(156, 'bankruptcyScheduleItem', 'An asset (Schedule A/B) is entered', { fact: (r) => r.scheduleCode === 'A/B' }),
  rule(161, 'bankruptcyScheduleItem', 'An exemption (Schedule C) is entered with its law', {
    fact: (r) => r.scheduleCode === 'C' && has(r.statutoryExemptionLaw),
  }),
  rule(171, 'bankruptcyChapter13Plan', 'The Chapter 13 plan is marked Proposed', { fact: (r) => r.status === 'Proposed', repeat: true }),
  rule(172, 'bankruptcyChapter13Plan', 'The figures of the Chapter 13 plan are saved or change', {
    changes: ['planMonths', 'priorityDebt', 'securedArrears', 'attorneyFeeBalance', 'unsecuredDebt', 'unsecuredDividendPct', 'trusteeFeePct'],
    repeat: true,
  }),
  rule(173, 'bankruptcyCase', 'The case is saved as Chapter 11', { fact: (r) => like(/\b11\b/, r.chapter) }),
  rule(179, 'bankruptcyCase', 'The date of the meeting of creditors is saved', { fact: (r) => has(r.meeting341Date) }),
  rule(184, 'bankruptcyCase', 'The discharge date is saved', { fact: (r) => has(r.dischargeDate) }),
  rule(185, 'matter', 'The bankruptcy matter is marked Concluded', { fact: (r) => r.status === 'Concluded' }),

  // ---- Immigration ----
  rule(186, 'matter', 'An immigration matter is opened', { fact: always }),
  rule(187, 'immigrationParty', 'A petitioner is added', { fact: (r) => like(/petitioner/i, r.relationshipRole), repeat: true }),
  rule(188, 'immigrationParty', 'A beneficiary is added', { fact: (r) => like(/beneficiary/i, r.relationshipRole), repeat: true }),
  rule(189, 'immigrationParty', 'A sponsor is added', { fact: (r) => like(/sponsor/i, r.relationshipRole), repeat: true }),
  rule(190, 'immigrationCase', 'An employment category is chosen', { fact: visa(/employ/i) }),
  rule(191, 'immigrationCase', 'The case category is chosen', { fact: (r) => has(r.visaCategory) }),
  rule(195, 'immigrationCase', 'A family category is chosen', { fact: visa(/family/i) }),
  rule(197, 'immigrationCase', 'An adjustment of status category is chosen', { fact: visa(/adjustment|\bAOS\b/i) }),
  rule(202, 'immigrationCase', 'A nonimmigrant worker category is chosen', { fact: visa(NON_IMMIGRANT) }),
  rule(203, 'immigrationCase', 'An immigrant worker category is chosen', {
    fact: (r) => like(/employ|\bEB-?\d/i, r.visaCategory) && !like(NON_IMMIGRANT, r.visaCategory),
  }),
  rule(206, 'immigrationCase', 'The naturalization category is chosen', { fact: visa(/naturali[sz]ation|N-400/i) }),
  rule(211, 'immigrationCase', 'A consular processing category is chosen', { fact: visa(/consular/i) }),
  rule(218, 'uSCISReceiptRecord', 'An interview date is saved on a USCIS receipt', { fact: (r) => has(r.interviewDate), repeat: true }),

  // ---- Probate and trusts ----
  rule(221, 'matter', 'A probate or trust matter is opened', { fact: always }),
  rule(222, 'probateCase', 'The estate details are saved', { fact: always }),
  rule(233, 'probateCreditorClaim', 'A creditor claim is entered', { fact: always, repeat: true }),
  rule(234, 'probateCreditorClaim', 'A creditor claim is allowed or disallowed', {
    fact: (r) => ['Allowed', 'Partially Allowed', 'Disallowed'].includes(r.status),
    repeat: true,
  }),
  rule(240, 'probateCase', 'The case is saved as a trust administration', { fact: (r) => like(/trust/i, r.probateType) }),
  rule(241, 'probateAsset', 'An asset is entered in a trust administration', { fact: (_, c) => like(/trust/i, c.parent?.probateType) }),

  // ---- Family ----
  rule(258, 'familyLawCase', 'A mediation date is saved', { fact: (r) => has(r.mediationDate) }),
  rule(258, 'calendarEvent', 'A mediation is put on the calendar', { fact: eventOf('Mediation') }),
  rule(261, 'familyPropertyItem', 'A retirement account is entered', {
    fact: (r) => like(/retirement|pension|401 ?\(?k|403 ?\(?b|\bIRA\b|\bQDRO\b/i, r.category, r.description),
  }),
  rule(262, 'familyLawOrder', 'A decree is saved with its entry date', { fact: (r) => like(/decree/i, r.orderType, r.orderTitle) && has(r.entryDate) }),
  rule(265, 'matter', 'The family matter is marked Concluded', { fact: (r) => r.status === 'Concluded' }),

  // ---- Criminal defense ----
  rule(270, 'criminalDiscoveryItem', 'A discovery item is marked Disputed', { fact: (r) => r.status === 'Disputed', repeat: true }),
  rule(274, 'criminalPleaOffer', 'A plea offer is entered', { fact: always, repeat: true }),
  rule(275, 'criminalPleaOffer', "The client's decision on a plea offer is saved", {
    fact: (r) => ['Accepted', 'Rejected', 'Countered'].includes(r.clientDecision),
    repeat: true,
  }),
  rule(277, 'calendarEvent', 'A sentencing is put on the calendar', { fact: eventNamed(/sentencing/i) }),
  rule(280, 'criminalCharge', 'The disposition of a charge is saved', { fact: (r) => has(r.disposition) }),

  // ---- Appeals ----
  rule(283, 'appealsCase', 'The due date of the record is saved', { fact: (r) => has(r.recordDueDeadline) }),
  rule(284, 'appealsCase', 'The appellate docket number is saved', { fact: (r) => has(r.appellateDocketNumber) }),
  rule(287, 'appealsCase', "The due date of the client's reply brief is saved", {
    fact: (r) => has(r.replyBriefDeadline) && ['Appellant', 'Petitioner'].includes(r.appellantRole),
  }),
  rule(288, 'appealsCase', 'The oral argument date is saved', { fact: (r) => has(r.oralArgumentDate) }),
  rule(290, 'appealsCase', 'The status shows a decision or mandate', {
    fact: (r) => like(/decided|decision (issued|entered)|affirmed|reversed|remanded|mandate/i, r.status) && !like(/await|pending/i, r.status),
  }),

  rule(290, 'caseEvent', 'The decision or the remittitur is recorded', { fact: (r) => ['decision', 'remittitur'].includes(r.event) }),

  // ---- Evictions ----
  rule(297, 'evictionsCase', 'The occupancy hearing date is saved', { fact: (r) => has(r.occupancyHearingDate) }),
  rule(297, 'calendarEvent', 'A hearing is put on the calendar', { fact: eventOf('Hearing') }),
];

const ids = (...numbers: number[]) => numbers.map((n) => `CAT-${String(n).padStart(3, '0')}`);

export const BUILT_IN_IDS = new Set(
  ids(1, 2, 3, 10, 19, 21, 23, 24, 28, 31, 96, 112, 113, 116, 130, 140, 143, 144, 145, 146, 150, 151, 157, 180, 220, 246, 250, 266, 281, 291, 300)
);

/** What each dated document waits for. {n} is the number the firm sets. */
export const DATE_RULES: Record<string, { when: string; unit?: 'days' | 'dollars' }> = {
  'CAT-012': { when: 'A document request to the client is past its due date' },
  'CAT-013': { when: 'An active matter has had no status report for {n} days', unit: 'days' },
  'CAT-020': { when: 'A matter was closed {n} days ago', unit: 'days' },
  'CAT-022': { when: 'A new month starts and the matter has an unpaid invoice' },
  'CAT-025': { when: 'The available trust balance falls below ${n}', unit: 'dollars' },
  'CAT-104': { when: 'A policy has had no claim number for {n} days', unit: 'days' },
  'CAT-117': { when: 'A medical records request is past its due date' },
  'CAT-128': { when: 'Treatment continues and no update was asked for in {n} days', unit: 'days' },
  'CAT-134': { when: 'The response date of a demand that was sent has passed' },
  'CAT-219': { when: "A person's immigration status expires within {n} days", unit: 'days' },
  'CAT-235': { when: 'An open estate has had no beneficiary report for {n} days', unit: 'days' },
};

/** Steps that are office work. Every other step is a legal decision and needs someone who may approve documents. */
const STAFF_STEPS = new Set(
  ids(
    27, 30, 35, 37, 55, 56, 70, 72, 86, 92, 99, 107, 108, 109, 111, 115, 118, 126, 132, 142, 147, 175, 176, 182, 193, 194,
    214, 216, 223, 230, 242, 251, 271, 278, 279, 286, 292, 294
  )
);

const recordIds = new Set(RECORD_RULES.map((r) => r.id));

export function startKind(catalogId: string): StartKind {
  if (BUILT_IN_IDS.has(catalogId)) return 'BUILT_IN';
  if (recordIds.has(catalogId)) return 'RECORD';
  return DATE_RULES[catalogId] ? 'DATE' : 'STEP';
}

/** Whether recording the step is a legal decision. Facts and dates are not. */
export function needsAttorney(catalogId: string): boolean {
  return startKind(catalogId) === 'STEP' && !STAFF_STEPS.has(catalogId);
}

/** The rules a save sets off: the fact is there now and was not there before. */
export function rulesSetOff(model: string, before: any | null, after: any, context: RecordContext = {}): RecordRule[] {
  const text = (value: any) => {
    if (value === null || value === undefined) return '';
    if (value instanceof Date) return value.toISOString();
    if (typeof value !== 'object') return String(value);
    return value.toFixed ? String(Number(value)) : JSON.stringify(value);
  };
  return RECORD_RULES.filter((r) => {
    if (r.model !== model) return false;
    if (r.changes) return !before || r.changes.some((field) => text(before[field]) !== text(after[field]));
    return r.fact!(after, context) && !(before && r.fact!(before, context));
  });
}

const plain = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * The document a task asks for: its title is the document's name or trigger, or holds its number (CAT-043).
 * Only office work counts. A task cannot stand in for an attorney's decision.
 */
export function documentsNamedByTask<T extends { catalogId: string; title: string; trigger: string }>(title: string, items: T[]): T[] {
  if (/^review document draft/i.test(title)) return [];
  const codes = new Set((title.toUpperCase().match(/\bCAT-\d{3}\b/g) || []) as string[]);
  const wanted = plain(title);
  return items.filter(
    (i) =>
      ['RECORD', 'STEP'].includes(startKind(i.catalogId)) &&
      !needsAttorney(i.catalogId) &&
      (codes.has(i.catalogId) || plain(i.title) === wanted || plain(i.trigger) === wanted)
  );
}

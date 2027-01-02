/**
 * The record lists of the practice areas: what each one stores and which columns its table shows.
 * Field names are the server's own. Used with components/shared/RecordPanel.
 */

const notes = { name: 'notes', label: 'Notes', type: 'textarea' };

export const CREDITOR_CLAIMS = {
  title: 'Creditor Claims',
  description: 'Claims presented against the estate, the decision on each one, and what was paid.',
  addLabel: 'Add Claim',
  emptyText: 'No creditor claims have been recorded for this estate.',
  fields: [
    { name: 'claimantName', label: 'Claimant', required: true },
    { name: 'claimantAddress', label: 'Claimant address' },
    { name: 'claimBasis', label: 'Basis of the claim', wide: true },
    { name: 'claimAmount', label: 'Amount claimed', type: 'money', required: true },
    { name: 'receivedDate', label: 'Date received', type: 'date' },
    { name: 'priorityClass', label: 'Priority class', help: 'As decided by the attorney.' },
    { name: 'status', label: 'Status', type: 'select', required: true, default: 'Received', options: ['Received', 'Under Review', 'Allowed', 'Partially Allowed', 'Disallowed', 'Paid', 'Withdrawn'] },
    { name: 'allowedAmount', label: 'Amount allowed', type: 'money' },
    { name: 'decisionDate', label: 'Decision date', type: 'date' },
    { name: 'paidAmount', label: 'Amount paid', type: 'money' },
    { name: 'paidDate', label: 'Date paid', type: 'date' },
    notes,
  ],
  columns: ['claimantName', 'claimBasis', 'receivedDate', 'claimAmount', 'status', 'allowedAmount', 'paidAmount'].map((name) => ({ name })),
};

export const ESTATE_ACCOUNT = {
  title: 'Estate Account',
  description: 'Money received and paid by the estate, in date order. This is a record for the accounting; it does not move money.',
  addLabel: 'Add Entry',
  emptyText: 'No receipts or payments have been recorded for this estate.',
  fields: [
    { name: 'entryDate', label: 'Date', type: 'date', required: true },
    {
      name: 'entryType', label: 'Type', type: 'select', required: true,
      options: [
        { value: 'OPENING_BALANCE', label: 'Opening balance (in)' },
        { value: 'RECEIPT', label: 'Receipt (in)' },
        { value: 'GAIN', label: 'Gain (in)' },
        { value: 'DISBURSEMENT', label: 'Payment (out)' },
        { value: 'DISTRIBUTION', label: 'Distribution to beneficiary (out)' },
        { value: 'LOSS', label: 'Loss (out)' },
      ],
    },
    { name: 'description', label: 'Description', required: true, wide: true },
    { name: 'counterparty', label: 'Received from / paid to' },
    { name: 'amount', label: 'Amount', type: 'money', required: true },
    { name: 'allocation', label: 'Principal or income', type: 'select', options: [{ value: 'PRINCIPAL', label: 'Principal' }, { value: 'INCOME', label: 'Income' }] },
    { name: 'reference', label: 'Check or reference no.' },
    notes,
  ],
  columns: ['entryDate', 'entryType', 'description', 'counterparty', 'allocation', 'amount'].map((name) => ({ name })),
};

export const PLEA_OFFERS = {
  title: 'Plea Offers',
  description: 'Each offer, when it was explained to the client, and what the client decided.',
  addLabel: 'Add Offer',
  emptyText: 'No plea offers have been recorded for this case.',
  fields: [
    { name: 'offerDate', label: 'Date of offer', type: 'date', required: true },
    { name: 'offeredBy', label: 'Offered by' },
    { name: 'chargesCovered', label: 'Charges covered', wide: true },
    { name: 'offerTerms', label: 'Terms of the offer', type: 'textarea', required: true },
    { name: 'sentenceRecommendation', label: 'Sentence recommendation', type: 'textarea' },
    { name: 'expiresOn', label: 'Offer expires', type: 'date' },
    { name: 'conveyedToClientOn', label: 'Explained to client on', type: 'date' },
    { name: 'clientDecision', label: "Client's decision", type: 'select', options: ['Undecided', 'Accepted', 'Rejected', 'Countered'] },
    { name: 'clientDecisionOn', label: 'Date of decision', type: 'date' },
    { name: 'status', label: 'Status', type: 'select', required: true, default: 'Open', options: ['Open', 'Accepted', 'Rejected', 'Countered', 'Expired', 'Withdrawn'] },
    notes,
  ],
  columns: ['offerDate', 'offeredBy', 'offerTerms', 'expiresOn', 'conveyedToClientOn', 'clientDecision', 'status'].map((name) => ({ name })),
};

export const MARITAL_PROPERTY = {
  title: 'Property and Debt Schedule',
  description: 'What each party owns and owes, how it is classified, and who is proposed to receive it.',
  addLabel: 'Add Property or Debt',
  emptyText: 'No property or debts have been recorded for this matter.',
  fields: [
    { name: 'itemType', label: 'Property or debt', type: 'select', required: true, default: 'ASSET', options: [{ value: 'ASSET', label: 'Property' }, { value: 'DEBT', label: 'Debt' }] },
    { name: 'category', label: 'Category', placeholder: 'For example: home, vehicle, retirement' },
    { name: 'description', label: 'Description', required: true, wide: true },
    { name: 'classification', label: 'Classification', type: 'select', required: true, options: ['Marital', 'Separate - Petitioner', 'Separate - Respondent', 'Mixed', 'Disputed'] },
    { name: 'titleHolder', label: 'In whose name' },
    { name: 'fairMarketValue', label: 'Fair market value', type: 'money' },
    { name: 'encumbrance', label: 'Amount owed', type: 'money' },
    { name: 'proposedAward', label: 'Proposed award', type: 'select', required: true, default: 'Undecided', options: ['Undecided', 'Petitioner', 'Respondent', 'Divided', 'Sold'] },
    { name: 'petitionerAmount', label: "Petitioner's part", type: 'money', help: 'Only when the item is divided.' },
    { name: 'respondentAmount', label: "Respondent's part", type: 'money', help: 'Only when the item is divided.' },
    notes,
  ],
  columns: [{ name: 'itemType' }, { name: 'description' }, { name: 'classification' }, { name: 'fairMarketValue' }, { name: 'encumbrance' }, { name: 'proposedAward' }],
};

export const PROOF_MATRIX = {
  title: 'Issues and Proof Matrix',
  description: 'Each claim or defense, what must be proved, and the evidence that supports it or is still missing.',
  addLabel: 'Add Claim or Issue',
  emptyText: 'No claims or issues have been recorded for this matter.',
  fields: [
    { name: 'claimTitle', label: 'Claim or defense', required: true, wide: true },
    { name: 'element', label: 'What must be proved', type: 'textarea' },
    { name: 'supportingEvidence', label: 'Evidence in hand', type: 'textarea' },
    { name: 'missingEvidence', label: 'Evidence still missing', type: 'textarea' },
    { name: 'witnesses', label: 'Witnesses' },
    { name: 'assignedResearch', label: 'Research assigned' },
    { name: 'status', label: 'Status', placeholder: 'For example: In review' },
  ],
  columns: ['claimTitle', 'element', 'supportingEvidence', 'missingEvidence', 'witnesses', 'assignedResearch', 'status'].map((name) => ({ name })),
};

export const LITIGATION_HOLDS = {
  title: 'Litigation Holds',
  description: 'Who was told to preserve evidence, when, and whether they confirmed. Saving an entry does not send a notice.',
  addLabel: 'Add Hold',
  emptyText: 'No litigation holds have been recorded for this matter.',
  fields: [
    { name: 'recipientName', label: 'Recipient', required: true },
    { name: 'department', label: 'Department or role' },
    { name: 'devicesCovered', label: 'Devices and accounts covered', type: 'textarea' },
    { name: 'status', label: 'Status', type: 'select', required: true, default: 'Not Sent', options: ['Not Sent', 'Issued', 'Acknowledged', 'Released'] },
    { name: 'issuedDate', label: 'Notice sent on', type: 'date' },
    { name: 'acknowledgedDate', label: 'Acknowledged on', type: 'date' },
    { name: 'releasedDate', label: 'Released on', type: 'date' },
    notes,
  ],
  columns: ['recipientName', 'department', 'devicesCovered', 'issuedDate', 'acknowledgedDate', 'status'].map((name) => ({ name })),
};

export const SERVICE_PARTIES = {
  title: 'Service of Process by Party',
  description: 'How and when each party was served, and the response date entered by the attorney for that party.',
  addLabel: 'Add Party',
  emptyText: 'No parties have been recorded for service.',
  fields: [
    { name: 'partyName', label: 'Party', required: true },
    { name: 'partyType', label: 'Role', placeholder: 'For example: Defendant' },
    { name: 'registeredAgent', label: 'Registered agent or place of service', wide: true },
    { name: 'processServer', label: 'Process server' },
    { name: 'serviceMethod', label: 'Method of service' },
    { name: 'attemptsCount', label: 'Attempts', type: 'number', min: 0, step: 1 },
    { name: 'status', label: 'Service status', type: 'select', required: true, default: 'Pending', options: ['Pending', 'Attempted', 'Served', 'Waived', 'Failed'] },
    { name: 'serviceDate', label: 'Date served', type: 'date' },
    { name: 'proofFiledDate', label: 'Proof of service filed', type: 'date' },
    { name: 'responseDueDate', label: 'Response due', type: 'date', help: 'Enter the date the attorney has confirmed. It is not calculated.' },
    { name: 'responseStatus', label: 'Response', placeholder: 'For example: Answer filed' },
    notes,
  ],
  columns: ['partyName', 'partyType', 'serviceMethod', 'serviceDate', 'proofFiledDate', 'responseDueDate', 'responseStatus', 'status'].map((name) => ({ name })),
};

export const SECTION_521 = {
  title: 'Section 521 Documents',
  description: 'Documents the debtor has to provide, when they came in, and when they were filed.',
  addLabel: 'Add Document',
  emptyText: 'No documents have been listed for this case.',
  fields: [
    { name: 'documentTitle', label: 'Document', required: true, wide: true },
    { name: 'status', label: 'Status', type: 'select', required: true, default: 'Pending', options: ['Pending', 'Received', 'Verified & Filed', 'Not Required'] },
    { name: 'receivedDate', label: 'Received on', type: 'date' },
    { name: 'filedDate', label: 'Filed on', type: 'date' },
    notes,
  ],
  columns: ['documentTitle', 'status', 'receivedDate', 'filedDate', 'notes'].map((name) => ({ name })),
};

export const CHAPTER_13_PLAN_FIELDS = [
  { name: 'planMonths', label: 'Plan length (months)', type: 'number', required: true, min: 1, step: 1 },
  { name: 'priorityDebt', label: 'Priority claims', type: 'money', required: true },
  { name: 'securedArrears', label: 'Secured claims and arrears paid by the trustee', type: 'money', required: true, help: 'With interest. Parts 3 and 6 of the plan.' },
  { name: 'attorneyFeeBalance', label: 'Attorney fee paid through the plan', type: 'money', required: true },
  { name: 'unsecuredDebt', label: 'General unsecured debt', type: 'money', required: true, help: 'With the unsecured part of claims valued under § 3.2.' },
  { name: 'unsecuredDividendPct', label: 'Paid to unsecured creditors (%)', type: 'number', required: true, min: 0, max: 100, step: '0.01' },
  { name: 'trusteeFeePct', label: 'Trustee fee (%)', type: 'number', required: true, min: 0, max: 100, step: '0.01', help: 'Enter the current rate. The attorney should confirm it.' },
  { name: 'status', label: 'Status', type: 'select', required: true, default: 'Draft', options: ['Draft', 'Proposed', 'Filed', 'Confirmed', 'Modified', 'Dismissed'] },
  notes,
];

/** Kept in the discovery register; the category says what kind of subpoena it is. */
export const isSubpoena = (record) => String(record.category || '').startsWith('Subpoena');

export const SUBPOENAS = {
  fields: [
    { name: 'respondingParty', label: 'Served on', required: true },
    { name: 'category', label: 'Type', type: 'select', required: true, options: ['Subpoena for documents', 'Subpoena to testify', 'Subpoena for both'] },
    { name: 'propoundingParty', label: 'Issued for (party)', required: true },
    { name: 'status', label: 'Status', type: 'select', required: true, default: 'Pending', options: ['Pending', 'Served', 'Objected', 'Completed', 'Withdrawn'] },
    { name: 'servedDate', label: 'Served on (date)', type: 'date' },
    { name: 'dueDate', label: 'Compliance due', type: 'date', required: true },
    { name: 'title', label: 'What is requested', required: true, wide: true },
    { name: 'notes', label: 'Notes', type: 'textarea' },
  ],
  columns: [{ name: 'respondingParty' }, { name: 'category' }, { name: 'title' }, { name: 'servedDate' }, { name: 'dueDate' }, { name: 'status' }],
};

/** Interrogatories, requests for production and requests for admission: the rest of the discovery register. */
export const isWrittenDiscovery = (record) => record.category !== 'Privilege Log' && !isSubpoena(record);

export const WRITTEN_DISCOVERY = {
  fields: [
    { name: 'title', label: 'Title of the set', required: true, wide: true },
    { name: 'category', label: 'Type', type: 'select', required: true, options: ['Interrogatories', 'Requests for Production', 'Requests for Admission', 'Other'] },
    { name: 'status', label: 'Status', type: 'select', required: true, default: 'Pending', options: ['Pending', 'Served', 'Objected', 'Completed', 'Withdrawn'] },
    { name: 'propoundingParty', label: 'Asked by', required: true },
    { name: 'respondingParty', label: 'To be answered by', required: true },
    { name: 'servedDate', label: 'Served on (date)', type: 'date' },
    { name: 'dueDate', label: 'Answer due', type: 'date', required: true, help: 'Enter the date the attorney has confirmed. It is not worked out here.' },
    { name: 'notes', label: 'Deficiencies and meet-and-confer notes', type: 'textarea' },
  ],
  columns: [{ name: 'title' }, { name: 'category' }, { name: 'propoundingParty' }, { name: 'respondingParty' }, { name: 'servedDate' }, { name: 'dueDate' }, { name: 'notes' }, { name: 'status' }],
};

export const CRIMINAL_DISCOVERY_ITEMS = {
  title: 'Utah Rule 16 Discovery & Disclosure Log',
  description: 'Bodycam footage, police reports, lab analyses, witness lists, and Brady/Giglio disclosures tracked by Bates range.',
  addLabel: 'Add Disclosure Item',
  emptyText: 'No Rule 16 discovery items have been logged for this case.',
  fields: [
    { name: 'itemTitle', label: 'Discovery Item / Exhibit', required: true, wide: true },
    { name: 'category', label: 'Category', type: 'select', required: true, default: 'Police Report', options: ['Police Report', 'Body Cam', 'Lab Report', 'Witness List', 'Brady/Giglio', 'Alibi Notice', 'Other'] },
    { name: 'disclosedBy', label: 'Disclosed By', type: 'select', required: true, default: 'Prosecution', options: ['Prosecution', 'Defense'] },
    { name: 'batesRange', label: 'Bates Range', placeholder: 'e.g. STATE-0001–0045' },
    { name: 'disclosureDate', label: 'Disclosure Date', type: 'date' },
    { name: 'status', label: 'Status', type: 'select', required: true, default: 'Received', options: ['Requested', 'Received', 'Produced', 'Reviewed', 'Disputed'] },
    notes,
  ],
  columns: ['itemTitle', 'category', 'disclosedBy', 'batesRange', 'disclosureDate', 'status'].map((name) => ({ name })),
};

export const LITIGATION_JUDGMENTS = {
  title: 'Judgments After Trial & Enforcement',
  description: 'Entered judgments, post-judgment statutory interest rates, abstract filings, and writ/garnishment enforcement status.',
  addLabel: 'Add Judgment Record',
  emptyText: 'No post-trial judgments have been entered for this matter.',
  fields: [
    { name: 'judgmentTitle', label: 'Judgment Title / Caption', required: true, wide: true },
    { name: 'judgmentType', label: 'Judgment Type', type: 'select', required: true, default: 'Jury Verdict', options: ['Jury Verdict', 'Bench Judgment', 'Summary Judgment', 'Default Judgment', 'Stipulated Judgment'] },
    { name: 'prevailingParty', label: 'Prevailing Party', required: true },
    { name: 'judgmentAmount', label: 'Principal Judgment Amount', type: 'money', required: true },
    { name: 'judgmentDate', label: 'Date Entered', type: 'date', required: true },
    { name: 'interestRate', label: 'Post-Judgment Interest (%)', type: 'number', min: 0, max: 100, step: '0.01' },
    { name: 'abstractRecordedDate', label: 'Abstract Recorded Date', type: 'date' },
    { name: 'enforcementStatus', label: 'Enforcement Status', type: 'select', required: true, default: 'Entered', options: ['Entered', 'Abstract Recorded', 'Writ Issued', 'Garnishment Active', 'Satisfied', 'Appealed'] },
    notes,
  ],
  columns: ['judgmentTitle', 'judgmentType', 'prevailingParty', 'judgmentAmount', 'judgmentDate', 'enforcementStatus'].map((name) => ({ name })),
};

export const FAMILY_PARTIES = {
  title: 'Parties',
  description: 'Everyone who takes part in the case.',
  addLabel: 'Add Party',
  emptyText: 'No parties have been recorded.',
  fields: [
    { name: 'name', label: 'Name', required: true },
    { name: 'role', label: 'Role', type: 'select', required: true, options: ['Petitioner', 'Respondent', 'Guardian ad litem', 'Intervenor', 'Other'] },
    { name: 'attorneyName', label: 'Attorney' },
    { name: 'contact', label: 'Phone or email' },
    { name: 'isClient', label: 'This is our client', type: 'checkbox' },
    notes,
  ],
  columns: ['name', 'role', 'isClient', 'attorneyName', 'contact'].map((name) => ({ name })),
};

export const FAMILY_CHILDREN = {
  title: 'Children and Parent-Time',
  description: 'The statutory schedules are in Utah Code Title 81, Chapter 9, Part 3. Write here what applies in this case.',
  addLabel: 'Add Child',
  emptyText: 'No children have been recorded.',
  fields: [
    { name: 'name', label: 'Name', required: true },
    { name: 'birthDate', label: 'Date of birth', type: 'date', required: true },
    { name: 'livesWith', label: 'Lives with', required: true },
    { name: 'parentTime', label: 'Parent-time', type: 'textarea' },
    notes,
  ],
  columns: ['name', 'birthDate', 'livesWith', 'parentTime'].map((name) => ({ name })),
};

export const FINANCIAL_DISCLOSURES = {
  title: 'Financial Disclosures',
  description: 'What each side has to give, when it is due, and when it came in. A due date makes a task.',
  addLabel: 'Add Disclosure',
  emptyText: 'No disclosures have been recorded.',
  fields: [
    { name: 'party', label: 'Party', type: 'select', required: true, options: ['Petitioner', 'Respondent'] },
    { name: 'documentType', label: 'Document', type: 'select', required: true, options: ['Financial declaration', 'Pay records', 'Tax returns', 'Bank statements', 'Retirement statements', 'Property and debt records', 'Other'] },
    { name: 'status', label: 'Status', type: 'select', required: true, default: 'Needed', options: ['Needed', 'Requested', 'Received', 'Served', 'Incomplete', 'Not applicable'] },
    { name: 'dueDate', label: 'Due', type: 'date' },
    { name: 'receivedDate', label: 'Received on', type: 'date' },
    { name: 'servedDate', label: 'Served on', type: 'date' },
    notes,
  ],
  columns: ['party', 'documentType', 'status', 'dueDate', 'receivedDate', 'servedDate'].map((name) => ({ name })),
};

export const CUSTODY_HISTORY = {
  title: 'Custody and Release',
  description: 'The latest entry is the custody status of the case.',
  addLabel: 'Add Entry',
  emptyText: 'No custody entries have been recorded.',
  fields: [
    { name: 'effectiveDate', label: 'From', type: 'date', required: true },
    { name: 'custodyStatus', label: 'Custody status', type: 'select', required: true, options: ['In custody', 'Released on bail', 'Released on own recognizance', 'Supervised release', 'Not arrested', 'Serving sentence', 'Released'] },
    { name: 'place', label: 'Place' },
    { name: 'bailAmount', label: 'Bail', type: 'money' },
    { name: 'conditions', label: 'Conditions', type: 'textarea' },
    notes,
  ],
  columns: ['effectiveDate', 'custodyStatus', 'place', 'bailAmount', 'conditions'].map((name) => ({ name })),
};

export const CRIMINAL_MOTIONS = {
  title: 'Motions',
  description: 'Motions of both sides. A response date makes a task.',
  addLabel: 'Add Motion',
  emptyText: 'No motions have been recorded.',
  fields: [
    { name: 'title', label: 'Motion', required: true, wide: true },
    { name: 'filedBy', label: 'Filed by', type: 'select', required: true, options: ['Defense', 'Prosecution'] },
    { name: 'filedDate', label: 'Filed on', type: 'date' },
    { name: 'responseDueDate', label: 'Response due', type: 'date' },
    { name: 'hearingDate', label: 'Hearing', type: 'date' },
    { name: 'ruling', label: 'Ruling', type: 'select', options: ['Pending', 'Granted', 'Granted in part', 'Denied', 'Withdrawn'] },
    { name: 'rulingDate', label: 'Date of the ruling', type: 'date' },
    notes,
  ],
  columns: ['title', 'filedBy', 'filedDate', 'responseDueDate', 'hearingDate', 'ruling', 'rulingDate'].map((name) => ({ name })),
};

export const SENTENCES = {
  title: 'Sentences',
  description: 'The sentence on each count.',
  addLabel: 'Add Sentence',
  emptyText: 'No sentences have been recorded.',
  fields: [
    { name: 'countNumber', label: 'Count no.', type: 'number', min: 1, step: 1, required: true },
    { name: 'sentenceDate', label: 'Sentenced on', type: 'date', required: true },
    { name: 'jailOrPrison', label: 'Jail or prison' },
    { name: 'probation', label: 'Probation' },
    { name: 'fine', label: 'Fine', type: 'money' },
    { name: 'restitution', label: 'Restitution', type: 'money' },
    { name: 'conditions', label: 'Conditions', type: 'textarea' },
    { name: 'completedOn', label: 'Completed on', type: 'date' },
  ],
  columns: ['countNumber', 'sentenceDate', 'jailOrPrison', 'probation', 'fine', 'restitution', 'completedOn'].map((name) => ({ name })),
};

export const EVICTION_NOTICES = {
  title: 'Notices and Service',
  description: 'The notices given to the tenant and the evidence of service. Mark the one the case relies on.',
  addLabel: 'Add Notice',
  emptyText: 'No notices have been recorded.',
  fields: [
    { name: 'reason', label: 'Reason', type: 'select', required: true, options: ['Nonpayment of rent', 'Breach of the lease', 'Nuisance or unlawful act', 'End of the lease term', 'Other'] },
    { name: 'noticeType', label: 'Name of the notice', required: true },
    { name: 'noticeDays', label: 'Days given', type: 'number', min: 1, step: 1, required: true },
    { name: 'businessDays', label: 'Count business days only', type: 'checkbox' },
    { name: 'servedDate', label: 'Served on', type: 'date' },
    { name: 'servedBy', label: 'Served by' },
    { name: 'serviceMethod', label: 'How it was served', type: 'select', options: ['Personal delivery', 'Certified or registered mail', 'Left with a suitable person and mailed', 'Posted on the premises', 'Other'] },
    { name: 'proofOfService', label: 'Evidence of service' },
    { name: 'reliedOn', label: 'The case relies on this notice', type: 'checkbox' },
    notes,
  ],
  columns: ['reason', 'noticeType', 'noticeDays', 'servedDate', 'serviceMethod', 'proofOfService', 'reliedOn'].map((name) => ({ name })),
};

const LEDGER_RULE = 'Entries are not changed or removed: a mistake is corrected with a credit or a reversal.';

export const RENT_LEDGER = {
  title: 'Rent Ledger',
  description: LEDGER_RULE,
  addLabel: 'Add Entry',
  emptyText: 'No rent entries have been recorded.',
  permission: ['matters:edit', 'payments:record'],
  fixed: true,
  fields: [
    { name: 'entryDate', label: 'Date', type: 'date', required: true },
    { name: 'entryType', label: 'Type', type: 'select', required: true, options: ['Rent charge', 'Late fee', 'Other charge', 'Payment', 'Credit', 'Payment reversed'] },
    { name: 'description', label: 'Description', required: true, wide: true },
    { name: 'amount', label: 'Amount', type: 'money', required: true },
    { name: 'reference', label: 'Check or reference no.', help: 'A reversal needs the reference of the payment.' },
  ],
  columns: ['entryDate', 'entryType', 'description', 'reference', 'amount'].map((name) => ({ name })),
};

export const EVICTION_JUDGMENTS = {
  title: 'Judgment',
  addLabel: 'Add Judgment',
  emptyText: 'No judgment has been recorded.',
  fields: [
    { name: 'judgmentDate', label: 'Entered on', type: 'date', required: true },
    { name: 'judgmentType', label: 'Type', type: 'select', required: true, options: ['Default', 'After hearing', 'After trial', 'By agreement'] },
    { name: 'rent', label: 'Rent', type: 'money', required: true },
    { name: 'damages', label: 'Damages', type: 'money' },
    { name: 'costs', label: 'Court costs', type: 'money' },
    { name: 'attorneyFees', label: 'Attorney fees', type: 'money' },
    { name: 'interestRate', label: 'Interest rate (%)', type: 'number', min: 0, max: 100, step: 0.01 },
    notes,
  ],
  columns: ['judgmentDate', 'judgmentType', 'rent', 'damages', 'costs', 'attorneyFees'].map((name) => ({ name })),
};

export const EVICTION_COLLECTIONS = {
  title: 'Collection',
  description: LEDGER_RULE,
  addLabel: 'Add Entry',
  emptyText: 'Nothing has been collected yet.',
  permission: ['matters:edit', 'payments:record'],
  fixed: true,
  fields: [
    { name: 'entryDate', label: 'Date', type: 'date', required: true },
    { name: 'entryType', label: 'Type', type: 'select', required: true, options: ['Payment', 'Garnishment', 'Other recovery', 'Payment reversed'] },
    { name: 'amount', label: 'Amount', type: 'money', required: true },
    { name: 'reference', label: 'Reference', required: true, help: 'A reversal needs the reference of the payment.' },
    notes,
  ],
  columns: ['entryDate', 'entryType', 'reference', 'amount', 'notes'].map((name) => ({ name })),
};

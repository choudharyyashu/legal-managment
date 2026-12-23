/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Litigation Practice Module Service
 */

import { AuthenticatedUser } from '../auth/auth.types.js';
import { DocumentEventBus } from '../documents/events/event-bus.js';
import { bool, CaseStore, date, DEFAULTED, EntryStore, int, invalidField, longText, money, REQUIRED, text } from '../practice-areas/practice-records.js';

export const litigationCases = new CaseStore({
  model: 'litigationCase',
  resource: 'LITIGATION_CASE',
  label: 'litigation case',
  fields: {
    courtJurisdiction: text(150),
    courtName: text(255),
    caseDocketNumber: text(100),
    presidingJudge: text(150),
    juryDemand: bool(DEFAULTED),
    litigationStage: text(50, DEFAULTED),
    filingDate: date(),
    trialDate: date(),
    discoveryCutoffDate: date(),
    notes: longText(),
  },
  include: {
    hearings: { orderBy: { hearingDate: 'asc' } },
    discoveryRequests: { orderBy: { dueDate: 'asc' } },
    pleadings: { orderBy: { createdAt: 'desc' } },
    trialNotebooks: { orderBy: { orderIndex: 'asc' } },
    judgments: { orderBy: { judgmentDate: 'desc' } },
  },
  auditDetails: (c) => ({ stage: c.litigationStage }),
});

export const hearings = new EntryStore(litigationCases, {
  model: 'courtHearing',
  resource: 'COURT_HEARING',
  label: 'Hearing',
  parentKey: 'litigationCaseId',
  fields: {
    hearingType: text(100, REQUIRED),
    hearingDate: date(REQUIRED),
    courtroom: text(100),
    judgeName: text(150),
    status: text(50, DEFAULTED),
    notes: longText(),
  },
  orderBy: { hearingDate: 'asc' },
  auditDetails: (h) => ({ hearingType: h.hearingType, hearingDate: h.hearingDate }),
});

export const discovery = new EntryStore(litigationCases, {
  model: 'discoveryRequest',
  resource: 'DISCOVERY_REQUEST',
  label: 'Discovery request',
  parentKey: 'litigationCaseId',
  fields: {
    title: text(255, REQUIRED),
    category: text(50, REQUIRED),
    propoundingParty: text(150, REQUIRED),
    respondingParty: text(150, REQUIRED),
    servedDate: date(),
    dueDate: date(REQUIRED),
    status: text(50, DEFAULTED),
    completedDate: date(),
    notes: longText(),
  },
  orderBy: { dueDate: 'asc' },
  auditDetails: (d) => ({ title: d.title, category: d.category }),
});

export const pleadings = new EntryStore(litigationCases, {
  model: 'pleadingRecord',
  resource: 'PLEADING_RECORD',
  label: 'Pleading',
  parentKey: 'litigationCaseId',
  fields: {
    title: text(255, REQUIRED),
    pleadingType: text(100, REQUIRED),
    filingParty: text(150, REQUIRED),
    filedDate: date(),
    responseDueDate: date(),
    status: text(50, DEFAULTED),
    ecfDocketNumber: text(50),
    notes: longText(),
  },
  orderBy: { createdAt: 'desc' },
  auditDetails: (p) => ({ title: p.title, type: p.pleadingType }),
});

export const trialNotebook = new EntryStore(litigationCases, {
  model: 'trialNotebookItem',
  resource: 'TRIAL_NOTEBOOK_ITEM',
  label: 'Trial notebook item',
  parentKey: 'litigationCaseId',
  fields: {
    section: text(100, REQUIRED),
    title: text(255, REQUIRED),
    description: longText(),
    admissibility: text(50),
    orderIndex: int(DEFAULTED),
  },
  orderBy: { orderIndex: 'asc' },
  auditDetails: (i) => ({ section: i.section, title: i.title }),
});

/** What has to be proved, with what, and what is still missing. */
export const proofMatrix = new EntryStore(litigationCases, {
  model: 'litigationProofElement',
  resource: 'PROOF_ELEMENT',
  label: 'Proof element',
  parentKey: 'litigationCaseId',
  fields: {
    claimTitle: text(255, REQUIRED),
    element: longText(),
    supportingEvidence: longText(),
    missingEvidence: longText(),
    witnesses: longText(),
    assignedResearch: longText(),
    status: text(50, DEFAULTED),
  },
  orderBy: { createdAt: 'asc' },
  auditDetails: (p) => ({ claimTitle: p.claimTitle, status: p.status }),
});

export const litigationHolds = new EntryStore(litigationCases, {
  model: 'litigationHold',
  resource: 'LITIGATION_HOLD',
  label: 'Litigation hold',
  parentKey: 'litigationCaseId',
  fields: {
    recipientName: text(200, REQUIRED),
    department: text(150),
    devicesCovered: longText(),
    issuedDate: date(),
    acknowledgedDate: date(),
    releasedDate: date(),
    status: text(50, { hasDefault: true, oneOf: ['Not Sent', 'Issued', 'Acknowledged', 'Released'] }),
    notes: longText(),
  },
  orderBy: { createdAt: 'asc' },
  check: (h) => {
    if (h.issuedDate && h.acknowledgedDate && h.acknowledgedDate < h.issuedDate) {
      throw invalidField('acknowledgedDate', 'cannot be before the hold was issued');
    }
    if (h.issuedDate && h.releasedDate && h.releasedDate < h.issuedDate) {
      throw invalidField('releasedDate', 'cannot be before the hold was issued');
    }
    const needed = { Issued: 'issuedDate', Acknowledged: 'acknowledgedDate', Released: 'releasedDate' }[h.status as string];
    if (needed && !h[needed]) throw invalidField(needed, `is needed for the status "${h.status}"`);
  },
  auditDetails: (h) => ({ recipientName: h.recipientName, status: h.status }),
});

/** Who was served, how and when. The answer date is typed by the firm: no court rule is applied here. */
export const serviceParties = new EntryStore(litigationCases, {
  model: 'litigationServiceParty',
  resource: 'SERVICE_PARTY',
  label: 'Party to be served',
  parentKey: 'litigationCaseId',
  fields: {
    partyName: text(200, REQUIRED),
    partyType: text(100),
    registeredAgent: text(200),
    processServer: text(200),
    serviceMethod: text(150),
    attemptsCount: int(),
    serviceDate: date(),
    proofFiledDate: date(),
    responseDueDate: date(),
    responseStatus: text(100),
    status: text(50, { hasDefault: true, oneOf: ['Pending', 'Attempted', 'Served', 'Waived', 'Failed'] }),
    notes: longText(),
  },
  orderBy: { createdAt: 'asc' },
  check: (p) => {
    if (p.status === 'Served' && !p.serviceDate) throw invalidField('serviceDate', 'is needed for the status "Served"');
    for (const field of ['proofFiledDate', 'responseDueDate']) {
      if (p.serviceDate && p[field] && p[field] < p.serviceDate) throw invalidField(field, 'cannot be before the date of service');
    }
  },
  auditDetails: (p) => ({ partyName: p.partyName, status: p.status }),
});

/** Post-trial judgments, interest, and enforcement tracking. */
export const judgments = new EntryStore(litigationCases, {
  model: 'litigationJudgment',
  resource: 'LITIGATION_JUDGMENT',
  label: 'Judgment',
  parentKey: 'litigationCaseId',
  fields: {
    judgmentTitle: text(255, REQUIRED),
    judgmentType: text(100, REQUIRED),
    prevailingParty: text(200, REQUIRED),
    judgmentAmount: money({ max: 1e11 }),
    judgmentDate: date(REQUIRED),
    interestRate: money({ max: 100 }),
    abstractRecordedDate: date(),
    enforcementStatus: text(50, { hasDefault: true, oneOf: ['Entered', 'Abstract Recorded', 'Writ Issued', 'Garnishment Active', 'Satisfied', 'Appealed'] }),
    notes: longText(),
  },
  orderBy: { judgmentDate: 'desc' },
  check: (j) => {
    if (j.judgmentDate && j.abstractRecordedDate && j.abstractRecordedDate < j.judgmentDate) {
      throw invalidField('abstractRecordedDate', 'cannot be before the judgment date');
    }
  },
  auditDetails: (j) => ({ judgmentTitle: j.judgmentTitle, judgmentAmount: j.judgmentAmount, enforcementStatus: j.enforcementStatus }),
});

export class LitigationService {
  /** Saved details, or null when none have been saved. */
  static getLitigationCase(matterId: string) {
    return litigationCases.get(matterId);
  }

  static async saveLitigationCase(matterId: string, data: any, currentUser: AuthenticatedUser) {
    const saved = await litigationCases.save(matterId, data, currentUser);
    DocumentEventBus.emitAsync('catalog.litigation_matter_opened', { matterId: saved.matterId }, { user: currentUser });
    return saved;
  }

  static getHearings(matterId: string) {
    return hearings.list(matterId);
  }

  static getDiscovery(matterId: string) {
    return discovery.list(matterId);
  }

  static createDiscovery(matterId: string, data: any, currentUser: AuthenticatedUser) {
    return discovery.create(matterId, data, currentUser);
  }

  static getPleadings(matterId: string) {
    return pleadings.list(matterId);
  }

  static createPleading(matterId: string, data: any, currentUser: AuthenticatedUser) {
    return pleadings.create(matterId, data, currentUser);
  }

  static getTrialNotebook(matterId: string) {
    return trialNotebook.list(matterId);
  }

  static createTrialNotebookItem(matterId: string, data: any, currentUser: AuthenticatedUser) {
    return trialNotebook.create(matterId, data, currentUser);
  }

  static async createHearing(matterId: string, data: any, currentUser: AuthenticatedUser) {
    const litigation = await litigationCases.get(matterId);
    return hearings.create(matterId, { ...data, judgeName: data?.judgeName || litigation?.presidingJudge }, currentUser);
  }
}

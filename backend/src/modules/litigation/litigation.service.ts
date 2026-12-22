/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Litigation Practice Module Service
 */

import { AuthenticatedUser } from '../auth/auth.types.js';
import { DocumentEventBus } from '../documents/events/event-bus.js';
import { bool, CaseStore, date, DEFAULTED, EntryStore, int, longText, REQUIRED, text } from '../practice-areas/practice-records.js';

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

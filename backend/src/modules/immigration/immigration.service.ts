/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Immigration Practice Module Service
 */

import { AuthenticatedUser } from '../auth/auth.types.js';
import { DocumentEventBus } from '../documents/events/event-bus.js';
import { saveNotes, withoutAnswers } from './immigration-form-data.js';
import { CaseStore, date, DEFAULTED, EntryStore, longText, REQUIRED, text } from '../practice-areas/practice-records.js';

export const immigrationCases = new CaseStore({
  model: 'immigrationCase',
  resource: 'IMMIGRATION_CASE',
  label: 'immigration case',
  fields: {
    visaCategory: text(100),
    alienRegistrationNum: text(50),
    usCISOnlineAccountNum: text(50),
    beneficiaryName: text(200),
    beneficiaryDob: date(),
    countryOfCitizenship: text(100),
    countryOfBirth: text(100),
    currentImmigrationStatus: text(100),
    classOfAdmission: text(50),
    i94Number: text(50),
    priorityDate: date(),
    status: text(50, DEFAULTED),
    notes: longText(),
  },
  include: { receipts: { orderBy: { filingDate: 'desc' } }, parties: { orderBy: { name: 'asc' } } },
  auditDetails: (c) => ({ visaCategory: c.visaCategory, status: c.status }),
});

export const receipts = new EntryStore(immigrationCases, {
  model: 'uSCISReceiptRecord',
  resource: 'USCIS_RECEIPT',
  label: 'USCIS receipt',
  parentKey: 'immigrationCaseId',
  fields: {
    receiptNumber: text(50, REQUIRED),
    formType: text(50, REQUIRED),
    filingDate: date(REQUIRED),
    noticeDate: date(),
    serviceCenter: text(100),
    currentStatus: text(150, DEFAULTED),
    biometricsDate: date(),
    rfeDueDate: date(),
    interviewDate: date(),
    decisionDate: date(),
    notes: longText(),
  },
  orderBy: { filingDate: 'desc' },
  auditDetails: (r) => ({ receiptNumber: r.receiptNumber, formType: r.formType }),
});

export const parties = new EntryStore(immigrationCases, {
  model: 'immigrationParty',
  resource: 'IMMIGRATION_PARTY',
  label: 'Immigration party',
  parentKey: 'immigrationCaseId',
  fields: {
    name: text(200, REQUIRED),
    relationshipRole: text(100, REQUIRED),
    citizenship: text(100),
    countryOfBirth: text(100),
    nationality: text(100),
    passportNumberLast4: text(10),
    visaCategory: text(100),
    i94Number: text(50),
    entryDate: date(),
    statusExpirationDate: date(),
    uscisReceiptNumber: text(50),
    priorityDate: date(),
    phone: text(50),
    email: text(150),
    address: text(255),
  },
  orderBy: { name: 'asc' },
  auditDetails: (p) => ({ name: p.name, role: p.relationshipRole }),
});
export class ImmigrationService {
  /** Saved details, or null when none have been saved. */
  static async getImmigrationCase(matterId: string) {
    return withoutAnswers(await immigrationCases.get(matterId));
  }

  static async saveImmigrationCase(matterId: string, data: any, currentUser: AuthenticatedUser) {
    // The answers of the questionnaire stand behind the notes and stay when the notes change.
    const { notes, ...details } = data || {};
    let saved = withoutAnswers(await immigrationCases.save(matterId, details, currentUser));
    if (notes !== undefined) {
      await saveNotes(saved.matterId, notes);
      saved = { ...saved, notes: String(notes ?? '').trim() || null };
    }
    if (['Approved', 'Denied', 'Decision', 'Decision Issued', 'RFE Issued'].includes(String(saved?.status || ''))) {
      DocumentEventBus.emitAsync(
        'catalog.decision_reviewed',
        { matterId: saved.matterId, customOverrides: { decision: saved.status } },
        { user: currentUser }
      );
    }
    return saved;
  }

  static getReceipts(matterId: string) {
    return receipts.list(matterId);
  }

  static createReceipt(matterId: string, data: any, currentUser: AuthenticatedUser) {
    return receipts.create(matterId, data, currentUser);
  }

  static getParties(matterId: string) {
    return parties.list(matterId);
  }

  static createParty(matterId: string, data: any, currentUser: AuthenticatedUser) {
    return parties.create(matterId, data, currentUser);
  }
}

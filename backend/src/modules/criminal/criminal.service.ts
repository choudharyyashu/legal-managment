/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Criminal Defense Practice Module Service
 */

import { AuthenticatedUser } from '../auth/auth.types.js';
import { DocumentEventBus } from '../documents/events/event-bus.js';
import { CaseStore, date, EntryStore, int, longText, money, REQUIRED, text } from '../practice-areas/practice-records.js';

export const criminalCases = new CaseStore({
  model: 'criminalCase',
  resource: 'CRIMINAL_CASE',
  label: 'criminal case',
  fields: {
    defendantName: text(200, REQUIRED),
    // The columns default to "Released on Bail" and "Arraignment Scheduled": facts someone has to state.
    custodyStatus: text(50, REQUIRED),
    status: text(50, REQUIRED),
    courtJurisdiction: text(150),
    caseDocketNumber: text(100),
    presidingJudge: text(150),
    prosecutingAgency: text(150),
    bailAmount: money(),
    arraignmentDate: date(),
    preliminaryHearingDate: date(),
    trialDate: date(),
    notes: longText(),
  },
  include: { charges: { orderBy: { countNumber: 'asc' } } },
  auditDetails: (c) => ({ status: c.status }),
});

export const charges = new EntryStore(criminalCases, {
  model: 'criminalCharge',
  resource: 'CRIMINAL_CHARGE',
  label: 'Charge',
  parentKey: 'criminalCaseId',
  fields: {
    countNumber: int(REQUIRED),
    statuteCode: text(100, REQUIRED),
    chargeTitle: text(255, REQUIRED),
    severityClass: text(50, REQUIRED),
    plea: text(50),
    disposition: text(100),
  },
  orderBy: { countNumber: 'asc' },
  auditDetails: (c) => ({ title: c.chargeTitle, statute: c.statuteCode }),
});
export class CriminalService {
  /** Saved details, or null when none have been saved. */
  static getCriminalCase(matterId: string) {
    return criminalCases.get(matterId);
  }

  static async saveCriminalCase(matterId: string, data: any, currentUser: AuthenticatedUser) {
    const saved = await criminalCases.save(matterId, data, currentUser);
    DocumentEventBus.emitAsync('catalog.criminal_matter_opened', { matterId: saved.matterId }, { user: currentUser });
    return saved;
  }

  static getCharges(matterId: string) {
    return charges.list(matterId);
  }

  static createCharge(matterId: string, data: any, currentUser: AuthenticatedUser) {
    return charges.create(matterId, data, currentUser);
  }
}

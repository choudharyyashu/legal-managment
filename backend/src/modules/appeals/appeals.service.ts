/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Appeals Practice Module Service
 */

import { AuthenticatedUser } from '../auth/auth.types.js';
import { DocumentEventBus } from '../documents/events/event-bus.js';
import { CaseStore, date, longText, REQUIRED, text } from '../practice-areas/practice-records.js';

export const appealsCases = new CaseStore({
  model: 'appealsCase',
  resource: 'APPEALS_CASE',
  label: 'appeal',
  fields: {
    // The columns default to a named court, "Notice Filed" and "Appellant": facts someone has to state.
    appellateCourt: text(150, REQUIRED),
    status: text(50, REQUIRED),
    appellantRole: text(50, REQUIRED),
    appellateDocketNumber: text(100),
    lowerCourtName: text(150),
    lowerCourtDocketNumber: text(100),
    noticeOfAppealDate: date(),
    recordDueDeadline: date(),
    openingBriefDeadline: date(),
    replyBriefDeadline: date(),
    oralArgumentDate: date(),
    notes: longText(),
  },
  auditDetails: (c) => ({ status: c.status, docket: c.appellateDocketNumber }),
});

export class AppealsService {
  /** Saved details, or null when none have been saved. */
  static getAppealsCase(matterId: string) {
    return appealsCases.get(matterId);
  }

  static async saveAppealsCase(matterId: string, data: any, currentUser: AuthenticatedUser) {
    const saved = await appealsCases.save(matterId, data, currentUser);
    DocumentEventBus.emitAsync('catalog.appeal_matter_opened', { matterId: saved.matterId }, { user: currentUser });
    return saved;
  }
}

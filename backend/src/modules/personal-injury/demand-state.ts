/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * What the demand form records about a demand's readiness: the ten checklist points, where the review stands and the
 * day it was prepared. They are kept together in the demand's checklist column, beside the link to its draft.
 */

import { AppError } from '../../errors/AppError.js';
import { AuthenticatedUser } from '../auth/auth.types.js';

/** The ten points, as the screen names them. */
export const DEMAND_CHECKLIST = [
  'incidentReport', 'liabilityEvidence', 'witnessStatements', 'medicalRecords', 'medicalBills',
  'lostWageDocuments', 'insuranceInformation', 'medicalChronology', 'supportingPhotographs', 'otherSupportingEvidence',
];

const APPROVED = 'Approved & Sent to Carrier';
export const DEMAND_REVIEW_STATUSES = ['Draft', 'Under Partner Review', 'Client Approved', APPROVED];

export interface DemandStateInput {
  checklistState?: Record<string, any> | null;
  attorneyReviewStatus?: string | null;
  datePrepared?: Date | string | null;
}

/** The column's new value: what is already there, with what was sent. What was not sent is left as it is. */
export function demandState(saved: Record<string, any> | null, sent: DemandStateInput, user: AuthenticatedUser): Record<string, any> {
  const state = { ...saved, ...sent.checklistState };
  if (sent.attorneyReviewStatus) {
    const newlyApproved = sent.attorneyReviewStatus === APPROVED && saved?.attorneyReviewStatus !== APPROVED;
    if (newlyApproved && !['attorney', 'super_admin'].includes(user.role)) {
      throw AppError.forbidden(`Only an attorney can set the review status to "${APPROVED}".`, 'ATTORNEY_APPROVAL_REQUIRED');
    }
    state.attorneyReviewStatus = sent.attorneyReviewStatus;
  }
  if (sent.datePrepared !== undefined) {
    state.datePrepared = sent.datePrepared ? new Date(sent.datePrepared).toISOString().slice(0, 10) : null;
  }
  return state;
}

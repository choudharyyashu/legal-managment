/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Criminal Defense Practice Module Service
 */

import { AuthenticatedUser } from '../auth/auth.types.js';
import { DocumentEventBus } from '../documents/events/event-bus.js';
import { CaseStore, date, EntryStore, int, invalidField, longText, money, REQUIRED, text } from '../practice-areas/practice-records.js';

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
  include: { charges: { orderBy: { countNumber: 'asc' } }, discoveryItems: { orderBy: { disclosureDate: 'desc' } } },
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

/** Every offer from the prosecution, when the client was told, and what the client decided. */
export const pleaOffers = new EntryStore(criminalCases, {
  model: 'criminalPleaOffer',
  resource: 'PLEA_OFFER',
  label: 'Plea offer',
  parentKey: 'criminalCaseId',
  fields: {
    offerDate: date(REQUIRED),
    offeredBy: text(150),
    chargesCovered: longText(),
    offerTerms: longText(REQUIRED),
    sentenceRecommendation: longText(),
    expiresOn: date(),
    conveyedToClientOn: date(),
    clientDecision: text(50, { oneOf: ['Accepted', 'Rejected', 'Countered', 'Undecided'] }),
    clientDecisionOn: date(),
    status: text(50, { hasDefault: true, oneOf: ['Open', 'Accepted', 'Rejected', 'Countered', 'Expired', 'Withdrawn'] }),
    notes: longText(),
  },
  orderBy: { offerDate: 'desc' },
  check: (o) => {
    for (const field of ['expiresOn', 'conveyedToClientOn', 'clientDecisionOn']) {
      if (o[field] && o.offerDate && o[field] < o.offerDate) throw invalidField(field, 'cannot be before the date of the offer');
    }
    const decided = o.clientDecision && o.clientDecision !== 'Undecided';
    // The client decides on an offer, so the client has to have been told about it first.
    if ((decided || o.status === 'Accepted') && !o.conveyedToClientOn) {
      throw invalidField('conveyedToClientOn', "is needed before the client's decision is recorded");
    }
    if (o.status === 'Accepted' && o.clientDecision !== 'Accepted') {
      throw invalidField('clientDecision', 'must be "Accepted" for an accepted offer');
    }
  },
  auditDetails: (o) => ({ offerDate: o.offerDate, status: o.status, clientDecision: o.clientDecision }),
});

/** Rule 16 discovery & prosecution/defense disclosure tracking. */
export const discoveryItems = new EntryStore(criminalCases, {
  model: 'criminalDiscoveryItem',
  resource: 'CRIMINAL_DISCOVERY_ITEM',
  label: 'Rule 16 disclosure item',
  parentKey: 'criminalCaseId',
  fields: {
    itemTitle: text(255, REQUIRED),
    category: text(100, REQUIRED),
    batesRange: text(100),
    disclosedBy: text(50, { required: true, oneOf: ['Prosecution', 'Defense'] }),
    disclosureDate: date(),
    status: text(50, { hasDefault: true, oneOf: ['Requested', 'Received', 'Produced', 'Reviewed', 'Disputed'] }),
    notes: longText(),
  },
  orderBy: { createdAt: 'desc' },
  auditDetails: (d) => ({ itemTitle: d.itemTitle, disclosedBy: d.disclosedBy, status: d.status }),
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

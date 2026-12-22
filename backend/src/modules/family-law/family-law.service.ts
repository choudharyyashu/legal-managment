/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Family Law Practice Module Service
 */

import { AuthenticatedUser } from '../auth/auth.types.js';
import { DocumentEventBus } from '../documents/events/event-bus.js';
import { bool, CaseStore, date, DEFAULTED, EntryStore, longText, money, REQUIRED, text } from '../practice-areas/practice-records.js';

export const familyLawCases = new CaseStore({
  model: 'familyLawCase',
  resource: 'FAMILY_LAW_CASE',
  label: 'family law case',
  fields: {
    caseType: text(100, REQUIRED),
    courtDocketNumber: text(100),
    marriageDate: date(),
    separationDate: date(),
    hasMinorChildren: bool(DEFAULTED),
    custodyArrangement: text(150),
    monthlyChildSupport: money({ max: 1e8 }),
    monthlyAlimony: money({ max: 1e8 }),
    status: text(50, DEFAULTED),
    mediationDate: date(),
    notes: longText(),
  },
  include: { orders: { orderBy: { entryDate: 'desc' } } },
  auditDetails: (c) => ({ caseType: c.caseType, status: c.status }),
});

export const familyOrders = new EntryStore(familyLawCases, {
  model: 'familyLawOrder',
  resource: 'FAMILY_LAW_ORDER',
  label: 'Order',
  parentKey: 'familyLawCaseId',
  fields: {
    orderTitle: text(200, REQUIRED),
    orderType: text(100, REQUIRED),
    entryDate: date(),
    effectiveDate: date(),
    signedByJudge: text(150),
    status: text(50, DEFAULTED),
    summaryTerms: longText(),
  },
  orderBy: { entryDate: 'desc' },
  auditDetails: (o) => ({ title: o.orderTitle, type: o.orderType }),
});

export class FamilyLawService {
  /** Saved details, or null when none have been saved. */
  static getFamilyLawCase(matterId: string) {
    return familyLawCases.get(matterId);
  }

  static async saveFamilyLawCase(matterId: string, data: any, currentUser: AuthenticatedUser) {
    const saved = await familyLawCases.save(matterId, data, currentUser);
    DocumentEventBus.emitAsync('catalog.family_matter_opened', { matterId: saved.matterId }, { user: currentUser });
    return saved;
  }

  static getOrders(matterId: string) {
    return familyOrders.list(matterId);
  }

  static createOrder(matterId: string, data: any, currentUser: AuthenticatedUser) {
    return familyOrders.create(matterId, data, currentUser);
  }
}

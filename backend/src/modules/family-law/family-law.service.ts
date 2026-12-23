/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Family Law Practice Module Service
 */

import { AuthenticatedUser } from '../auth/auth.types.js';
import { DocumentEventBus } from '../documents/events/event-bus.js';
import { bool, CaseStore, date, DEFAULTED, EntryStore, invalidField, longText, money, REQUIRED, text } from '../practice-areas/practice-records.js';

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
    petitionerGrossMonthlyIncome: money({ max: 1e8 }),
    petitionerNetMonthlyIncome: money({ max: 1e8 }),
    respondentGrossMonthlyIncome: money({ max: 1e8 }),
    respondentNetMonthlyIncome: money({ max: 1e8 }),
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

export const PROPERTY_CLASSES = ['Marital', 'Separate - Petitioner', 'Separate - Respondent', 'Mixed', 'Disputed'];

/** Property and debts, with the split the firm proposes. Nothing is divided automatically. */
export const propertyItems = new EntryStore(familyLawCases, {
  model: 'familyPropertyItem',
  resource: 'FAMILY_PROPERTY_ITEM',
  label: 'Property or debt',
  parentKey: 'familyLawCaseId',
  fields: {
    itemType: text(20, { required: true, oneOf: ['ASSET', 'DEBT'] }),
    description: longText(REQUIRED),
    category: text(100),
    classification: text(50, { required: true, oneOf: PROPERTY_CLASSES }),
    fairMarketValue: money(),
    encumbrance: money(),
    titleHolder: text(150),
    proposedAward: text(50, { oneOf: ['Petitioner', 'Respondent', 'Divided', 'Sold', 'Undecided'] }),
    petitionerAmount: money(),
    respondentAmount: money(),
    notes: longText(),
  },
  orderBy: { createdAt: 'asc' },
  check: (p) => {
    if (p.itemType === 'DEBT' && Number(p.fairMarketValue || 0) > 0) {
      throw invalidField('fairMarketValue', 'is for property. Enter a debt under encumbrance');
    }
    if (p.itemType === 'DEBT' && !Number(p.encumbrance || 0)) throw invalidField('encumbrance', 'must hold the amount of the debt');
    const given = [p.petitionerAmount, p.respondentAmount].filter((v) => v !== null && v !== undefined);
    if (p.proposedAward === 'Divided' && given.length !== 2) {
      throw invalidField(p.petitionerAmount == null ? 'petitionerAmount' : 'respondentAmount', 'is needed when the item is divided');
    }
    if (p.proposedAward === 'Divided') {
      const net = Math.abs(Number(p.fairMarketValue || 0) - Number(p.encumbrance || 0));
      if (Math.abs(Number(p.petitionerAmount) + Number(p.respondentAmount) - net) > 0.01) {
        throw invalidField('petitionerAmount', `and respondentAmount must add up to the net value of $${net.toFixed(2)}`);
      }
    }
  },
  auditDetails: (p) => ({ itemType: p.itemType, classification: p.classification, proposedAward: p.proposedAward }),
});

export class FamilyLawService {
  /** What each party would receive under the recorded proposal. The equalizing payment is arithmetic, not advice. */
  static async propertyDivision(matterId: string) {
    const items = await propertyItems.list(matterId);
    const cents = (value: any) => Math.round(Number(value || 0) * 100);
    const net = (i: any) => cents(i.fairMarketValue) - cents(i.encumbrance);
    const sums = { petitioner: 0, respondent: 0, sold: 0, undecided: 0 };
    const classes: Record<string, number> = Object.fromEntries(PROPERTY_CLASSES.map((c) => [c, 0]));
    let maritalPetitioner = 0;
    let maritalRespondent = 0;

    for (const item of items) {
      const value = net(item);
      classes[item.classification] += value;
      const sign = value < 0 ? -1 : 1;
      const share =
        item.proposedAward === 'Petitioner' ? { p: value, r: 0 }
        : item.proposedAward === 'Respondent' ? { p: 0, r: value }
        : item.proposedAward === 'Divided' ? { p: sign * cents(item.petitionerAmount), r: sign * cents(item.respondentAmount) }
        : null;
      if (!share) {
        sums[item.proposedAward === 'Sold' ? 'sold' : 'undecided'] += value;
        continue;
      }
      sums.petitioner += share.p;
      sums.respondent += share.r;
      if (item.classification === 'Marital') {
        maritalPetitioner += share.p;
        maritalRespondent += share.r;
      }
    }
    const difference = maritalPetitioner - maritalRespondent;
    const dollars = (record: Record<string, number>) => Object.fromEntries(Object.entries(record).map(([k, v]) => [k, v / 100]));
    return {
      items: items.map((i) => ({ ...i, netValue: net(i) / 100 })),
      byParty: dollars(sums),
      byClassification: dollars(classes),
      /** What one party would pay the other for equal halves of the marital items that are already awarded. */
      equalHalves: {
        payer: difference > 0 ? 'Petitioner' : difference < 0 ? 'Respondent' : null,
        amount: Math.abs(difference) / 200,
      },
    };
  }

  /** Saved details, or null when none have been saved. */
  static getFamilyLawCase(matterId: string) {
    return familyLawCases.get(matterId);
  }

  static async saveFamilyLawCase(matterId: string, data: any, currentUser: AuthenticatedUser) {
    const saved = await familyLawCases.save(matterId, data, currentUser);
    DocumentEventBus.emitAsync('catalog.family_matter_opened', { matterId: saved.matterId }, { user: currentUser });
    if (data?.monthlyChildSupport !== undefined || data?.monthlyAlimony !== undefined) {
      DocumentEventBus.emitAsync('catalog.financial_records_verified', { matterId: saved.matterId }, { user: currentUser });
    }
    return saved;
  }

  static getOrders(matterId: string) {
    return familyOrders.list(matterId);
  }

  static createOrder(matterId: string, data: any, currentUser: AuthenticatedUser) {
    return familyOrders.create(matterId, data, currentUser);
  }
}

/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Probate Practice Module Service
 */

import { AppError } from '../../errors/AppError.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { bool, CaseStore, date, DEFAULTED, EntryStore, longText, money, percent, REQUIRED, text } from '../practice-areas/practice-records.js';

export const probateCases = new CaseStore({
  model: 'probateCase',
  resource: 'PROBATE_CASE',
  label: 'probate case',
  fields: {
    decedentName: text(200, REQUIRED),
    dateOfDeath: date(REQUIRED),
    hasWill: bool(REQUIRED),
    countyJurisdiction: text(100),
    courtCaseNumber: text(100),
    probateType: text(100, DEFAULTED),
    personalRepName: text(200),
    personalRepRole: text(100),
    inventoryValue: money(),
    status: text(50, DEFAULTED),
    noticeDeadline: date(),
    notes: longText(),
  },
  include: { beneficiaries: { orderBy: { name: 'asc' } }, assets: { orderBy: { assetType: 'asc' } } },
  check: (c) => {
    // One day of room: the firm's evening is already tomorrow in UTC, and the reverse abroad.
    if (c.dateOfDeath && c.dateOfDeath.getTime() > Date.now() + 86_400_000) {
      throw AppError.badRequest('The date of death cannot be in the future.', 'INVALID_FIELDS', {
        fields: [{ field: 'dateOfDeath', message: 'cannot be in the future' }],
      });
    }
  },
  auditDetails: (c) => ({ decedentName: c.decedentName, status: c.status }),
});

export const beneficiaries = new EntryStore(probateCases, {
  model: 'probateBeneficiary',
  resource: 'PROBATE_BENEFICIARY',
  label: 'Beneficiary',
  parentKey: 'probateCaseId',
  fields: {
    name: text(200, REQUIRED),
    relationship: text(100, REQUIRED),
    sharePercent: percent(),
    specificGift: longText(),
    isNoticeSent: bool(DEFAULTED),
  },
  orderBy: { name: 'asc' },
  auditDetails: (b) => ({ name: b.name, relationship: b.relationship }),
});

export const estateAssets = new EntryStore(probateCases, {
  model: 'probateAsset',
  resource: 'PROBATE_ASSET',
  label: 'Estate asset',
  parentKey: 'probateCaseId',
  fields: {
    assetType: text(100, REQUIRED),
    description: longText(REQUIRED),
    estimatedValue: money(REQUIRED),
    appraisalValue: money(),
    isDisposed: bool(DEFAULTED),
  },
  orderBy: { assetType: 'asc' },
  auditDetails: (a) => ({ assetType: a.assetType, estimatedValue: Number(a.estimatedValue) }),
});

export class ProbateService {
  /** Saved details, or null when none have been saved. */
  static getProbateCase(matterId: string) {
    return probateCases.get(matterId);
  }

  static async saveProbateCase(matterId: string, data: any, currentUser: AuthenticatedUser) {
    return probateCases.save(matterId, data, currentUser);
  }

  static getBeneficiaries(matterId: string) {
    return beneficiaries.list(matterId);
  }

  static getAssets(matterId: string) {
    return estateAssets.list(matterId);
  }

  static createAsset(matterId: string, data: any, currentUser: AuthenticatedUser) {
    return estateAssets.create(matterId, data, currentUser);
  }

  static createBeneficiary(matterId: string, data: any, currentUser: AuthenticatedUser) {
    return beneficiaries.create(matterId, data, currentUser);
  }

  /** Shares over 100% are reported, not refused: contingent beneficiaries may be listed beside the primary ones. */
  static async shareWarnings(matterId: string): Promise<{ code: string; message: string }[]> {
    const total = (await beneficiaries.list(matterId)).reduce((sum, b) => sum + Math.round(Number(b.sharePercent || 0) * 100), 0) / 100;
    return total > 100
      ? [{ code: 'SHARES_EXCEED_100', message: `The recorded shares add up to ${total}%. Please check them.` }]
      : [];
  }
}

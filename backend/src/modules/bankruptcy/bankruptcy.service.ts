/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Bankruptcy Practice Module Service
 */

import { AppError } from '../../errors/AppError.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { DocumentEventBus } from '../documents/events/event-bus.js';
import { bool, CaseStore, date, DEFAULTED, EntryStore, int, longText, money, REQUIRED, text } from '../practice-areas/practice-records.js';

export const bankruptcyCases = new CaseStore({
  model: 'bankruptcyCase',
  resource: 'BANKRUPTCY_CASE',
  label: 'bankruptcy case',
  fields: {
    chapter: text(20, REQUIRED),
    caseNumber: text(50),
    courtDistrict: text(150),
    courtDivision: text(100),
    assignedJudge: text(150),
    trusteeName: text(150),
    debtorType: text(50, DEFAULTED),
    filingDate: date(),
    meeting341Date: date(),
    confirmationDate: date(),
    dischargeDate: date(),
    status: text(50, DEFAULTED),
    householdSize: int(),
    monthlyGrossIncome: money(),
    meansTestStatus: text(100),
    totalSecuredDebt: money(),
    totalUnsecuredDebt: money(),
    totalPriorityDebt: money(),
    totalAssets: money(),
    notes: longText(),
  },
  include: { creditors: { orderBy: { creditorName: 'asc' } }, schedules: { orderBy: { scheduleCode: 'asc' } } },
  auditDetails: (c) => ({ chapter: c.chapter, status: c.status }),
});

export const creditors = new EntryStore(bankruptcyCases, {
  model: 'bankruptcyCreditor',
  resource: 'BANKRUPTCY_CREDITOR',
  label: 'Creditor',
  parentKey: 'bankruptcyCaseId',
  fields: {
    creditorName: text(200, REQUIRED),
    claimType: text(50, REQUIRED),
    accountNumber: text(100),
    claimAmount: money(REQUIRED),
    collateralDescription: text(255),
    collateralValue: money(),
    address: text(255),
    city: text(100),
    state: text(10),
    zip: text(20),
    isNoticeOnly: bool(DEFAULTED),
  },
  orderBy: { creditorName: 'asc' },
  auditDetails: (c) => ({ creditorName: c.creditorName, claimAmount: Number(c.claimAmount) }),
});

export const schedules = new EntryStore(bankruptcyCases, {
  model: 'bankruptcyScheduleItem',
  resource: 'BANKRUPTCY_SCHEDULE',
  label: 'Schedule item',
  parentKey: 'bankruptcyCaseId',
  fields: {
    scheduleCode: text(10, { required: true, oneOf: ['A/B', 'C', 'D', 'E/F', 'G', 'H', 'I', 'J'] }),
    description: longText(REQUIRED),
    valueAmount: money(REQUIRED),
    exemptAmount: money(),
    statutoryExemptionLaw: text(150),
  },
  orderBy: { scheduleCode: 'asc' },
  check: (s) => {
    if (s.exemptAmount !== null && s.exemptAmount !== undefined && Number(s.exemptAmount) > Number(s.valueAmount)) {
      throw AppError.badRequest('The exempt amount cannot be more than the value.', 'INVALID_FIELDS', {
        fields: [{ field: 'exemptAmount', message: 'cannot be more than the value' }],
      });
    }
  },
  auditDetails: (s) => ({ scheduleCode: s.scheduleCode, valueAmount: Number(s.valueAmount) }),
});

/** The group and official schedule a creditor belongs to, read from its claim type. */
export function creditorGroup(claimType: string): { group: 'secured' | 'priority' | 'unsecured'; scheduleCode: 'D' | 'E/F' } {
  const type = claimType.toLowerCase();
  if (/(^|[^a-z])secured/.test(type)) return { group: 'secured', scheduleCode: 'D' };
  if (/priority/.test(type) && !/non-?\s?priority/.test(type)) return { group: 'priority', scheduleCode: 'E/F' };
  return { group: 'unsecured', scheduleCode: 'E/F' };
}

export class BankruptcyService {
  /**
   * Saved details, or null when none have been saved.
   * `recordedTotals` is added up from the creditor and schedule entries; the typed totals on the case are left as they are.
   */
  static async getBankruptcyCase(matterId: string) {
    const found = await bankruptcyCases.get(matterId);
    if (!found) return null;
    const cents = { secured: 0, priority: 0, unsecured: 0, assets: 0, exempt: 0 };
    const mapped = found.creditors.map((c: any) => {
      const place = creditorGroup(c.claimType);
      if (!c.isNoticeOnly) cents[place.group] += Math.round(Number(c.claimAmount) * 100);
      return { ...c, claimGroup: place.group, scheduleCode: place.scheduleCode };
    });
    for (const s of found.schedules) {
      if (s.scheduleCode !== 'A/B') continue;
      cents.assets += Math.round(Number(s.valueAmount) * 100);
      cents.exempt += Math.round(Number(s.exemptAmount || 0) * 100);
    }
    const recordedTotals = Object.fromEntries(Object.entries(cents).map(([k, v]) => [k, v / 100]));
    return { ...found, creditors: mapped, recordedTotals };
  }

  static async saveBankruptcyCase(matterId: string, data: any, currentUser: AuthenticatedUser) {
    const saved = await bankruptcyCases.save(matterId, data, currentUser);
    DocumentEventBus.emitAsync('catalog.bankruptcy_matter_opened', { matterId: saved.matterId }, { user: currentUser });
    return saved;
  }

  static getCreditors(matterId: string) {
    return creditors.list(matterId);
  }

  static getSchedules(matterId: string) {
    return schedules.list(matterId);
  }

  static createScheduleItem(matterId: string, data: any, currentUser: AuthenticatedUser) {
    return schedules.create(matterId, data, currentUser);
  }

  static async createCreditor(matterId: string, data: any, currentUser: AuthenticatedUser) {
    const creditor = await creditors.create(matterId, data, currentUser);
    const { matterId: id } = await bankruptcyCases.get(matterId);
    DocumentEventBus.emitAsync(
      'catalog.creditor_data_imported_or_entered',
      { matterId: id, customOverrides: { creditorName: creditor.creditorName, claimAmount: Number(creditor.claimAmount) } },
      { user: currentUser }
    );
    return creditor;
  }
}

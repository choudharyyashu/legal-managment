/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Bankruptcy Practice Module Service
 */

import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { DocumentEventBus } from '../documents/events/event-bus.js';
import { RecordTriggers } from '../documents/events/catalog-record-triggers.js';
import { bool, CaseStore, date, DEFAULTED, EntryStore, FieldSpecs, int, invalidField, longText, money, percent, readFields, REQUIRED, tableOf, text } from '../practice-areas/practice-records.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { planWarnings } from '../documents/official-forms/chapter13-plan.js';
import { bankruptcyData } from '../documents/official-forms/form-facts.js';
import { ANSWERS } from './bankruptcy-form-data.js';
import { meansTestStatusFor } from './utah-median-income.js';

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
  include: { creditors: { orderBy: { creditorName: 'asc' } }, schedules: { where: { scheduleCode: { not: ANSWERS } }, orderBy: { scheduleCode: 'asc' } } },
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
  where: { scheduleCode: { not: ANSWERS } },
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
/** Papers the debtor has to supply under section 521. The list itself is kept by the firm; none is added automatically. */
export const section521Items = new EntryStore(bankruptcyCases, {
  model: 'bankruptcySection521Item',
  resource: 'SECTION_521_ITEM',
  label: 'Section 521 document',
  parentKey: 'bankruptcyCaseId',
  fields: {
    documentTitle: text(200, REQUIRED),
    status: text(50, { hasDefault: true, oneOf: ['Pending', 'Received', 'Verified & Filed', 'Not Required'] }),
    receivedDate: date(),
    filedDate: date(),
    notes: longText(),
  },
  orderBy: { createdAt: 'asc' },
  check: (i) => {
    if (i.receivedDate && i.filedDate && i.filedDate < i.receivedDate) throw invalidField('filedDate', 'cannot be before it was received');
  },
  auditDetails: (i) => ({ documentTitle: i.documentTitle, status: i.status }),
  afterSave: (saved, parent, user) => {
    if (saved.status === 'Verified & Filed') {
      DocumentEventBus.emitAsync(
        'catalog.trustee_production_approved',
        { matterId: parent.matterId, customOverrides: { documentTitle: saved.documentTitle } },
        { user }
      );
    }
  },
});

const PLAN_FIELDS: FieldSpecs = {
  planMonths: int(REQUIRED),
  priorityDebt: money(REQUIRED),
  securedArrears: money(REQUIRED),
  attorneyFeeBalance: money(REQUIRED),
  unsecuredDebt: money(REQUIRED),
  unsecuredDividendPct: percent(REQUIRED),
  trusteeFeePct: percent(REQUIRED),
  status: text(50, { hasDefault: true, oneOf: ['Draft', 'Proposed', 'Filed', 'Confirmed', 'Modified', 'Dismissed'] }),
  notes: longText(),
};

/**
 * What the plan has to bring in. The trustee's fee is a share of everything paid in, so the claims are divided by
 * the rest. The monthly payment is rounded up to the cent: rounding down would leave the plan short.
 */
export function chapter13Payment(plan: Record<string, any>): { totalFunding: number; trusteeFee: number; unsecuredPayout: number; monthlyPayment: number } {
  const cents = (value: any) => Math.round(Number(value) * 100);
  const unsecured = Math.round((cents(plan.unsecuredDebt) * Number(plan.unsecuredDividendPct)) / 100);
  const claims = cents(plan.priorityDebt) + cents(plan.securedArrears) + cents(plan.attorneyFeeBalance) + unsecured;
  const total = Math.ceil(claims / (1 - Number(plan.trusteeFeePct) / 100) - 1e-6);
  return {
    totalFunding: total / 100,
    trusteeFee: (total - claims) / 100,
    unsecuredPayout: unsecured / 100,
    monthlyPayment: Math.ceil(total / Number(plan.planMonths)) / 100,
  };
}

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
    const inputs = ['householdSize', 'monthlyGrossIncome', 'filingDate'];
    if (data?.meansTestStatus === undefined && inputs.some((name) => data?.[name] !== undefined)) {
      // The saved result would otherwise stay as it was for the old figures.
      const existing = await bankruptcyCases.get(matterId);
      const [householdSize, monthlyGrossIncome, filingDate] = inputs.map((name) => data[name] !== undefined ? data[name] : existing?.[name]);
      data = { ...data, meansTestStatus: meansTestStatusFor({ householdSize, monthlyGrossIncome, filingDate }) };
    }
    const saved = await bankruptcyCases.save(matterId, data, currentUser);
    DocumentEventBus.emitAsync('catalog.bankruptcy_matter_opened', { matterId: saved.matterId }, { user: currentUser });
    return saved;
  }

  /** The saved Chapter 13 plan with its arithmetic, or null when none has been saved. */
  static async getChapter13Plan(matterId: string) {
    const found = await this.getBankruptcyCase(matterId);
    const plan = found && (await tableOf('bankruptcyChapter13Plan').findUnique({ where: { bankruptcyCaseId: found.id } }));
    if (!plan) return null;
    // The case as the official form reads it: with the place of each claim in the plan.
    const whole = await prisma.bankruptcyCase.findUnique({ where: { id: found.id }, include: { creditors: true, schedules: true, chapter13Plan: true } });
    return { ...plan, ...chapter13Payment(plan), warnings: planWarnings(bankruptcyData(whole)) };
  }

  static async saveChapter13Plan(matterId: string, body: any, currentUser: AuthenticatedUser) {
    const table = tableOf('bankruptcyChapter13Plan');
    const parent = await bankruptcyCases.forEntry(matterId);
    const existing = await table.findUnique({ where: { bankruptcyCaseId: parent.id } });
    const values = readFields(PLAN_FIELDS, body, !existing);
    const plan = { ...existing, ...values };
    if (plan.planMonths < 1 || plan.planMonths > 120) throw invalidField('planMonths', 'must be between 1 and 120');
    if (Number(plan.trusteeFeePct) >= 100) throw invalidField('trusteeFeePct', 'must be less than 100');
    const { monthlyPayment, totalFunding } = chapter13Payment(plan);
    if (totalFunding >= 1e10) throw invalidField('trusteeFeePct', 'makes the plan total too large');

    const data = { ...values, monthlyPayment, totalFunding };
    const saved = existing
      ? await table.update({ where: { bankruptcyCaseId: parent.id }, data })
      : await table.upsert({ where: { bankruptcyCaseId: parent.id }, update: data, create: { bankruptcyCaseId: parent.id, ...data } });
    await createAuditLog({
      userId: currentUser.id,
      userRole: currentUser.role,
      action: existing ? 'CHAPTER13_PLAN_UPDATED' : 'CHAPTER13_PLAN_CREATED',
      resourceType: 'CHAPTER13_PLAN',
      resourceId: saved.id,
      details: JSON.parse(JSON.stringify({ matterId: parent.matterId, before: existing, after: saved })),
    });
    RecordTriggers.saved('bankruptcyChapter13Plan', { matterId: parent.matterId, before: existing, after: saved }, currentUser);
    return this.getChapter13Plan(matterId);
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

/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Probate Practice Module Service
 */

import { AppError } from '../../errors/AppError.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { bool, CaseStore, date, DEFAULTED, EntryStore, invalidField, longText, money, percent, REQUIRED, text } from '../practice-areas/practice-records.js';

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

export const CLAIM_STATUSES = ['Received', 'Under Review', 'Allowed', 'Partially Allowed', 'Disallowed', 'Paid', 'Withdrawn'];

/** Claims against the estate. Deadlines and priority classes are typed by the firm; none is worked out here. */
export const creditorClaims = new EntryStore(probateCases, {
  model: 'probateCreditorClaim',
  resource: 'PROBATE_CREDITOR_CLAIM',
  label: 'Creditor claim',
  parentKey: 'probateCaseId',
  fields: {
    claimantName: text(200, REQUIRED),
    claimantAddress: text(255),
    claimBasis: longText(),
    claimAmount: money(REQUIRED),
    receivedDate: date(),
    priorityClass: text(100),
    status: text(50, { hasDefault: true, oneOf: CLAIM_STATUSES }),
    allowedAmount: money(),
    decisionDate: date(),
    paidAmount: money(),
    paidDate: date(),
    notes: longText(),
  },
  orderBy: { claimantName: 'asc' },
  check: (c) => {
    const amount = (value: any) => (value === null || value === undefined ? null : Number(value));
    const [claimed, allowed, paid] = [amount(c.claimAmount)!, amount(c.allowedAmount), amount(c.paidAmount)];
    if (allowed !== null && allowed > claimed) throw invalidField('allowedAmount', 'cannot be more than the amount claimed');
    if (paid) {
      if (allowed === null) throw invalidField('allowedAmount', 'is needed before a payment is recorded');
      if (paid > allowed) throw invalidField('paidAmount', 'cannot be more than the amount allowed');
    }
    if (/^(allowed|partially allowed)$/i.test(c.status || '') && allowed === null) {
      throw invalidField('allowedAmount', `is needed for the status "${c.status}"`);
    }
    if (/^(disallowed|withdrawn)$/i.test(c.status || '') && paid) {
      throw invalidField('status', `cannot be "${c.status}" when a payment is recorded`);
    }
    if (/^paid$/i.test(c.status || '') && !paid) throw invalidField('paidAmount', 'is needed for the status "Paid"');
  },
  auditDetails: (c) => ({ claimantName: c.claimantName, claimAmount: Number(c.claimAmount), status: c.status }),
});

/** Money in: what the estate started with, received or gained. Money out: paid, handed over or lost. */
export const ESTATE_MONEY_IN = ['OPENING_BALANCE', 'RECEIPT', 'GAIN'];
export const ESTATE_MONEY_OUT = ['DISBURSEMENT', 'DISTRIBUTION', 'LOSS'];

export const estateAccount = new EntryStore(probateCases, {
  model: 'probateAccountEntry',
  resource: 'PROBATE_ACCOUNT_ENTRY',
  label: 'Estate account entry',
  parentKey: 'probateCaseId',
  fields: {
    entryDate: date(REQUIRED),
    entryType: text(30, { required: true, oneOf: [...ESTATE_MONEY_IN, ...ESTATE_MONEY_OUT] }),
    description: longText(REQUIRED),
    counterparty: text(200),
    amount: money(REQUIRED),
    allocation: text(20, { oneOf: ['PRINCIPAL', 'INCOME'] }),
    reference: text(100),
    notes: longText(),
  },
  orderBy: { entryDate: 'asc' },
  auditDetails: (e) => ({ entryType: e.entryType, amount: Number(e.amount), entryDate: e.entryDate }),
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

  /**
   * The estate account with a running balance, and the totals by kind. These entries are the personal
   * representative's record of the estate's own money: they are not posted to the firm's ledger or trust account.
   */
  static async estateAccounting(matterId: string) {
    const [entries, claims, assets] = await Promise.all([
      estateAccount.list(matterId),
      creditorClaims.list(matterId),
      estateAssets.list(matterId),
    ]);
    const cents = (value: any) => Math.round(Number(value || 0) * 100);
    const byType: Record<string, number> = Object.fromEntries([...ESTATE_MONEY_IN, ...ESTATE_MONEY_OUT].map((t) => [t, 0]));
    const byAllocation: Record<string, number> = { PRINCIPAL: 0, INCOME: 0, UNALLOCATED: 0 };
    let balance = 0;
    const rows = entries.map((e) => {
      const signed = ESTATE_MONEY_IN.includes(e.entryType) ? cents(e.amount) : -cents(e.amount);
      balance += signed;
      byType[e.entryType] += cents(e.amount);
      byAllocation[e.allocation || 'UNALLOCATED'] += signed;
      return { ...e, signedAmount: signed / 100, runningBalance: balance / 100 };
    });
    const sum = (types: string[]) => types.reduce((total, t) => total + byType[t], 0);
    const open = claims.filter((c) => !/^(disallowed|withdrawn)$/i.test(c.status));
    const dollars = (record: Record<string, number>) => Object.fromEntries(Object.entries(record).map(([k, v]) => [k, v / 100]));
    return {
      entries: rows,
      totals: {
        moneyIn: sum(ESTATE_MONEY_IN) / 100,
        moneyOut: sum(ESTATE_MONEY_OUT) / 100,
        balance: balance / 100,
        byType: dollars(byType),
        byAllocation: dollars(byAllocation),
      },
      claims: {
        count: claims.length,
        claimed: claims.reduce((t, c) => t + cents(c.claimAmount), 0) / 100,
        allowed: open.reduce((t, c) => t + cents(c.allowedAmount), 0) / 100,
        paid: claims.reduce((t, c) => t + cents(c.paidAmount), 0) / 100,
        allowedUnpaid: open.reduce((t, c) => t + Math.max(cents(c.allowedAmount) - cents(c.paidAmount), 0), 0) / 100,
        undecided: open.filter((c) => c.allowedAmount === null).length,
      },
      inventoryValue: assets.reduce((t, a) => t + cents(a.appraisalValue ?? a.estimatedValue), 0) / 100,
      warnings: balance < 0 ? ['The recorded payments are more than the recorded receipts. Please check the entries.'] : [],
    };
  }

  /** Shares over 100% are reported, not refused: contingent beneficiaries may be listed beside the primary ones. */
  static async shareWarnings(matterId: string): Promise<{ code: string; message: string }[]> {
    const total = (await beneficiaries.list(matterId)).reduce((sum, b) => sum + Math.round(Number(b.sharePercent || 0) * 100), 0) / 100;
    return total > 100
      ? [{ code: 'SHARES_EXCEED_100', message: `The recorded shares add up to ${total}%. Please check them.` }]
      : [];
  }
}

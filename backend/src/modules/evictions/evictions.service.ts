/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Evictions & Unlawful Detainer Practice Module Service
 */

import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { DocumentEventBus } from '../documents/events/event-bus.js';
import { DOCUMENT_EVENT } from '../documents/events/event.types.js';

import { readCaseFile } from '../practice-areas/case-file.js';
import { evictionTotals } from '../practice-areas/case-path.config.js';
import { CaseStore, date, DEFAULTED, longText, money, REQUIRED, text } from '../practice-areas/practice-records.js';

export const evictionCases = new CaseStore({
  model: 'evictionsCase',
  resource: 'EVICTIONS_CASE',
  label: 'eviction case',
  fields: {
    propertyAddress: text(255, REQUIRED),
    tenantName: text(200, REQUIRED),
    landlordName: text(200, REQUIRED),
    monthlyRent: money({ required: true, max: 1e8 }),
    outstandingBalance: money({ hasDefault: true, max: 1e8 }),
    unitNumber: text(50),
    leaseStartDate: date(),
    noticeType: text(100),
    noticeServedDate: date(),
    summonsIssuedDate: date(),
    occupancyHearingDate: date(),
    writOfRestitutionDate: date(),
    status: text(50, DEFAULTED),
    notes: longText(),
  },
  auditDetails: (c) => ({ property: c.propertyAddress, status: c.status }),
});

export class EvictionsService {
  /** Saved details, or null when none have been saved. */
  static getEvictionsCase(matterId: string) {
    return evictionCases.get(matterId);
  }

  static async saveEvictionsCase(matterId: string, data: any, currentUser: AuthenticatedUser) {
    // Once rent is kept in the ledger, the balance comes from there and is not typed over.
    const { facts } = await readCaseFile((await evictionCases.get(matterId))?.matterId || matterId).catch(() => ({ facts: null }));
    const body = facts?.lists.rentLedger?.length ? { ...data, outstandingBalance: Math.max(0, evictionTotals(facts).rentBalance) } : data;
    return evictionCases.save(matterId, body, currentUser);
  }

  static async reviewClosure(
    matterId: string,
    data: {
      judgmentAmount?: number;
      totalCollected?: number;
      outstandingBalance?: number;
      possessionOutcome?: string;
      closureReviewNotes?: string;
    },
    currentUser: AuthenticatedUser,
    context?: { ipAddress?: string; userAgent?: string }
  ) {
    const evCase = await evictionCases.forEntry(matterId);

    // These figures go into a letter about a court judgment, so they are entered, never estimated from the rent.
    const money = (value: unknown, label: string) => {
      const n = value === null || value === undefined || value === '' ? NaN : Number(value);
      if (!Number.isFinite(n) || n < 0) {
        throw AppError.badRequest(`${label} is required and must be zero or more.`, 'CLOSURE_AMOUNT_REQUIRED');
      }
      return Math.round(n * 100) / 100;
    };
    // Recorded judgments and payments are the figures. Typed ones are only used where nothing is recorded.
    const { facts } = await readCaseFile(evCase.matterId);
    const recorded = facts.lists.judgments?.length ? evictionTotals(facts) : null;
    const judgmentAmount = recorded?.judgmentTotal ?? money(data.judgmentAmount, 'Judgment amount');
    const totalCollected = recorded?.collectedTotal ?? money(data.totalCollected, 'Total collected');
    for (const [sent, held, label] of [[data.judgmentAmount, judgmentAmount, 'judgment'], [data.totalCollected, totalCollected, 'total collected']] as const) {
      if (sent !== undefined && Math.abs(money(sent, label) - held) >= 0.01) {
        throw AppError.badRequest(`The ${label} sent does not match the $${held.toFixed(2)} on record.`, 'CLOSURE_AMOUNTS_MISMATCH');
      }
    }
    const outstandingBalance = Math.round((judgmentAmount - totalCollected) * 100) / 100;
    if (outstandingBalance < 0) {
      throw AppError.badRequest('Total collected is more than the judgment amount.', 'CLOSURE_AMOUNTS_MISMATCH');
    }
    if (data.outstandingBalance !== undefined && Math.abs(money(data.outstandingBalance, 'Outstanding balance') - outstandingBalance) >= 0.01) {
      throw AppError.badRequest('Outstanding balance must equal the judgment less the payments collected.', 'CLOSURE_AMOUNTS_MISMATCH');
    }

    DocumentEventBus.emitAsync(
      DOCUMENT_EVENT.EVICTION_CLOSURE_REVIEWED,
      {
        matterId: evCase.matterId,
        evictionCaseId: evCase.id,
        tenantName: evCase.tenantName,
        landlordName: evCase.landlordName,
        propertyAddress: evCase.propertyAddress,
        judgmentAmount,
        totalCollected,
        outstandingBalance,
        possessionOutcome: data.possessionOutcome || facts.events.possession?.detail,
        closureReviewNotes: data.closureReviewNotes,
      },
      {
        user: currentUser,
        ipAddress: context?.ipAddress,
        userAgent: context?.userAgent,
      }
    );

    return {
      success: true,
      matterId,
      judgmentAmount,
      totalCollected,
      outstandingBalance,
      isFullSatisfaction: outstandingBalance === 0,
    };
  }
}

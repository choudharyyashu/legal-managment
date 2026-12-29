import crypto from 'crypto';
import PDFDocument from 'pdfkit';
import { prisma } from '../../config/database.js';
import { Prisma } from '@prisma/client';
import { AppError } from '../../errors/AppError.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { getScreenedMatterIds } from '../../middleware/matterAccess.js';
import { TRUST_JOURNAL_SOURCE, TRUST_REVERSAL_SOURCE, trustTransactionSign } from '../trust/trust.service.js';
import { actorName, createAuditLog } from '../../utils/auditLogger.js';
import { StorageService } from '../documents/storage/storage.service.js';
import {
  ImportBankStatementInput,
  SubmitReconciliationInput,
  LiveReconciliationQuery,
  OperatingReconciliationQuery,
  SaveOperatingDraftInput,
  FinalizeOperatingInput,
} from './reconciliation.validation.js';
import {
  ReconciliationStatusResponse,
  ReconciliationRecordResponse,
  OperatingReconciliationStatusResponse,
  OperatingReconciliationHistoryResponse,
  OperatingReconciliationItem,
  TrustReconciliationItem,
} from './reconciliation.types.js';
import { firmMonthEnd } from '../../utils/firm-time.js';

export class ReconciliationService {
  private static formatRecord(rec: any): ReconciliationRecordResponse {
    return {
      id: rec.id,
      reconciliationMonth: rec.reconciliationMonth,
      bankStatementBalance: Number(rec.bankStatementBalance),
      depositsInTransit: Number(rec.depositsInTransit),
      outstandingChecks: Number(rec.outstandingChecks),
      adjustedBankBalance: Number(rec.adjustedBankBalance),
      glTrustLiabilityBalance: Number(rec.glTrustLiabilityBalance),
      clientSubledgersTotalBalance: Number(rec.clientSubledgersTotalBalance),
      reconciliationVariance: Number(rec.reconciliationVariance),
      isBalanced: rec.isBalanced,
      auditedByUserId: rec.auditedByUserId,
      auditedByName: rec.auditedByUser?.name || null,
      reconciledAt: rec.reconciledAt.toISOString(),
    };
  }

  /**
   * Every trust transaction with the day it counts on: the date of its general ledger journal, so the client ledgers
   * and the general ledger always put it in the same month. A transfer has one journal, linked to the outgoing side;
   * the journal of a reversal or returned deposit is linked to the original transaction. Older transactions without a
   * linked journal keep the UTC day they were recorded on, which is the date their journals were given.
   */
  private static async trustTransactionsWithDay() {
    const [transactions, journals] = await Promise.all([
      prisma.trustTransaction.findMany({
        select: {
          id: true, trustSubLedgerId: true, trustBankAccountId: true, transactionType: true, amount: true, createdAt: true,
          clearanceStatus: true, purpose: true, sourceReference: true,
          trustSubLedger: { select: { matter: { select: { matterNumber: true } } } },
        },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.generalLedgerJournal.findMany({
        where: { sourceType: { in: [TRUST_JOURNAL_SOURCE, TRUST_REVERSAL_SOURCE] } },
        select: { sourceType: true, sourceId: true, transactionDate: true, createdAt: true },
      }),
    ]);
    const days = new Map<string | null, Date>();
    for (const j of journals) if (j.sourceType === TRUST_JOURNAL_SOURCE) days.set(j.sourceId, j.transactionDate);

    type Row = (typeof transactions)[number];
    const byReference = new Map<string, Row[]>();
    for (const t of transactions) {
      if (!days.has(t.id)) byReference.set(t.sourceReference, [...(byReference.get(t.sourceReference) || []), t]);
    }
    // The other side was saved in the same database transaction, so it is the nearest one in time
    const give = (reference: string, at: Date, date: Date, matches: (t: Row) => boolean) => {
      const gap = (t: Row) => Math.abs(t.createdAt.getTime() - at.getTime());
      const [other] = (byReference.get(reference) || [])
        .filter((t) => !days.has(t.id) && gap(t) < 60_000 && matches(t))
        .sort((a, b) => gap(a) - gap(b));
      if (other) days.set(other.id, date);
    };
    for (const out of transactions) {
      const date = days.get(out.id);
      if (date && /^transfer out$/i.test(out.transactionType)) {
        give(out.sourceReference, out.createdAt, date, (t) => /^transfer in$/i.test(t.transactionType) && t.amount.equals(out.amount));
      }
    }
    const byId = new Map(transactions.map((t) => [t.id, t]));
    for (const j of journals) {
      const original = j.sourceType === TRUST_REVERSAL_SOURCE ? byId.get(j.sourceId as string) : undefined;
      if (!original) continue;
      for (const prefix of ['REV-', 'NSF-']) {
        give(`${prefix}${original.sourceReference}`.slice(0, 100), j.createdAt, j.transactionDate, (t) =>
          t.trustSubLedgerId === original.trustSubLedgerId && t.amount.equals(original.amount));
      }
    }
    return transactions.map((t) => ({ ...t, day: days.get(t.id) || t.createdAt }));
  }

  static async calculateLiveStatus(query: LiveReconciliationQuery): Promise<ReconciliationStatusResponse> {
    let cutoffDate: Date | null = null;
    if (query.reconciliationMonth && /^\d{4}-\d{2}$/.test(query.reconciliationMonth)) {
      const [year, month] = query.reconciliationMonth.split('-').map(Number);
      cutoffDate = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));
    }

    // 1. Sum of all client trust sub-ledgers as of cutoffDate (Pillar 3).
    //    Start from today's balances and undo everything that happened after the cutoff. A transaction counts on
    //    its journal's date when linked, otherwise on the day it was recorded, so both pillars use the same day.
    const subLedgers = await prisma.trustSubLedger.findMany({ select: { id: true, balance: true } });
    let subledgerTotal = subLedgers.reduce((sum, l) => sum.plus(l.balance), new Prisma.Decimal(0));

    if (cutoffDate && typeof (prisma.trustTransaction as any)?.findMany === 'function') {
      for (const t of await this.trustTransactionsWithDay()) {
        if (t.day <= cutoffDate) continue;
        subledgerTotal = subledgerTotal.minus(new Prisma.Decimal(t.amount).mul(trustTransactionSign(t.transactionType)));
      }
    }
    const clientSubledgersTotalBalance = Number(subledgerTotal.toFixed(2));

    // 2. Calculate GL Trust Liability Balance from Pillar 2 control accounts (Account 2100 Client Trust Liability, or Account 1020 IOLTA Trust Bank)
    //    We deliberately DO NOT query Operating Account 1010 to prevent commingling or operating expense contamination.
    //    We deliberately DO NOT fall back to clientSubledgersTotalBalance when GL entries are absent.
    //    An empty GL is a data-availability problem, not a balanced state.
    const glWhere: any = { accountNumber: { in: [2100, 1020] } };
    if (cutoffDate) {
      glWhere.journal = { transactionDate: { lte: cutoffDate } };
    }

    const glEntries = await prisma.generalLedgerEntry.findMany({
      where: glWhere,
      select: { accountNumber: true, debit: true, credit: true },
    });

    const liabilityEntries = glEntries.filter((e) => e.accountNumber === 2100);
    const assetEntries = glEntries.filter((e) => e.accountNumber === 1020);
    const glDataAvailable = liabilityEntries.length > 0 || assetEntries.length > 0;

    // Account 2100 is Client Trust Liability (credit-normal: credit increases, debit decreases).
    // Account 1020 is IOLTA Trust Bank Asset (debit-normal: debit increases, credit decreases).
    let glTrustLiabilityBalance = 0;
    if (liabilityEntries.length > 0) {
      glTrustLiabilityBalance = Number(
        liabilityEntries.reduce((sum, e) => sum + (Number(e.credit) - Number(e.debit)), 0).toFixed(2)
      );
    } else if (assetEntries.length > 0) {
      glTrustLiabilityBalance = Number(
        assetEntries.reduce((sum, e) => sum + (Number(e.debit) - Number(e.credit)), 0).toFixed(2)
      );
    }

    // The trust bank asset (1020) must equal what the firm owes clients (2100).
    const glTrustBankBalance = Number(
      assetEntries.reduce((sum, e) => sum + (Number(e.debit) - Number(e.credit)), 0).toFixed(2)
    );
    const glAccountsAgree =
      liabilityEntries.length === 0 ||
      assetEntries.length === 0 ||
      Math.abs(glTrustBankBalance - glTrustLiabilityBalance) < 0.01;

    // 3. Calculate adjusted bank balance (Pillar 1)
    const bankBalance = Number(query.bankStatementBalance || 0);
    //    What the bank has not paid yet comes from the ledger, never from what was typed on the screen.
    const pending = await this.getOutstandingItems(query.reconciliationMonth);
    const inTransit = pending.depositsInTransit;
    const outstanding = pending.outstandingChecks;
    const adjustedBankBalance = Number((bankBalance + inTransit - outstanding).toFixed(2));

    // 4. Variance: Adjusted Bank vs Client Sub-Ledgers (primary three-way check)
    const reconciliationVariance = Number((adjustedBankBalance - clientSubledgersTotalBalance).toFixed(2));

    // 5. isBalanced requires ALL THREE pillars to match within $0.01 tolerance.
    //    If GL data is unavailable the reconciliation is INCOMPLETE and cannot be declared balanced,
    //    regardless of whether the variance between Bank and Client Ledgers happens to be zero.
    const bankMatchesClientLedger = Math.abs(reconciliationVariance) < 0.01;
    const bankMatchesGl = glDataAvailable && Math.abs(adjustedBankBalance - glTrustLiabilityBalance) < 0.01;
    const glMatchesClientLedger = glDataAvailable && Math.abs(glTrustLiabilityBalance - clientSubledgersTotalBalance) < 0.01;
    const isBalanced = bankMatchesClientLedger && bankMatchesGl && glMatchesClientLedger && glAccountsAgree;

    return {
      reconciliationMonth: query.reconciliationMonth,
      bankStatementBalance: Number(bankBalance.toFixed(2)),
      depositsInTransit: Number(inTransit.toFixed(2)),
      outstandingChecks: Number(outstanding.toFixed(2)),
      adjustedBankBalance,
      glTrustLiabilityBalance,
      glTrustBankBalance,
      glDataAvailable,
      clientSubledgersTotalBalance: Number(clientSubledgersTotalBalance.toFixed(2)),
      reconciliationVariance,
      isBalanced,
      activeClientLedgersCount: subLedgers.length,
      outstandingItemCount: pending.items.filter((i) => !i.cleared).length,
      items: pending.items,
    };
  }

  /**
   * Every trust transaction up to the end of the month that the bank had not cleared before the month began, and
   * whether it is cleared now. An item counts as cleared only when someone confirmed it on a bank statement for this
   * month or an earlier one. The transaction's own status is "CLEARED" from the moment it is entered, so that alone
   * is no proof; "PENDING" does keep a deposit outstanding.
   */
  /**
   * Hides what names a matter the user is screened from. The line and its amount stay: the bank statement cannot be
   * reconciled with entries missing.
   */
  static async maskScreenedItems<T extends { id: string; description: string; journalId?: string; matterNumber?: string | null }>(
    items: T[],
    user: AuthenticatedUser
  ): Promise<T[]> {
    const screened = await getScreenedMatterIds(user);
    if (screened.length === 0 || items.length === 0) return items;
    const [transactions, journals] = await Promise.all([
      prisma.trustTransaction.findMany({ where: { trustSubLedger: { matterId: { in: screened } } }, select: { id: true } }),
      prisma.generalLedgerJournal.findMany({ where: { entries: { some: { matterId: { in: screened } } } }, select: { id: true } }),
    ]);
    const hidden = new Set([...transactions, ...journals].map((r) => r.id));
    return items.map((item) =>
      hidden.has(item.journalId ?? item.id)
        ? { ...item, description: 'Restricted matter', ...('matterNumber' in item ? { matterNumber: null } : {}) }
        : item
    );
  }

  static async getOutstandingItems(
    reconciliationMonth: string
  ): Promise<{ items: TrustReconciliationItem[]; depositsInTransit: number; outstandingChecks: number }> {
    const [year, month] = reconciliationMonth.split('-').map(Number);
    const cutoff = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));
    const [transactions, confirmations] = await Promise.all([
      this.trustTransactionsWithDay(),
      prisma.auditLog.findMany({
        where: { action: 'TRUST_RECON_ITEM_CLEARANCE', resourceType: 'TRUST_RECONCILIATION' },
        orderBy: { timestamp: 'desc' },
        select: { resourceId: true, details: true },
      }),
    ]);

    // The latest decision for each transaction and month
    const decided = new Map<string, boolean>();
    for (const log of confirmations) {
      if (log.resourceId && !decided.has(log.resourceId)) decided.set(log.resourceId, (log.details as any)?.cleared === true);
    }
    const clearedIn = new Map<string, string>(); // transaction -> first month it was confirmed in
    for (const [key, cleared] of decided) {
      const [inMonth, id] = [key.slice(0, 7), key.slice(8)];
      if (cleared && (!clearedIn.has(id) || inMonth < clearedIn.get(id)!)) clearedIn.set(id, inMonth);
    }

    const items: TrustReconciliationItem[] = [];
    let inTransit = new Prisma.Decimal(0);
    let outstanding = new Prisma.Decimal(0);
    for (const t of transactions) {
      const date = t.day;
      if (date > cutoff) continue;
      const confirmed = clearedIn.get(t.id);
      const isPending = t.clearanceStatus === 'PENDING';
      if (confirmed && confirmed < reconciliationMonth && !isPending) continue;
      const cleared = Boolean(confirmed && confirmed <= reconciliationMonth) && !isPending;
      const isDeposit = trustTransactionSign(t.transactionType) === 1;
      if (!cleared) {
        if (isDeposit) inTransit = inTransit.plus(t.amount);
        else outstanding = outstanding.plus(t.amount);
      }
      items.push({
        id: t.id,
        date: date.toISOString().slice(0, 10),
        transactionType: t.transactionType,
        description: t.purpose || t.sourceReference,
        matterNumber: t.trustSubLedger?.matter?.matterNumber || null,
        amount: Number(t.amount) * (isDeposit ? 1 : -1),
        cleared,
        isPending,
      });
    }
    return { items, depositsInTransit: Number(inTransit.toFixed(2)), outstandingChecks: Number(outstanding.toFixed(2)) };
  }

  static async submitReconciliation(
    input: SubmitReconciliationInput,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<ReconciliationRecordResponse> {
    const liveStatus = await this.calculateLiveStatus(input);

    if (!liveStatus.glDataAvailable) {
      throw AppError.badRequest(
        'Cannot certify three-way trust reconciliation without General Ledger entries for Accounts 2100/1020 in this period.',
        'RECONCILIATION_GL_DATA_MISSING'
      );
    }

    // A figure that differs from the ledger means the screen was out of date or the figure was typed by hand.
    for (const [name, sent, actual] of [
      ['Deposits in transit', input.depositsInTransit, liveStatus.depositsInTransit],
      ['Outstanding checks', input.outstandingChecks, liveStatus.outstandingChecks],
    ] as const) {
      if (sent !== undefined && Math.abs(sent - actual) >= 0.01) {
        throw AppError.badRequest(
          `Cannot certify: ${name.toLowerCase()} was sent as $${sent.toFixed(2)}, but the transactions not yet cleared by the bank add up to $${actual.toFixed(2)}. Mark each transaction that appears on the bank statement as cleared, then run the check again.`,
          'RECONCILIATION_OUTSTANDING_MISMATCH'
        );
      }
    }

    if (!liveStatus.isBalanced) {
      throw AppError.badRequest(
        `Cannot certify unbalanced three-way trust reconciliation: adjusted bank $${liveStatus.adjustedBankBalance.toFixed(2)}, client ledgers $${liveStatus.clientSubledgersTotalBalance.toFixed(2)}, ledger 2100 $${liveStatus.glTrustLiabilityBalance.toFixed(2)}, ledger 1020 $${liveStatus.glTrustBankBalance.toFixed(2)}. All four must be equal. ${liveStatus.outstandingItemCount} transaction(s) are not cleared by the bank: $${liveStatus.depositsInTransit.toFixed(2)} in deposits and $${liveStatus.outstandingChecks.toFixed(2)} in payments.`,
        'RECONCILIATION_UNBALANCED'
      );
    }

    const existing = await prisma.threeWayReconciliation.findUnique({
      where: { reconciliationMonth: input.reconciliationMonth },
    });
    const isClosed = Boolean(existing?.isBalanced && existing.reconciledAt >= firmMonthEnd(input.reconciliationMonth));
    if (isClosed && (context.userRole !== 'super_admin' || !input.correctionReason)) {
      throw AppError.conflict(
        `Reconciliation for ${input.reconciliationMonth} is already certified and closed. Replacing it needs a super admin and a written correctionReason.`,
        'RECONCILIATION_PERIOD_CLOSED'
      );
    }

    const auditorName = (await actorName(context.userId)) || `User ${context.userId}`;
    const reconciledAt = new Date();
    const certificatePdfUrl =
      input.auditCertificatePdfUrl ||
      (await this.generateAuditCertificatePdf(input.reconciliationMonth, liveStatus, auditorName, reconciledAt));

    const record = await prisma.threeWayReconciliation.upsert({
      where: { reconciliationMonth: input.reconciliationMonth },
      create: {
        reconciliationMonth: input.reconciliationMonth,
        bankStatementBalance: liveStatus.bankStatementBalance,
        depositsInTransit: liveStatus.depositsInTransit,
        outstandingChecks: liveStatus.outstandingChecks,
        adjustedBankBalance: liveStatus.adjustedBankBalance,
        glTrustLiabilityBalance: liveStatus.glTrustLiabilityBalance,
        clientSubledgersTotalBalance: liveStatus.clientSubledgersTotalBalance,
        reconciliationVariance: liveStatus.reconciliationVariance,
        isBalanced: liveStatus.isBalanced,
        auditedByUserId: context.userId,
        auditCertificatePdfUrl: certificatePdfUrl,
      },
      update: {
        bankStatementBalance: liveStatus.bankStatementBalance,
        depositsInTransit: liveStatus.depositsInTransit,
        outstandingChecks: liveStatus.outstandingChecks,
        adjustedBankBalance: liveStatus.adjustedBankBalance,
        glTrustLiabilityBalance: liveStatus.glTrustLiabilityBalance,
        clientSubledgersTotalBalance: liveStatus.clientSubledgersTotalBalance,
        reconciliationVariance: liveStatus.reconciliationVariance,
        isBalanced: liveStatus.isBalanced,
        auditedByUserId: context.userId,
        auditCertificatePdfUrl: certificatePdfUrl,
        reconciledAt,
      },
      include: {
        auditedByUser: { select: { id: true, name: true } },
      },
    });

    await createAuditLog({
      userId: context.userId,
      userName: auditorName,
      userRole: context.userRole,
      action: 'THREE_WAY_RECONCILIATION_AUDITED',
      resourceType: 'TRUST_ACCOUNTING',
      resourceId: record.id,
      details: {
        reconciliationMonth: record.reconciliationMonth,
        isBalanced: record.isBalanced,
        variance: liveStatus.reconciliationVariance,
        bankStatementBalance: liveStatus.bankStatementBalance,
        depositsInTransit: liveStatus.depositsInTransit,
        outstandingChecks: liveStatus.outstandingChecks,
        clearedCount: liveStatus.items.filter((i) => i.cleared).length,
        // What was still open when this month was certified
        outstandingItems: liveStatus.items
          .filter((i) => !i.cleared)
          .map((i) => ({ id: i.id, date: i.date, matterNumber: i.matterNumber, amount: i.amount })),
        ...(input.correctionReason ? { correctionReason: input.correctionReason } : {}),
        ...(existing ? { replacedRecord: { ...this.formatRecord(existing) } } : {}),
      },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return this.formatRecord(record);
  }

  /** Generates and stores a PDF audit certificate for a balanced three-way IOLTA reconciliation. */
  private static async generateAuditCertificatePdf(
    reconciliationMonth: string,
    status: ReconciliationStatusResponse,
    auditorName: string,
    reconciledAt: Date
  ): Promise<string> {
    const buffer = await new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ margin: 50, size: 'LETTER' });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      doc.fontSize(16).font('Helvetica-Bold').text('HEUGLY & BLUDWORTH, PLLC');
      doc.fontSize(12).font('Helvetica').text('Three-Way IOLTA Trust Reconciliation Audit Certificate');
      doc.moveDown(0.5);
      doc.fontSize(10).text(`Reconciliation Period: ${reconciliationMonth}`);
      doc.text(`Certified By: ${auditorName}`);
      doc.text(`Certified At (UTC): ${reconciledAt.toISOString()}`);
      doc.moveDown(1);

      const fmt = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      doc.font('Helvetica-Bold').text('Three-Way Balance Summary');
      doc.font('Helvetica').text(`Pillar 1 - Bank Statement Ending Balance: ${fmt(status.bankStatementBalance)}`);
      doc.text(`  (+) Deposits in Transit: ${fmt(status.depositsInTransit)}`);
      doc.text(`  (-) Outstanding Checks: ${fmt(status.outstandingChecks)}`);
      doc.font('Helvetica-Bold').text(`  (=) Adjusted Bank Balance: ${fmt(status.adjustedBankBalance)}`);
      doc.font('Helvetica').text(`Pillar 2 - General Ledger #2100 (Client Trust Liability): ${fmt(status.glTrustLiabilityBalance)}`);
      doc.text(`Pillar 2 - General Ledger #1020 (IOLTA Trust Bank Asset): ${fmt(status.glTrustBankBalance)}`);
      doc.text(`Pillar 3 - Client Trust Sub-Ledgers Total: ${fmt(status.clientSubledgersTotalBalance)}`);
      doc.font('Helvetica-Bold').text(`Reconciliation Variance: ${fmt(status.reconciliationVariance)} (${status.isBalanced ? 'BALANCED' : 'UNBALANCED'})`);
      doc.moveDown(1);

      const openItems = status.items.filter((i) => !i.cleared);
      doc.font('Helvetica-Bold').text(`Outstanding / Uncleared Items (${openItems.length})`);
      doc.font('Helvetica');
      if (openItems.length === 0) {
        doc.text('None — all transactions cleared.');
      } else {
        for (const item of openItems) {
          doc.text(`- ${item.date} | ${item.matterNumber} | ${item.transactionType} | ${fmt(Math.abs(item.amount))} | ${item.description || item.id}`);
        }
      }
      doc.end();
    });

    const saved = await StorageService.writeFile(
      `reconciliations/${reconciliationMonth}/audit-certificate-${reconciliationMonth}.pdf`,
      buffer
    );
    return saved.storageKey;
  }

  static async getHistory(): Promise<ReconciliationRecordResponse[]> {
    const records = await prisma.threeWayReconciliation.findMany({
      orderBy: { reconciliationMonth: 'desc' },
      include: {
        auditedByUser: { select: { id: true, name: true } },
      },
    });
    return records.map(this.formatRecord);
  }

  /**
   * Durable server-side per-transaction clearance state for a reconciliation month.
   * Stored as append-only audit events (latest event per transaction wins) so no schema change is needed.
   */
  static async getClearanceState(reconciliationMonth: string): Promise<Record<string, boolean>> {
    const logs = await prisma.auditLog.findMany({
      where: {
        action: 'TRUST_RECON_ITEM_CLEARANCE',
        resourceType: 'TRUST_RECONCILIATION',
        resourceId: { startsWith: `${reconciliationMonth}:` },
      },
      orderBy: { timestamp: 'desc' },
      select: { resourceId: true, details: true },
    });
    const state: Record<string, boolean> = {};
    for (const log of logs) {
      if (!log.resourceId) continue;
      const txId = log.resourceId.slice(reconciliationMonth.length + 1);
      if (txId in state) continue;
      const details = (log.details && typeof log.details === 'object' ? log.details : {}) as Record<string, any>;
      state[txId] = details.cleared === true;
    }
    return state;
  }

  static async setClearanceState(
    input: { reconciliationMonth: string; transactionId: string; cleared: boolean },
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<{ transactionId: string; cleared: boolean }> {
    const tx = await prisma.trustTransaction.findUnique({ where: { id: input.transactionId }, select: { id: true, clearanceStatus: true } });
    if (!tx) {
      throw AppError.notFound('Trust transaction not found.', 'TRUST_TRANSACTION_NOT_FOUND');
    }
    if (input.cleared && tx.clearanceStatus === 'PENDING') {
      throw AppError.conflict(
        'This deposit is still held as pending on the client ledger. Clear it in the trust account first.',
        'DEPOSIT_STILL_PENDING'
      );
    }
    await createAuditLog({
      userId: context.userId,
      userRole: context.userRole,
      action: 'TRUST_RECON_ITEM_CLEARANCE',
      resourceType: 'TRUST_RECONCILIATION',
      resourceId: `${input.reconciliationMonth}:${input.transactionId}`,
      details: { cleared: input.cleared, reconciliationMonth: input.reconciliationMonth },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });
    return { transactionId: input.transactionId, cleared: input.cleared };
  }

  // =========================================================================
  // OPERATING BANK RECONCILIATION METHODS (ACCOUNT 1010)
  // Strictly segregated from Trust Three-Way Reconciliation
  // =========================================================================

  static async getOperatingReconciliationStatus(
    query: OperatingReconciliationQuery,
    clearedItemIdsOverride?: string[]
  ): Promise<OperatingReconciliationStatusResponse> {
    const period = query.reconciliationPeriod;
    const [year, month] = period.split('-').map(Number);
    const lastDay = new Date(year, month, 0).getDate();
    const statementDate = new Date(Date.UTC(year, month - 1, lastDay, 0, 0, 0, 0));
    const cutoffDate = new Date(Date.UTC(year, month - 1, lastDay, 23, 59, 59, 999));

    // 1. Fetch GL Account 1010 entries up to cutoffDate
    const glEntries = await prisma.generalLedgerEntry.findMany({
      where: {
        accountNumber: 1010,
        journal: { transactionDate: { lte: cutoffDate } },
      },
      include: {
        journal: { select: { id: true, journalNumber: true, transactionDate: true, memo: true } },
        account: { select: { accountName: true } },
      },
      orderBy: { journal: { transactionDate: 'desc' } },
    });

    // Check for existing persisted draft or certified record in MySQL
    let savedRecon: any = null;
    try {
      savedRecon = await prisma.operatingBankReconciliation.findUnique({
        where: {
          uq_operating_recon_account_date: {
            accountNumber: 1010,
            statementDate,
          },
        },
        include: {
          certifiedByUser: { select: { id: true, name: true, role: true } },
          preparedByUser: { select: { id: true, name: true, role: true } },
        },
      });
    } catch (err) {
      console.warn('Failed to query operating_bank_reconciliations:', err);
    }

    const glDataAvailable = glEntries.length > 0;
    let totalDebit = 0;
    let totalCredit = 0;
    glEntries.forEach((e) => {
      totalDebit += Number(e.debit);
      totalCredit += Number(e.credit);
    });
    // Independent GL 1010 Book Balance (Asset account: Debits - Credits) through cutoff date
    const gl1010BookBalance = Number((totalDebit - totalCredit).toFixed(2));
    const bookAdjustments =
      query.bookAdjustments !== undefined && query.bookAdjustments !== null
        ? Number(query.bookAdjustments)
        : (savedRecon ? Number(savedRecon.bookAdjustments) : 0);
    const adjustedBookBalance = Number((gl1010BookBalance + bookAdjustments).toFixed(2));

    // External Statement Balances: Do NOT assume missing statement balance is zero
    let statementOpening: number | null = null;
    if (query.statementOpeningBalance !== undefined && query.statementOpeningBalance !== null) {
      statementOpening = Number(query.statementOpeningBalance);
    } else if (savedRecon && savedRecon.statementOpeningBalance !== null) {
      statementOpening = Number(savedRecon.statementOpeningBalance);
    }

    let statementEnding: number | null = null;
    if (query.statementEndingBalance !== undefined && query.statementEndingBalance !== null) {
      statementEnding = Number(query.statementEndingBalance);
    } else if (savedRecon && savedRecon.statementEndingBalance !== null) {
      statementEnding = Number(savedRecon.statementEndingBalance);
    }

    let savedClearedIds: string[] = [];
    if (savedRecon && Array.isArray(savedRecon.clearedTransactionIds)) {
      savedClearedIds = savedRecon.clearedTransactionIds as string[];
    }

    const effectiveClearedIds = clearedItemIdsOverride || savedClearedIds;
    const clearedItemSet: Set<string> = new Set(effectiveClearedIds);

    // 2. Classify items on or before cutoff date and compute cleared & uncleared stats
    let clearedInflows = 0;
    let clearedOutflows = 0;
    let depositsInTransit = 0;
    let outstandingChecks = 0;

    const items: OperatingReconciliationItem[] = glEntries.map((e) => {
      const debitVal = Number(e.debit);
      const creditVal = Number(e.credit);
      const isDeposit = debitVal > 0;
      const amt = isDeposit ? debitVal : creditVal;
      const id = `${e.journal.journalNumber}-${e.id}`;
      const isCleared = clearedItemSet.has(id) || clearedItemSet.has(e.id) || clearedItemSet.has(e.journal.id);

      if (isCleared) {
        if (isDeposit) clearedInflows += amt;
        else clearedOutflows += amt;
      } else {
        if (isDeposit) depositsInTransit += amt;
        else outstandingChecks += amt;
      }

      return {
        id,
        journalId: e.journalId,
        date: e.journal.transactionDate.toISOString().split('T')[0],
        description: e.journal.memo || 'Operating Cash Entry',
        type: isDeposit ? 'Credit' : 'Debit',
        amount: amt,
        cleared: isCleared,
      };
    });

    clearedInflows = Number(clearedInflows.toFixed(2));
    clearedOutflows = Number(clearedOutflows.toFixed(2));
    depositsInTransit = Number(depositsInTransit.toFixed(2));
    outstandingChecks = Number(outstandingChecks.toFixed(2));
    const clearedNetActivity = Number((clearedInflows - clearedOutflows).toFixed(2));

    const clearedBookBalance =
      statementOpening !== null ? Number((statementOpening + clearedNetActivity).toFixed(2)) : null;

    // 3. Independent Reconciliation Equation:
    // Adjusted Bank Balance = Ending Statement Balance + Valid Deposits in Transit - Valid Outstanding Payments
    // Final Reconciliation Variance = Adjusted Bank Balance - Independently Calculated GL Book Balance
    let adjustedBankBalance: number | null = null;
    let reconciliationVariance: number | null = null;
    let isBalanced = false;

    if (statementEnding !== null) {
      adjustedBankBalance = Number((statementEnding + depositsInTransit - outstandingChecks).toFixed(2));
      reconciliationVariance = Number((adjustedBankBalance - adjustedBookBalance).toFixed(2));
      isBalanced =
        Math.abs(reconciliationVariance) < 0.01 &&
        glDataAvailable &&
        statementEnding !== null &&
        statementOpening !== null;
    }

    const isCertified = savedRecon?.status === 'Certified';

    return {
      reconciliationPeriod: period,
      cutoffDate: cutoffDate.toISOString().split('T')[0],
      statementOpeningBalance: statementOpening,
      statementEndingBalance: statementEnding,
      gl1010BookBalance,
      bookAdjustments,
      adjustedBookBalance,
      glDataAvailable,
      clearedInflows,
      clearedOutflows,
      clearedNetActivity,
      clearedBookBalance,
      depositsInTransit,
      outstandingChecks,
      adjustedBankBalance,
      reconciliationVariance,
      isBalanced,
      isFinalized: isCertified,
      databasePersistenceAvailable: true,
      finalizedAt: savedRecon?.certifiedAt ? savedRecon.certifiedAt.toISOString() : null,
      finalizedBy: isCertified && savedRecon?.certifiedByUser
        ? {
            userId: savedRecon.certifiedByUser.id,
            userName: savedRecon.certifiedByUser.name,
            userRole: savedRecon.certifiedByUser.role,
          }
        : null,
      items,
    };
  }

  static async saveOperatingDraft(
    input: SaveOperatingDraftInput,
    context: { userId: string; userName?: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<OperatingReconciliationStatusResponse> {
    const authorizedRoles = ['super_admin', 'attorney', 'supervisor', 'billing'];
    if (!authorizedRoles.includes(context.userRole)) {
      throw AppError.forbidden('You do not have permission to manage bank reconciliations.', 'FORBIDDEN');
    }

    const period = input.reconciliationPeriod;
    const [year, month] = period.split('-').map(Number);
    const lastDay = new Date(year, month, 0).getDate();
    const statementDate = new Date(Date.UTC(year, month - 1, lastDay, 0, 0, 0, 0));

    // Check if record is already certified/locked
    const existing = await prisma.operatingBankReconciliation.findUnique({
      where: {
        uq_operating_recon_account_date: {
          accountNumber: 1010,
          statementDate,
        },
      },
    });

    if (existing && (existing.isLocked || existing.status === 'Certified')) {
      throw AppError.badRequest(
        'This operating bank reconciliation has already been certified and locked. Draft updates are prohibited.',
        'RECONCILIATION_ALREADY_CERTIFIED'
      );
    }

    // Compute live reconciliation status
    const liveStatus = await this.getOperatingReconciliationStatus(
      {
        reconciliationPeriod: input.reconciliationPeriod,
        statementOpeningBalance: input.statementOpeningBalance,
        statementEndingBalance: input.statementEndingBalance,
        bookAdjustments: existing?.bookAdjustments ? Number(existing.bookAdjustments) : 0,
      },
      input.clearedItemIds
    );

    // Persist draft in operating_bank_reconciliations table
    const clearedIds = input.clearedItemIds || [];
    const unclearedIds = liveStatus.items.filter((i) => !i.cleared).map((i) => i.id);

    await prisma.operatingBankReconciliation.upsert({
      where: {
        uq_operating_recon_account_date: {
          accountNumber: 1010,
          statementDate,
        },
      },
      create: {
        accountNumber: 1010,
        statementDate,
        statementOpeningBalance: liveStatus.statementOpeningBalance,
        statementEndingBalance: liveStatus.statementEndingBalance,
        glBookBalance: liveStatus.gl1010BookBalance,
        clearedDepositsTotal: liveStatus.clearedInflows,
        clearedChecksTotal: liveStatus.clearedOutflows,
        clearedTransactionIds: clearedIds,
        depositsInTransit: liveStatus.depositsInTransit,
        outstandingChecks: liveStatus.outstandingChecks,
        outstandingTransactionIds: unclearedIds,
        bookAdjustments: liveStatus.bookAdjustments,
        adjustedBankBalance: liveStatus.adjustedBankBalance,
        reconciliationVariance: liveStatus.reconciliationVariance,
        status: 'Draft',
        isLocked: false,
        preparedByUserId: context.userId,
      },
      update: {
        statementOpeningBalance: liveStatus.statementOpeningBalance,
        statementEndingBalance: liveStatus.statementEndingBalance,
        glBookBalance: liveStatus.gl1010BookBalance,
        clearedDepositsTotal: liveStatus.clearedInflows,
        clearedChecksTotal: liveStatus.clearedOutflows,
        clearedTransactionIds: clearedIds,
        depositsInTransit: liveStatus.depositsInTransit,
        outstandingChecks: liveStatus.outstandingChecks,
        outstandingTransactionIds: unclearedIds,
        bookAdjustments: liveStatus.bookAdjustments,
        adjustedBankBalance: liveStatus.adjustedBankBalance,
        reconciliationVariance: liveStatus.reconciliationVariance,
        preparedByUserId: context.userId,
      },
    });

    return liveStatus;
  }

  static async finalizeOperating(
    input: FinalizeOperatingInput,
    context: { userId: string; userName?: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<OperatingReconciliationStatusResponse> {
    const certifierRoles = ['super_admin', 'attorney', 'supervisor'];
    if (!certifierRoles.includes(context.userRole)) {
      throw AppError.forbidden(
        'Only supervising counsel, partners, or system administrators may certify bank reconciliations under Utah RPC 1.15 standards.',
        'UNAUTHORIZED_CERTIFICATION'
      );
    }

    const period = input.reconciliationPeriod;
    const [year, month] = period.split('-').map(Number);
    const lastDay = new Date(year, month, 0).getDate();
    const statementDate = new Date(Date.UTC(year, month - 1, lastDay, 0, 0, 0, 0));

    // 1. Compute live reconciliation status and perform business validations before transaction
    const liveStatus = await this.getOperatingReconciliationStatus(
      {
        reconciliationPeriod: input.reconciliationPeriod,
        statementOpeningBalance: input.statementOpeningBalance,
        statementEndingBalance: input.statementEndingBalance,
        bookAdjustments: 0,
      },
      input.clearedItemIds
    );

    // Validate completeness before entering transaction
    if (!liveStatus.glDataAvailable) {
      throw AppError.badRequest(
        'Cannot certify operating reconciliation: No General Ledger records exist for Account 1010 in this period.',
        'MISSING_GL_RECORDS'
      );
    }

    if (liveStatus.statementOpeningBalance === null || liveStatus.statementEndingBalance === null) {
      throw AppError.badRequest(
        'Cannot certify operating reconciliation: Opening and ending bank statement balances are mandatory.',
        'MISSING_STATEMENT_BALANCES'
      );
    }

    // DEF-D5-006: Ensure opening balance ties to the immediately preceding certified period's closing balance
    const prevRecon = await prisma.operatingBankReconciliation.findFirst({
      where: {
        accountNumber: 1010,
        statementDate: { lt: statementDate },
        status: 'Certified',
      },
      orderBy: { statementDate: 'desc' },
      select: { statementDate: true, statementEndingBalance: true },
    });
    if (
      prevRecon &&
      prevRecon.statementEndingBalance !== null &&
      Math.abs(Number(liveStatus.statementOpeningBalance) - Number(prevRecon.statementEndingBalance)) >= 0.01
    ) {
      const prevLabel = prevRecon.statementDate.toISOString().slice(0, 7);
      throw AppError.badRequest(
        `Opening balance $${Number(liveStatus.statementOpeningBalance).toFixed(2)} does not match ${prevLabel} certified closing balance $${Number(prevRecon.statementEndingBalance).toFixed(2)}.`,
        'OPENING_BALANCE_MISMATCH'
      );
    }

    if (!liveStatus.isBalanced || Math.abs(liveStatus.reconciliationVariance || 0) >= 0.01) {
      throw AppError.badRequest(
        `Cannot certify operating reconciliation: An unresolved variance of $${(liveStatus.reconciliationVariance || 0).toFixed(2)} remains. Variance must be $0.00 to certify under Utah RPC 1.15.`,
        'UNRESOLVED_VARIANCE'
      );
    }

    const certifiedAt = new Date();
    const clearedIds = input.clearedItemIds || [];
    const unclearedIds = liveStatus.items.filter((i) => !i.cleared).map((i) => i.id);

    // 2. Execute persistence within atomic transaction with row locking to prevent concurrent certification
    return await prisma.$transaction(
      async (tx) => {
        // Row lock existing record if it exists
        const existingRows = await tx.$queryRaw<any[]>`
          SELECT id, status, is_locked FROM operating_bank_reconciliations
          WHERE account_number = 1010 AND statement_date = ${statementDate}
          FOR UPDATE
        `;
        const existing = existingRows[0];

        if (existing && (existing.is_locked || existing.status === 'Certified')) {
          throw AppError.badRequest(
            'This operating bank reconciliation has already been certified and locked. Duplicate certification is prohibited.',
            'RECONCILIATION_ALREADY_CERTIFIED'
          );
        }

        // Persist finalized & locked certification in MySQL
        await tx.operatingBankReconciliation.upsert({
          where: {
            uq_operating_recon_account_date: {
              accountNumber: 1010,
              statementDate,
            },
          },
          create: {
            accountNumber: 1010,
            statementDate,
            statementOpeningBalance: liveStatus.statementOpeningBalance,
            statementEndingBalance: liveStatus.statementEndingBalance,
            glBookBalance: liveStatus.gl1010BookBalance,
            clearedDepositsTotal: liveStatus.clearedInflows,
            clearedChecksTotal: liveStatus.clearedOutflows,
            clearedTransactionIds: clearedIds,
            depositsInTransit: liveStatus.depositsInTransit,
            outstandingChecks: liveStatus.outstandingChecks,
            outstandingTransactionIds: unclearedIds,
            bookAdjustments: liveStatus.bookAdjustments,
            adjustedBankBalance: liveStatus.adjustedBankBalance,
            reconciliationVariance: 0.00,
            status: 'Certified',
            isLocked: true,
            preparedByUserId: context.userId,
            certifiedByUserId: context.userId,
            certifiedAt,
            notes: input.certificationNotes || null,
          },
          update: {
            statementOpeningBalance: liveStatus.statementOpeningBalance,
            statementEndingBalance: liveStatus.statementEndingBalance,
            glBookBalance: liveStatus.gl1010BookBalance,
            clearedDepositsTotal: liveStatus.clearedInflows,
            clearedChecksTotal: liveStatus.clearedOutflows,
            clearedTransactionIds: clearedIds,
            depositsInTransit: liveStatus.depositsInTransit,
            outstandingChecks: liveStatus.outstandingChecks,
            outstandingTransactionIds: unclearedIds,
            bookAdjustments: liveStatus.bookAdjustments,
            adjustedBankBalance: liveStatus.adjustedBankBalance,
            reconciliationVariance: 0.00,
            status: 'Certified',
            isLocked: true,
            certifiedByUserId: context.userId,
            certifiedAt,
            notes: input.certificationNotes || null,
          },
        });

        // Record audit log for regulatory compliance
        try {
          await tx.auditLog.create({
            data: {
              userId: context.userId,
              userName: context.userName || 'Certifying Attorney',
              userRole: context.userRole,
              action: 'OPERATING_RECONCILIATION_CERTIFIED',
              resourceType: 'ACCOUNTING_OPERATING',
              resourceId: `1010-${period}`,
              details: {
                reconciliationPeriod: period,
                statementOpeningBalance: liveStatus.statementOpeningBalance,
                statementEndingBalance: liveStatus.statementEndingBalance,
                glBookBalance: liveStatus.gl1010BookBalance,
                adjustedBankBalance: liveStatus.adjustedBankBalance,
                certifiedAt: certifiedAt.toISOString(),
              } as any,
              ipAddress: context.ipAddress,
              userAgent: context.userAgent,
            },
          });
        } catch (auditErr) {
          console.warn('Failed to record operating reconciliation audit log:', auditErr);
        }

        return {
          ...liveStatus,
          isFinalized: true,
          databasePersistenceAvailable: true,
          finalizedAt: certifiedAt.toISOString(),
          finalizedBy: {
            userId: context.userId,
            userName: context.userName || 'Certifying Attorney',
            userRole: context.userRole,
          },
        };
      },
      { maxWait: 10000, timeout: 20000 }
    );
  }

  static async getOperatingHistory(): Promise<OperatingReconciliationHistoryResponse[]> {
    const records = await prisma.operatingBankReconciliation.findMany({
      where: { accountNumber: 1010 },
      orderBy: { statementDate: 'desc' },
      include: {
        certifiedByUser: { select: { id: true, name: true, role: true } },
        preparedByUser: { select: { id: true, name: true, role: true } },
      },
    });

    return records.map((r) => {
      const year = r.statementDate.getUTCFullYear();
      const month = String(r.statementDate.getUTCMonth() + 1).padStart(2, '0');
      const period = `${year}-${month}`;

      return {
        id: r.id,
        reconciliationPeriod: period,
        statementOpeningBalance: Number(r.statementOpeningBalance),
        statementEndingBalance: Number(r.statementEndingBalance),
        gl1010BookBalance: Number(r.glBookBalance),
        depositsInTransit: Number(r.depositsInTransit),
        outstandingChecks: Number(r.outstandingChecks),
        adjustedBankBalance: Number(r.adjustedBankBalance),
        reconciliationVariance: Number(r.reconciliationVariance),
        isBalanced: Math.abs(Number(r.reconciliationVariance)) < 0.01 && r.status === 'Certified',
        certifiedByUserId: r.certifiedByUserId || r.preparedByUserId,
        certifiedByUserName: r.certifiedByUser?.name || r.preparedByUser?.name || 'Administrator',
        certifiedByUserRole: r.certifiedByUser?.role || r.preparedByUser?.role || 'admin',
        certifiedAt: r.certifiedAt ? r.certifiedAt.toISOString() : r.createdAt.toISOString(),
        status: (r.status === 'Certified' ? 'FINALIZED' : 'DRAFT') as 'FINALIZED' | 'DRAFT',
      };
    });
  }

  // =========================================================================
  // BANK STATEMENT CSV IMPORT, DUPLICATE PREVENTION & AUTO-MATCH ENGINE
  // =========================================================================

  private static parseCsvLine(line: string): string[] {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  }

  private static parseAmount(raw: string | undefined): number {
    if (!raw) return 0;
    const cleaned = raw.replace(/[$,\s]/g, '').replace(/^\((.*)\)$/, '-$1');
    const n = Number(cleaned);
    return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
  }

  static async importBankStatement(
    input: ImportBankStatementInput,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string }
  ) {
    const rawLines = input.csvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (rawLines.length < 2) {
      throw AppError.badRequest('CSV statement must contain a header row and at least one transaction row.', 'EMPTY_STATEMENT_CSV');
    }

    const headers = this.parseCsvLine(rawLines[0]).map((h) => h.toLowerCase());
    const idxDate = headers.findIndex((h) => /date|posted/.test(h));
    const idxDesc = headers.findIndex((h) => /desc|memo|payee|detail|narrative/.test(h));
    const idxRef = headers.findIndex((h) => /ref|check|trace|id/.test(h));
    const idxAmt = headers.findIndex((h) => /^amount$|amt|net/.test(h));
    const idxCredit = headers.findIndex((h) => /credit|deposit/.test(h));
    const idxDebit = headers.findIndex((h) => /debit|withdraw|payment/.test(h));

    if (idxDate < 0 || (idxAmt < 0 && idxCredit < 0 && idxDebit < 0)) {
      throw AppError.badRequest(
        'CSV header must include a Date column and either Amount or Credit/Debit columns.',
        'INVALID_STATEMENT_CSV_HEADERS'
      );
    }

    type ParsedRow = {
      transactionDate: Date;
      isoDate: string;
      description: string;
      referenceNumber: string | null;
      amount: number;
      lineType: 'CREDIT' | 'DEBIT';
      rowHash: string;
    };

    const parsedRows: ParsedRow[] = [];
    const occurrenceCounts = new Map<string, number>();
    for (let r = 1; r < rawLines.length; r++) {
      const cols = this.parseCsvLine(rawLines[r]);
      const rawDate = cols[idxDate];
      if (!rawDate) continue;
      const parsedDate = new Date(rawDate);
      if (Number.isNaN(parsedDate.getTime())) continue;

      let signedAmt = 0;
      if (idxAmt >= 0) {
        signedAmt = this.parseAmount(cols[idxAmt]);
      } else {
        const creditAmt = idxCredit >= 0 ? Math.abs(this.parseAmount(cols[idxCredit])) : 0;
        const debitAmt = idxDebit >= 0 ? Math.abs(this.parseAmount(cols[idxDebit])) : 0;
        signedAmt = creditAmt > 0 ? creditAmt : -debitAmt;
      }
      if (Math.abs(signedAmt) < 0.01) continue;

      const lineType: 'CREDIT' | 'DEBIT' = signedAmt >= 0 ? 'CREDIT' : 'DEBIT';
      const amount = Number(Math.abs(signedAmt).toFixed(2));
      const isoDate = parsedDate.toISOString().split('T')[0];
      const description = (idxDesc >= 0 ? cols[idxDesc] : '') || 'Bank statement entry';
      const referenceNumber = idxRef >= 0 && cols[idxRef] ? cols[idxRef].slice(0, 100) : null;

      const basePayload = [
        input.accountScope,
        input.trustBankAccountId || 'DEFAULT',
        isoDate,
        lineType,
        amount.toFixed(2),
        description.toLowerCase(),
        (referenceNumber || '').toLowerCase(),
      ].join('|');
      const seenCount = (occurrenceCounts.get(basePayload) || 0) + 1;
      occurrenceCounts.set(basePayload, seenCount);
      const hashPayload = `${basePayload}|#${seenCount}`;
      const rowHash = crypto.createHash('sha256').update(hashPayload).digest('hex');

      parsedRows.push({ transactionDate: new Date(isoDate), isoDate, description, referenceNumber, amount, lineType, rowHash });
    }

    if (parsedRows.length === 0) {
      throw AppError.badRequest('No valid financial transaction rows could be parsed from this CSV.', 'NO_STATEMENT_ROWS');
    }

    const lineModel = (prisma as any).bankStatementLine;
    const importModel = (prisma as any).bankStatementImport;

    // Duplicate detection against previously imported statement lines
    const hashes = parsedRows.map((p) => p.rowHash);
    const existingLines: Array<{ rowHash: string }> = await lineModel.findMany({
      where: { rowHash: { in: hashes } },
      select: { rowHash: true },
    });
    const existingHashSet = new Set(existingLines.map((e) => e.rowHash));

    // Fetch candidate ledger items for auto-matching
    let candidates: Array<{ id: string; amount: number; isCredit: boolean; date: string; ref: string }> = [];
    if (input.accountScope === 'TRUST') {
      const [year, month] = input.reconciliationMonth.split('-').map(Number);
      const cutoff = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));
      const txs = (await this.trustTransactionsWithDay()).filter(
        (t) => t.day <= cutoff && (!input.trustBankAccountId || t.trustBankAccountId === input.trustBankAccountId)
      );
      candidates = txs.map((t) => ({
        id: t.id,
        amount: Number(t.amount),
        isCredit: trustTransactionSign(t.transactionType) === 1,
        date: t.day.toISOString().split('T')[0],
        ref: (t.sourceReference || '').toLowerCase(),
      }));
    } else {
      const status = await this.getOperatingReconciliationStatus({
        reconciliationPeriod: input.reconciliationMonth,
        bookAdjustments: 0,
      });
      candidates = status.items.map((item) => ({
        id: item.id,
        amount: Number(item.amount),
        isCredit: item.type === 'Credit',
        date: item.date,
        ref: (item.description || '').toLowerCase(),
      }));
    }

    const usedCandidateIds = new Set<string>();
    const evaluatedLines: Array<ParsedRow & { matchStatus: 'MATCHED' | 'UNMATCHED' | 'DUPLICATE'; matchedSourceId: string | null }> = [];
    let matchedCount = 0;
    let unmatchedCount = 0;
    let duplicateCount = 0;

    for (const row of parsedRows) {
      if (existingHashSet.has(row.rowHash) || evaluatedLines.some((x) => x.rowHash === row.rowHash)) {
        duplicateCount++;
        evaluatedLines.push({ ...row, matchStatus: 'DUPLICATE', matchedSourceId: null });
        continue;
      }

      const wantCredit = row.lineType === 'CREDIT';
      // Prefer exact amount + reference or nearby date match (+/- 7 days)
      const rowTime = new Date(row.isoDate).getTime();
      const match = candidates.find((c) => {
        if (usedCandidateIds.has(c.id)) return false;
        if (c.isCredit !== wantCredit) return false;
        if (Math.abs(c.amount - row.amount) >= 0.01) return false;
        if (row.referenceNumber && c.ref.includes(row.referenceNumber.toLowerCase())) return true;
        const diffDays = Math.abs(new Date(c.date).getTime() - rowTime) / (1000 * 60 * 60 * 24);
        return diffDays <= 7;
      });

      if (match) {
        usedCandidateIds.add(match.id);
        matchedCount++;
        evaluatedLines.push({ ...row, matchStatus: 'MATCHED', matchedSourceId: match.id });
      } else {
        unmatchedCount++;
        evaluatedLines.push({ ...row, matchStatus: 'UNMATCHED', matchedSourceId: null });
      }
    }

    const createdImport = await importModel.create({
      data: {
        accountScope: input.accountScope,
        ...(input.trustBankAccountId ? { trustBankAccountId: input.trustBankAccountId } : {}),
        reconciliationMonth: input.reconciliationMonth,
        fileName: input.fileName,
        uploadedByUserId: context.userId,
        totalRows: evaluatedLines.length,
        matchedCount,
        unmatchedCount,
        duplicateCount,
        lines: {
          create: evaluatedLines
            .filter((l) => l.matchStatus !== 'DUPLICATE')
            .map((l) => ({
              transactionDate: l.transactionDate,
              description: l.description,
              referenceNumber: l.referenceNumber,
              amount: l.amount,
              lineType: l.lineType,
              rowHash: l.rowHash,
              matchStatus: l.matchStatus,
              matchedSourceId: l.matchedSourceId,
            })),
        },
      },
      include: { lines: { orderBy: { transactionDate: 'asc' } } },
    });

    await createAuditLog({
      userId: context.userId,
      userRole: context.userRole,
      action: 'BANK_STATEMENT_IMPORTED',
      resourceType: 'RECONCILIATION',
      resourceId: createdImport.id,
      details: {
        accountScope: input.accountScope,
        reconciliationMonth: input.reconciliationMonth,
        fileName: input.fileName,
        totalRows: evaluatedLines.length,
        matchedCount,
        unmatchedCount,
        duplicateCount,
      },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return {
      importId: createdImport.id,
      accountScope: input.accountScope,
      reconciliationMonth: input.reconciliationMonth,
      fileName: input.fileName,
      totalRows: evaluatedLines.length,
      matchedCount,
      unmatchedCount,
      duplicateCount,
      matchedItemIds: Array.from(usedCandidateIds),
      lines: evaluatedLines,
    };
  }

  static async getStatementImports(query: { accountScope?: string; reconciliationMonth?: string }) {
    const importModel = (prisma as any).bankStatementImport;
    const where: any = {};
    if (query.accountScope) where.accountScope = query.accountScope;
    if (query.reconciliationMonth) where.reconciliationMonth = query.reconciliationMonth;
    return importModel.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 25,
      include: {
        uploadedByUser: { select: { id: true, name: true } },
        trustBankAccount: { select: { id: true, accountName: true } },
      },
    });
  }
}


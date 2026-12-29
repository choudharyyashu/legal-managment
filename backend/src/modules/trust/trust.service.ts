import { prisma } from '../../config/database.js';
import { Prisma } from '@prisma/client';
import { AppError } from '../../errors/AppError.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { numberedWrite } from '../../utils/numbered-write.js';
import { LedgerService } from '../ledger/ledger.service.js';
import {
  CreateTrustBankAccountInput,
  CreateTrustDepositInput,
  CreateTrustDisbursementInput,
  CreateTrustTransferInput,
  ReturnTrustTransactionInput,
  ReverseTrustTransactionInput,
  UpdateTrustBankAccountInput,
} from './trust.validation.js';
import { TrustApprovalPolicy } from './trust-approval-policy.js';
import {
  TrustSubLedgerResponse,
  TrustTransactionResponse,
  TrustLedgerListQuery,
  TrustTransactionListQuery,
} from './trust.types.js';
import { DocumentEventBus, buildDomainEventContext } from '../documents/events/event-bus.js';
import { MatterService } from '../matters/matter.service.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { firmDate, firmDay, firmMoment, firmMonthEnd } from '../../utils/firm-time.js';

/** Journal source types linking a general ledger journal to the trust transaction it records. */
export const TRUST_JOURNAL_SOURCE = 'TRUST_TRANSACTION';
export const TRUST_REVERSAL_SOURCE = 'TRUST_TX_REVERSAL';

/** +1 when the transaction added money to the client's sub-ledger, -1 when it took money out. */
export function trustTransactionSign(transactionType: string): 1 | -1 {
  return /^(deposit|disbursement reversal|transfer in)$/i.test(transactionType) ? 1 : -1;
}

export function isOperatingTransfer(input: { destinationAccount?: string; purpose?: string }): boolean {
  return /operating/i.test(String(input.destinationAccount || '')) || /earned\s*fee/i.test(String(input.purpose || ''));
}

export class TrustService {
  /**
   * Stops the same deposit or disbursement being recorded twice. Runs after the sub-ledger row is locked and
   * reads with FOR UPDATE, so a double click cannot slip past on an older snapshot.
   * A reference without any digit ("Wire Transfer") does not identify a payment, so it only counts as a
   * repeat within ten minutes.
   */
  private static async assertNotDuplicate(
    subLedgerId: string,
    transactionType: string,
    input: { amount: number; sourceReference: string },
    tx: Prisma.TransactionClient
  ): Promise<void> {
    const matches = await tx.$queryRaw<{ id: string; created_at: Date }[]>`
      SELECT t.id, t.created_at FROM trust_transactions t
      WHERE t.trust_sub_ledger_id = ${subLedgerId}
        AND t.transaction_type = ${transactionType}
        AND t.amount = ${new Prisma.Decimal(input.amount).toFixed(2)}
        AND t.source_reference = ${input.sourceReference}
        AND NOT EXISTS (
          SELECT 1 FROM general_ledger_journals j WHERE j.source_type = ${TRUST_REVERSAL_SOURCE} AND j.source_id = t.id
        )
      ORDER BY t.created_at DESC
      FOR UPDATE
    `;
    const identifiesPayment = /\d/.test(input.sourceReference);
    const repeat = matches.find(
      (m) => identifiesPayment || Date.now() - new Date(m.created_at).getTime() < 10 * 60 * 1000
    );
    if (repeat) {
      throw AppError.conflict(
        `A ${transactionType.toLowerCase()} of $${Number(input.amount).toFixed(2)} with reference '${input.sourceReference}' is already recorded on this ledger. If this is a separate payment, use its own reference number.`,
        'DUPLICATE_TRUST_TRANSACTION'
      );
    }
  }

  private static async generateLedgerCode(client: any = prisma): Promise<string> {
    const year = new Date().getFullYear().toString().slice(-2);
    let attempts = 0;
    while (attempts < 10) {
      attempts++;
      const count = await client.trustSubLedger.count();
      const sequence = String(count + attempts).padStart(4, '0');
      const candidate = `TRU-${year}-${sequence}`;
      const existing = await client.trustSubLedger.findUnique({ where: { ledgerCode: candidate } });
      if (!existing) return candidate;
    }
    return `TRU-${year}-${Date.now().toString().slice(-4)}`;
  }

  private static formatResponse(ledger: any): TrustSubLedgerResponse {
    const totalBalance = Number(ledger.balance || 0);
    const pendingBalance = Number(ledger.pendingBalance || 0);
    // Worked out, not read: the stored column is out of date on ledgers changed before every write kept it in step
    const availableBalance = Number((totalBalance - pendingBalance).toFixed(2));

    return {
      id: ledger.id,
      ledgerCode: ledger.ledgerCode,
      clientId: ledger.clientId,
      clientNumber: ledger.client?.clientNumber || null,
      clientName: ledger.client?.name || null,
      matterId: ledger.matterId,
      matterNumber: ledger.matter?.matterNumber || null,
      matterTitle: ledger.matter?.title || null,
      trustBankAccountId: ledger.trustBankAccountId || null,
      trustBankAccountName: ledger.trustBankAccount?.accountName || null,
      balance: totalBalance,
      pendingBalance,
      availableBalance,
      lastAuditDate: ledger.lastAuditDate.toISOString().split('T')[0],
      createdAt: ledger.createdAt.toISOString(),
      updatedAt: ledger.updatedAt.toISOString(),
      transactions: ledger.transactions
        ? ledger.transactions.map((t: any) => ({
            id: t.id,
            trustSubLedgerId: t.trustSubLedgerId,
            trustBankAccountId: t.trustBankAccountId || null,
            transactionType: t.transactionType,
            amount: Number(t.amount),
            runningBalance: Number(t.runningBalance),
            clearanceStatus: t.clearanceStatus || 'CLEARED',
            availableAt: t.availableAt ? new Date(t.availableAt).toISOString() : null,
            clearedAt: t.clearedAt ? new Date(t.clearedAt).toISOString() : null,
            returnedAt: t.returnedAt ? new Date(t.returnedAt).toISOString() : null,
            returnReason: t.returnReason || null,
            sourceReference: t.sourceReference,
            authorizedByUserId: t.authorizedByUserId,
            authorizedByName: t.authorizedByUser?.name || null,
            purpose: t.purpose,
            createdAt: t.createdAt.toISOString(),
          }))
        : undefined,
    };
  }

  static async getOrCreateSubLedger(
    matterId: string,
    client: any = prisma,
    trustBankAccountId?: string | null
  ): Promise<any> {
    const matter = await client.matter.findUnique({ where: { id: matterId }, include: { client: true } });
    if (!matter) throw AppError.notFound('Referenced matter not found.', 'MATTER_NOT_FOUND');

    let subLedger = await client.trustSubLedger.findUnique({ where: { matterId } });
    if (!subLedger) {
      const ledgerCode = await this.generateLedgerCode(client);
      let resolvedBankId = trustBankAccountId || null;
      if (!resolvedBankId && (client as any).trustBankAccount?.findFirst) {
        const primary = await (client as any).trustBankAccount.findFirst({
          where: { isActive: true, isPrimary: true },
          select: { id: true },
        });
        resolvedBankId = primary?.id || null;
      }
      subLedger = await client.trustSubLedger.create({
        data: {
          ledgerCode,
          clientId: matter.clientId,
          matterId,
          balance: 0.0,
          pendingBalance: 0.0,
          availableBalance: 0.0,
          ...(resolvedBankId ? { trustBankAccountId: resolvedBankId } : {}),
          lastAuditDate: firmDate(),
        },
      });
    } else if (trustBankAccountId && !subLedger.trustBankAccountId && (client as any).trustSubLedger?.update) {
      subLedger = await client.trustSubLedger.update({
        where: { id: subLedger.id },
        data: { trustBankAccountId },
      });
    }
    return subLedger;
  }

  static async getLedgers(
    query: TrustLedgerListQuery,
    currentUser?: AuthenticatedUser
  ): Promise<{ ledgers: TrustSubLedgerResponse[]; pagination: any }> {
    if (currentUser && query.matterId) {
      await MatterService.getMatterByIdOrNumber(query.matterId, currentUser);
    }

    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 50));
    const skip = (page - 1) * limit;

    const where: any = {};
    if (query.clientId) where.clientId = query.clientId;
    if (query.matterId) where.matterId = query.matterId;
    if (query.trustBankAccountId) where.trustBankAccountId = query.trustBankAccountId;

    const [total, records] = await Promise.all([
      prisma.trustSubLedger.count({ where }),
      prisma.trustSubLedger.findMany({
        where,
        skip,
        take: limit,
        orderBy: { balance: 'desc' },
        include: {
          client: { select: { id: true, clientNumber: true, name: true } },
          matter: {
            select: {
              id: true,
              matterNumber: true,
              title: true,
              description: true,
              responsibleAttorneyId: true,
              staffAssignments: { select: { userId: true } },
            },
          },
          trustBankAccount: { select: { id: true, accountName: true } },
        } as any,
      }),
    ]);

    const visibleRecords =
      currentUser && currentUser.role !== 'super_admin'
        ? records.filter((r: any) => !r.matter || MatterService.isUserAuthorizedForMatter(r.matter, currentUser))
        : records;

    return {
      ledgers: visibleRecords.map(this.formatResponse),
      pagination: {
        page,
        limit,
        total: visibleRecords.length < records.length ? visibleRecords.length : total,
        totalPages: Math.ceil((visibleRecords.length < records.length ? visibleRecords.length : total) / limit),
      },
    };
  }

  static async getLedgerByIdOrMatter(
    idOrMatterId: string,
    currentUser?: AuthenticatedUser
  ): Promise<TrustSubLedgerResponse> {
    const ledger = await prisma.trustSubLedger.findFirst({
      where: {
        OR: [{ id: idOrMatterId }, { matterId: idOrMatterId }, { ledgerCode: idOrMatterId }],
      },
      include: {
        client: { select: { id: true, clientNumber: true, name: true } },
        matter: {
          select: {
            id: true,
            matterNumber: true,
            title: true,
            description: true,
            responsibleAttorneyId: true,
            staffAssignments: { select: { userId: true } },
          },
        },
        transactions: {
          orderBy: { createdAt: 'desc' },
          include: { authorizedByUser: { select: { id: true, name: true } } },
        },
      },
    });

    if (!ledger) {
      throw AppError.notFound(`Trust sub-ledger '${idOrMatterId}' not found.`, 'TRUST_LEDGER_NOT_FOUND');
    }
    if (
      currentUser &&
      currentUser.role !== 'super_admin' &&
      ledger.matter &&
      !MatterService.isUserAuthorizedForMatter(ledger.matter, currentUser)
    ) {
      throw AppError.forbidden('Access denied by matter-level Ethical Wall or assignment policy.', 'MATTER_ACCESS_DENIED');
    }
    return this.formatResponse(ledger);
  }

  /**
   * Internal transactional helper for executing trust deposits.
   * Reusable within existing Prisma transactions without opening nested transactions.
   */
  static async executeDepositOperation(
    input: CreateTrustDepositInput,
    context: { userId: string },
    tx: Prisma.TransactionClient,
    options: { checkDuplicate?: boolean } = {}
  ): Promise<{ transaction: any; updatedLedger: any; newBalance: number }> {
    const depositAmount = new Prisma.Decimal(input.amount).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    if (depositAmount.lessThanOrEqualTo(0) || depositAmount.isNaN()) {
      throw AppError.badRequest('Deposit amount must be a positive number.', 'INVALID_DEPOSIT_AMOUNT');
    }

    const subLedgerRecord = await this.getOrCreateSubLedger(input.matterId, tx, input.trustBankAccountId);

    // Exclusive row lock on client trust sub-ledger to prevent race conditions
    const lockedRows = await tx.$queryRaw<{ id: string; balance: any; pending_balance?: any }[]>`
      SELECT id, balance FROM trust_sub_ledgers WHERE id = ${subLedgerRecord.id} FOR UPDATE
    `;
    const currentBalance = new Prisma.Decimal(lockedRows[0]?.balance ?? subLedgerRecord.balance);
    const currentPending = new Prisma.Decimal(lockedRows[0]?.pending_balance ?? subLedgerRecord.pendingBalance ?? 0);
    const calculatedBalance = currentBalance.plus(depositAmount);
    const clearanceStatus = input.clearanceStatus === 'PENDING' ? 'PENDING' : 'CLEARED';
    const nextPending = clearanceStatus === 'PENDING' ? currentPending.plus(depositAmount) : currentPending;
    const nextAvailable = calculatedBalance.minus(nextPending);
    const resolvedBankAccountId = input.trustBankAccountId || subLedgerRecord.trustBankAccountId || null;

    if (options.checkDuplicate) {
      await this.assertNotDuplicate(
        subLedgerRecord.id,
        'Deposit',
        { amount: depositAmount.toNumber(), sourceReference: input.sourceReference },
        tx
      );
    }

    const txRecord = await tx.trustTransaction.create({
      data: {
        trustSubLedgerId: subLedgerRecord.id,
        ...(resolvedBankAccountId ? { trustBankAccountId: resolvedBankAccountId } : {}),
        transactionType: 'Deposit',
        amount: depositAmount.toNumber(),
        runningBalance: calculatedBalance.toNumber(),
        clearanceStatus,
        ...(clearanceStatus === 'CLEARED' ? { clearedAt: new Date() } : {}),
        ...(input.availableAt ? { availableAt: new Date(input.availableAt) } : {}),
        sourceReference: input.sourceReference,
        authorizedByUserId: context.userId,
        purpose: input.purpose,
      } as any,
      include: {
        authorizedByUser: { select: { id: true, name: true } },
      },
    });

    const ledgerRecord = await tx.trustSubLedger.update({
      where: { id: subLedgerRecord.id },
      data: {
        balance: calculatedBalance.toNumber(),
        pendingBalance: nextPending.toNumber(),
        availableBalance: nextAvailable.toNumber(),
        lastAuditDate: firmDate(),
      } as any,
      include: {
        client: { select: { id: true, clientNumber: true, name: true } },
        matter: { select: { id: true, matterNumber: true, title: true } },
      },
    });

    // Post balanced General Ledger journal entry for trust deposit (Requirement 2):
    // Debit 1020 - IOLTA Trust Bank (Asset increases)
    // Credit 2100 - Client Trust Liability (Liability increases)
    const txDate = firmDay();
    const matterNumber = ledgerRecord.matter?.matterNumber || 'Matter';
    const memo = `Trust Deposit - Matter ${matterNumber} (${input.sourceReference || input.purpose || 'Client Retainer'})`;

    await LedgerService.executePostJournal(
      {
        transactionDate: txDate,
        memo,
        entries: [
          {
            accountNumber: 1020, // IOLTA Trust Bank
            debit: depositAmount.toNumber(),
            credit: 0.0,
            matterId: input.matterId,
          },
          {
            accountNumber: 2100, // Client Trust Liability
            debit: 0.0,
            credit: depositAmount.toNumber(),
            matterId: input.matterId,
          },
        ],
      },
      { userId: context.userId },
      tx,
      { sourceType: TRUST_JOURNAL_SOURCE, sourceId: txRecord.id }
    );

    return { transaction: txRecord, updatedLedger: ledgerRecord, newBalance: calculatedBalance.toNumber() };
  }

  /**
   * Internal transactional helper for executing trust disbursements.
   * Reusable within external transactions (e.g. settlement executions) without opening nested transactions.
   */
  static async executeDisbursementOperation(
    input: CreateTrustDisbursementInput,
    context: { userId: string },
    tx: Prisma.TransactionClient,
    options: { checkDuplicate?: boolean; operatingCreditAccountNumber?: number } = {}
  ): Promise<{ transaction: any; updatedLedger: any; newBalance: number }> {
    const disburseAmount = new Prisma.Decimal(input.amount).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    if (disburseAmount.lessThanOrEqualTo(0) || disburseAmount.isNaN()) {
      throw AppError.badRequest('Disbursement amount must be a positive number.', 'INVALID_DISBURSEMENT_AMOUNT');
    }

    const subLedgerRecord = await this.getOrCreateSubLedger(input.matterId, tx, input.trustBankAccountId);

    // Exclusive row-level lock on client trust subledger to prevent concurrent overdrafts
    const lockedRows = await tx.$queryRaw<{ id: string; balance: any; pending_balance?: any }[]>`
      SELECT id, balance FROM trust_sub_ledgers WHERE id = ${subLedgerRecord.id} FOR UPDATE
    `;
    const currentBalance = new Prisma.Decimal(lockedRows[0]?.balance ?? subLedgerRecord.balance);
    const currentPending = new Prisma.Decimal(lockedRows[0]?.pending_balance ?? subLedgerRecord.pendingBalance ?? 0);
    const availableFunds = currentBalance.minus(currentPending);
    const resolvedBankAccountId = input.trustBankAccountId || subLedgerRecord.trustBankAccountId || null;

    if (options.checkDuplicate) {
      await this.assertNotDuplicate(
        subLedgerRecord.id,
        'Disbursement',
        { amount: disburseAmount.toNumber(), sourceReference: input.sourceReference },
        tx
      );
    }

    // Utah RPC 1.15 Strict Negative Balance & Collected Funds Guard (Evaluated under exclusive row lock)
    if (currentBalance.lessThan(disburseAmount)) {
      throw AppError.badRequest(
        `Insufficient trust funds: Ledger balance is $${currentBalance.toFixed(2)}, cannot disburse $${disburseAmount.toFixed(2)}. Utah RPC 1.15 strictly prohibits negative client trust balances.`,
        'INSUFFICIENT_TRUST_FUNDS'
      );
    }
    if (availableFunds.lessThan(disburseAmount)) {
      throw AppError.badRequest(
        `Insufficient collected trust funds: Ledger holds $${currentBalance.toFixed(2)} total ($${currentPending.toFixed(2)} pending clearance, $${availableFunds.toFixed(2)} available). Cannot disburse uncollected funds of $${disburseAmount.toFixed(2)}.`,
        'INSUFFICIENT_CLEARED_TRUST_FUNDS'
      );
    }

    const calculatedBalance = currentBalance.minus(disburseAmount);
    const nextAvailable = calculatedBalance.minus(currentPending);

    const txRecord = await tx.trustTransaction.create({
      data: {
        trustSubLedgerId: subLedgerRecord.id,
        ...(resolvedBankAccountId ? { trustBankAccountId: resolvedBankAccountId } : {}),
        transactionType: 'Disbursement',
        amount: disburseAmount.toNumber(),
        runningBalance: calculatedBalance.toNumber(),
        clearanceStatus: 'CLEARED',
        clearedAt: new Date(),
        sourceReference: input.sourceReference,
        authorizedByUserId: context.userId,
        purpose: input.purpose,
      } as any,
      include: {
        authorizedByUser: { select: { id: true, name: true } },
      },
    });

    const ledgerRecord = await tx.trustSubLedger.update({
      where: { id: subLedgerRecord.id },
      data: {
        balance: calculatedBalance.toNumber(),
        availableBalance: nextAvailable.toNumber(),
        lastAuditDate: firmDate(),
      } as any,
      include: {
        client: { select: { id: true, clientNumber: true, name: true } },
        matter: { select: { id: true, matterNumber: true, title: true } },
      },
    });

    // Post balanced General Ledger journal entry for external trust disbursement (Requirement 3):
    // Debit 2100 - Client Trust Liability (Liability decreases)
    // Credit 1020 - IOLTA Trust Bank (Asset decreases)
    const txDate = firmDay();
    const matterNumber = ledgerRecord.matter?.matterNumber || 'Matter';
    const memo = `Trust Disbursement - Matter ${matterNumber} (${input.purpose || input.sourceReference || 'Disbursement'})`;

    const entries: Array<{ accountNumber: number; debit: number; credit: number; matterId: string }> = [
      {
        accountNumber: 2100, // Client Trust Liability
        debit: disburseAmount.toNumber(),
        credit: 0.0,
        matterId: input.matterId,
      },
      {
        accountNumber: 1020, // IOLTA Trust Bank
        debit: 0.0,
        credit: disburseAmount.toNumber(),
        matterId: input.matterId,
      },
    ];

    if (isOperatingTransfer(input)) {
      const creditAccountNumber =
        options.operatingCreditAccountNumber ??
        (/expense\s*reimburse|cost\s*reimburse/i.test(String(input.purpose || '')) ? 5000 : 4000);
      entries.push(
        {
          accountNumber: 1010, // Operating Cash Account
          debit: disburseAmount.toNumber(),
          credit: 0.0,
          matterId: input.matterId,
        },
        {
          accountNumber: creditAccountNumber, // 4000 Legal Fee Revenue OR 5000 Expense Recovery Offset
          debit: 0.0,
          credit: disburseAmount.toNumber(),
          matterId: input.matterId,
        }
      );
    }

    await LedgerService.executePostJournal(
      {
        transactionDate: txDate,
        memo,
        entries,
      },
      { userId: context.userId },
      tx,
      { sourceType: TRUST_JOURNAL_SOURCE, sourceId: txRecord.id }
    );

    return { transaction: txRecord, updatedLedger: ledgerRecord, newBalance: calculatedBalance.toNumber() };
  }

  static async depositToTrust(
    input: CreateTrustDepositInput,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<{ transaction: TrustTransactionResponse; ledger: TrustSubLedgerResponse }> {
    if (context.userRole !== 'super_admin' && input.matterId) {
      await MatterService.getMatterByIdOrNumber(input.matterId, {
        id: context.userId,
        role: context.userRole,
      } as AuthenticatedUser);
    }
    const { transaction, updatedLedger, newBalance } = await numberedWrite('money', () => prisma.$transaction(async (tx) => {
      return this.executeDepositOperation(input, context, tx, { checkDuplicate: !input.confirmDuplicate });
    }));

    await createAuditLog({
      userId: context.userId,
      userRole: context.userRole,
      action: 'IOLTA_DEPOSIT_RECORDED',
      resourceType: 'TRUST_ACCOUNTING',
      resourceId: transaction.id,
      details: {
        amount: Number(transaction.amount),
        newBalance,
        ledgerCode: updatedLedger.ledgerCode,
        sourceReference: input.sourceReference,
        confirmDuplicate: Boolean(input.confirmDuplicate),
      },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    DocumentEventBus.emitAsync(
      'catalog.trust_receipt_confirmed',
      {
        matterId: updatedLedger.matterId,
        customOverrides: { depositAmount: Number(transaction.amount), trustBalance: newBalance },
      },
      buildDomainEventContext(context)
    );
    // CAT-144: settlement money has arrived on a matter that has a settlement.
    if (await prisma.pISettlementDisbursement?.count({ where: { matterId: updatedLedger.matterId } }).catch(() => 0)) {
      DocumentEventBus.emitAsync(
        'catalog.settlement_receipt_recorded',
        { matterId: updatedLedger.matterId },
        buildDomainEventContext(context)
      );
    }

    const formattedTx: TrustTransactionResponse = {
      id: transaction.id,
      trustSubLedgerId: transaction.trustSubLedgerId,
      trustBankAccountId: (transaction as any).trustBankAccountId || null,
      transactionType: transaction.transactionType,
      amount: Number(transaction.amount),
      runningBalance: Number(transaction.runningBalance),
      clearanceStatus: (transaction as any).clearanceStatus || 'CLEARED',
      sourceReference: transaction.sourceReference,
      authorizedByUserId: transaction.authorizedByUserId,
      authorizedByName: transaction.authorizedByUser?.name || null,
      purpose: transaction.purpose,
      createdAt: transaction.createdAt.toISOString(),
    };

    return {
      transaction: formattedTx,
      ledger: this.formatResponse(updatedLedger),
    };
  }

  static async disburseFromTrust(
    input: CreateTrustDisbursementInput,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<{ transaction: TrustTransactionResponse; ledger: TrustSubLedgerResponse }> {
    if (context.userRole !== 'super_admin' && input.matterId) {
      await MatterService.getMatterByIdOrNumber(input.matterId, {
        id: context.userId,
        role: context.userRole,
      } as AuthenticatedUser);
    }
    await TrustApprovalPolicy.assertDirectPaymentAllowed(input.amount);
    const posted = await numberedWrite('money', () => prisma.$transaction(async (tx) => {
      await this.assertNotOnOpenInvoice(input, tx);
      return this.executeDisbursementOperation(input, context, tx, { checkDuplicate: !input.confirmDuplicate });
    }));
    return this.reportDisbursement(posted, input, context);
  }

  /**
   * Issuing an invoice already recognises its fees as revenue (Dr 1200 / Cr 4000). Moving money for the same
   * fees as a plain trust transfer would credit 4000 again and leave the invoice unpaid.
   */
  static async assertNotOnOpenInvoice(input: CreateTrustDisbursementInput, tx: Prisma.TransactionClient): Promise<void> {
    if (!isOperatingTransfer(input) || input.confirmNotInvoiced) return;
    const openInvoice = await tx.invoice.findFirst({
      where: { matterId: input.matterId, balanceDue: { gt: 0 }, status: { notIn: ['Draft', 'Void', 'Cancelled'] } },
      select: { invoiceNumber: true, balanceDue: true },
    });
    if (openInvoice) {
      throw AppError.conflict(
        `Invoice ${openInvoice.invoiceNumber} on this matter still has $${Number(openInvoice.balanceDue).toFixed(2)} due. Record this as a Trust Transfer payment on the invoice so the fee is not counted as revenue twice. If these fees are not on any invoice, confirm that and submit again.`,
        'OPEN_INVOICE_USE_PAYMENT'
      );
    }
  }

  /** Audit entry, document events and the answer for a disbursement that has been posted. */
  static async reportDisbursement(
    posted: { transaction: any; updatedLedger: any; newBalance: number },
    input: CreateTrustDisbursementInput,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string; approvedRequestId?: string }
  ): Promise<{ transaction: TrustTransactionResponse; ledger: TrustSubLedgerResponse }> {
    const { transaction, updatedLedger, newBalance } = posted;
    const operatingTransfer = isOperatingTransfer(input);

    await createAuditLog({
      userId: context.userId,
      userRole: context.userRole,
      action: 'IOLTA_DISBURSEMENT_RECORDED',
      resourceType: 'TRUST_ACCOUNTING',
      resourceId: transaction.id,
      details: {
        amount: Number(transaction.amount),
        newBalance,
        ledgerCode: updatedLedger.ledgerCode,
        purpose: input.purpose,
        postedAsOperatingTransfer: operatingTransfer,
        confirmDuplicate: Boolean(input.confirmDuplicate),
        confirmNotInvoiced: Boolean(input.confirmNotInvoiced),
        ...(context.approvedRequestId ? { approvedRequestId: context.approvedRequestId } : {}),
      },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    const disbursementEvent = String(input.purpose || '').toLowerCase().includes('refund')
      ? 'catalog.refund_condition_approved'
      : 'catalog.authorized_statement_event';

    DocumentEventBus.emitAsync(
      disbursementEvent,
      {
        matterId: updatedLedger.matterId,
        customOverrides: { disbursementAmount: Number(transaction.amount), trustBalance: newBalance, purpose: input.purpose },
      },
      buildDomainEventContext(context)
    );
    // CAT-144: settlement money has arrived on a matter that has a settlement.
    if (await prisma.pISettlementDisbursement?.count({ where: { matterId: updatedLedger.matterId } }).catch(() => 0)) {
      DocumentEventBus.emitAsync(
        'catalog.settlement_receipt_recorded',
        { matterId: updatedLedger.matterId },
        buildDomainEventContext(context)
      );
    }

    const formattedTx: TrustTransactionResponse = {
      id: transaction.id,
      trustSubLedgerId: transaction.trustSubLedgerId,
      trustBankAccountId: (transaction as any).trustBankAccountId || null,
      transactionType: transaction.transactionType,
      amount: Number(transaction.amount),
      runningBalance: Number(transaction.runningBalance),
      clearanceStatus: (transaction as any).clearanceStatus || 'CLEARED',
      sourceReference: transaction.sourceReference,
      authorizedByUserId: transaction.authorizedByUserId,
      authorizedByName: transaction.authorizedByUser?.name || null,
      purpose: transaction.purpose,
      createdAt: transaction.createdAt.toISOString(),
    };

    return {
      transaction: formattedTx,
      ledger: this.formatResponse(updatedLedger),
    };
  }

  /**
   * Moves trust money from one matter to another matter of the same client. The bank balance does not change:
   * the client liability (2100) moves from one matter to the other. Runs inside the caller's transaction.
   */
  static async executeTransferOperation(
    input: CreateTrustTransferInput,
    context: { userId: string },
    tx: Prisma.TransactionClient
  ): Promise<{ outgoing: any; incoming: any; fromLedger: any; toLedger: any }> {
    const amount = new Prisma.Decimal(input.amount).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    if (amount.isNaN() || amount.lessThanOrEqualTo(0)) {
      throw AppError.badRequest('Transfer amount must be a positive number.', 'INVALID_TRANSFER_AMOUNT');
    }
    if (input.fromMatterId === input.toMatterId) {
      throw AppError.badRequest('Choose two different matters.', 'TRANSFER_SAME_MATTER');
    }
    const from = await this.getOrCreateSubLedger(input.fromMatterId, tx);
    const to = await this.getOrCreateSubLedger(input.toMatterId, tx);
    if (from.clientId !== to.clientId) {
      throw AppError.badRequest(
        'These matters belong to different clients. One client\'s trust money cannot be moved to another client.',
        'TRANSFER_DIFFERENT_CLIENT'
      );
    }

    // Both rows are locked in one fixed order, so two opposite transfers cannot block each other for good.
    const locked = await tx.$queryRaw<{ id: string; balance: any; pending_balance?: any }[]>`
      SELECT id, balance FROM trust_sub_ledgers WHERE id IN (${from.id}, ${to.id}) ORDER BY id FOR UPDATE
    `;
    const balanceOf = (id: string) => new Prisma.Decimal(locked.find((r) => r.id === id)!.balance);
    const pendingOf = (ledger: any) =>
      new Prisma.Decimal(locked.find((r) => r.id === ledger.id)?.pending_balance ?? ledger.pendingBalance ?? 0);
    if (!input.confirmDuplicate) {
      await this.assertNotDuplicate(from.id, 'Transfer Out', { amount: amount.toNumber(), sourceReference: input.sourceReference }, tx);
    }
    const fromBalance = balanceOf(from.id);
    const fromPending = pendingOf(from);
    const fromAvailable = fromBalance.minus(fromPending);
    if (fromBalance.lessThan(amount)) {
      throw AppError.badRequest(
        `Insufficient trust funds: the matter holds $${fromBalance.toFixed(2)}, so $${amount.toFixed(2)} cannot be transferred.`,
        'INSUFFICIENT_TRUST_FUNDS'
      );
    }
    if (fromAvailable.lessThan(amount)) {
      throw AppError.badRequest(
        `Insufficient collected trust funds: $${fromPending.toFixed(2)} is pending bank clearance ($${fromAvailable.toFixed(2)} available).`,
        'INSUFFICIENT_CLEARED_TRUST_FUNDS'
      );
    }

    const post = async (ledger: any, transactionType: string, balance: Prisma.Decimal) => {
      const ledgerPending = pendingOf(ledger);
      const transaction = await tx.trustTransaction.create({
        data: {
          trustSubLedgerId: ledger.id,
          ...(ledger.trustBankAccountId ? { trustBankAccountId: ledger.trustBankAccountId } : {}),
          transactionType,
          amount,
          runningBalance: balance,
          clearanceStatus: 'CLEARED',
          clearedAt: new Date(),
          sourceReference: input.sourceReference,
          authorizedByUserId: context.userId,
          purpose: input.purpose,
        } as any,
        include: { authorizedByUser: { select: { id: true, name: true } } },
      });
      const updated = await tx.trustSubLedger.update({
        where: { id: ledger.id },
        data: {
          balance,
          availableBalance: balance.minus(ledgerPending),
          lastAuditDate: firmDate(),
        } as any,
        include: {
          client: { select: { id: true, clientNumber: true, name: true } },
          matter: { select: { id: true, matterNumber: true, title: true } },
        },
      });
      return { transaction, updated };
    };
    const out = await post(from, 'Transfer Out', balanceOf(from.id).minus(amount));
    const into = await post(to, 'Transfer In', balanceOf(to.id).plus(amount));

    await LedgerService.executePostJournal(
      {
        transactionDate: firmDay(),
        memo: `Trust transfer ${out.updated.matter.matterNumber} to ${into.updated.matter.matterNumber} (${input.purpose})`,
        entries: [
          { accountNumber: 2100, debit: amount.toNumber(), credit: 0, matterId: input.fromMatterId },
          { accountNumber: 2100, debit: 0, credit: amount.toNumber(), matterId: input.toMatterId },
        ],
      },
      { userId: context.userId },
      tx,
      { sourceType: TRUST_JOURNAL_SOURCE, sourceId: out.transaction.id }
    );
    return { outgoing: out.transaction, incoming: into.transaction, fromLedger: out.updated, toLedger: into.updated };
  }

  static async transferBetweenMatters(
    input: CreateTrustTransferInput,
    currentUser: AuthenticatedUser,
    meta: { ipAddress?: string; userAgent?: string } = {}
  ) {
    for (const matterId of [input.fromMatterId, input.toMatterId]) {
      await MatterService.getMatterByIdOrNumber(matterId, currentUser);
    }
    await TrustApprovalPolicy.assertDirectPaymentAllowed(input.amount);
    const posted = await numberedWrite('money', () => prisma.$transaction((tx) => this.executeTransferOperation(input, { userId: currentUser.id }, tx)));
    return this.reportTransfer(posted, input, currentUser, meta);
  }

  /** Audit entry and answer for a transfer that has been posted. */
  static async reportTransfer(
    posted: { outgoing: any; incoming: any; fromLedger: any; toLedger: any },
    input: CreateTrustTransferInput,
    currentUser: AuthenticatedUser,
    meta: { ipAddress?: string; userAgent?: string; approvedRequestId?: string } = {}
  ) {
    await createAuditLog({
      userId: currentUser.id,
      userRole: currentUser.role,
      action: 'IOLTA_MATTER_TRANSFER_RECORDED',
      resourceType: 'TRUST_ACCOUNTING',
      resourceId: posted.outgoing.id,
      details: {
        amount: Number(posted.outgoing.amount),
        fromMatterId: input.fromMatterId,
        toMatterId: input.toMatterId,
        incomingTransactionId: posted.incoming.id,
        sourceReference: input.sourceReference,
        purpose: input.purpose,
        ...(meta.approvedRequestId ? { approvedRequestId: meta.approvedRequestId } : {}),
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return {
      amount: Number(posted.outgoing.amount),
      outgoingTransactionId: posted.outgoing.id,
      incomingTransactionId: posted.incoming.id,
      from: this.formatResponse(posted.fromLedger),
      to: this.formatResponse(posted.toLedger),
    };
  }

  /**
   * Reverses one posted trust transaction. The original stays untouched: an opposite trust transaction and a
   * mirrored journal are added, dated today, in one database transaction. Each transaction reverses once.
   */
  static async reverseTransaction(
    transactionId: string,
    input: ReverseTrustTransactionInput,
    currentUser: AuthenticatedUser,
    meta: { ipAddress?: string; userAgent?: string } = {}
  ): Promise<{ transaction: TrustTransactionResponse; ledger: TrustSubLedgerResponse; reversedTransactionId: string }> {
    const original = await prisma.trustTransaction.findUnique({
      where: { id: transactionId },
      include: { trustSubLedger: { select: { matterId: true } }, settlementExecutionLine: { select: { id: true } } },
    });
    if (!original) {
      throw AppError.notFound('Trust transaction not found.', 'TRUST_TRANSACTION_NOT_FOUND');
    }
    await MatterService.getMatterByIdOrNumber(original.trustSubLedger.matterId, currentUser);

    if (/reversal/i.test(original.transactionType)) {
      throw AppError.badRequest('A reversal cannot itself be reversed. Record a new transaction instead.', 'CANNOT_REVERSE_REVERSAL');
    }
    if (/^transfer (in|out)$/i.test(original.transactionType)) {
      throw AppError.conflict(
        'This is one side of a transfer between two matters. Transfer the money back instead, so both ledgers stay right.',
        'TRANSFER_NOT_REVERSIBLE'
      );
    }
    if (original.settlementExecutionLine) {
      throw AppError.conflict(
        'This transaction is one line of a paid settlement. Reversing it alone would leave the closing statement wrong.',
        'SETTLEMENT_LINE_NOT_REVERSIBLE'
      );
    }
    const invoicePayment = await prisma.paymentRecord.findFirst({
      where: { paymentReference: original.sourceReference, paymentMethod: 'Trust Transfer' },
      select: { id: true },
    });
    if (invoicePayment) {
      throw AppError.conflict(
        'This transaction paid an invoice. Reversing it alone would leave the invoice marked as paid.',
        'INVOICE_PAYMENT_NOT_REVERSIBLE'
      );
    }

    const { txRecord, ledgerRecord, journalNumber } = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string; balance: any; pending_balance: any }[]>`
        SELECT id, balance, pending_balance FROM trust_sub_ledgers WHERE id = ${original.trustSubLedgerId} FOR UPDATE
      `;
      const already = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM general_ledger_journals
        WHERE source_type = ${TRUST_REVERSAL_SOURCE} AND source_id = ${original.id} FOR UPDATE
      `;
      if (already.length > 0) {
        throw AppError.conflict('This trust transaction has already been reversed.', 'ALREADY_REVERSED');
      }

      const journal = await this.findJournalForTransaction(original, tx);
      const amount = new Prisma.Decimal(original.amount);
      const wasDeposit = trustTransactionSign(original.transactionType) === 1;
      const balance = new Prisma.Decimal(locked[0].balance);
      const newBalance = wasDeposit ? balance.minus(amount) : balance.plus(amount);
      if (newBalance.lessThan(0)) {
        throw AppError.badRequest(
          `Cannot reverse this deposit: $${amount.toFixed(2)} was deposited but only $${balance.toFixed(2)} is left on the ledger. Reverse the later disbursements first.`,
          'INSUFFICIENT_TRUST_FUNDS'
        );
      }

      // Read under the lock: the deposit may have cleared since it was loaded above
      const [current] = await tx.$queryRaw<{ clearance_status: string | null }[]>`
        SELECT clearance_status FROM trust_transactions WHERE id = ${original.id} FOR UPDATE
      `;
      const releasesHold = wasDeposit && current?.clearance_status === 'PENDING';
      const pending = new Prisma.Decimal(locked[0].pending_balance ?? 0);
      if (releasesHold && pending.lessThan(amount)) {
        throw AppError.conflict(
          `This deposit is pending, but the ledger holds only $${pending.toFixed(2)} as pending instead of $${amount.toFixed(2)}. Correct the ledger before reversing it.`,
          'PENDING_BALANCE_MISMATCH'
        );
      }
      const newPending = releasesHold ? pending.minus(amount) : pending;
      const newAvailable = newBalance.minus(newPending);
      if (wasDeposit && !releasesHold && newAvailable.lessThan(0)) {
        throw AppError.badRequest(
          `Cannot reverse this deposit: only $${balance.minus(pending).toFixed(2)} of cleared funds is left on the ledger. The rest is still pending clearance.`,
          'INSUFFICIENT_CLEARED_TRUST_FUNDS'
        );
      }

      const created = await tx.trustTransaction.create({
        data: {
          trustSubLedgerId: original.trustSubLedgerId,
          transactionType: wasDeposit ? 'Deposit Reversal' : 'Disbursement Reversal',
          amount,
          runningBalance: newBalance,
          sourceReference: `REV-${original.sourceReference}`.slice(0, 100),
          authorizedByUserId: currentUser.id,
          purpose: `Reversal: ${input.reason}`,
        },
        include: { authorizedByUser: { select: { id: true, name: true } } },
      });
      const updated = await tx.trustSubLedger.update({
        where: { id: original.trustSubLedgerId },
        data: { balance: newBalance, pendingBalance: newPending, availableBalance: newAvailable, lastAuditDate: firmDate() },
        include: {
          client: { select: { id: true, clientNumber: true, name: true } },
          matter: { select: { id: true, matterNumber: true, title: true } },
        },
      });

      await LedgerService.executePostJournal(
        {
          transactionDate: firmDay(),
          memo: `Reversal of ${journal.journalNumber} - ${input.reason}`,
          entries: journal.entries.map((e: any) => ({
            accountNumber: e.accountNumber,
            debit: Number(e.credit),
            credit: Number(e.debit),
            matterId: e.matterId ?? undefined,
          })),
        },
        { userId: currentUser.id },
        tx,
        { sourceType: TRUST_REVERSAL_SOURCE, sourceId: original.id }
      );

      return { txRecord: created, ledgerRecord: updated, journalNumber: journal.journalNumber };
    });

    await createAuditLog({
      userId: currentUser.id,
      userRole: currentUser.role,
      action: 'TRUST_TRANSACTION_REVERSED',
      resourceType: 'TRUST_ACCOUNTING',
      resourceId: original.id,
      details: {
        reversalTransactionId: txRecord.id,
        reversedJournal: journalNumber,
        amount: Number(original.amount),
        newBalance: Number(ledgerRecord.balance),
        newPendingBalance: Number(ledgerRecord.pendingBalance),
        reason: input.reason,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      reversedTransactionId: original.id,
      transaction: {
        id: txRecord.id,
        trustSubLedgerId: txRecord.trustSubLedgerId,
        trustBankAccountId: (txRecord as any).trustBankAccountId || null,
        transactionType: txRecord.transactionType,
        amount: Number(txRecord.amount),
        runningBalance: Number(txRecord.runningBalance),
        clearanceStatus: (txRecord as any).clearanceStatus || 'CLEARED',
        sourceReference: txRecord.sourceReference,
        authorizedByUserId: txRecord.authorizedByUserId,
        authorizedByName: txRecord.authorizedByUser?.name || null,
        purpose: txRecord.purpose,
        createdAt: txRecord.createdAt.toISOString(),
      },
      ledger: this.formatResponse(ledgerRecord),
    };
  }

  /** Journals posted before they were linked are matched on matter, amount, user and time; never guessed. */
  private static async findJournalForTransaction(original: any, tx: Prisma.TransactionClient): Promise<any> {
    const linked = await tx.generalLedgerJournal.findFirst({
      where: { sourceType: TRUST_JOURNAL_SOURCE, sourceId: original.id },
      include: { entries: true },
    });
    if (linked) return linked;

    const windowMs = 5000;
    const candidates = await tx.generalLedgerJournal.findMany({
      where: {
        sourceType: null,
        createdByUserId: original.authorizedByUserId,
        createdAt: {
          gte: new Date(original.createdAt.getTime() - windowMs),
          lte: new Date(original.createdAt.getTime() + windowMs),
        },
        entries: {
          some: {
            accountNumber: 1020,
            matterId: original.trustSubLedger.matterId,
            ...(trustTransactionSign(original.transactionType) === 1
              ? { debit: original.amount }
              : { credit: original.amount }),
          },
        },
      },
      include: { entries: true },
    });
    if (candidates.length !== 1) {
      throw AppError.conflict(
        'The ledger journal for this older transaction cannot be identified with certainty, so it cannot be reversed automatically.',
        'SOURCE_JOURNAL_NOT_FOUND'
      );
    }
    return candidates[0];
  }

  static async getTransactions(
    query?: TrustTransactionListQuery,
    currentUser?: AuthenticatedUser
  ): Promise<{ transactions: TrustTransactionResponse[]; pagination: { total: number; page: number; limit: number; totalPages: number } }> {
    const limit = Math.min(Math.max(Number(query?.limit || 50), 1), 200);
    const page = Math.max(Number(query?.page || 1), 1);
    const skip = query?.offset !== undefined ? Number(query.offset) : (page - 1) * limit;

    if (currentUser && query?.matterId) {
      // Same access check as getLedgers: rejects matters the user may not see
      await MatterService.getMatterByIdOrNumber(query.matterId, currentUser);
    }

    const where: any = {};
    if (query?.trustSubLedgerId) {
      where.trustSubLedgerId = query.trustSubLedgerId;
    }
    if (query?.trustBankAccountId) {
      where.trustBankAccountId = query.trustBankAccountId;
    }
    // Scope to one matter / client so a matter's trust history never lists other clients' transactions
    if (query?.matterId || query?.clientId) {
      where.trustSubLedger = {
        ...(query.matterId ? { matterId: query.matterId } : {}),
        ...(query.clientId ? { clientId: query.clientId } : {}),
      };
    }

    if (query?.month) {
      const parts = query.month.split('-');
      if (parts.length === 2) {
        const year = parseInt(parts[0], 10);
        const monthNum = parseInt(parts[1], 10);
        if (!isNaN(year) && !isNaN(monthNum)) {
          const month = `${year}-${String(monthNum).padStart(2, '0')}`;
          where.createdAt = { gte: firmMoment(`${month}-01`), lt: firmMonthEnd(month) };
        }
      }
    } else if (query?.startDate || query?.endDate) {
      where.createdAt = {};
      if (query.startDate) where.createdAt.gte = new Date(query.startDate);
      if (query.endDate) where.createdAt.lte = new Date(query.endDate);
    }

    const [transactions, total] = await Promise.all([
      prisma.trustTransaction.findMany({
        where,
        take: limit,
        skip,
        orderBy: { createdAt: 'desc' },
        include: {
          authorizedByUser: { select: { id: true, name: true } },
          trustSubLedger: {
            include: {
              matter: {
                select: {
                  id: true,
                  matterNumber: true,
                  title: true,
                  description: true,
                  responsibleAttorneyId: true,
                  staffAssignments: { select: { userId: true } },
                },
              },
              client: { select: { id: true, name: true } },
            },
          },
        },
      }),
      prisma.trustTransaction.count({ where }),
    ]);

    const visibleTransactions =
      currentUser && currentUser.role !== 'super_admin'
        ? transactions.filter(
            (t: any) => !t.trustSubLedger?.matter || MatterService.isUserAuthorizedForMatter(t.trustSubLedger.matter, currentUser)
          )
        : transactions;

    const formatted = visibleTransactions.map((t: any) => ({
      id: t.id,
      trustSubLedgerId: t.trustSubLedgerId,
      trustBankAccountId: t.trustBankAccountId || null,
      transactionType: t.transactionType,
      amount: Number(t.amount),
      runningBalance: Number(t.runningBalance),
      clearanceStatus: t.clearanceStatus || 'CLEARED',
      availableAt: t.availableAt ? new Date(t.availableAt).toISOString() : null,
      clearedAt: t.clearedAt ? new Date(t.clearedAt).toISOString() : null,
      returnedAt: t.returnedAt ? new Date(t.returnedAt).toISOString() : null,
      returnReason: t.returnReason || null,
      sourceReference: t.sourceReference,
      authorizedByUserId: t.authorizedByUserId,
      authorizedByName: t.authorizedByUser?.name || null,
      purpose: t.purpose,
      createdAt: t.createdAt.toISOString(),
      matterNumber: t.trustSubLedger?.matter?.matterNumber || null,
      matterTitle: t.trustSubLedger?.matter?.title || null,
      clientName: t.trustSubLedger?.client?.name || null,
    }));

    return {
      transactions: formatted,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /** Clears a PENDING trust deposit so its funds move from pendingBalance to availableBalance. */
  static async clearPendingDeposit(
    transactionId: string,
    currentUser: AuthenticatedUser,
    meta: { ipAddress?: string; userAgent?: string } = {}
  ) {
    const original: any = await prisma.trustTransaction.findUnique({
      where: { id: transactionId },
      include: { trustSubLedger: { select: { id: true, matterId: true, balance: true } } },
    });
    if (!original) throw AppError.notFound('Trust transaction not found.', 'TRUST_TRANSACTION_NOT_FOUND');
    await MatterService.getMatterByIdOrNumber(original.trustSubLedger.matterId, currentUser);
    if (!/^deposit$/i.test(original.transactionType)) {
      throw AppError.badRequest('Only trust deposits can be cleared from pending funds.', 'NOT_A_DEPOSIT');
    }
    if ((original.clearanceStatus || 'CLEARED') !== 'PENDING') {
      throw AppError.conflict(`Deposit is already in status '${original.clearanceStatus}'.`, 'DEPOSIT_NOT_PENDING');
    }

    const { txRecord, ledgerRecord } = await prisma.$transaction(async (tx) => {
      const amount = new Prisma.Decimal(original.amount);
      const locked = await tx.$queryRaw<{ id: string; balance: any }[]>`
        SELECT id, balance FROM trust_sub_ledgers WHERE id = ${original.trustSubLedgerId} FOR UPDATE
      `;
      // A reversed deposit has already released its hold: clearing it would release another deposit's hold
      const reversed = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM general_ledger_journals
        WHERE source_type = ${TRUST_REVERSAL_SOURCE} AND source_id = ${original.id} FOR UPDATE
      `;
      if (reversed.length > 0) {
        throw AppError.conflict('This deposit has already been reversed or returned.', 'ALREADY_REVERSED');
      }
      const sl: any = await tx.trustSubLedger.findUnique({ where: { id: original.trustSubLedgerId } });
      const currentBal = new Prisma.Decimal(locked[0]?.balance ?? sl.balance);
      const currentPending = new Prisma.Decimal(sl.pendingBalance ?? 0);
      const nextPending = Prisma.Decimal.max(0, currentPending.minus(amount));
      const nextAvailable = currentBal.minus(nextPending);

      const updatedTx = await (tx.trustTransaction as any).update({
        where: { id: original.id },
        data: { clearanceStatus: 'CLEARED', clearedAt: new Date() },
        include: { authorizedByUser: { select: { id: true, name: true } } },
      });
      const updatedLedger = await (tx.trustSubLedger as any).update({
        where: { id: original.trustSubLedgerId },
        data: { pendingBalance: nextPending.toNumber(), availableBalance: nextAvailable.toNumber(), lastAuditDate: firmDate() },
        include: {
          client: { select: { id: true, clientNumber: true, name: true } },
          matter: { select: { id: true, matterNumber: true, title: true } },
          trustBankAccount: { select: { id: true, accountName: true } },
        },
      });
      return { txRecord: updatedTx, ledgerRecord: updatedLedger };
    });

    await createAuditLog({
      userId: currentUser.id,
      userRole: currentUser.role,
      action: 'IOLTA_DEPOSIT_CLEARED',
      resourceType: 'TRUST_ACCOUNTING',
      resourceId: original.id,
      details: { amount: Number(original.amount), sourceReference: original.sourceReference },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { transaction: txRecord, ledger: this.formatResponse(ledgerRecord) };
  }

  /** Handles a bounced / returned / NSF deposit with full sub-ledger & GL audit trail. */
  static async markDepositReturned(
    transactionId: string,
    input: ReturnTrustTransactionInput,
    currentUser: AuthenticatedUser,
    meta: { ipAddress?: string; userAgent?: string } = {}
  ) {
    const original: any = await prisma.trustTransaction.findUnique({
      where: { id: transactionId },
      include: { trustSubLedger: { select: { id: true, matterId: true } } },
    });
    if (!original) throw AppError.notFound('Trust transaction not found.', 'TRUST_TRANSACTION_NOT_FOUND');
    await MatterService.getMatterByIdOrNumber(original.trustSubLedger.matterId, currentUser);
    if (!/^deposit$/i.test(original.transactionType)) {
      throw AppError.badRequest('Only trust deposits can be marked returned / NSF.', 'NOT_A_DEPOSIT');
    }
    if (original.clearanceStatus === 'RETURNED') {
      throw AppError.conflict('This deposit has already been marked returned / NSF.', 'ALREADY_RETURNED');
    }

    const { returnTx, ledgerRecord } = await prisma.$transaction(async (tx) => {
      const already = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM general_ledger_journals
        WHERE source_type = ${TRUST_REVERSAL_SOURCE} AND source_id = ${original.id} FOR UPDATE
      `;
      if (already.length > 0) {
        throw AppError.conflict('This deposit has already been reversed or returned.', 'ALREADY_REVERSED');
      }

      const locked = await tx.$queryRaw<{ id: string; balance: any }[]>`
        SELECT id, balance FROM trust_sub_ledgers WHERE id = ${original.trustSubLedgerId} FOR UPDATE
      `;
      const sl: any = await tx.trustSubLedger.findUnique({ where: { id: original.trustSubLedgerId } });
      const amount = new Prisma.Decimal(original.amount);
      const currentBal = new Prisma.Decimal(locked[0]?.balance ?? sl.balance);
      if (currentBal.lessThan(amount)) {
        throw AppError.badRequest(
          `Returned deposit of $${amount.toFixed(2)} exceeds current ledger balance $${currentBal.toFixed(2)}. Record firm shortage cure first.`,
          'INSUFFICIENT_TRUST_FUNDS'
        );
      }

      const wasPending = original.clearanceStatus === 'PENDING';
      const currentPending = new Prisma.Decimal(sl.pendingBalance ?? 0);
      const nextBal = currentBal.minus(amount);
      const nextPending = wasPending ? Prisma.Decimal.max(0, currentPending.minus(amount)) : currentPending;
      const nextAvailable = nextBal.minus(nextPending);

      await (tx.trustTransaction as any).update({
        where: { id: original.id },
        data: { clearanceStatus: 'RETURNED', returnedAt: new Date(), returnReason: input.reason },
      });

      const createdReturn = await (tx.trustTransaction as any).create({
        data: {
          trustSubLedgerId: original.trustSubLedgerId,
          ...(original.trustBankAccountId ? { trustBankAccountId: original.trustBankAccountId } : {}),
          transactionType: 'Returned Deposit (NSF)',
          amount: amount.toNumber(),
          runningBalance: nextBal.toNumber(),
          clearanceStatus: 'RETURNED',
          returnedAt: new Date(),
          returnReason: input.reason,
          sourceReference: `NSF-${original.sourceReference}`.slice(0, 100),
          authorizedByUserId: currentUser.id,
          purpose: `Returned / NSF Check: ${input.reason}`,
        },
        include: { authorizedByUser: { select: { id: true, name: true } } },
      });

      const updatedLedger = await (tx.trustSubLedger as any).update({
        where: { id: original.trustSubLedgerId },
        data: {
          balance: nextBal.toNumber(),
          pendingBalance: nextPending.toNumber(),
          availableBalance: nextAvailable.toNumber(),
          lastAuditDate: firmDate(),
        },
        include: {
          client: { select: { id: true, clientNumber: true, name: true } },
          matter: { select: { id: true, matterNumber: true, title: true } },
          trustBankAccount: { select: { id: true, accountName: true } },
        },
      });

      await LedgerService.executePostJournal(
        {
          transactionDate: firmDay(),
          memo: `NSF / Returned Trust Deposit (${original.sourceReference}) - ${input.reason}`,
          entries: [
            { accountNumber: 2100, debit: amount.toNumber(), credit: 0, matterId: original.trustSubLedger.matterId },
            { accountNumber: 1020, debit: 0, credit: amount.toNumber(), matterId: original.trustSubLedger.matterId },
          ],
        },
        { userId: currentUser.id },
        tx,
        { sourceType: TRUST_REVERSAL_SOURCE, sourceId: original.id }
      );

      return { returnTx: createdReturn, ledgerRecord: updatedLedger };
    });

    await createAuditLog({
      userId: currentUser.id,
      userRole: currentUser.role,
      action: 'IOLTA_DEPOSIT_RETURNED_NSF',
      resourceType: 'TRUST_ACCOUNTING',
      resourceId: original.id,
      details: { returnTransactionId: returnTx.id, amount: Number(original.amount), reason: input.reason },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { returnedTransactionId: original.id, transaction: returnTx, ledger: this.formatResponse(ledgerRecord) };
  }

  /** Lists all configured firm Trust / IOLTA bank accounts with aggregated ledger totals. */
  static async listBankAccounts() {
    const model = (prisma as any).trustBankAccount;
    const accounts = await model.findMany({
      orderBy: [{ isPrimary: 'desc' }, { accountName: 'asc' }],
      include: {
        subLedgers: { select: { id: true, balance: true, pendingBalance: true } },
      },
    });
    return accounts.map((a: any) => ({
      id: a.id,
      accountName: a.accountName,
      bankName: a.bankName,
      accountNumberLast4: a.accountNumberLast4,
      routingLast4: a.routingLast4 || null,
      glAccountNumber: a.glAccountNumber,
      isPrimary: a.isPrimary,
      isActive: a.isActive,
      notes: a.notes || null,
      ledgerCount: a.subLedgers?.length || 0,
      totalBalance: Number((a.subLedgers || []).reduce((s: number, l: any) => s + Number(l.balance || 0), 0).toFixed(2)),
      pendingBalance: Number((a.subLedgers || []).reduce((s: number, l: any) => s + Number(l.pendingBalance || 0), 0).toFixed(2)),
      availableBalance: Number((a.subLedgers || []).reduce((s: number, l: any) => s + Number(l.balance || 0) - Number(l.pendingBalance || 0), 0).toFixed(2)),
      createdAt: a.createdAt.toISOString(),
    }));
  }

  static async createBankAccount(input: CreateTrustBankAccountInput, currentUser: AuthenticatedUser) {
    const model = (prisma as any).trustBankAccount;
    const created = await prisma.$transaction(async (tx) => {
      if (input.isPrimary) {
        await (tx as any).trustBankAccount.updateMany({ where: { isPrimary: true }, data: { isPrimary: false } });
      }
      return (tx as any).trustBankAccount.create({ data: input });
    });
    await createAuditLog({
      userId: currentUser.id,
      userRole: currentUser.role,
      action: 'TRUST_BANK_ACCOUNT_CREATED',
      resourceType: 'TRUST_ACCOUNTING',
      resourceId: created.id,
      details: { accountName: created.accountName, bankName: created.bankName, last4: created.accountNumberLast4 },
    });
    return created;
  }

  static async updateBankAccount(id: string, input: UpdateTrustBankAccountInput, currentUser: AuthenticatedUser) {
    const model = (prisma as any).trustBankAccount;
    const existing = await model.findUnique({ where: { id } });
    if (!existing) throw AppError.notFound('Trust bank account not found.', 'TRUST_BANK_ACCOUNT_NOT_FOUND');

    const updated = await prisma.$transaction(async (tx) => {
      if (input.isPrimary) {
        await (tx as any).trustBankAccount.updateMany({ where: { isPrimary: true, NOT: { id } }, data: { isPrimary: false } });
      }
      return (tx as any).trustBankAccount.update({ where: { id }, data: input });
    });
    await createAuditLog({
      userId: currentUser.id,
      userRole: currentUser.role,
      action: 'TRUST_BANK_ACCOUNT_UPDATED',
      resourceType: 'TRUST_ACCOUNTING',
      resourceId: updated.id,
      details: input,
    });
    return updated;
  }
}


import { prisma } from '../../config/database.js';
import { Prisma } from '@prisma/client';
import { AppError } from '../../errors/AppError.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { CreateTrustDepositInput, CreateTrustDisbursementInput } from './trust.validation.js';
import {
  TrustSubLedgerResponse,
  TrustTransactionResponse,
  TrustLedgerListQuery,
  TrustTransactionListQuery,
} from './trust.types.js';
import { DocumentEventBus, buildDomainEventContext } from '../documents/events/event-bus.js';
import { MatterService } from '../matters/matter.service.js';
import { AuthenticatedUser } from '../auth/auth.types.js';

export class TrustService {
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
    return {
      id: ledger.id,
      ledgerCode: ledger.ledgerCode,
      clientId: ledger.clientId,
      clientNumber: ledger.client?.clientNumber || null,
      clientName: ledger.client?.name || null,
      matterId: ledger.matterId,
      matterNumber: ledger.matter?.matterNumber || null,
      matterTitle: ledger.matter?.title || null,
      balance: Number(ledger.balance),
      lastAuditDate: ledger.lastAuditDate.toISOString().split('T')[0],
      createdAt: ledger.createdAt.toISOString(),
      updatedAt: ledger.updatedAt.toISOString(),
      transactions: ledger.transactions
        ? ledger.transactions.map((t: any) => ({
            id: t.id,
            trustSubLedgerId: t.trustSubLedgerId,
            transactionType: t.transactionType,
            amount: Number(t.amount),
            runningBalance: Number(t.runningBalance),
            sourceReference: t.sourceReference,
            authorizedByUserId: t.authorizedByUserId,
            authorizedByName: t.authorizedByUser?.name || null,
            purpose: t.purpose,
            createdAt: t.createdAt.toISOString(),
          }))
        : undefined,
    };
  }

  static async getOrCreateSubLedger(matterId: string, client: any = prisma): Promise<any> {
    const matter = await client.matter.findUnique({ where: { id: matterId }, include: { client: true } });
    if (!matter) throw AppError.notFound('Referenced matter not found.', 'MATTER_NOT_FOUND');

    let subLedger = await client.trustSubLedger.findUnique({ where: { matterId } });
    if (!subLedger) {
      const ledgerCode = await this.generateLedgerCode(client);
      subLedger = await client.trustSubLedger.create({
        data: {
          ledgerCode,
          clientId: matter.clientId,
          matterId,
          balance: 0.0,
          lastAuditDate: new Date(),
        },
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
        },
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
    tx: Prisma.TransactionClient
  ): Promise<{ transaction: any; updatedLedger: any; newBalance: number }> {
    const depositAmount = new Prisma.Decimal(input.amount).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    if (depositAmount.lessThanOrEqualTo(0) || depositAmount.isNaN()) {
      throw AppError.badRequest('Deposit amount must be a positive number.', 'INVALID_DEPOSIT_AMOUNT');
    }

    const subLedgerRecord = await this.getOrCreateSubLedger(input.matterId, tx);

    // Exclusive row lock on client trust sub-ledger to prevent race conditions
    const lockedRows = await tx.$queryRaw<{ id: string; balance: any }[]>`
      SELECT id, balance FROM trust_sub_ledgers WHERE id = ${subLedgerRecord.id} FOR UPDATE
    `;
    const currentBalance = new Prisma.Decimal(lockedRows[0]?.balance ?? subLedgerRecord.balance);
    const calculatedBalance = currentBalance.plus(depositAmount);

    const txRecord = await tx.trustTransaction.create({
      data: {
        trustSubLedgerId: subLedgerRecord.id,
        transactionType: 'Deposit',
        amount: depositAmount.toNumber(),
        runningBalance: calculatedBalance.toNumber(),
        sourceReference: input.sourceReference,
        authorizedByUserId: context.userId,
        purpose: input.purpose,
      },
      include: {
        authorizedByUser: { select: { id: true, name: true } },
      },
    });

    const ledgerRecord = await tx.trustSubLedger.update({
      where: { id: subLedgerRecord.id },
      data: {
        balance: calculatedBalance.toNumber(),
        lastAuditDate: new Date(),
      },
      include: {
        client: { select: { id: true, clientNumber: true, name: true } },
        matter: { select: { id: true, matterNumber: true, title: true } },
      },
    });

    // Post balanced General Ledger journal entry for trust deposit (Requirement 2):
    // Debit 1020 - IOLTA Trust Bank (Asset increases)
    // Credit 2100 - Client Trust Liability (Liability increases)
    const txDate = new Date().toISOString().split('T')[0];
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
      tx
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
    tx: Prisma.TransactionClient
  ): Promise<{ transaction: any; updatedLedger: any; newBalance: number }> {
    const disburseAmount = new Prisma.Decimal(input.amount).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    if (disburseAmount.lessThanOrEqualTo(0) || disburseAmount.isNaN()) {
      throw AppError.badRequest('Disbursement amount must be a positive number.', 'INVALID_DISBURSEMENT_AMOUNT');
    }

    const subLedgerRecord = await this.getOrCreateSubLedger(input.matterId, tx);

    // Exclusive row-level lock on client trust subledger to prevent concurrent overdrafts
    const lockedRows = await tx.$queryRaw<{ id: string; balance: any }[]>`
      SELECT id, balance FROM trust_sub_ledgers WHERE id = ${subLedgerRecord.id} FOR UPDATE
    `;
    const currentBalance = new Prisma.Decimal(lockedRows[0]?.balance ?? subLedgerRecord.balance);

    // Utah RPC 1.15 Strict Negative Balance Guard (Evaluated under exclusive row lock)
    if (currentBalance.lessThan(disburseAmount)) {
      throw AppError.badRequest(
        `Insufficient trust funds: Ledger balance is $${currentBalance.toFixed(2)}, cannot disburse $${disburseAmount.toFixed(2)}. Utah RPC 1.15 strictly prohibits negative client trust balances.`,
        'INSUFFICIENT_TRUST_FUNDS'
      );
    }

    const calculatedBalance = currentBalance.minus(disburseAmount);

    const txRecord = await tx.trustTransaction.create({
      data: {
        trustSubLedgerId: subLedgerRecord.id,
        transactionType: 'Disbursement',
        amount: disburseAmount.toNumber(),
        runningBalance: calculatedBalance.toNumber(),
        sourceReference: input.sourceReference,
        authorizedByUserId: context.userId,
        purpose: input.purpose,
      },
      include: {
        authorizedByUser: { select: { id: true, name: true } },
      },
    });

    const ledgerRecord = await tx.trustSubLedger.update({
      where: { id: subLedgerRecord.id },
      data: {
        balance: calculatedBalance.toNumber(),
        lastAuditDate: new Date(),
      },
      include: {
        client: { select: { id: true, clientNumber: true, name: true } },
        matter: { select: { id: true, matterNumber: true, title: true } },
      },
    });

    // Post balanced General Ledger journal entry for external trust disbursement (Requirement 3):
    // Debit 2100 - Client Trust Liability (Liability decreases)
    // Credit 1020 - IOLTA Trust Bank (Asset decreases)
    const txDate = new Date().toISOString().split('T')[0];
    const matterNumber = ledgerRecord.matter?.matterNumber || 'Matter';
    const memo = `Trust Disbursement - Matter ${matterNumber} (${input.purpose || input.sourceReference || 'Disbursement'})`;

    const isOperatingTransfer =
      /operating/i.test(String((input as any).destinationAccount || '')) ||
      /earned\s*fee/i.test(String(input.purpose || ''));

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

    if (isOperatingTransfer) {
      entries.push(
        {
          accountNumber: 1010, // Operating Cash Account
          debit: disburseAmount.toNumber(),
          credit: 0.0,
          matterId: input.matterId,
        },
        {
          accountNumber: 4000, // Legal Fee Revenue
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
      tx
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
    const { transaction, updatedLedger, newBalance } = await prisma.$transaction(async (tx) => {
      return this.executeDepositOperation(input, context, tx);
    });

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

    const formattedTx: TrustTransactionResponse = {
      id: transaction.id,
      trustSubLedgerId: transaction.trustSubLedgerId,
      transactionType: transaction.transactionType,
      amount: Number(transaction.amount),
      runningBalance: Number(transaction.runningBalance),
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
    const { transaction, updatedLedger, newBalance } = await prisma.$transaction(async (tx) => {
      return this.executeDisbursementOperation(input, context, tx);
    });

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

    const formattedTx: TrustTransactionResponse = {
      id: transaction.id,
      trustSubLedgerId: transaction.trustSubLedgerId,
      transactionType: transaction.transactionType,
      amount: Number(transaction.amount),
      runningBalance: Number(transaction.runningBalance),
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
          const startDate = new Date(Date.UTC(year, monthNum - 1, 1, 0, 0, 0, 0));
          const endDate = new Date(Date.UTC(year, monthNum, 0, 23, 59, 59, 999));
          where.createdAt = { gte: startDate, lte: endDate };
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

    const formatted = visibleTransactions.map((t) => ({
      id: t.id,
      trustSubLedgerId: t.trustSubLedgerId,
      transactionType: t.transactionType,
      amount: Number(t.amount),
      runningBalance: Number(t.runningBalance),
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
}


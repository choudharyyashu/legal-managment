/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Payments out of trust that wait for a second person.
 *
 * One person asks, a different person approves, and the approval itself makes the payment in the same database
 * transaction. If the payment cannot be made (not enough money, duplicate, invoice already paid) the request stays open.
 */

import { Prisma, TrustDisbursementRequest } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { getScreenedMatterIds } from '../../middleware/matterAccess.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { numberedWrite } from '../../utils/numbered-write.js';
import { RecordTriggers } from '../documents/events/catalog-record-triggers.js';
import { databaseUpdateRequired } from '../../utils/late-columns.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { BillingService } from '../billing/billing.service.js';
import { MatterService } from '../matters/matter.service.js';
import { TrustApprovalPolicy } from './trust-approval-policy.js';
import { TrustService } from './trust.service.js';
import { CreateTrustRequestInput } from './trust.validation.js';
import { firmDay } from '../../utils/firm-time.js';

type Meta = { ipAddress?: string; userAgent?: string };

const PERSON = { select: { id: true, name: true } };
const MATTER = { select: { id: true, matterNumber: true, title: true, client: { select: { id: true, name: true } } } };
const INCLUDE = { requestedBy: PERSON, decidedBy: PERSON, matter: MATTER, toMatter: MATTER };

export class TrustRequestsService {
  private static get table() {
    if (!(prisma as any).trustDisbursementRequest) throw databaseUpdateRequired();
    return prisma.trustDisbursementRequest;
  }

  private static format(row: any) {
    return {
      id: row.id,
      requestType: row.requestType,
      status: row.status,
      amount: Number(row.amount),
      sourceReference: row.sourceReference,
      purpose: row.purpose,
      destinationAccount: row.destinationAccount,
      invoiceId: row.invoiceId,
      matter: row.matter,
      toMatter: row.toMatter,
      requestedBy: row.requestedBy,
      requestedAt: row.createdAt.toISOString(),
      decidedBy: row.decidedBy,
      decidedAt: row.decidedAt?.toISOString() ?? null,
      decisionNote: row.decisionNote,
      trustTransactionId: row.trustTransactionId,
    };
  }

  private static audit(action: string, row: any, user: AuthenticatedUser, meta: Meta, extra: Record<string, any> = {}) {
    return createAuditLog({
      userId: user.id,
      userRole: user.role,
      action,
      resourceType: 'TRUST_ACCOUNTING',
      resourceId: row.id,
      details: {
        requestType: row.requestType,
        matterId: row.matterId,
        amount: Number(row.amount),
        sourceReference: row.sourceReference,
        ...extra,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  }

  static async list(query: { status?: string; matterId?: string }, user: AuthenticatedUser) {
    const screened = await getScreenedMatterIds(user);
    const rows = await this.table.findMany({
      where: {
        ...(query.status ? { status: String(query.status).toUpperCase() } : {}),
        ...(query.matterId ? { matterId: String(query.matterId) } : {}),
        ...(screened.length
          ? { matterId: { notIn: screened, ...(query.matterId ? { equals: String(query.matterId) } : {}) } }
          : {}),
      },
      include: INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    // A transfer names two matters: hide it from anyone walled off from either.
    return rows.filter((r) => !r.toMatterId || !screened.includes(r.toMatterId)).map((r) => this.format(r));
  }

  static async create(input: CreateTrustRequestInput, user: AuthenticatedUser, meta: Meta = {}) {
    const data = await this.readRequest(input, user);
    const ledger = await prisma.trustSubLedger.findUnique({ where: { matterId: data.matterId }, select: { balance: true } });
    if (!ledger || ledger.balance.lessThan(data.amount)) {
      throw AppError.badRequest(
        `The matter holds $${Number(ledger?.balance ?? 0).toFixed(2)} in trust, so $${data.amount.toFixed(2)} cannot be requested.`,
        'INSUFFICIENT_TRUST_FUNDS'
      );
    }
    const row = await this.table.create({ data: { ...data, requestedByUserId: user.id }, include: INCLUDE });
    await this.audit('TRUST_PAYMENT_REQUESTED', row, user, meta, { purpose: row.purpose });
    return this.format(row);
  }

  private static async readRequest(input: CreateTrustRequestInput, user: AuthenticatedUser) {
    const amount = new Prisma.Decimal(input.amount).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    if (amount.lessThanOrEqualTo(0)) throw AppError.badRequest('The amount must be at least one cent.', 'INVALID_AMOUNT');

    if (input.requestType === 'INVOICE_PAYMENT') {
      const invoice = await prisma.invoice.findUnique({
        where: { id: input.invoiceId },
        select: { id: true, invoiceNumber: true, matterId: true, balanceDue: true, status: true },
      });
      if (!invoice) throw AppError.notFound('Referenced invoice not found.', 'INVOICE_NOT_FOUND');
      await MatterService.getMatterByIdOrNumber(invoice.matterId, user);
      if (['Draft', 'Void', 'Cancelled'].includes(invoice.status)) {
        throw AppError.badRequest(`A ${invoice.status.toLowerCase()} invoice cannot be paid.`, 'INVOICE_NOT_PAYABLE');
      }
      if (amount.greaterThan(invoice.balanceDue)) {
        throw AppError.badRequest(
          `Invoice ${invoice.invoiceNumber} has only $${Number(invoice.balanceDue).toFixed(2)} due.`,
          'PAYMENT_EXCEEDS_BALANCE'
        );
      }
      return {
        requestType: input.requestType,
        matterId: invoice.matterId,
        invoiceId: invoice.id,
        amount,
        sourceReference: input.sourceReference || invoice.invoiceNumber,
        purpose: `Pay invoice ${invoice.invoiceNumber} from trust`,
        destinationAccount: 'Operating Account (1010)',
      };
    }

    if (input.requestType === 'TRANSFER') {
      const from = await MatterService.getMatterByIdOrNumber(input.fromMatterId, user);
      const to = await MatterService.getMatterByIdOrNumber(input.toMatterId, user);
      if (from.id === to.id) throw AppError.badRequest('Choose two different matters.', 'TRANSFER_SAME_MATTER');
      if (from.clientId !== to.clientId) {
        throw AppError.badRequest(
          'These matters belong to different clients. One client\'s trust money cannot be moved to another client.',
          'TRANSFER_DIFFERENT_CLIENT'
        );
      }
      return {
        requestType: input.requestType,
        matterId: from.id,
        toMatterId: to.id,
        amount,
        sourceReference: input.sourceReference,
        purpose: input.purpose,
        confirmDuplicate: Boolean(input.confirmDuplicate),
      };
    }

    const matter = await MatterService.getMatterByIdOrNumber(input.matterId, user);
    await TrustService.assertNotOnOpenInvoice({ ...input, matterId: matter.id }, prisma as any);
    return {
      requestType: input.requestType,
      matterId: matter.id,
      amount,
      sourceReference: input.sourceReference,
      purpose: input.purpose,
      destinationAccount: input.destinationAccount || null,
      confirmDuplicate: Boolean(input.confirmDuplicate),
      confirmNotInvoiced: Boolean(input.confirmNotInvoiced),
    };
  }

  /** The request, after checking that this person may see every matter it names. */
  private static async findFor(id: string, user: AuthenticatedUser): Promise<TrustDisbursementRequest> {
    const row = await this.table.findUnique({ where: { id } });
    if (!row) throw AppError.notFound('Trust payment request not found.', 'TRUST_REQUEST_NOT_FOUND');
    for (const matterId of [row.matterId, row.toMatterId]) {
      if (matterId) await MatterService.getMatterByIdOrNumber(matterId, user);
    }
    return row;
  }

  /** Locks the request, so two people deciding at once cannot both succeed. */
  private static async lockPending(id: string, tx: Prisma.TransactionClient): Promise<void> {
    const [row] = await tx.$queryRaw<{ status: string }[]>`
      SELECT status FROM trust_disbursement_requests WHERE id = ${id} FOR UPDATE
    `;
    if (row?.status !== 'PENDING') {
      throw AppError.conflict(`This request was already decided (${String(row?.status).toLowerCase()}).`, 'TRUST_REQUEST_CLOSED');
    }
  }

  static async approve(id: string, note: string | undefined, user: AuthenticatedUser, meta: Meta = {}) {
    const request = await this.findFor(id, user);
    if (request.requestedByUserId === user.id) {
      throw AppError.forbidden('A different person must approve this payment. You asked for it yourself.', 'SECOND_APPROVER_REQUIRED');
    }
    const context = { userId: user.id, userRole: user.role, ...meta, approvedRequestId: request.id };
    const amount = Number(request.amount);

    const { row, report } = await numberedWrite('money', () => prisma.$transaction(async (tx) => {
      await this.lockPending(id, tx);
      const paid = await this.pay(request, amount, user, context, tx);
      const updated = await tx.trustDisbursementRequest.update({
        where: { id },
        data: {
          status: 'PAID',
          decidedByUserId: user.id,
          decidedAt: new Date(),
          decisionNote: note || null,
          trustTransactionId: paid.trustTransactionId,
        },
        include: INCLUDE,
      });
      return { row: updated, report: paid.report };
    }));

    await this.audit('TRUST_PAYMENT_APPROVED', row, user, meta, {
      requestedByUserId: request.requestedByUserId,
      trustTransactionId: row.trustTransactionId,
      note: note || null,
    });
    await report();
    RecordTriggers.saved('trustRequest', { matterId: row.matterId, before: request, after: row }, user);
    return this.format(row);
  }

  private static async pay(
    request: TrustDisbursementRequest,
    amount: number,
    user: AuthenticatedUser,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string; approvedRequestId: string },
    tx: Prisma.TransactionClient
  ): Promise<{ trustTransactionId: string; report: () => Promise<unknown> }> {
    if (request.requestType === 'INVOICE_PAYMENT') {
      const input = {
        invoiceId: request.invoiceId!,
        amount,
        paymentMethod: 'Trust Transfer' as const,
        destinationAccount: 'Operating Account (1010)' as const,
        transactionReference: request.sourceReference,
        receivedDate: firmDay(),
      };
      const applied = await BillingService.applyPayment(input, context, tx);
      return { trustTransactionId: applied.trustTransactionId!, report: () => BillingService.reportPayment(applied, input, context) };
    }
    if (request.requestType === 'TRANSFER') {
      const input = {
        fromMatterId: request.matterId,
        toMatterId: request.toMatterId!,
        amount,
        sourceReference: request.sourceReference,
        purpose: request.purpose,
        confirmDuplicate: request.confirmDuplicate,
      };
      const posted = await TrustService.executeTransferOperation(input, context, tx);
      return { trustTransactionId: posted.outgoing.id, report: () => TrustService.reportTransfer(posted, input, user, context) };
    }
    const input = {
      matterId: request.matterId,
      amount,
      sourceReference: request.sourceReference,
      purpose: request.purpose,
      destinationAccount: request.destinationAccount ?? undefined,
      confirmDuplicate: request.confirmDuplicate,
      confirmNotInvoiced: request.confirmNotInvoiced,
    };
    await TrustService.assertNotOnOpenInvoice(input, tx);
    const posted = await TrustService.executeDisbursementOperation(input, context, tx, { checkDuplicate: !input.confirmDuplicate });
    return { trustTransactionId: posted.transaction.id, report: () => TrustService.reportDisbursement(posted, input, context) };
  }

  private static async close(id: string, status: 'REJECTED' | 'CANCELLED', note: string | null, user: AuthenticatedUser, meta: Meta) {
    const row = await prisma.$transaction(async (tx) => {
      await this.lockPending(id, tx);
      return tx.trustDisbursementRequest.update({
        where: { id },
        data: { status, decidedByUserId: user.id, decidedAt: new Date(), decisionNote: note },
        include: INCLUDE,
      });
    });
    await this.audit(`TRUST_PAYMENT_${status}`, row, user, meta, { note });
    return this.format(row);
  }

  static async reject(id: string, note: string, user: AuthenticatedUser, meta: Meta = {}) {
    await this.findFor(id, user);
    return this.close(id, 'REJECTED', note, user, meta);
  }

  /** Only the person who asked can take the request back. Others reject it, with a reason. */
  static async cancel(id: string, user: AuthenticatedUser, meta: Meta = {}) {
    const request = await this.findFor(id, user);
    if (request.requestedByUserId !== user.id) {
      throw AppError.forbidden('Only the person who made this request can cancel it. You can reject it instead.', 'NOT_REQUESTER');
    }
    return this.close(id, 'CANCELLED', null, user, meta);
  }

  static policy() {
    return TrustApprovalPolicy.get();
  }
}

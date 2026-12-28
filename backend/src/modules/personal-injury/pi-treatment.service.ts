/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Personal injury: corrections to providers, policies and demands, and the treatment billing register.
 *
 * The register records what each provider billed and what others paid or wrote off. It is not the firm's ledger:
 * nothing here posts to the general ledger or to trust.
 */

import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { RecordTriggers } from '../documents/events/catalog-record-triggers.js';
import { MatterService } from '../matters/matter.service.js';
import { DEMAND_CHECKLIST, DEMAND_REVIEW_STATUSES, demandState } from './demand-state.js';
import { bool, checks, date, DEFAULTED, FieldSpecs, longText, money, readFields, REQUIRED, text } from '../practice-areas/practice-records.js';
import { firmDate } from '../../utils/firm-time.js';

const TREATMENT_STATUSES = ['ACTIVE', 'CONCLUDED', 'DISCHARGED', 'RELEASED'];
const PAYMENT_SOURCES = ['PIP', 'MEDPAY', 'HEALTH_INSURANCE', 'CLIENT', 'OTHER'];

const PROVIDER_FIELDS: FieldSpecs = {
  providerName: text(200, REQUIRED),
  providerType: text(100),
  facilityAddress: text(255),
  phone: text(50),
  fax: text(50),
  email: text(150),
  treatmentStartDate: date(),
  treatmentEndDate: date(),
  notes: longText(),
};
const POLICY_FIELDS: FieldSpecs = {
  coverageType: text(50, REQUIRED),
  insuranceCompany: text(200, REQUIRED),
  policyNumber: text(100),
  claimNumber: text(100),
  adjusterName: text(150),
  adjusterPhone: text(50),
  adjusterEmail: text(150),
  adjusterFax: text(50),
  insuredName: text(150),
  policyLimits: text(100),
  status: text(30, DEFAULTED),
};
const DEMAND_FIELDS: FieldSpecs = {
  demandTitle: text(255, REQUIRED),
  recipientCarrier: text(200, REQUIRED),
  claimNumber: text(100),
  demandedAmount: money(REQUIRED),
  policyLimitAmount: money(),
  isPolicyLimitDemand: bool(DEFAULTED),
  status: text(50, DEFAULTED),
  sentDate: date(),
  deadlineDate: date(REQUIRED),
  responseReceivedDate: date(),
  counterOfferAmount: money(),
  checklistState: checks(DEMAND_CHECKLIST),
  attorneyReviewStatus: text(50, { hasDefault: true, oneOf: DEMAND_REVIEW_STATUSES }),
  datePrepared: date(),
  notes: longText(),
};
const DAMAGE_FIELDS: FieldSpecs = {
  injuryCategory: text(50, REQUIRED),
  anatomicalLocation: text(150, REQUIRED),
  severityGrade: text(50, REQUIRED),
  icdCode: text(30),
  futureTreatmentProjected: bool(DEFAULTED),
  futureMedicalEstimatedCost: money(DEFAULTED),
  treatmentSummary: longText(),
};
const BILL_FIELDS: FieldSpecs = {
  accountNumber: text(100, DEFAULTED),
  serviceCategory: text(150),
  totalBilled: money(REQUIRED),
  treatmentStatus: text(50, { hasDefault: true, oneOf: TREATMENT_STATUSES }),
  notes: longText(),
};
const PAYMENT_FIELDS: FieldSpecs = {
  transactionType: text(50, { required: true, oneOf: ['PAYMENT', 'ADJUSTMENT'] }),
  paymentSource: text(50, { required: true, oneOf: PAYMENT_SOURCES }),
  amount: money(REQUIRED),
  paymentDate: date(REQUIRED),
  checkOrReferenceNumber: text(50),
  reasonNotes: longText(),
};

const BILL_INCLUDE = {
  provider: { select: { id: true, providerName: true, providerType: true } },
  payments: { orderBy: [{ paymentDate: 'asc' as const }, { createdAt: 'asc' as const }] },
};
/** Names of these tables in the rules that start documents. */
const RULE_NAMES: Record<string, string> = { pIDemandPackage: 'demandPackage', pIDamagesRecord: 'damages' };
const cents = (value: unknown) => Math.round(Number(value || 0) * 100);

export class PITreatmentService {
  // ---- Corrections to records that could only be added before ----

  static updateProvider(matterId: string, id: string, body: any, user: AuthenticatedUser) {
    return this.correct('medicalProvider', 'PI_PROVIDER', 'Medical provider', PROVIDER_FIELDS, matterId, id, body, user, (p) => {
      if (p.treatmentStartDate && p.treatmentEndDate && p.treatmentEndDate < p.treatmentStartDate) {
        throw AppError.badRequest('Treatment cannot end before it started.', 'INVALID_FIELDS', {
          fields: [{ field: 'treatmentEndDate', message: 'is before the start date' }],
        });
      }
    });
  }

  static updatePolicy(matterId: string, id: string, body: any, user: AuthenticatedUser) {
    return this.correct('insurancePolicy', 'PI_INSURANCE_POLICY', 'Insurance policy', POLICY_FIELDS, matterId, id, body, user);
  }

  static updateDemand(matterId: string, id: string, body: any, user: AuthenticatedUser) {
    return this.correct('pIDemandPackage', 'PI_DEMAND_PACKAGE', 'Demand package', DEMAND_FIELDS, matterId, id, body, user, (d) => {
      if (Number(d.demandedAmount) <= 0) {
        throw AppError.badRequest('Demanded amount must be more than zero.', 'INVALID_DEMANDED_AMOUNT');
      }
    }, (existing, { checklistState, attorneyReviewStatus, datePrepared, ...columns }) =>
      checklistState || attorneyReviewStatus || datePrepared !== undefined
        ? { ...columns, checklistState: demandState(existing.checklistState, { checklistState, attorneyReviewStatus, datePrepared }, user) }
        : columns
    );
  }

  static updateDamage(matterId: string, id: string, body: any, user: AuthenticatedUser) {
    return this.correct('pIDamagesRecord', 'PI_DAMAGES', 'Damages record', DAMAGE_FIELDS, matterId, id, this.damageNames(body), user);
  }

  /** An injury's type, place and severity are medical facts: missing ones are asked for, not assumed. */
  static readNewDamage(body: any): Record<string, any> {
    return readFields(DAMAGE_FIELDS, this.damageNames(body), true);
  }

  /** Older names the screens still send. */
  private static damageNames(body: any) {
    const b = body || {};
    const named: any = {
      ...b,
      injuryCategory: b.injuryCategory ?? b.category,
      anatomicalLocation: b.anatomicalLocation ?? b.bodyPart,
      severityGrade: b.severityGrade ?? b.severity,
      treatmentSummary: b.treatmentSummary ?? b.description,
    };
    return named;
  }

  private static async correct(
    model: string, resource: string, label: string, fields: FieldSpecs,
    matterIdOrNumber: string, id: string, body: any, user: AuthenticatedUser, check?: (record: any) => void,
    /** Turns the fields sent into columns, where the two differ. */
    toColumns: (existing: any, sent: Record<string, any>) => Record<string, any> = (_, sent) => sent
  ) {
    const matter = await MatterService.getMatterByIdOrNumber(matterIdOrNumber, user);
    const table = (prisma as any)[model];
    const existing = await table.findFirst({ where: { id, matterId: matter.id } });
    if (!existing) throw AppError.notFound(label, `${resource}_NOT_FOUND`);
    const values = toColumns(existing, readFields(fields, body, false));
    check?.({ ...existing, ...values });

    const saved = await table.update({ where: { id: existing.id }, data: values });
    // Drafts not yet sent were printed from the old values. No letter prints a demand's readiness, so that alone leaves
    // them be.
    const onlyReadiness = values.checklistState && Object.keys(values).every((key) => key === 'checklistState' || this.same(existing[key], values[key]));
    const { count: staleDrafts } = onlyReadiness
      ? { count: 0 }
      : await prisma.documentDraft.updateMany({
          where: { matterId: matter.id, status: { in: ['Draft', 'Under Review'] } },
          data: { isStale: true },
        });
    await this.audit(`${resource}_UPDATED`, resource, saved.id, user, {
      matterId: matter.id,
      before: Object.fromEntries(Object.keys(values).map((key) => [key, existing[key]])),
      after: values,
      staleDrafts,
    });
    RecordTriggers.saved(RULE_NAMES[model] || model, { matterId: matter.id, before: existing, after: saved }, user);
    return saved;
  }

  /** Whether a stored value (a date, a decimal) equals the one sent. */
  private static same(stored: any, sent: any): boolean {
    if (stored === null || sent === null) return stored === sent;
    if (sent instanceof Date) return new Date(stored).getTime() === sent.getTime();
    return typeof sent === 'number' ? Number(stored) === sent : stored === sent;
  }

  // ---- Treatment billing register ----

  static async listBills(matterIdOrNumber: string, user: AuthenticatedUser) {
    const matter = await MatterService.getMatterByIdOrNumber(matterIdOrNumber, user);
    const bills = await prisma.medicalBillingSummary.findMany({
      where: { matterId: matter.id },
      include: BILL_INCLUDE,
      orderBy: { createdAt: 'asc' },
    });
    const total = { billed: 0, paid: 0, adjusted: 0, balance: 0 };
    const items = bills.map((bill) => {
      const sums = this.sums(bill);
      for (const key of Object.keys(total) as (keyof typeof total)[]) total[key] += sums[key];
      return this.present(bill);
    });
    return { bills: items, totals: this.inDollars(total) };
  }

  static async createBill(matterIdOrNumber: string, body: any, user: AuthenticatedUser) {
    const matter = await MatterService.getMatterByIdOrNumber(matterIdOrNumber, user);
    const values = readFields(BILL_FIELDS, body, true);
    const provider = await prisma.medicalProvider.findFirst({
      where: { id: String(body.providerId || ''), matterId: matter.id },
      select: { id: true },
    });
    if (!provider) throw AppError.badRequest('Choose a medical provider of this matter.', 'INVALID_PROVIDER');
    try {
      const bill = await prisma.medicalBillingSummary.create({
        data: { ...values, matterId: matter.id, providerId: provider.id, cachedBalanceOwed: values.totalBilled } as any,
        include: BILL_INCLUDE,
      });
      await this.audit('PI_TREATMENT_BILL_CREATED', 'PI_TREATMENT_BILL', bill.id, user, { matterId: matter.id, totalBilled: values.totalBilled });
      RecordTriggers.saved('medicalBill', { matterId: matter.id, before: null, after: bill }, user);
      return this.present(bill);
    } catch (err: any) {
      if (err?.code !== 'P2002') throw err;
      throw AppError.conflict('This provider already has a bill with this account number.', 'DUPLICATE_TREATMENT_BILL');
    }
  }

  static updateBill(matterId: string, billId: string, body: any, user: AuthenticatedUser) {
    const values = readFields(BILL_FIELDS, body, false);
    return this.change(matterId, billId, user, 'PI_TREATMENT_BILL_UPDATED', values, async (tx) => {
      await tx.medicalBillingSummary.update({ where: { id: billId }, data: values });
    });
  }

  static addPayment(matterId: string, billId: string, body: any, user: AuthenticatedUser) {
    const values: any = readFields(PAYMENT_FIELDS, body, true);
    if (values.amount <= 0) throw AppError.badRequest('The amount must be more than zero.', 'INVALID_FIELDS');
    return this.change(matterId, billId, user, 'PI_TREATMENT_PAYMENT_RECORDED', values, async (tx) => {
      await tx.medicalPaymentRecord.create({ data: { ...values, billingSummaryId: billId, createdByUserId: user.id } });
    });
  }

  /** A wrong entry is never edited or removed: a reversal is recorded next to it. */
  static reversePayment(matterId: string, billId: string, paymentId: string, body: any, user: AuthenticatedUser) {
    const reason = String(body?.reason || '').trim();
    if (reason.length < 10) throw AppError.badRequest('Give a reason of at least 10 characters.', 'REVERSAL_REASON_REQUIRED');
    return this.change(matterId, billId, user, 'PI_TREATMENT_PAYMENT_REVERSED', { paymentId, reason }, async (tx, bill) => {
      const original = bill.payments.find((p: any) => p.id === paymentId);
      if (!original) throw AppError.notFound('Payment', 'PI_TREATMENT_PAYMENT_NOT_FOUND');
      if (original.reversalOfRecordId) throw AppError.conflict('A reversal cannot be reversed.', 'CANNOT_REVERSE_REVERSAL');
      if (bill.payments.some((p: any) => p.reversalOfRecordId === original.id)) {
        throw AppError.conflict('This entry is already reversed.', 'ALREADY_REVERSED');
      }
      await tx.medicalPaymentRecord.create({
        data: {
          billingSummaryId: billId,
          transactionType: 'REVERSAL',
          paymentSource: original.paymentSource,
          amount: original.amount,
          paymentDate: firmDate(),
          reversalOfRecordId: original.id,
          reasonNotes: reason,
          createdByUserId: user.id,
        },
      });
    });
  }

  /** Runs one change to a bill with the bill locked, then stores its new balance. */
  private static async change(
    matterIdOrNumber: string, billId: string, user: AuthenticatedUser, action: string, details: any,
    apply: (tx: Prisma.TransactionClient, bill: any) => Promise<void>
  ) {
    const matter = await MatterService.getMatterByIdOrNumber(matterIdOrNumber, user);
    let before: any = null;
    const saved = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM pi_medical_billing_summaries WHERE id = ${billId} FOR UPDATE`;
      const bill = await tx.medicalBillingSummary.findFirst({ where: { id: billId, matterId: matter.id }, include: BILL_INCLUDE });
      if (!bill) throw AppError.notFound('Treatment bill', 'PI_TREATMENT_BILL_NOT_FOUND');
      before = bill;
      await apply(tx, bill);
      const after = await tx.medicalBillingSummary.findUniqueOrThrow({ where: { id: billId }, include: BILL_INCLUDE });
      const { balance } = this.sums(after);
      if (balance < 0) {
        throw AppError.conflict('Payments and adjustments would be more than the amount billed.', 'PAID_MORE_THAN_BILLED');
      }
      return tx.medicalBillingSummary.update({ where: { id: billId }, data: { cachedBalanceOwed: balance / 100 }, include: BILL_INCLUDE });
    });
    await this.audit(action, 'PI_TREATMENT_BILL', billId, user, { matterId: matter.id, ...details });
    RecordTriggers.saved('medicalBill', { matterId: matter.id, before, after: saved }, user);
    return this.present(saved);
  }

  /** In cents. An entry and its reversal cancel out. */
  private static sums(bill: any) {
    const reversed = new Set(bill.payments.map((p: any) => p.reversalOfRecordId).filter(Boolean));
    const live = bill.payments.filter((p: any) => !p.reversalOfRecordId && !reversed.has(p.id));
    const of = (type: string) => live.filter((p: any) => p.transactionType === type).reduce((s: number, p: any) => s + cents(p.amount), 0);
    const billed = cents(bill.totalBilled);
    const paid = of('PAYMENT');
    const adjusted = of('ADJUSTMENT');
    return { billed, paid, adjusted, balance: billed - paid - adjusted };
  }

  private static inDollars(sums: { billed: number; paid: number; adjusted: number; balance: number }) {
    return { billed: sums.billed / 100, paid: sums.paid / 100, adjusted: sums.adjusted / 100, balance: sums.balance / 100 };
  }

  private static present(bill: any) {
    return { ...bill, totals: this.inDollars(this.sums(bill)) };
  }

  private static audit(action: string, resourceType: string, resourceId: string, user: AuthenticatedUser, details: any) {
    return createAuditLog({
      userId: user.id, userRole: user.role, action, resourceType, resourceId, details: JSON.parse(JSON.stringify(details)),
    });
  }
}

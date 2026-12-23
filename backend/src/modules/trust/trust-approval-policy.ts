/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * The firm's rule on whether money may leave trust on one person's word.
 *
 * Off until a super admin turns it on. While it is on, a payment out of trust is recorded as a request and only
 * happens when a second person approves it (see trust-requests.service.ts).
 */

import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { databaseUpdateRequired, isMissingStructure } from '../../utils/late-columns.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { TrustApprovalPolicyInput } from './trust.validation.js';

const RULE_TYPE = 'TRUST_APPROVAL';

export interface TrustApprovalPolicyState {
  required: boolean;
  minAmount: number;
  /** False while the database update that adds approvals has not been applied. */
  available: boolean;
  updatedAt: string | null;
}

export class TrustApprovalPolicy {
  static async get(): Promise<TrustApprovalPolicyState> {
    const off = { required: false, minAmount: 0, updatedAt: null };
    const table = (prisma as any).workflowRule;
    if (!table) return { ...off, available: false };
    try {
      const rule = await table.findFirst({ where: { ruleType: RULE_TYPE }, orderBy: { updatedAt: 'desc' } });
      if (!rule) return { ...off, available: true };
      return {
        required: rule.isActive === true,
        minAmount: Number(rule.config?.minAmount) || 0,
        available: true,
        updatedAt: rule.updatedAt?.toISOString?.() ?? null,
      };
    } catch (err) {
      // Without the table nobody can have turned the rule on. Any other failure must stop the payment.
      if (isMissingStructure(err)) return { ...off, available: false };
      throw err;
    }
  }

  static async set(input: TrustApprovalPolicyInput, user: AuthenticatedUser): Promise<TrustApprovalPolicyState> {
    const before = await this.get();
    if (!before.available) throw databaseUpdateRequired();
    const data = {
      isActive: input.required,
      config: { minAmount: input.minAmount },
      updatedByUserId: user.id,
    };
    const existing = await prisma.workflowRule.findFirst({ where: { ruleType: RULE_TYPE }, orderBy: { updatedAt: 'desc' } });
    if (existing) await prisma.workflowRule.update({ where: { id: existing.id }, data });
    else {
      await prisma.workflowRule.create({
        data: { ...data, ruleType: RULE_TYPE, name: 'Second person approves payments out of trust' },
      });
    }
    await createAuditLog({
      userId: user.id,
      userRole: user.role,
      action: 'TRUST_APPROVAL_POLICY_CHANGED',
      resourceType: 'TRUST_ACCOUNTING',
      resourceId: RULE_TYPE,
      details: {
        before: { required: before.required, minAmount: before.minAmount },
        after: { required: input.required, minAmount: input.minAmount },
      },
    });
    return this.get();
  }

  private static async applies(amount: number): Promise<boolean> {
    const policy = await this.get();
    return policy.required && amount >= policy.minAmount;
  }

  /** Stops a payment that one person is making alone. */
  static async assertDirectPaymentAllowed(amount: number): Promise<void> {
    if (await this.applies(amount)) {
      throw AppError.conflict(
        'The firm requires a second person to approve this trust payment. Send it for approval instead; nothing was paid.',
        'TRUST_APPROVAL_REQUIRED'
      );
    }
  }

  /** A settlement is prepared by one person and paid out by another. */
  static async assertSecondPerson(amount: number, preparedByUserId: string | null | undefined, user: AuthenticatedUser): Promise<void> {
    if (preparedByUserId === user.id && (await this.applies(amount))) {
      throw AppError.conflict(
        'You prepared this settlement version. The firm requires a second person to pay it out; nothing was paid.',
        'SECOND_APPROVER_REQUIRED'
      );
    }
  }
}

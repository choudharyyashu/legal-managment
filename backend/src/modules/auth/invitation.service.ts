import crypto from 'crypto';
import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { MailerService } from '../../utils/mailer.js';
import { PasswordService } from './password.service.js';
import { invalidateAuthUserCache } from '../../utils/authCache.js';

export type InvitationEmailDeliveryStatus = 'DELIVERED' | 'NOT_CONFIGURED' | 'FAILED';

export interface InvitationEmailPayload {
  toEmail: string;
  recipientName: string;
  acceptUrl: string;
  expiresAt: Date;
}

export type InvitationEmailSender = (payload: InvitationEmailPayload) => Promise<void>;

export interface CreateInvitationResult {
  invitationId: string;
  userId: string;
  expiresAt: string;
  status: string;
  emailDeliveryStatus: InvitationEmailDeliveryStatus;
  emailDeliveryMessage: string;
}

const DEFAULT_EXPIRY_MINUTES = 30;
const MIN_EXPIRY_MINUTES = 5;
const MAX_EXPIRY_MINUTES = 1440;

export class InvitationService {
  static getExpiryMinutes(): number {
    const raw = Number(process.env.INVITATION_EXPIRY_MINUTES || DEFAULT_EXPIRY_MINUTES);
    if (!Number.isFinite(raw) || raw < MIN_EXPIRY_MINUTES || raw > MAX_EXPIRY_MINUTES) {
      return DEFAULT_EXPIRY_MINUTES;
    }
    return Math.floor(raw);
  }

  static generateRawToken(): string {
    return crypto.randomBytes(32).toString('hex');
  }

  static hashToken(rawToken: string): string {
    return crypto.createHash('sha256').update(rawToken).digest('hex');
  }

  static hashesEqual(aHex: string, bHex: string): boolean {
    if (!/^[a-f0-9]{64}$/i.test(aHex) || !/^[a-f0-9]{64}$/i.test(bHex)) {
      return false;
    }
    return crypto.timingSafeEqual(Buffer.from(aHex, 'hex'), Buffer.from(bHex, 'hex'));
  }

  private static async dispatchEmail(
    payload: InvitationEmailPayload,
    customSender?: InvitationEmailSender
  ): Promise<{ status: InvitationEmailDeliveryStatus; message: string }> {
    if (customSender) {
      try {
        await customSender(payload);
        return { status: 'DELIVERED', message: 'Invitation email dispatched.' };
      } catch {
        return {
          status: 'FAILED',
          message: 'Invitation email delivery failed. Please check email provider configuration.',
        };
      }
    }

    if (!MailerService.isConfigured()) {
      return {
        status: 'NOT_CONFIGURED',
        message: 'Email provider is not configured (configure SMTP_HOST or Microsoft 365 Outlook first). Invitation stored without email delivery.',
      };
    }

    const res = await MailerService.sendEmail({
      to: payload.toEmail,
      subject: 'Heugly & Bludworth LegalPro — Single-Use Account Invitation',
      text: [
        `Hello ${payload.recipientName},`,
        '',
        'A Super Admin has generated a single-use invitation link for you to set your own LegalPro password:',
        payload.acceptUrl,
        '',
        `This invitation expires at ${payload.expiresAt.toISOString()} and can only be used once.`,
      ].join('\n'),
      html: `<p>Hello ${payload.recipientName},</p><p>Click the single-use link below to set your LegalPro password (expires ${payload.expiresAt.toISOString()}):</p><p><a href="${payload.acceptUrl}">Set Your LegalPro Password</a></p>`,
    });

    if (res.sent) {
      return { status: 'DELIVERED', message: `Invitation email dispatched via ${res.provider}.` };
    }
    return {
      status: 'FAILED',
      message: res.error || 'Invitation email delivery failed. Please check email provider configuration.',
    };
  }

  /**
   * Generates a single-use invitation bound to an existing user account (Super Admin only).
   * Supersedes any prior Pending invitations for the same account.
   * Never creates duplicate user accounts and never returns raw tokens in ordinary responses.
   */
  static async createInvitation(
    targetUserId: string,
    adminUser: { id: string; role: string },
    context: { ipAddress?: string; userAgent?: string },
    options?: { emailSender?: InvitationEmailSender; appBaseUrl?: string }
  ): Promise<CreateInvitationResult> {
    if (adminUser.role !== 'super_admin') {
      throw AppError.forbidden('Only Super Admin can generate staff invitations.', 'INSUFFICIENT_ROLE');
    }

    const targetUser = await prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, userCode: true, name: true, email: true, role: true, status: true },
    });

    if (!targetUser) {
      throw AppError.notFound('Target user account not found.', 'USER_NOT_FOUND');
    }

    if (targetUser.status !== 'Active') {
      throw AppError.badRequest('Cannot invite an inactive or suspended user account.', 'USER_INACTIVE');
    }

    const rawToken = this.generateRawToken();
    const tokenHash = this.hashToken(rawToken);
    const expiryMinutes = this.getExpiryMinutes();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + expiryMinutes * 60 * 1000);

    const invitation = await (prisma as any).$transaction(async (tx: any) => {
      await tx.staffInvitation.updateMany({
        where: { userId: targetUser.id, status: 'Pending' },
        data: { status: 'Revoked', revokedAt: now },
      });

      return tx.staffInvitation.create({
        data: {
          userId: targetUser.id,
          email: targetUser.email,
          tokenHash,
          status: 'Pending',
          expiresAt,
          createdByUserId: adminUser.id,
        },
      });
    });

    const fallbackOrigin = (process.env.CLIENT_ORIGIN || '').split(',')[0].trim();
    const baseUrl = (options?.appBaseUrl || process.env.FRONTEND_URL || fallbackOrigin || 'http://localhost:3000').replace(/\/+$/, '');
    const acceptUrl = `${baseUrl}/accept-invitation?token=${rawToken}`;

    const delivery = await this.dispatchEmail(
      {
        toEmail: targetUser.email,
        recipientName: targetUser.name,
        acceptUrl,
        expiresAt,
      },
      options?.emailSender
    );

    await createAuditLog({
      userId: adminUser.id,
      userRole: adminUser.role,
      action: 'USER_INVITATION_CREATED',
      resourceType: 'STAFF_INVITATION',
      resourceId: invitation.id,
      details: {
        targetUserId: targetUser.id,
        targetUserCode: targetUser.userCode,
        expiresAt: expiresAt.toISOString(),
        emailDeliveryStatus: delivery.status,
      },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return {
      invitationId: invitation.id,
      userId: targetUser.id,
      expiresAt: expiresAt.toISOString(),
      status: invitation.status,
      emailDeliveryStatus: delivery.status,
      emailDeliveryMessage: delivery.message,
    };
  }

  /**
   * Public token validation (no sensitive user details or account enumeration exposed).
   */
  static async validateInvitation(rawToken: string): Promise<{
    valid: boolean;
    reason?: 'INVALID' | 'EXPIRED' | 'REVOKED' | 'USED';
    expiresAt?: string;
  }> {
    const trimmed = (rawToken || '').trim();
    if (!/^[a-f0-9]{64}$/i.test(trimmed)) {
      return { valid: false, reason: 'INVALID' };
    }

    const tokenHash = this.hashToken(trimmed);
    const invitation = await (prisma as any).staffInvitation.findUnique({
      where: { tokenHash },
      include: { user: { select: { id: true, status: true } } },
    });

    if (!invitation || !this.hashesEqual(invitation.tokenHash, tokenHash)) {
      return { valid: false, reason: 'INVALID' };
    }

    if (invitation.revokedAt || invitation.status === 'Revoked') {
      return { valid: false, reason: 'REVOKED' };
    }

    if (invitation.usedAt || invitation.status === 'Used') {
      return { valid: false, reason: 'USED' };
    }

    if (new Date(invitation.expiresAt).getTime() <= Date.now()) {
      return { valid: false, reason: 'EXPIRED' };
    }

    if (!invitation.user || invitation.user.status !== 'Active') {
      return { valid: false, reason: 'INVALID' };
    }

    return {
      valid: true,
      expiresAt: new Date(invitation.expiresAt).toISOString(),
    };
  }

  /**
   * Atomically consumes a single-use invitation, sets the user's new bcrypt password,
   * increments tokenVersion to invalidate all existing sessions, and logs the event.
   */
  static async acceptInvitation(
    rawToken: string,
    newPassword: string,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<{ message: string }> {
    const trimmed = (rawToken || '').trim();
    if (!/^[a-f0-9]{64}$/i.test(trimmed)) {
      throw AppError.badRequest('Invalid or malformed invitation token.', 'INVALID_INVITATION');
    }

    const strength = PasswordService.validateStrength(newPassword);
    if (!strength.valid) {
      throw AppError.badRequest(strength.reason || 'Password does not meet complexity requirements.', 'WEAK_PASSWORD');
    }

    const tokenHash = this.hashToken(trimmed);
    const invitation = await (prisma as any).staffInvitation.findUnique({
      where: { tokenHash },
      include: { user: { select: { id: true, userCode: true, name: true, role: true, status: true } } },
    });

    if (!invitation || !this.hashesEqual(invitation.tokenHash, tokenHash)) {
      throw AppError.badRequest('Invalid or expired invitation link.', 'INVALID_INVITATION');
    }

    if (invitation.revokedAt || invitation.status === 'Revoked') {
      throw AppError.badRequest('This invitation has been revoked.', 'INVITATION_REVOKED');
    }

    if (invitation.usedAt || invitation.status === 'Used') {
      throw AppError.badRequest('This invitation has already been used.', 'INVITATION_USED');
    }

    const now = new Date();
    if (new Date(invitation.expiresAt).getTime() <= now.getTime()) {
      throw AppError.badRequest('This invitation has expired.', 'INVITATION_EXPIRED');
    }

    if (!invitation.user || invitation.user.status !== 'Active') {
      throw AppError.badRequest('Account is not eligible for invitation acceptance.', 'USER_INACTIVE');
    }

    const passwordHash = await PasswordService.hash(newPassword);

    await (prisma as any).$transaction(async (tx: any) => {
      const consumed = await tx.staffInvitation.updateMany({
        where: {
          id: invitation.id,
          status: 'Pending',
          usedAt: null,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: {
          status: 'Used',
          usedAt: now,
        },
      });

      if (!consumed || consumed.count !== 1) {
        throw AppError.badRequest('This invitation has already been used or is no longer valid.', 'INVITATION_ALREADY_CONSUMED');
      }

      await tx.user.update({
        where: { id: invitation.userId },
        data: {
          passwordHash,
          tokenVersion: { increment: 1 },
        },
      });
    });
    // tokenVersion incremented inside the transaction -> drop any cached snapshot for this user
    invalidateAuthUserCache(invitation.userId);

    await createAuditLog({
      userId: invitation.user.id,
      userName: invitation.user.name,
      userRole: invitation.user.role,
      action: 'USER_INVITATION_ACCEPTED',
      resourceType: 'STAFF_INVITATION',
      resourceId: invitation.id,
      details: {
        userCode: invitation.user.userCode,
        sessionInvalidated: true,
      },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return {
      message: 'Your password has been set and existing sessions have been invalidated. Please sign in.',
    };
  }

  /**
   * Revokes an unused invitation (Super Admin only).
   */
  static async revokeInvitation(
    invitationId: string,
    adminUser: { id: string; role: string },
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<{ invitationId: string; status: string }> {
    if (adminUser.role !== 'super_admin') {
      throw AppError.forbidden('Only Super Admin can revoke invitations.', 'INSUFFICIENT_ROLE');
    }

    const invitation = await (prisma as any).staffInvitation.findUnique({
      where: { id: invitationId },
    });

    if (!invitation) {
      throw AppError.notFound('Invitation not found.', 'INVITATION_NOT_FOUND');
    }

    if (invitation.usedAt || invitation.status === 'Used') {
      throw AppError.badRequest('Cannot revoke an invitation that has already been used.', 'INVITATION_ALREADY_USED');
    }

    if (invitation.status !== 'Revoked') {
      await (prisma as any).staffInvitation.update({
        where: { id: invitation.id },
        data: {
          status: 'Revoked',
          revokedAt: new Date(),
        },
      });
    }

    await createAuditLog({
      userId: adminUser.id,
      userRole: adminUser.role,
      action: 'USER_INVITATION_REVOKED',
      resourceType: 'STAFF_INVITATION',
      resourceId: invitation.id,
      details: {
        targetUserId: invitation.userId,
      },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return {
      invitationId: invitation.id,
      status: 'Revoked',
    };
  }

  /**
   * Lists recent invitation metadata for a user without exposing tokens or hashes (Super Admin only).
   */
  static async listUserInvitations(
    targetUserId: string,
    adminUser: { id: string; role: string }
  ): Promise<{
    invitations: Array<{
      id: string;
      userId: string;
      email: string;
      status: string;
      expiresAt: string;
      createdByUserId: string;
      createdAt: string;
      usedAt: string | null;
      revokedAt: string | null;
    }>;
  }> {
    if (adminUser.role !== 'super_admin') {
      throw AppError.forbidden('Only Super Admin can view staff invitations.', 'INSUFFICIENT_ROLE');
    }

    const rows = await (prisma as any).staffInvitation.findMany({
      where: { userId: targetUserId },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true,
        userId: true,
        email: true,
        status: true,
        expiresAt: true,
        createdByUserId: true,
        createdAt: true,
        usedAt: true,
        revokedAt: true,
      },
    });

    const toIsoSafe = (value: any): string => {
      if (!value) return new Date().toISOString();
      const dt = new Date(value);
      return Number.isNaN(dt.getTime()) ? new Date().toISOString() : dt.toISOString();
    };

    const now = Date.now();
    return {
      invitations: (rows || []).map((row: any) => {
        const expTime = row.expiresAt ? new Date(row.expiresAt).getTime() : 0;
        const isExpired = row.status === 'Pending' && expTime <= now;
        return {
          id: row.id,
          userId: row.userId,
          email: row.email,
          status: isExpired ? 'Expired' : row.status,
          expiresAt: toIsoSafe(row.expiresAt),
          createdByUserId: row.createdByUserId,
          createdAt: toIsoSafe(row.createdAt),
          usedAt: row.usedAt ? toIsoSafe(row.usedAt) : null,
          revokedAt: row.revokedAt ? toIsoSafe(row.revokedAt) : null,
        };
      }),
    };
  }
}

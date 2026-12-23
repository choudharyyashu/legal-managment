/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Real RFC 6238 TOTP Multi-Factor Authentication Service
 */

import crypto from 'crypto';
import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { invalidateAuthUserCache } from '../../utils/authCache.js';
import { TokenService } from './token.service.js';

const MAX_CODE_ATTEMPTS = 5;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

interface MfaUser {
  id: string;
  name: string;
  role: string;
  mfaSecret: string | null;
}

interface MfaContext {
  ipAddress?: string;
  userAgent?: string;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function encodeBase32(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buffer.length; i++) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(base32: string): Buffer {
  const cleaned = base32.toUpperCase().replace(/=+$/g, '').replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function deriveMfaKey(): Buffer {
  const material =
    process.env.MFA_ENCRYPTION_KEY ||
    process.env.INTEGRATIONS_ENCRYPTION_KEY ||
    process.env.JWT_ACCESS_SECRET ||
    'dev-mfa-encryption-key-change-me';
  return crypto.createHash('sha256').update(material).digest();
}

function sealSecret(secret: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveMfaKey(), iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function openSecret(stored: string): string {
  if (!stored) return '';
  if (!stored.startsWith('v1:')) return stored;
  const parts = stored.split(':');
  if (parts.length !== 4) return '';
  const [, ivHex, tagHex, ctHex] = parts;
  const decipher = crypto.createDecipheriv('aes-256-gcm', deriveMfaKey(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const plain = Buffer.concat([decipher.update(Buffer.from(ctHex, 'hex')), decipher.final()]);
  return plain.toString('utf8');
}

export class MfaService {
  /**
   * Computes a 6-digit RFC 6238 TOTP code for a given Base32 secret and time step.
   */
  static computeTotp(base32Secret: string, counterStep: number): string {
    const key = decodeBase32(base32Secret);
    const msg = Buffer.alloc(8);
    msg.writeBigUInt64BE(BigInt(counterStep));
    const hmac = crypto.createHmac('sha1', key).update(msg).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const binCode =
      ((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff);
    return String(binCode % 1_000_000).padStart(6, '0');
  }

  /**
   * Verifies a 6-digit code across +-1 30-second window using constant-time comparison.
   */
  static verifyTotpCode(base32Secret: string, code: string, nowMs: number = Date.now()): boolean {
    return this.matchTotpStep(base32Secret, code, nowMs) !== null;
  }

  /** The 30-second step that the code belongs to, or null when the code is wrong. */
  private static matchTotpStep(base32Secret: string, code: string, nowMs: number = Date.now()): number | null {
    const normalizedCode = (code || '').trim().replace(/\s+/g, '');
    if (!/^\d{6}$/.test(normalizedCode) || !base32Secret) return null;
    const currentStep = Math.floor(nowMs / 1000 / 30);
    for (const drift of [-1, 0, 1]) {
      const expected = this.computeTotp(base32Secret, currentStep + drift);
      const a = Buffer.from(expected, 'utf8');
      const b = Buffer.from(normalizedCode, 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        return currentStep + drift;
      }
    }
    return null;
  }

  /** True when the account really has an authenticator. The flag without a secret cannot be checked against anything. */
  static isEnrolled(user: { mfaEnabled: boolean; mfaSecret: string | null }): boolean {
    return Boolean(user.mfaEnabled && user.mfaSecret);
  }

  /**
   * Checks a code against the user's authenticator, or throws. Each code works once, and after
   * five attempts without a right one the account waits 15 minutes, whichever address they come from.
   */
  static async assertCode(user: MfaUser, code: string, context: MfaContext = {}): Promise<void> {
    if ((await this.recentAttempts(user.id)) >= MAX_CODE_ATTEMPTS) throw this.tooManyAttempts();

    const audit = {
      userId: user.id,
      userName: user.name,
      userRole: user.role,
      resourceType: 'AUTH',
      resourceId: user.id,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      throwOnError: true,
    };
    // The attempt is written before the code is checked, so parallel guesses cannot slip past the limit.
    await createAuditLog({ ...audit, action: 'USER_MFA_ATTEMPT' });
    if ((await this.recentAttempts(user.id)) > MAX_CODE_ATTEMPTS) throw this.tooManyAttempts();

    const step = this.matchTotpStep(this.readSecret(user.mfaSecret), code);
    if (step === null) {
      throw AppError.badRequest('That code is not right. Enter the 6-digit code your authenticator app shows now.', 'INVALID_MFA_CODE');
    }
    await this.useStep(user.id, step);
    await createAuditLog({ ...audit, action: 'USER_MFA_VERIFIED' });
  }

  private static async useStep(userId: string, step: number): Promise<void> {
    if (!(await TokenService.consumeOnce(`mfa-code:${userId}:${step}`, userId))) {
      throw AppError.badRequest('That code was already used. Wait for the next code in your authenticator app.', 'MFA_CODE_ALREADY_USED');
    }
  }

  /** Attempts of the last 15 minutes since the last right code. */
  private static async recentAttempts(userId: string): Promise<number> {
    const rows = await prisma.auditLog.findMany({
      where: {
        resourceType: 'AUTH',
        resourceId: userId,
        action: { in: ['USER_MFA_ATTEMPT', 'USER_MFA_VERIFIED'] },
        timestamp: { gte: new Date(Date.now() - ATTEMPT_WINDOW_MS) },
      },
      orderBy: { timestamp: 'desc' },
      take: MAX_CODE_ATTEMPTS + 2,
      select: { action: true },
    });
    const lastSuccess = rows.findIndex((row) => row.action === 'USER_MFA_VERIFIED');
    return lastSuccess === -1 ? rows.length : lastSuccess;
  }

  private static tooManyAttempts(): AppError {
    return new AppError('Too many codes were tried. Wait 15 minutes and try again.', 429, 'MFA_TOO_MANY_ATTEMPTS');
  }

  private static readSecret(stored: string | null): string {
    try {
      const secret = openSecret(stored || '');
      if (secret) return secret;
    } catch {
      // Falls through to the message below
    }
    throw AppError.conflict(
      'The authenticator saved for this account can no longer be read. Ask a Super Admin to reset it.',
      'MFA_SECRET_UNREADABLE'
    );
  }

  static async getStatus(userId: string): Promise<{ mfaEnabled: boolean; hasConfiguredSecret: boolean }> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { mfaEnabled: true, mfaSecret: true },
    });
    if (!user) throw AppError.notFound('User not found.', 'USER_NOT_FOUND');
    return {
      mfaEnabled: Boolean(user.mfaEnabled),
      hasConfiguredSecret: Boolean(user.mfaSecret),
    };
  }

  static async initiateSetup(userId: string): Promise<{
    secret: string;
    otpauthUrl: string;
    mfaEnabled: boolean;
  }> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, mfaEnabled: true, mfaSecret: true },
    });
    if (!user) throw AppError.notFound('User not found.', 'USER_NOT_FOUND');
    if (this.isEnrolled(user)) {
      throw AppError.conflict('This account already has an authenticator. Turn it off first to set up another one.', 'MFA_ALREADY_ENABLED');
    }

    const secret = encodeBase32(crypto.randomBytes(20));
    await prisma.user.update({
      where: { id: user.id },
      data: { mfaSecret: sealSecret(secret) },
    });

    const issuer = encodeURIComponent('LegalPro (Heugly & Bludworth)');
    const label = encodeURIComponent(user.email);
    const otpauthUrl = `otpauth://totp/${issuer}:${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;

    return {
      secret,
      otpauthUrl,
      mfaEnabled: Boolean(user.mfaEnabled),
    };
  }

  static async verifyAndEnable(
    userId: string,
    code: string,
    context: { ipAddress?: string; userAgent?: string } = {}
  ): Promise<{ mfaEnabled: boolean }> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, role: true, mfaSecret: true },
    });
    if (!user) throw AppError.notFound('User not found.', 'USER_NOT_FOUND');
    if (!user.mfaSecret) {
      throw AppError.badRequest('MFA setup has not been initiated yet.', 'MFA_NOT_INITIATED');
    }

    const step = this.matchTotpStep(this.readSecret(user.mfaSecret), code);
    if (step === null) {
      throw AppError.badRequest('Invalid 6-digit verification code from your authenticator app.', 'INVALID_MFA_CODE');
    }
    await this.useStep(user.id, step);

    await prisma.user.update({
      where: { id: user.id },
      data: { mfaEnabled: true },
    });

    await createAuditLog({
      userId: user.id,
      userName: user.name,
      userRole: user.role,
      action: 'USER_MFA_ENABLED',
      resourceType: 'AUTH',
      resourceId: user.id,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return { mfaEnabled: true };
  }

  /** Turns the authenticator off. It needs a current code, so an open screen or a stolen session is not enough. */
  static async disable(userId: string, code: string, context: MfaContext = {}): Promise<{ mfaEnabled: boolean }> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, role: true, mfaEnabled: true, mfaSecret: true },
    });
    if (!user) throw AppError.notFound('User not found.', 'USER_NOT_FOUND');
    if (this.isEnrolled(user)) await this.assertCode(user, code, context);

    await prisma.user.update({
      where: { id: user.id },
      data: { mfaEnabled: false, mfaSecret: null },
    });

    await createAuditLog({
      userId: user.id,
      userName: user.name,
      userRole: user.role,
      action: 'USER_MFA_DISABLED',
      resourceType: 'AUTH',
      resourceId: user.id,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return { mfaEnabled: false };
  }

  /** For a lost phone: a Super Admin removes another person's authenticator, which also ends that person's sessions. */
  static async resetForUser(
    targetUserId: string,
    admin: { id: string; role: string },
    context: MfaContext = {}
  ): Promise<{ mfaEnabled: boolean }> {
    if (admin.role !== 'super_admin') {
      throw AppError.forbidden('Only a Super Admin can reset an authenticator.', 'INSUFFICIENT_ROLE');
    }
    if (targetUserId === admin.id) {
      throw AppError.badRequest('Turn off your own authenticator in Security settings, with a code from it.', 'MFA_RESET_SELF');
    }
    const [target, actor] = await Promise.all([
      prisma.user.findUnique({ where: { id: targetUserId }, select: { id: true, userCode: true, mfaSecret: true, mfaEnabled: true } }),
      prisma.user.findUnique({ where: { id: admin.id }, select: { name: true } }),
    ]);
    if (!target) throw AppError.notFound('User', 'USER_NOT_FOUND');
    if (!target.mfaEnabled && !target.mfaSecret) {
      throw AppError.badRequest('This person has no authenticator to reset.', 'MFA_NOT_ENABLED');
    }

    await prisma.user.update({
      where: { id: target.id },
      data: { mfaEnabled: false, mfaSecret: null, tokenVersion: { increment: 1 } },
    });
    invalidateAuthUserCache(target.id);
    await createAuditLog({
      userId: admin.id,
      userName: actor?.name,
      userRole: admin.role,
      action: 'USER_MFA_RESET_BY_ADMIN',
      resourceType: 'USER',
      resourceId: target.id,
      details: { targetUserCode: target.userCode },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });
    return { mfaEnabled: false };
  }
}

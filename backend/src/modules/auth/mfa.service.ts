/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Real RFC 6238 TOTP Multi-Factor Authentication Service
 */

import crypto from 'crypto';
import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { createAuditLog } from '../../utils/auditLogger.js';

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
    const normalizedCode = (code || '').trim().replace(/\s+/g, '');
    if (!/^\d{6}$/.test(normalizedCode) || !base32Secret) return false;
    const currentStep = Math.floor(nowMs / 1000 / 30);
    for (const drift of [-1, 0, 1]) {
      const expected = this.computeTotp(base32Secret, currentStep + drift);
      const a = Buffer.from(expected, 'utf8');
      const b = Buffer.from(normalizedCode, 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        return true;
      }
    }
    return false;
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
      select: { id: true, email: true, mfaEnabled: true },
    });
    if (!user) throw AppError.notFound('User not found.', 'USER_NOT_FOUND');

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

    const plainSecret = openSecret(user.mfaSecret);
    if (!this.verifyTotpCode(plainSecret, code)) {
      throw AppError.badRequest('Invalid 6-digit verification code from your authenticator app.', 'INVALID_MFA_CODE');
    }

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

  static async disable(
    userId: string,
    context: { ipAddress?: string; userAgent?: string } = {}
  ): Promise<{ mfaEnabled: boolean }> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, role: true },
    });
    if (!user) throw AppError.notFound('User not found.', 'USER_NOT_FOUND');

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
}

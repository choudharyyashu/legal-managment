import jwt, { SignOptions } from 'jsonwebtoken';
import crypto from 'crypto';
import { prisma } from '../../config/database.js';
import { config } from '../../config/env.js';
import { JWTAccessPayload, JWTRefreshPayload } from './auth.types.js';
import { AppError } from '../../errors/AppError.js';
import {
  cacheRevocation,
  getCachedRevocation,
  pruneExpiredRevocations,
} from '../../utils/authCache.js';

export type MfaPurpose = 'MFA_LOGIN' | 'MFA_ENROLL';

const MFA_TOKEN_MINUTES = 10;

export interface RevokeMetadata {
  tokenType?: 'access' | 'refresh' | 'password_reset' | 'portal_reset' | 'mfa' | 'alert' | 'token';
  userId?: string | null;
}

function hashTokenIdentifier(tokenOrId: string): string {
  return crypto.createHash('sha256').update(tokenOrId).digest('hex');
}

// Periodic cleanup of expired revocation records every 15 minutes
setInterval(() => {
  TokenService.cleanupExpiredRevocations().catch(() => {});
}, 15 * 60 * 1000).unref();

export class TokenService {
  /**
   * Generates a short-lived JWT Access Token (default 15m or configurable override)
   */
  static generateAccessToken(payload: JWTAccessPayload, expiresInOverride?: string): string {
    const signedPayload: JWTAccessPayload = {
      ...payload,
      tokenVersion: payload.tokenVersion ?? 1,
    };
    const options: SignOptions = {
      expiresIn: (expiresInOverride || config.jwtAccessExpiresIn || '15m') as any,
      algorithm: 'HS256',
    };
    return jwt.sign(signedPayload, config.jwtAccessSecret, options);
  }

  /**
   * Generates a long-lived JWT Refresh Token (7d) with unique tokenId and DB tokenVersion
   */
  static generateRefreshToken(userId: string, tokenVersion: number = 1): { token: string; tokenId: string } {
    const tokenId = crypto.randomUUID();
    const payload: JWTRefreshPayload = {
      userId,
      tokenId,
      tokenVersion,
    };
    const options: SignOptions = {
      expiresIn: (config.jwtRefreshExpiresIn as any) || '7d',
      algorithm: 'HS256',
    };
    const token = jwt.sign(payload, config.jwtRefreshSecret, options);
    return { token, tokenId };
  }

  /**
   * Verifies an access token (checks persistent revocation + signature + purpose)
   */
  static async verifyAccessToken(token: string): Promise<JWTAccessPayload> {
    try {
      if (await this.isRevoked(token)) {
        throw AppError.unauthorized('Token has been revoked', 'TOKEN_REVOKED');
      }
      const payload = jwt.verify(token, config.jwtAccessSecret) as JWTAccessPayload & { purpose?: string };
      // Prevent purpose confusion: password-reset tokens signed with the same secret must never act as session tokens
      if (payload.purpose) {
        throw AppError.unauthorized('Token purpose invalid for session authentication', 'TOKEN_INVALID_PURPOSE');
      }
      return payload;
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      if (err.name === 'TokenExpiredError') {
        throw AppError.unauthorized('Access token has expired', 'TOKEN_EXPIRED');
      }
      throw AppError.unauthorized('Invalid access token', 'TOKEN_INVALID');
    }
  }

  /**
   * Verifies a refresh token (checks persistent revocation of token & tokenId + signature)
   */
  static async verifyRefreshToken(token: string): Promise<JWTRefreshPayload> {
    try {
      const payload = jwt.verify(token, config.jwtRefreshSecret) as JWTRefreshPayload;
      // Both revocation lookups are independent -> run in a single round trip
      const [tokenRevoked, tokenIdRevoked] = await Promise.all([
        this.isRevoked(token),
        this.isRevoked(payload.tokenId),
      ]);
      if (tokenRevoked || tokenIdRevoked) {
        throw AppError.unauthorized('Refresh token has been revoked', 'REFRESH_TOKEN_REVOKED');
      }
      return payload;
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      if (err.name === 'TokenExpiredError') {
        throw AppError.unauthorized('Refresh token has expired. Please log in again.', 'REFRESH_TOKEN_EXPIRED');
      }
      throw AppError.unauthorized('Invalid refresh token', 'REFRESH_TOKEN_INVALID');
    }
  }

  /**
   * Generates a signed password reset token (1 hour expiry)
   */
  static generatePasswordResetToken(userId: string, email: string): string {
    return jwt.sign(
      { userId, email, purpose: 'PASSWORD_RESET' },
      config.jwtAccessSecret,
      { expiresIn: '1h', algorithm: 'HS256' }
    );
  }

  /**
   * Verifies a password reset token
   */
  static async verifyPasswordResetToken(token: string): Promise<{ userId: string; email: string }> {
    try {
      if (await this.isRevoked(token)) {
        throw AppError.badRequest('Password reset token has already been used', 'TOKEN_ALREADY_USED');
      }
      const decoded = jwt.verify(token, config.jwtAccessSecret) as any;
      if (decoded.purpose !== 'PASSWORD_RESET') {
        throw AppError.badRequest('Invalid token purpose', 'TOKEN_INVALID_PURPOSE');
      }
      return { userId: decoded.userId, email: decoded.email };
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      if (err.name === 'TokenExpiredError') {
        throw AppError.badRequest('Password reset token has expired. Please request a new one.', 'RESET_TOKEN_EXPIRED');
      }
      throw AppError.badRequest('Invalid password reset token', 'RESET_TOKEN_INVALID');
    }
  }

  /**
   * Proves that the password step of a sign-in is done. It opens nothing else:
   * verifyAccessToken refuses every token that carries a purpose.
   */
  static generateMfaToken(userId: string, tokenVersion: number, purpose: MfaPurpose): string {
    return jwt.sign({ userId, tokenVersion, purpose, jti: crypto.randomUUID() }, config.jwtAccessSecret, {
      expiresIn: `${MFA_TOKEN_MINUTES}m`,
      algorithm: 'HS256',
    });
  }

  static async verifyMfaToken(token: string, purpose: MfaPurpose): Promise<{ userId: string; tokenVersion: number }> {
    let decoded: any = null;
    try {
      decoded = jwt.verify(token, config.jwtAccessSecret);
    } catch {
      // Expired and invalid tokens get the same answer below
    }
    if (!decoded || decoded.purpose !== purpose || (await this.isRevoked(token))) {
      throw AppError.unauthorized('This sign-in has expired. Please enter your password again.', 'MFA_SIGN_IN_EXPIRED');
    }
    return { userId: decoded.userId, tokenVersion: decoded.tokenVersion };
  }

  /**
   * Marks a value as used. Returns false if it was used before, also when two requests arrive together.
   */
  static async consumeOnce(
    value: string,
    userId: string,
    ttlMs: number = MFA_TOKEN_MINUTES * 60 * 1000,
    tokenType: RevokeMetadata['tokenType'] = 'mfa'
  ): Promise<boolean> {
    try {
      await prisma.revokedToken.create({
        data: {
          tokenHash: hashTokenIdentifier(value),
          tokenType,
          userId,
          expiresAt: new Date(Date.now() + ttlMs),
        },
      });
      return true;
    } catch (err: any) {
      if (err?.code === 'P2002') return false;
      throw err;
    }
  }

  /**
   * Generates a signed client portal password/PIN reset token (1 hour expiry)
   */
  static generatePortalResetToken(clientId: string, email: string): string {
    return jwt.sign(
      { clientId, email, purpose: 'PORTAL_PASSWORD_RESET' },
      config.jwtAccessSecret,
      { expiresIn: '1h', algorithm: 'HS256' }
    );
  }

  /**
   * Verifies a client portal password/PIN reset token
   */
  static async verifyPortalResetToken(token: string): Promise<{ clientId: string; email: string }> {
    try {
      if (await this.isRevoked(token)) {
        throw AppError.badRequest('Portal reset token has already been used', 'PORTAL_RESET_TOKEN_USED');
      }
      const decoded = jwt.verify(token, config.jwtAccessSecret) as any;
      if (decoded.purpose !== 'PORTAL_PASSWORD_RESET') {
        throw AppError.badRequest('Invalid portal reset token purpose', 'PORTAL_RESET_TOKEN_INVALID');
      }
      return { clientId: decoded.clientId, email: decoded.email };
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      if (err.name === 'TokenExpiredError') {
        throw AppError.badRequest('Portal reset token has expired. Please request a new reset link.', 'PORTAL_RESET_TOKEN_EXPIRED');
      }
      throw AppError.badRequest('Invalid portal reset token', 'PORTAL_RESET_TOKEN_INVALID');
    }
  }

  /**
   * Persistently revokes a token or tokenId (stored as SHA-256 hash in MySQL)
   */
  static async revoke(
    tokenOrId: string,
    ttlMs: number = 7 * 24 * 60 * 60 * 1000,
    metadata: RevokeMetadata = {}
  ): Promise<void> {
    if (!tokenOrId) return;
    const tokenHash = hashTokenIdentifier(tokenOrId);
    const expiresAt = new Date(Date.now() + ttlMs);
    await prisma.revokedToken.upsert({
      where: { tokenHash },
      update: { expiresAt },
      create: {
        tokenHash,
        tokenType: metadata.tokenType || 'token',
        userId: metadata.userId || null,
        expiresAt,
      },
    });
    // Immediately reflect the revocation in-process so the token is rejected without waiting on a cache TTL
    cacheRevocation(tokenHash, true, expiresAt.getTime());
  }

  /**
   * Checks whether a token or tokenId is persistently revoked.
   * Fails closed on database errors.
   */
  static async isRevoked(tokenOrId: string): Promise<boolean> {
    if (!tokenOrId) return true;
    const tokenHash = hashTokenIdentifier(tokenOrId);

    const cached = getCachedRevocation(tokenHash);
    if (cached !== null) return cached;

    const entry = await prisma.revokedToken.findUnique({
      where: { tokenHash },
      select: { expiresAt: true },
    });
    const expiresAtMs = entry ? entry.expiresAt.getTime() : undefined;
    const revoked = expiresAtMs !== undefined ? expiresAtMs >= Date.now() : false;
    cacheRevocation(tokenHash, revoked, expiresAtMs);
    return revoked;
  }

  /**
   * Removes only expired revocation entries without deleting active revocations.
   */
  static async cleanupExpiredRevocations(): Promise<number> {
    const result = await prisma.revokedToken.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
    pruneExpiredRevocations();
    return result.count;
  }
}

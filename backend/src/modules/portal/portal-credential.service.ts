/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Independent Client Portal Credential Vault & Lockout Manager
 *
 * Uses bcrypt hashing + AES-256-GCM encrypted server-side credential store
 * so existing database schemas remain safe while enforcing strict PIN/password verification.
 */

import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { AppError } from '../../errors/AppError.js';
import { CredentialVaultService } from '../integrations/credential-vault.service.js';

interface ClientCredentialRecord {
  clientId: string;
  passwordHash: string;
  failedAttempts: number;
  lockedUntil?: string | null;
  updatedAt: string;
}

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const BCRYPT_ROUNDS = 12;

export class PortalCredentialService {
  private static cache: Record<string, ClientCredentialRecord> | null = null;
  private static cachePath: string | null = null;

  private static getLegacyVaultPath(): string | null {
    const candidates = [
      path.resolve(process.cwd(), 'backend', 'storage', 'portal_credentials.enc.json'),
      path.resolve(process.cwd(), 'storage', 'portal_credentials.enc.json'),
    ];
    return candidates.find((p) => fs.existsSync(p)) || null;
  }

  private static getVaultPath(): string {
    if (process.env.STORAGE_ROOT && process.env.STORAGE_ROOT.trim()) {
      const rootDir = path.resolve(process.env.STORAGE_ROOT.trim());
      if (!fs.existsSync(rootDir)) {
        fs.mkdirSync(rootDir, { recursive: true });
      }
      return path.resolve(rootDir, 'portal_credentials.enc.json');
    }

    const candidates = [
      path.resolve(process.cwd(), 'backend', 'storage'),
      path.resolve(process.cwd(), 'storage'),
    ];
    let dir = candidates.find((p) => fs.existsSync(p));
    if (!dir) {
      dir = candidates[0];
      fs.mkdirSync(dir, { recursive: true });
    }
    return path.resolve(dir, 'portal_credentials.enc.json');
  }

  static clearCache(): void {
    this.cache = null;
    this.cachePath = null;
  }

  private static loadStore(): Record<string, ClientCredentialRecord> {
    const vaultPath = this.getVaultPath();
    if (this.cache && this.cachePath === vaultPath) return this.cache;
    const legacyPath = this.getLegacyVaultPath();
    const fallbackPath = legacyPath && legacyPath !== vaultPath ? legacyPath : null;
    try {
      this.cache = CredentialVaultService.readEncryptedFile<Record<string, ClientCredentialRecord>>(
        vaultPath,
        fallbackPath,
        {}
      );
      this.cachePath = vaultPath;
      return this.cache || {};
    } catch (err: any) {
      if (fs.existsSync(vaultPath) || (fallbackPath && fs.existsSync(fallbackPath))) {
        // Fail closed so a bad key or read error never overwrites all stored client credentials with {}
        throw new AppError(
          `Unable to decrypt client portal credential vault: ${err?.message || 'Vault error'}`,
          500,
          'PORTAL_VAULT_DECRYPTION_FAILED'
        );
      }
      this.cache = {};
      this.cachePath = vaultPath;
      return this.cache;
    }
  }

  private static saveStore(store: Record<string, ClientCredentialRecord>): void {
    const vaultPath = this.getVaultPath();
    this.cache = store;
    this.cachePath = vaultPath;
    CredentialVaultService.writeEncryptedFile(vaultPath, store);
  }

  static validateCredentialStrength(rawPinOrPassword: string): void {
    if (!rawPinOrPassword || typeof rawPinOrPassword !== 'string' || rawPinOrPassword.trim().length < 6) {
      throw AppError.badRequest(
        'Portal access code / password must be at least 6 characters.',
        'WEAK_PORTAL_CREDENTIAL'
      );
    }
  }

  static async setClientCredential(clientId: string, rawPinOrPassword: string): Promise<void> {
    this.validateCredentialStrength(rawPinOrPassword);
    const passwordHash = await bcrypt.hash(rawPinOrPassword.trim(), BCRYPT_ROUNDS);
    const store = this.loadStore();
    store[clientId] = {
      clientId,
      passwordHash,
      failedAttempts: 0,
      lockedUntil: null,
      updatedAt: new Date().toISOString(),
    };
    this.saveStore(store);
  }

  static hasCredential(clientId: string): boolean {
    const store = this.loadStore();
    return Boolean(store[clientId]?.passwordHash);
  }

  /** Changes every time the password is set. A session carries the value it was opened with. */
  static credentialVersion(clientId: string): number {
    const changedAt = Date.parse(this.loadStore()[clientId]?.updatedAt || '');
    return Number.isNaN(changedAt) ? 0 : changedAt;
  }

  static async verifyClientCredential(clientId: string, rawPinOrPassword?: string): Promise<void> {
    if (!rawPinOrPassword || !rawPinOrPassword.trim()) {
      throw AppError.unauthorized('Portal password or access code is required.', 'ACCESS_CODE_REQUIRED');
    }

    const store = this.loadStore();
    const record = store[clientId];

    if (!record || !record.passwordHash) {
      throw AppError.unauthorized(
        'Portal access PIN/password has not been activated for this account. Request a setup link or contact your attorney.',
        'PORTAL_CREDENTIAL_NOT_PROVISIONED'
      );
    }

    if (record.lockedUntil) {
      const lockExpiry = new Date(record.lockedUntil).getTime();
      if (lockExpiry > Date.now()) {
        throw new AppError(
          'Client portal account temporarily locked due to repeated failed login attempts. Try again later.',
          429,
          'PORTAL_ACCOUNT_LOCKED'
        );
      }
      record.lockedUntil = null;
      record.failedAttempts = 0;
    }

    const matches = await bcrypt.compare(rawPinOrPassword.trim(), record.passwordHash);
    if (!matches) {
      record.failedAttempts = (record.failedAttempts || 0) + 1;
      if (record.failedAttempts >= MAX_FAILED_ATTEMPTS) {
        record.lockedUntil = new Date(Date.now() + LOCKOUT_MS).toISOString();
      }
      store[clientId] = record;
      this.saveStore(store);
      throw AppError.unauthorized('Invalid email or portal access code/password.', 'INVALID_PORTAL_CREDENTIALS');
    }

    if (record.failedAttempts > 0 || record.lockedUntil) {
      record.failedAttempts = 0;
      record.lockedUntil = null;
      store[clientId] = record;
      this.saveStore(store);
    }
  }
}

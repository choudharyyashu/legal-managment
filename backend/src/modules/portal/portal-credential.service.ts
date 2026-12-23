/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Independent Client Portal Credential Vault & Lockout Manager
 *
 * Passwords are bcrypt hashes in the portal_credentials table, so they are backed up with the database and shared by
 * every server. Before that table exists they stay in the older AES-256-GCM encrypted file. A client whose password is
 * only in the file is copied to the table the first time it is needed; the file itself is left as it was.
 */

import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { isMissingStructure } from '../../utils/late-columns.js';
import { CredentialVaultService } from '../integrations/credential-vault.service.js';

interface ClientCredentialRecord {
  clientId: string;
  passwordHash: string;
  failedAttempts: number;
  lockedUntil?: string | null;
  /** When the password was set. */
  updatedAt: string;
}

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const BCRYPT_ROUNDS = 12;

/** The older store: one encrypted file. */
class CredentialFile {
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

  private static load(): Record<string, ClientCredentialRecord> {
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

  static get(clientId: string): ClientCredentialRecord | null {
    return this.load()[clientId] || null;
  }

  static put(record: ClientCredentialRecord): void {
    const store = this.load();
    store[record.clientId] = record;
    const vaultPath = this.getVaultPath();
    this.cache = store;
    this.cachePath = vaultPath;
    CredentialVaultService.writeEncryptedFile(vaultPath, store);
  }
}

export class PortalCredentialService {
  static clearCache(): void {
    CredentialFile.clearCache();
  }

  /** Runs against the table, or against the file when the table does not exist yet. */
  private static async withStore<T>(onTable: (table: typeof prisma.portalCredential) => Promise<T>, onFile: () => T): Promise<T> {
    const table = (prisma as any).portalCredential;
    if (!table) return onFile();
    try {
      return await onTable(table);
    } catch (err) {
      if (isMissingStructure(err)) return onFile();
      throw err;
    }
  }

  private static load(clientId: string): Promise<ClientCredentialRecord | null> {
    return this.withStore(
      async (table) => {
        let row = await table.findUnique({ where: { clientId } });
        const old = row ? null : CredentialFile.get(clientId);
        if (old?.passwordHash) {
          await table.createMany({
            data: {
              clientId,
              passwordHash: old.passwordHash,
              failedAttempts: old.failedAttempts || 0,
              lockedUntil: old.lockedUntil ? new Date(old.lockedUntil) : null,
              passwordSetAt: new Date(old.updatedAt),
            },
            skipDuplicates: true,
          });
          row = await table.findUnique({ where: { clientId } });
        }
        return row
          ? {
              clientId,
              passwordHash: row.passwordHash,
              failedAttempts: row.failedAttempts,
              lockedUntil: row.lockedUntil?.toISOString() || null,
              updatedAt: row.passwordSetAt.toISOString(),
            }
          : null;
      },
      () => CredentialFile.get(clientId)
    );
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
    const passwordSetAt = new Date();
    await this.withStore(
      async (table) => {
        const data = { passwordHash, passwordSetAt, failedAttempts: 0, lockedUntil: null };
        await table.upsert({ where: { clientId }, create: { clientId, ...data }, update: data });
      },
      () => CredentialFile.put({ clientId, passwordHash, failedAttempts: 0, lockedUntil: null, updatedAt: passwordSetAt.toISOString() })
    );
  }

  static async hasCredential(clientId: string): Promise<boolean> {
    return Boolean((await this.load(clientId))?.passwordHash);
  }

  /** Changes every time the password is set. A session carries the value it was opened with. */
  static async credentialVersion(clientId: string): Promise<number> {
    const changedAt = Date.parse((await this.load(clientId))?.updatedAt || '');
    return Number.isNaN(changedAt) ? 0 : changedAt;
  }

  private static async countFailure(record: ClientCredentialRecord): Promise<void> {
    const lockUntil = () => new Date(Date.now() + LOCKOUT_MS);
    await this.withStore(
      async (table) => {
        // Counted by the database, so guesses sent at the same moment are all counted.
        const { failedAttempts } = await table.update({
          where: { clientId: record.clientId },
          data: { failedAttempts: { increment: 1 } },
          select: { failedAttempts: true },
        });
        if (failedAttempts >= MAX_FAILED_ATTEMPTS) {
          await table.update({ where: { clientId: record.clientId }, data: { lockedUntil: lockUntil() } });
        }
      },
      () => {
        const failedAttempts = (record.failedAttempts || 0) + 1;
        const lockedUntil = failedAttempts >= MAX_FAILED_ATTEMPTS ? lockUntil().toISOString() : record.lockedUntil;
        CredentialFile.put({ ...record, failedAttempts, lockedUntil });
      }
    );
  }

  private static async clearFailures(record: ClientCredentialRecord): Promise<void> {
    await this.withStore(
      async (table) => {
        await table.update({ where: { clientId: record.clientId }, data: { failedAttempts: 0, lockedUntil: null } });
      },
      () => CredentialFile.put({ ...record, failedAttempts: 0, lockedUntil: null })
    );
  }

  static async verifyClientCredential(clientId: string, rawPinOrPassword?: string): Promise<void> {
    if (!rawPinOrPassword || !rawPinOrPassword.trim()) {
      throw AppError.unauthorized('Portal password or access code is required.', 'ACCESS_CODE_REQUIRED');
    }

    let record = await this.load(clientId);
    if (!record || !record.passwordHash) {
      throw AppError.unauthorized(
        'Portal access PIN/password has not been activated for this account. Request a setup link or contact your attorney.',
        'PORTAL_CREDENTIAL_NOT_PROVISIONED'
      );
    }

    if (record.lockedUntil) {
      if (new Date(record.lockedUntil).getTime() > Date.now()) {
        throw new AppError(
          'Client portal account temporarily locked due to repeated failed login attempts. Try again later.',
          429,
          'PORTAL_ACCOUNT_LOCKED'
        );
      }
      await this.clearFailures(record);
      record = { ...record, failedAttempts: 0, lockedUntil: null };
    }

    const matches = await bcrypt.compare(rawPinOrPassword.trim(), record.passwordHash);
    if (!matches) {
      await this.countFailure(record);
      throw AppError.unauthorized('Invalid email or portal access code/password.', 'INVALID_PORTAL_CREDENTIALS');
    }
    if (record.failedAttempts > 0) await this.clearFailures(record);
  }
}

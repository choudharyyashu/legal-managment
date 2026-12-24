/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Server-Side Encrypted Credential Vault (AES-256-GCM)
 *
 * Encrypts sensitive provider credentials and OAuth tokens at rest
 * using a key derived from INTEGRATIONS_ENCRYPTION_KEY (or JWT secret fallback in dev/test).
 */

import crypto from 'crypto';
import fs from 'fs';
import { config } from '../../config/env.js';

interface EncryptedEnvelope {
  __encrypted: true;
  version: 1;
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  ciphertext: string;
  updatedAt: string;
}

export class CredentialVaultService {
  private static deriveKey(): Buffer {
    const rawKey = config.integrationsEncryptionKey;
    if (config.isProduction && (!rawKey || rawKey.length < 16)) {
      throw new Error(
        'INTEGRATIONS_VAULT_ERROR: INTEGRATIONS_ENCRYPTION_KEY (>= 16 chars) is required in production for credential storage.'
      );
    }
    const seed = rawKey && rawKey.length >= 16 ? rawKey : `${config.jwtAccessSecret}:hb-credential-vault-v1`;
    return crypto.createHash('sha256').update(seed, 'utf8').digest();
  }

  /** The key of the backup files. They cannot be read without INTEGRATIONS_ENCRYPTION_KEY of the server that made them. */
  static backupKey(): Buffer {
    return this.deriveKey();
  }

  static encryptJson<T>(data: T): EncryptedEnvelope {
    const key = this.deriveKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const plaintext = JSON.stringify(data);
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();

    return {
      __encrypted: true,
      version: 1,
      alg: 'aes-256-gcm',
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ciphertext: ciphertext.toString('base64'),
      updatedAt: new Date().toISOString(),
    };
  }

  static decryptJson<T>(rawContent: string, fallback: T): T {
    if (!rawContent || !rawContent.trim()) return fallback;
    const parsed = JSON.parse(rawContent);

    if (parsed && parsed.__encrypted === true && parsed.alg === 'aes-256-gcm') {
      const key = this.deriveKey();
      const iv = Buffer.from(parsed.iv, 'base64');
      const tag = Buffer.from(parsed.tag, 'base64');
      const ciphertext = Buffer.from(parsed.ciphertext, 'base64');
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
      return JSON.parse(plaintext) as T;
    }

    // Legacy plaintext JSON support for seamless non-destructive read
    return parsed as T;
  }

  static readEncryptedFile<T>(filePath: string, legacyFilePath: string | null, fallback: T): T {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf8');
      return this.decryptJson<T>(raw, fallback);
    }
    if (legacyFilePath && fs.existsSync(legacyFilePath)) {
      const raw = fs.readFileSync(legacyFilePath, 'utf8');
      return this.decryptJson<T>(raw, fallback);
    }
    return fallback;
  }

  static writeEncryptedFile<T>(filePath: string, data: T): void {
    const envelope = this.encryptJson(data);
    fs.writeFileSync(filePath, JSON.stringify(envelope, null, 2), { encoding: 'utf8', mode: 0o600 });
  }

  static maskIdentifier(value?: string | null, visibleSuffixLength = 4): string | null {
    if (!value) return null;
    const trimmed = String(value).trim();
    if (!trimmed) return null;
    if (trimmed.length <= visibleSuffixLength) return '****';
    return `***${trimmed.slice(-visibleSuffixLength)}`;
  }
}

/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Encrypted OAuth Token, Mapping & Sync Log Vault
 *
 * Persists OAuth refresh/access tokens, external entity mappings (e.g., CalendarEvent -> Outlook Event ID,
 * Document -> SharePoint/Dropbox File ID), and sync audit state in AES-256-GCM encrypted storage.
 */

import fs from 'fs';
import path from 'path';
import { CredentialVaultService } from './credential-vault.service.js';

export interface OAuthTokenRecord {
  providerId: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt?: string;
  scopes?: string[];
  updatedAt: string;
}

export interface SyncLogEntry {
  id: string;
  providerId: string;
  operation: string;
  status: 'SUCCESS' | 'BLOCKED' | 'ERROR';
  matterId?: string | null;
  externalId?: string | null;
  details: string;
  timestamp: string;
}

interface TokenVaultData {
  tokens: Record<string, OAuthTokenRecord>;
  calendarMappings: Record<string, { outlookEventId: string; mailboxEmail: string; updatedAt: string }>;
  documentMappings: Record<string, { provider: string; externalId: string; folderPath: string; lastRev?: string; updatedAt: string }>;
  syncLogs: SyncLogEntry[];
}

const DEFAULT_DATA: TokenVaultData = {
  tokens: {},
  calendarMappings: {},
  documentMappings: {},
  syncLogs: [],
};

export class OAuthTokenVaultService {
  private static cache: TokenVaultData | null = null;

  private static getPath(): string {
    const candidates = [
      path.resolve(process.cwd(), 'backend', 'storage'),
      path.resolve(process.cwd(), 'storage'),
    ];
    let dir = candidates.find((p) => fs.existsSync(p));
    if (!dir) {
      dir = candidates[0];
      fs.mkdirSync(dir, { recursive: true });
    }
    return path.resolve(dir, 'oauth_tokens.enc.json');
  }

  private static load(): TokenVaultData {
    if (this.cache) return this.cache;
    const vaultPath = this.getPath();
    try {
      const data = CredentialVaultService.readEncryptedFile<TokenVaultData>(vaultPath, null, DEFAULT_DATA);
      this.cache = {
        tokens: data?.tokens || {},
        calendarMappings: data?.calendarMappings || {},
        documentMappings: data?.documentMappings || {},
        syncLogs: Array.isArray(data?.syncLogs) ? data.syncLogs : [],
      };
      return this.cache;
    } catch (err: any) {
      if (fs.existsSync(vaultPath)) {
        // Fail closed so decryption errors do not wipe saved OAuth tokens & 1:1 calendar/doc mappings
        throw new Error(`OAUTH_VAULT_DECRYPTION_FAILED: ${err?.message || 'Unable to decrypt OAuth vault'}`);
      }
      this.cache = { ...DEFAULT_DATA };
      return this.cache;
    }
  }

  private static save(data: TokenVaultData): void {
    this.cache = data;
    CredentialVaultService.writeEncryptedFile(this.getPath(), data);
  }

  static getToken(providerId: string): OAuthTokenRecord | null {
    return this.load().tokens[providerId] || null;
  }

  static saveToken(record: OAuthTokenRecord): void {
    const data = this.load();
    data.tokens[record.providerId] = { ...record, updatedAt: new Date().toISOString() };
    this.save(data);
  }

  static clearToken(providerId: string): void {
    const data = this.load();
    delete data.tokens[providerId];
    this.save(data);
  }

  static getCalendarMapping(localEventId: string) {
    return this.load().calendarMappings[localEventId] || null;
  }

  static setCalendarMapping(localEventId: string, outlookEventId: string, mailboxEmail: string): void {
    const data = this.load();
    data.calendarMappings[localEventId] = {
      outlookEventId,
      mailboxEmail,
      updatedAt: new Date().toISOString(),
    };
    this.save(data);
  }

  static getDocumentMapping(key: string) {
    return this.load().documentMappings[key] || null;
  }

  static setDocumentMapping(
    key: string,
    mapping: { provider: string; externalId: string; folderPath: string; lastRev?: string }
  ): void {
    const data = this.load();
    data.documentMappings[key] = { ...mapping, updatedAt: new Date().toISOString() };
    this.save(data);
  }

  static appendSyncLog(entry: Omit<SyncLogEntry, 'id' | 'timestamp'>): void {
    const data = this.load();
    data.syncLogs.unshift({
      ...entry,
      id: `sync-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      timestamp: new Date().toISOString(),
    });
    if (data.syncLogs.length > 200) {
      data.syncLogs = data.syncLogs.slice(0, 200);
    }
    this.save(data);
  }

  static getSyncLogs(providerId?: string): SyncLogEntry[] {
    const logs = this.load().syncLogs;
    return providerId ? logs.filter((l) => l.providerId === providerId) : logs;
  }
}

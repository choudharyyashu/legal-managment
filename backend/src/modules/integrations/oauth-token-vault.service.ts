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

export interface OAuthPendingStateRecord {
  provider: string;
  redirectUri: string;
  codeVerifier?: string;
  expiresAt: number;
  createdAt: string;
}

export interface WebhookSubscriptionRecord {
  id: string;
  providerId: string;
  resource: string;
  notificationUrl: string;
  clientState?: string;
  expiresAt: string;
  updatedAt: string;
}

interface TokenVaultData {
  tokens: Record<string, OAuthTokenRecord>;
  calendarMappings: Record<string, { outlookEventId: string; mailboxEmail: string; updatedAt: string }>;
  documentMappings: Record<string, { provider: string; externalId: string; folderPath: string; lastRev?: string; updatedAt: string }>;
  syncLogs: SyncLogEntry[];
  pendingOAuthStates?: Record<string, OAuthPendingStateRecord>;
  webhookSubscriptions?: Record<string, WebhookSubscriptionRecord>;
  processedWebhookEvents?: Record<string, string>;
}

const DEFAULT_DATA: TokenVaultData = {
  tokens: {},
  calendarMappings: {},
  documentMappings: {},
  syncLogs: [],
  pendingOAuthStates: {},
  webhookSubscriptions: {},
  processedWebhookEvents: {},
};

export class OAuthTokenVaultService {
  private static cache: TokenVaultData | null = null;
  private static cachePath: string | null = null;

  private static getPath(): string {
    if (process.env.STORAGE_ROOT && process.env.STORAGE_ROOT.trim()) {
      const configuredDir = path.resolve(process.env.STORAGE_ROOT.trim());
      if (!fs.existsSync(configuredDir)) {
        fs.mkdirSync(configuredDir, { recursive: true });
      }
      return path.resolve(configuredDir, 'oauth_tokens.enc.json');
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
    return path.resolve(dir, 'oauth_tokens.enc.json');
  }

  private static load(): TokenVaultData {
    const vaultPath = this.getPath();
    if (this.cache && this.cachePath === vaultPath) return this.cache;
    try {
      const data = CredentialVaultService.readEncryptedFile<TokenVaultData>(vaultPath, null, DEFAULT_DATA);
      this.cache = {
        tokens: data?.tokens || {},
        calendarMappings: data?.calendarMappings || {},
        documentMappings: data?.documentMappings || {},
        syncLogs: Array.isArray(data?.syncLogs) ? data.syncLogs : [],
        pendingOAuthStates: data?.pendingOAuthStates || {},
        webhookSubscriptions: data?.webhookSubscriptions || {},
        processedWebhookEvents: data?.processedWebhookEvents || {},
      };
      this.cachePath = vaultPath;
      return this.cache;
    } catch (err: any) {
      if (fs.existsSync(vaultPath)) {
        // Fail closed so decryption errors do not wipe saved OAuth tokens & 1:1 calendar/doc mappings
        throw new Error(`OAUTH_VAULT_DECRYPTION_FAILED: ${err?.message || 'Unable to decrypt OAuth vault'}`);
      }
      this.cache = { ...DEFAULT_DATA };
      this.cachePath = vaultPath;
      return this.cache;
    }
  }

  private static save(data: TokenVaultData): void {
    const vaultPath = this.getPath();
    this.cache = data;
    this.cachePath = vaultPath;
    CredentialVaultService.writeEncryptedFile(vaultPath, data);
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

  static savePendingOAuthState(
    state: string,
    record: Omit<OAuthPendingStateRecord, 'createdAt'>
  ): void {
    const data = this.load();
    const now = Date.now();
    const pending: Record<string, OAuthPendingStateRecord> = {};
    for (const [key, val] of Object.entries(data.pendingOAuthStates || {})) {
      if (val && typeof val.expiresAt === 'number' && val.expiresAt > now) {
        pending[key] = val;
      }
    }
    pending[state] = { ...record, createdAt: new Date(now).toISOString() };
    data.pendingOAuthStates = pending;
    this.save(data);
  }

  static consumePendingOAuthState(state: string): OAuthPendingStateRecord | null {
    const data = this.load();
    const pending = data.pendingOAuthStates || {};
    const record = pending[state] || null;
    if (record) {
      delete pending[state];
      data.pendingOAuthStates = pending;
      this.save(data);
    }
    if (!record || record.expiresAt < Date.now()) {
      return null;
    }
    return record;
  }

  static getWebhookSubscription(providerId: string): WebhookSubscriptionRecord | null {
    return (this.load().webhookSubscriptions || {})[providerId] || null;
  }

  static clearProviderState(providerId: string): void {
    const data = this.load();
    let changed = false;
    if (data.webhookSubscriptions && data.webhookSubscriptions[providerId]) {
      delete data.webhookSubscriptions[providerId];
      changed = true;
    }
    if (data.documentMappings) {
      for (const [key, mapping] of Object.entries(data.documentMappings)) {
        if (mapping?.provider === providerId) {
          delete data.documentMappings[key];
          changed = true;
        }
      }
    }
    if (changed) {
      this.save(data);
    }
  }

  static saveWebhookSubscription(record: Omit<WebhookSubscriptionRecord, 'updatedAt'>): void {
    const data = this.load();
    data.webhookSubscriptions = data.webhookSubscriptions || {};
    data.webhookSubscriptions[record.providerId] = {
      ...record,
      updatedAt: new Date().toISOString(),
    };
    this.save(data);
  }

  static hasProcessedWebhookEvent(eventKey: string): boolean {
    const events = this.load().processedWebhookEvents || {};
    return Boolean(events[eventKey]);
  }

  static markWebhookEventProcessed(eventKey: string): void {
    const data = this.load();
    const events = data.processedWebhookEvents || {};
    events[eventKey] = new Date().toISOString();
    const keys = Object.keys(events);
    if (keys.length > 1000) {
      for (const oldKey of keys.slice(0, keys.length - 1000)) {
        delete events[oldKey];
      }
    }
    data.processedWebhookEvents = events;
    this.save(data);
  }
}

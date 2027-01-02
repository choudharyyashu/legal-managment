/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * External Integrations Backend Service (F05)
 * Secure, Server-Side Credential Management & Live Upstream Verification
 */

import fs from 'fs';
import path from 'path';
import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { CredentialVaultService } from './credential-vault.service.js';
import { OAuthTokenVaultService } from './oauth-token-vault.service.js';
import { fetchWithRetry } from './http-retry.js';
import { accountProblem, lawPayError, lawPayGet } from './lawpay-client.js';
import {
  IntegrationProviderId,
  IntegrationStatusCode,
  IntegrationSummary,
  TestConnectionResult,
  UnifiedIntegrationUiStatus,
} from './integrations.types.js';

export class IntegrationsService {
  private static configCache: Record<string, Record<string, string>> | null = null;
  private static configCachePath: string | null = null;

  public static getStorageDir(): string {
    if (process.env.STORAGE_ROOT && process.env.STORAGE_ROOT.trim()) {
      const configured = path.resolve(process.env.STORAGE_ROOT.trim());
      if (!fs.existsSync(configured)) {
        fs.mkdirSync(configured, { recursive: true });
      }
      return configured;
    }
    const candidates = [
      path.resolve(process.cwd(), 'backend', 'storage'),
      path.resolve(process.cwd(), 'storage'),
    ];
    let chosen = candidates.find((p) => fs.existsSync(p));
    if (!chosen) {
      chosen = candidates[0];
      fs.mkdirSync(chosen, { recursive: true });
    }
    return chosen;
  }

  private static getEncryptedStoragePath(): string {
    return path.resolve(this.getStorageDir(), 'integrations_config.enc.json');
  }

  private static getLegacyStoragePath(): string {
    return path.resolve(this.getStorageDir(), 'integrations_config.json');
  }

  public static loadSavedConfigurations(): Record<string, Record<string, string>> {
    const encPath = this.getEncryptedStoragePath();
    if (this.configCache && this.configCachePath === encPath) return this.configCache;

    const legacyPath = this.getLegacyStoragePath();
    const hasPersistedVault = fs.existsSync(encPath) || (legacyPath && fs.existsSync(legacyPath));
    try {
      const loaded = CredentialVaultService.readEncryptedFile<Record<string, Record<string, string>>>(
        encPath,
        legacyPath,
        {}
      );
      this.configCache = loaded || {};
      this.configCachePath = encPath;
      this.applyToProcessEnv(this.configCache);
      return this.configCache;
    } catch (err) {
      const safeReason = err instanceof Error ? err.message : 'Unknown vault error';
      console.error('[IntegrationsService] Failed to load encrypted integration vault:', safeReason);
      if (hasPersistedVault) {
        this.configCache = null;
        this.configCachePath = null;
        throw new AppError(
          'Failed to decrypt integration configuration vault. Existing configuration was preserved.',
          500,
          'INTEGRATION_VAULT_DECRYPTION_FAILED'
        );
      }
    }

    this.configCache = {};
    this.configCachePath = encPath;
    return this.configCache;
  }

  private static applyToProcessEnv(configs: Record<string, Record<string, string>>) {
    for (const [providerId, creds] of Object.entries(configs)) {
      if (!creds) continue;
      switch (providerId) {
        case 'twilio':
          if (creds.accountSid) process.env.TWILIO_ACCOUNT_SID = creds.accountSid;
          if (creds.authToken) process.env.TWILIO_AUTH_TOKEN = creds.authToken;
          if (creds.phone || creds.phoneNumber) process.env.TWILIO_PHONE_NUMBER = creds.phone || creds.phoneNumber;
          break;
        case 'm365':
          if (creds.tenantId) process.env.AZURE_TENANT_ID = creds.tenantId;
          if (creds.clientId) process.env.AZURE_CLIENT_ID = creds.clientId;
          if (creds.clientSecret) process.env.AZURE_CLIENT_SECRET = creds.clientSecret;
          if (creds.mailboxEmail) process.env.AZURE_MAILBOX_EMAIL = creds.mailboxEmail;
          if (creds.webhookSecret) process.env.M365_WEBHOOK_SECRET = creds.webhookSecret;
          break;
        case 'onedrive':
          if (creds.tenantId) process.env.SHAREPOINT_TENANT_ID = creds.tenantId;
          if (creds.siteUrl) process.env.SHAREPOINT_SITE_URL = creds.siteUrl;
          if (creds.documentLibrary) process.env.SHAREPOINT_DOCUMENT_LIBRARY = creds.documentLibrary;
          if (creds.clientId) process.env.SHAREPOINT_CLIENT_ID = creds.clientId;
          if (creds.clientSecret) process.env.SHAREPOINT_CLIENT_SECRET = creds.clientSecret;
          break;
        case 'dropbox':
          if (creds.accessToken) process.env.DROPBOX_ACCESS_TOKEN = creds.accessToken;
          if (creds.refreshToken) process.env.DROPBOX_REFRESH_TOKEN = creds.refreshToken;
          if (creds.appKey) process.env.DROPBOX_APP_KEY = creds.appKey;
          if (creds.appSecret) process.env.DROPBOX_APP_SECRET = creds.appSecret;
          if (creds.rootFolder) process.env.DROPBOX_ROOT_FOLDER = creds.rootFolder;
          break;
        case 'docusign':
          if (creds.integrationKey) process.env.DOCUSIGN_INTEGRATION_KEY = creds.integrationKey;
          if (creds.accountId) process.env.DOCUSIGN_ACCOUNT_ID = creds.accountId;
          if (creds.secretKey) process.env.DOCUSIGN_SECRET_KEY = creds.secretKey;
          if (creds.connectHmacKey) process.env.DOCUSIGN_CONNECT_HMAC_KEY = creds.connectHmacKey;
          if (creds.environment) process.env.DOCUSIGN_ENV = creds.environment;
          break;
        case 'lawpay':
          if (creds.secretKey) process.env.LAWPAY_SECRET_KEY = creds.secretKey;
          if (creds.publicKey) process.env.LAWPAY_PUBLIC_KEY = creds.publicKey;
          if (creds.merchantId) process.env.LAWPAY_MERCHANT_ID = creds.merchantId;
          if (creds.trustAccountId) process.env.LAWPAY_TRUST_ACCOUNT_ID = creds.trustAccountId;
          if (creds.operatingAccountId) process.env.LAWPAY_OPERATING_ACCOUNT_ID = creds.operatingAccountId;
          if (creds.webhookSecret) process.env.LAWPAY_WEBHOOK_SECRET = creds.webhookSecret;
          if (creds.environment) process.env.LAWPAY_ENV = creds.environment;
          break;
        case 'cosmolex':
          if (creds.apiKey) process.env.COSMOLEX_API_KEY = creds.apiKey;
          if (creds.accountNumber) process.env.COSMOLEX_FIRM_ID = creds.accountNumber;
          if (creds.apiBaseUrl) process.env.COSMOLEX_API_BASE_URL = creds.apiBaseUrl;
          if (creds.environment) process.env.COSMOLEX_ENV = creds.environment;
          break;
        case 'judicialink':
          if (creds.apiKey) process.env.JUDICIALINK_API_KEY = creds.apiKey;
          if (creds.firmCode) process.env.JUDICIALINK_FIRM_CODE = creds.firmCode;
          if (creds.stageUrl) process.env.JUDICIALINK_STAGE_URL = creds.stageUrl;
          if (creds.environment) process.env.JUDICIALINK_ENV = creds.environment;
          break;
        case 'timing':
          if (creds.apiToken) process.env.TIMING_API_TOKEN = creds.apiToken;
          if (creds.teamId) process.env.TIMING_TEAM_ID = creds.teamId;
          break;
      }
    }
  }

  /**
   * Persists provider credentials with AES-256-GCM encryption at rest and updates runtime environment.
   */
  public static async saveConfiguration(
    providerId: IntegrationProviderId,
    credentials: Record<string, any>,
    user?: any
  ): Promise<{ success: boolean; message: string; status: IntegrationSummary }> {
    const saved = this.loadSavedConfigurations();
    const cleanedCreds: Record<string, any> = {};
    for (const [k, v] of Object.entries(credentials || {})) {
      if (v !== undefined && v !== null && v !== '') {
        cleanedCreds[k] = v;
      }
    }
    saved[providerId] = { ...(saved[providerId] || {}), ...cleanedCreds };
    this.configCache = saved;

    CredentialVaultService.writeEncryptedFile(this.getEncryptedStoragePath(), saved);

    this.applyToProcessEnv(saved);

    // Record audit trail if user context available
    if (user?.id) {
      try {
        await prisma.auditLog.create({
          data: {
            userId: user.id,
            userName: user.name || 'User',
            userRole: user.role || 'super_admin',
            action: 'INTEGRATION_CONFIG_UPDATED',
            resourceType: 'INTEGRATION',
            resourceId: providerId,
            details: {
              providerId,
              updatedFields: Object.keys(credentials).filter((k) => !k.toLowerCase().includes('secret') && !k.toLowerCase().includes('token') && !k.toLowerCase().includes('key')),
              updatedAt: new Date().toISOString(),
            } as any,
          },
        });
      } catch (e) {
        console.warn('[IntegrationsService] Audit log write skipped:', e);
      }
    }

    const all = this.getStatuses();
    const current = all.find((i) => i.id === providerId) || all[0];

    return {
      success: true,
      message: `${current.name} configuration saved securely. Live connection updated.`,
      status: current,
    };
  }

  private static evaluateOAuthStatus(
    providerId: 'm365' | 'onedrive' | 'dropbox' | 'docusign',
    hasClientCreds: boolean,
    fallbackToken?: string
  ): {
    status: IntegrationStatusCode;
    uiStatus: UnifiedIntegrationUiStatus;
    oauthConnected: boolean;
  } {
    const tok =
      OAuthTokenVaultService.getToken(providerId) ||
      (providerId === 'onedrive' ? OAuthTokenVaultService.getToken('m365') : null);

    if (tok?.accessToken) {
      const isExpired = Boolean(
        tok.expiresAt && new Date(tok.expiresAt).getTime() <= Date.now() && !tok.refreshToken
      );
      if (isExpired) {
        return { status: 'TOKEN_EXPIRED', uiStatus: 'Expired', oauthConnected: false };
      }
      return { status: 'CONNECTED', uiStatus: 'Connected', oauthConnected: true };
    }

    if (fallbackToken) {
      return { status: 'CONNECTED', uiStatus: 'Connected', oauthConnected: true };
    }

    if (hasClientCreds) {
      return { status: 'AWAITING_CREDENTIALS', uiStatus: 'Authorization Required', oauthConnected: false };
    }

    return { status: 'NOT_CONFIGURED', uiStatus: 'Not Configured', oauthConnected: false };
  }

  /**
   * Returns authoritative status of all firm external integrations
   */
  static getStatuses(): IntegrationSummary[] {
    this.loadSavedConfigurations();
    const env = process.env;

    const m365HasCreds = Boolean(env.AZURE_CLIENT_ID && env.AZURE_TENANT_ID);
    const m365OAuth = this.evaluateOAuthStatus('m365', m365HasCreds);

    const onedriveHasCreds = Boolean(
      env.SHAREPOINT_SITE_URL || (env.AZURE_CLIENT_ID && env.AZURE_TENANT_ID)
    );
    const onedriveOAuth = this.evaluateOAuthStatus('onedrive', onedriveHasCreds);

    const dropboxHasCreds = Boolean(env.DROPBOX_APP_KEY && env.DROPBOX_APP_SECRET);
    const dropboxOAuth = this.evaluateOAuthStatus('dropbox', dropboxHasCreds, env.DROPBOX_ACCESS_TOKEN);

    const docusignHasCreds = Boolean(env.DOCUSIGN_INTEGRATION_KEY && env.DOCUSIGN_ACCOUNT_ID);
    const docusignOAuth = this.evaluateOAuthStatus('docusign', docusignHasCreds, env.DOCUSIGN_ACCESS_TOKEN);

    const list: IntegrationSummary[] = [
      {
        id: 'cosmolex',
        name: 'CosmoLex Accounting Engine',
        category: 'Trust & General Ledger',
        purpose: 'Optional general ledger bridge and trust accounting synchronization.',
        status: env.COSMOLEX_API_KEY && env.COSMOLEX_API_BASE_URL ? 'CONFIGURED' : env.COSMOLEX_API_KEY ? 'BLOCKED' : 'NOT_CONFIGURED',
        uiStatus: env.COSMOLEX_API_KEY && env.COSMOLEX_API_BASE_URL ? 'Connected' : env.COSMOLEX_API_KEY ? 'Error' : 'Not Configured',
        statusLabel: env.COSMOLEX_API_KEY && env.COSMOLEX_API_BASE_URL
          ? 'Configured (Partner API Endpoint Set)'
          : env.COSMOLEX_API_KEY
          ? 'Blocked (Partner API Base URL & Approval Required)'
          : 'Not Configured (Credentials Required)',
        tenant: env.COSMOLEX_FIRM_ID ? `Firm ID: ${CredentialVaultService.maskIdentifier(env.COSMOLEX_FIRM_ID)}` : 'Awaiting Server Credentials',
        lastSync: env.COSMOLEX_API_KEY ? 'Ready to Sync' : 'Not Synchronized',
        hasCredentials: Boolean(env.COSMOLEX_API_KEY),
        maskedAccountId: CredentialVaultService.maskIdentifier(env.COSMOLEX_FIRM_ID),
        environment: (env.COSMOLEX_ENV as any) || 'not_set',
        requiresOAuth: false,
        savedConfig: {
          ...(env.COSMOLEX_FIRM_ID ? { firmId: env.COSMOLEX_FIRM_ID } : {}),
          ...(env.COSMOLEX_API_BASE_URL ? { apiBaseUrl: env.COSMOLEX_API_BASE_URL } : {}),
          ...(env.COSMOLEX_ENV ? { env: env.COSMOLEX_ENV } : {}),
        },
        configuredSecrets: env.COSMOLEX_API_KEY ? ['apiKey'] : [],
      },
      {
        id: 'm365',
        name: 'Microsoft 365 & Outlook Email',
        category: 'Email & Court Calendar',
        purpose: 'Bi-directional court calendar synchronization and legal mailbox archiving.',
        status: m365OAuth.status,
        uiStatus: m365OAuth.uiStatus,
        oauthConnected: m365OAuth.oauthConnected,
        statusLabel: m365OAuth.oauthConnected
          ? 'Connected (OAuth Token Active)'
          : m365OAuth.uiStatus === 'Expired'
          ? 'Token Expired (Re-Authorization Required)'
          : m365HasCreds
          ? 'Authorization Required (OAuth Pending)'
          : 'Not Configured (Azure App Reg Required)',
        tenant: env.AZURE_TENANT_ID ? `Tenant: ${CredentialVaultService.maskIdentifier(env.AZURE_TENANT_ID)}` : 'Pending Azure App Registration',
        lastSync: m365OAuth.oauthConnected ? 'Ready for Graph Sync' : 'Not Synchronized',
        hasCredentials: m365HasCreds || m365OAuth.oauthConnected,
        maskedAccountId: CredentialVaultService.maskIdentifier(env.AZURE_CLIENT_ID),
        environment: 'production',
        requiresOAuth: true,
        savedConfig: {
          ...(env.AZURE_TENANT_ID ? { tenantId: env.AZURE_TENANT_ID } : {}),
          ...(env.AZURE_CLIENT_ID ? { clientId: env.AZURE_CLIENT_ID } : {}),
          ...(env.AZURE_MAILBOX_EMAIL ? { mailboxEmail: env.AZURE_MAILBOX_EMAIL } : {}),
        },
        configuredSecrets: [
          ...(env.AZURE_CLIENT_SECRET ? ['clientSecret'] : []),
          ...(env.M365_WEBHOOK_SECRET ? ['webhookSecret'] : []),
        ],
      },
      {
        id: 'onedrive',
        name: 'Microsoft OneDrive / SharePoint Legal Vault',
        category: 'Cloud Document Storage',
        purpose: 'Firm document repository, discovery exhibits, and pleadings vault.',
        status: onedriveOAuth.status,
        uiStatus: onedriveOAuth.uiStatus,
        oauthConnected: onedriveOAuth.oauthConnected,
        statusLabel: onedriveOAuth.oauthConnected
          ? 'Connected (OAuth Token Active)'
          : onedriveOAuth.uiStatus === 'Expired'
          ? 'Token Expired (Re-Authorization Required)'
          : onedriveHasCreds
          ? 'Authorization Required (OAuth Pending)'
          : 'Not Configured (Storage Vault Link Required)',
        tenant: env.SHAREPOINT_SITE_URL ? `Site: ${CredentialVaultService.maskIdentifier(env.SHAREPOINT_SITE_URL, 14)}` : 'Personal OneDrive / SharePoint Pending',
        lastSync: onedriveOAuth.oauthConnected ? 'Ready for Vault Sync' : 'Not Synchronized',
        hasCredentials: onedriveHasCreds || onedriveOAuth.oauthConnected,
        maskedAccountId: CredentialVaultService.maskIdentifier(env.SHAREPOINT_CLIENT_ID || env.AZURE_CLIENT_ID),
        environment: 'production',
        requiresOAuth: true,
        savedConfig: {
          ...(env.SHAREPOINT_TENANT_ID ? { tenantId: env.SHAREPOINT_TENANT_ID } : {}),
          ...(env.SHAREPOINT_SITE_URL ? { siteUrl: env.SHAREPOINT_SITE_URL } : {}),
          ...(env.SHAREPOINT_DOCUMENT_LIBRARY ? { documentLibrary: env.SHAREPOINT_DOCUMENT_LIBRARY } : {}),
          ...(env.SHAREPOINT_CLIENT_ID ? { clientId: env.SHAREPOINT_CLIENT_ID } : {}),
        },
        configuredSecrets: env.SHAREPOINT_CLIENT_SECRET ? ['clientSecret'] : [],
      },
      {
        id: 'dropbox',
        name: 'Dropbox Legal Discovery Hub',
        category: 'Litigation Discovery',
        purpose: 'Opposing counsel digital evidence depository and video deposition vault.',
        status: dropboxOAuth.status,
        uiStatus: dropboxOAuth.uiStatus,
        oauthConnected: dropboxOAuth.oauthConnected,
        statusLabel: dropboxOAuth.oauthConnected
          ? 'Connected (OAuth Token Active)'
          : dropboxOAuth.uiStatus === 'Expired'
          ? 'Token Expired (Re-Authorization Required)'
          : dropboxHasCreds
          ? 'Authorization Required (OAuth Pending)'
          : 'Not Configured (API Token Required)',
        tenant: env.DROPBOX_ROOT_FOLDER || 'Default Depository',
        lastSync: dropboxOAuth.oauthConnected ? 'Ready for Discovery' : 'Not Synchronized',
        hasCredentials: dropboxHasCreds || dropboxOAuth.oauthConnected,
        maskedAccountId: CredentialVaultService.maskIdentifier(env.DROPBOX_APP_KEY),
        environment: 'production',
        requiresOAuth: true,
        savedConfig: {
          ...(env.DROPBOX_APP_KEY ? { appKey: env.DROPBOX_APP_KEY } : {}),
          ...(env.DROPBOX_ROOT_FOLDER ? { rootFolder: env.DROPBOX_ROOT_FOLDER } : {}),
        },
        configuredSecrets: [
          ...(env.DROPBOX_APP_SECRET ? ['appSecret'] : []),
          ...(env.DROPBOX_ACCESS_TOKEN ? ['accessToken'] : []),
          ...(env.DROPBOX_REFRESH_TOKEN ? ['refreshToken'] : []),
        ],
      },
      {
        id: 'docusign',
        name: 'DocuSign Legal e-Signature',
        category: 'e-Signatures & Retainers',
        purpose: 'Digital execution of Utah RPC retainer agreements, HIPAA waivers, and settlement closing slips.',
        status: docusignOAuth.status,
        uiStatus: docusignOAuth.uiStatus,
        oauthConnected: docusignOAuth.oauthConnected,
        statusLabel: docusignOAuth.oauthConnected
          ? 'Connected (OAuth Token Active)'
          : docusignOAuth.uiStatus === 'Expired'
          ? 'Token Expired (Re-Authorization Required)'
          : docusignHasCreds
          ? 'Authorization Required (OAuth Pending)'
          : 'Not Configured (Integration Key Required)',
        tenant: env.DOCUSIGN_ACCOUNT_ID ? `Account: ${CredentialVaultService.maskIdentifier(env.DOCUSIGN_ACCOUNT_ID)}` : 'Pending Integration Key',
        lastSync: docusignOAuth.oauthConnected ? 'Envelopes Active' : 'Not Synchronized',
        hasCredentials: docusignHasCreds || docusignOAuth.oauthConnected,
        maskedAccountId: CredentialVaultService.maskIdentifier(env.DOCUSIGN_ACCOUNT_ID),
        environment: (env.DOCUSIGN_ENV as any) || 'not_set',
        requiresOAuth: true,
        savedConfig: {
          ...(env.DOCUSIGN_INTEGRATION_KEY ? { integrationKey: env.DOCUSIGN_INTEGRATION_KEY } : {}),
          ...(env.DOCUSIGN_ACCOUNT_ID ? { accountId: env.DOCUSIGN_ACCOUNT_ID } : {}),
          ...(env.DOCUSIGN_ENV ? { env: env.DOCUSIGN_ENV } : {}),
        },
        configuredSecrets: [
          ...(env.DOCUSIGN_SECRET_KEY ? ['secretKey'] : []),
          ...(env.DOCUSIGN_CONNECT_HMAC_KEY ? ['connectHmacKey'] : []),
        ],
      },
      {
        id: 'lawpay',
        name: 'LawPay Legal Payment Gateway',
        category: 'IOLTA Trust & Card Processing',
        purpose: 'Utah RPC 1.15 compliant credit card retainers with strict Trust vs. Operating fee isolation.',
        status: env.LAWPAY_SECRET_KEY ? 'CONFIGURED' : 'NOT_CONFIGURED',
        uiStatus: env.LAWPAY_SECRET_KEY ? 'Configured' : 'Not Configured',
        statusLabel: env.LAWPAY_SECRET_KEY ? 'Configured (Merchant Gateway Active)' : 'Not Configured (Merchant Gateway Required)',
        tenant: env.LAWPAY_MERCHANT_ID ? `Merchant ID: ${CredentialVaultService.maskIdentifier(env.LAWPAY_MERCHANT_ID)}` : 'Pending Gateway Credentials',
        lastSync: env.LAWPAY_SECRET_KEY ? 'PCI Gateway Active' : 'Not Synchronized',
        hasCredentials: Boolean(env.LAWPAY_SECRET_KEY),
        maskedAccountId: CredentialVaultService.maskIdentifier(env.LAWPAY_MERCHANT_ID),
        environment: (env.LAWPAY_ENV as any) || 'sandbox',
        requiresOAuth: false,
        savedConfig: {
          ...(env.LAWPAY_PUBLIC_KEY ? { publicKey: env.LAWPAY_PUBLIC_KEY } : {}),
          ...(env.LAWPAY_MERCHANT_ID ? { merchantId: env.LAWPAY_MERCHANT_ID } : {}),
          ...(env.LAWPAY_TRUST_ACCOUNT_ID ? { trustAccountId: env.LAWPAY_TRUST_ACCOUNT_ID } : {}),
          ...(env.LAWPAY_OPERATING_ACCOUNT_ID ? { operatingAccountId: env.LAWPAY_OPERATING_ACCOUNT_ID } : {}),
          ...(env.LAWPAY_ENV ? { env: env.LAWPAY_ENV } : {}),
        },
        configuredSecrets: [
          ...(env.LAWPAY_SECRET_KEY ? ['secretKey'] : []),
          ...(env.LAWPAY_WEBHOOK_SECRET ? ['webhookSecret'] : []),
        ],
      },
      {
        id: 'twilio',
        name: 'Twilio Legal SMS & Court Reminders',
        category: 'Client Messaging',
        purpose: 'Automated client appointment reminders and hearing appearance alerts via SMS.',
        status: env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN ? 'CONFIGURED' : 'NOT_CONFIGURED',
        uiStatus: env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN ? 'Configured' : 'Not Configured',
        statusLabel: env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN ? 'Configured (SMS Line Active)' : 'Not Configured (Twilio SID Required)',
        tenant: env.TWILIO_PHONE_NUMBER ? `SMS Line: ${CredentialVaultService.maskIdentifier(env.TWILIO_PHONE_NUMBER)}` : 'Pending Phone Number Assignment',
        lastSync: env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN ? 'SMS Gateway Active' : 'Not Synchronized',
        hasCredentials: Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN),
        maskedAccountId: CredentialVaultService.maskIdentifier(env.TWILIO_ACCOUNT_SID),
        environment: 'production',
        requiresOAuth: false,
        savedConfig: {
          ...(env.TWILIO_ACCOUNT_SID ? { accountSid: env.TWILIO_ACCOUNT_SID } : {}),
          ...(env.TWILIO_PHONE_NUMBER ? { phone: env.TWILIO_PHONE_NUMBER } : {}),
        },
        configuredSecrets: env.TWILIO_AUTH_TOKEN ? ['authToken'] : [],
      },
      {
        id: 'judicialink',
        name: 'Judicialink Utah Court e-Filing Bridge',
        category: 'Utah Courts & Pleadings',
        purpose: 'Direct GreenFiling / Utah state district court docket filing verification and document service.',
        status: env.JUDICIALINK_API_KEY && env.JUDICIALINK_STAGE_URL ? 'CONFIGURED' : (env.JUDICIALINK_API_KEY ? 'BLOCKED' : 'NOT_CONFIGURED'),
        uiStatus: env.JUDICIALINK_API_KEY && env.JUDICIALINK_STAGE_URL ? 'Configured' : (env.JUDICIALINK_API_KEY ? 'Blocked' : 'Not Configured'),
        statusLabel: env.JUDICIALINK_API_KEY && env.JUDICIALINK_STAGE_URL
          ? 'Configured (Stage E-Filing Bridge)'
          : env.JUDICIALINK_API_KEY
          ? 'Blocked (Stage URL Required)'
          : 'Not Configured (Utah Bar E-Filing Gateway)',
        tenant: env.JUDICIALINK_FIRM_CODE ? `Firm Code: ${CredentialVaultService.maskIdentifier(env.JUDICIALINK_FIRM_CODE)}` : 'Awaiting Utah Bar Credentials',
        lastSync: env.JUDICIALINK_API_KEY && env.JUDICIALINK_STAGE_URL ? 'Ready for Docket Query' : 'Not Synchronized',
        hasCredentials: Boolean(env.JUDICIALINK_API_KEY),
        maskedAccountId: CredentialVaultService.maskIdentifier(env.JUDICIALINK_FIRM_CODE),
        environment: (env.JUDICIALINK_ENV as any) || 'sandbox',
        requiresOAuth: false,
        savedConfig: {
          ...(env.JUDICIALINK_FIRM_CODE ? { firmCode: env.JUDICIALINK_FIRM_CODE } : {}),
          ...(env.JUDICIALINK_STAGE_URL ? { stageUrl: env.JUDICIALINK_STAGE_URL } : {}),
          ...(env.JUDICIALINK_ENV ? { env: env.JUDICIALINK_ENV } : {}),
        },
        configuredSecrets: env.JUDICIALINK_API_KEY ? ['apiKey'] : [],
      },
      {
        id: 'timing',
        name: 'Timing Automatic Billing Telemetry',
        category: 'Time & Activity Capture',
        purpose: 'Automated desktop activity tracking, document editing capture, and suggested billing entries.',
        status: env.TIMING_API_TOKEN ? 'CONFIGURED' : 'NOT_CONFIGURED',
        uiStatus: env.TIMING_API_TOKEN ? 'Configured' : 'Not Configured',
        statusLabel: env.TIMING_API_TOKEN ? 'Configured (Desktop Telemetry Active)' : 'Not Configured (Timing App Token Required)',
        tenant: env.TIMING_TEAM_ID ? `Team: ${CredentialVaultService.maskIdentifier(env.TIMING_TEAM_ID)}` : 'Pending Timing Team ID',
        lastSync: env.TIMING_API_TOKEN ? 'Ready for Activity Polling' : 'Not Synchronized',
        hasCredentials: Boolean(env.TIMING_API_TOKEN),
        maskedAccountId: CredentialVaultService.maskIdentifier(env.TIMING_TEAM_ID),
        environment: 'production',
        requiresOAuth: false,
        savedConfig: {
          ...(env.TIMING_TEAM_ID ? { teamId: env.TIMING_TEAM_ID } : {}),
        },
        configuredSecrets: env.TIMING_API_TOKEN ? ['apiToken'] : [],
      },
    ];

    return list;
  }

  /**
   * Tests connection to an external provider with real upstream HTTP verification.
   */
  static async testConnection(
    providerId: IntegrationProviderId,
    clientProvidedCredentials?: Record<string, string>
  ): Promise<TestConnectionResult> {
    this.loadSavedConfigurations();
    const testedAt = new Date().toISOString();
    const env = process.env;

    try {
      switch (providerId) {
        // --------------------------------------------------------------------
        // 1. TWILIO CLOUD SMS & CALLING
        // --------------------------------------------------------------------
        case 'twilio': {
          const sid = clientProvidedCredentials?.accountSid || env.TWILIO_ACCOUNT_SID;
          const token = clientProvidedCredentials?.authToken || env.TWILIO_AUTH_TOKEN;

          if (!sid || !token) {
            return {
              success: false,
              status: 'NOT_CONFIGURED',
              message: 'Connection failed: Missing Twilio Account SID or Auth Token.',
              details: { providerId, testedAt, verified: false, errorCode: 'MISSING_PROVIDER_CREDENTIALS' },
            };
          }

          try {
            const authHeader = `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`;
            const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}.json`, {
              method: 'GET',
              headers: { Authorization: authHeader },
              signal: AbortSignal.timeout(8000),
            });

            if (res.ok) {
              const data: any = await res.json();
              return {
                success: true,
                status: 'CONNECTED',
                message: `Twilio Cloud connection verified! Account: "${data.friendly_name || sid}" (Status: ${data.status}). Automated SMS line is ready.`,
                details: { providerId, testedAt, verified: true },
              };
            } else {
              const errData: any = await res.json().catch(() => ({}));
              return {
                success: false,
                status: 'ERROR',
                message: `Twilio authentication failed (${res.status}): ${errData.message || 'Invalid Account SID or Auth Token'}.`,
                details: { providerId, testedAt, verified: false, errorCode: String(errData.code || res.status) },
              };
            }
          } catch (netErr: any) {
            return {
              success: false,
              status: 'ERROR',
              message: `Twilio network handshake timed out or failed: ${netErr.message}`,
              details: { providerId, testedAt, verified: false, errorCode: 'NETWORK_TIMEOUT' },
            };
          }
        }

        // --------------------------------------------------------------------
        // 2. DROPBOX LEGAL DISCOVERY
        // --------------------------------------------------------------------
        case 'dropbox': {
          let token = clientProvidedCredentials?.accessToken?.trim();
          if (!token) {
            try {
              const { DropboxService } = await import('./dropbox.service.js');
              token = await DropboxService.getValidAccessToken();
            } catch {
              token = OAuthTokenVaultService.getToken('dropbox')?.accessToken || env.DROPBOX_ACCESS_TOKEN;
            }
          }
          if (!token) {
            return {
              success: false,
              status: 'NOT_CONFIGURED',
              message: 'Connection failed: Missing Dropbox OAuth Access Token.',
              details: { providerId, testedAt, verified: false, errorCode: 'MISSING_PROVIDER_CREDENTIALS' },
            };
          }

          try {
            const res = await fetch('https://api.dropboxapi.com/2/users/get_current_account', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
              body: 'null',
              signal: AbortSignal.timeout(8000),
            });

            if (res.ok) {
              const data: any = await res.json();
              const userName = data.name?.display_name || data.email || 'Dropbox User';
              return {
                success: true,
                status: 'CONNECTED',
                message: `Dropbox Legal Discovery Hub connected! Linked account: "${userName}". Digital evidence repository active.`,
                details: { providerId, testedAt, verified: true },
              };
            } else {
              return {
                success: false,
                status: res.status === 401 ? 'TOKEN_EXPIRED' : 'ERROR',
                message: `Dropbox authentication failed (${res.status}): Expired or invalid Access Token.`,
                details: { providerId, testedAt, verified: false, errorCode: String(res.status) },
              };
            }
          } catch (netErr: any) {
            return {
              success: false,
              status: 'ERROR',
              message: `Dropbox connection error: ${netErr.message}`,
              details: { providerId, testedAt, verified: false },
            };
          }
        }

        // --------------------------------------------------------------------
        // 3. MICROSOFT 365 & OUTLOOK (AZURE ENTRA ID)
        // --------------------------------------------------------------------
        case 'm365': {
          const tenantId = clientProvidedCredentials?.tenantId || env.AZURE_TENANT_ID;
          const clientId = clientProvidedCredentials?.clientId || env.AZURE_CLIENT_ID;
          const clientSecret = clientProvidedCredentials?.clientSecret || env.AZURE_CLIENT_SECRET;

          if (!tenantId || !clientId) {
            return {
              success: false,
              status: 'NOT_CONFIGURED',
              message: 'Connection failed: Missing Azure AD Tenant ID or Client (App) ID.',
              details: { providerId, testedAt, verified: false, errorCode: 'MISSING_PROVIDER_CREDENTIALS' },
            };
          }

          try {
            if (clientSecret) {
              const body = new URLSearchParams({
                client_id: clientId,
                client_secret: clientSecret,
                grant_type: 'client_credentials',
                scope: 'https://graph.microsoft.com/.default',
              });

              const res = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: body.toString(),
                signal: AbortSignal.timeout(8000),
              });

              if (res.ok) {
                return {
                  success: true,
                  status: 'CONNECTED',
                  message: 'Microsoft 365 Entra ID Application authorized! Microsoft Graph API Calendar & Mail access token successfully issued.',
                  details: { providerId, testedAt, verified: true },
                };
              } else {
                const errJson: any = await res.json().catch(() => ({}));
                return {
                  success: false,
                  status: 'ERROR',
                  message: `Microsoft 365 verification failed: ${errJson.error_description || errJson.error || 'Authentication rejected by Microsoft'}.`,
                  details: { providerId, testedAt, verified: false, errorCode: errJson.error || String(res.status) },
                };
              }
            } else {
              // Verify Tenant domain reachability
              const openIdRes = await fetch(`https://login.microsoftonline.com/${tenantId}/v2.0/.well-known/openid-configuration`, {
                signal: AbortSignal.timeout(8000),
              });
              if (openIdRes.ok) {
                return {
                  success: true,
                  status: 'CONFIGURED',
                  message: `Azure AD Tenant (${tenantId}) verified. Provide Client Secret for live automated Graph API synchronization.`,
                  details: { providerId, testedAt, verified: true },
                };
              }
              return {
                success: false,
                status: 'ERROR',
                message: 'Invalid Azure AD Tenant ID: Tenant not found in Microsoft Online directory.',
                details: { providerId, testedAt, verified: false },
              };
            }
          } catch (netErr: any) {
            return {
              success: false,
              status: 'ERROR',
              message: `Microsoft Online login endpoint error: ${netErr.message}`,
              details: { providerId, testedAt, verified: false },
            };
          }
        }

        // --------------------------------------------------------------------
        // 4. DOCUSIGN LEGAL E-SIGNATURE
        // --------------------------------------------------------------------
        case 'docusign': {
          const iKey = clientProvidedCredentials?.integrationKey || env.DOCUSIGN_INTEGRATION_KEY;
          const accId = clientProvidedCredentials?.accountId || env.DOCUSIGN_ACCOUNT_ID;
          const dsEnv = (clientProvidedCredentials?.env || env.DOCUSIGN_ENV || 'demo').toLowerCase();

          if (!iKey || !accId) {
            return {
              success: false,
              status: 'NOT_CONFIGURED',
              message: 'Connection failed: Missing DocuSign Integration Key or API Account ID.',
              details: { providerId, testedAt, verified: false, errorCode: 'MISSING_PROVIDER_CREDENTIALS' },
            };
          }

          const dsTok = OAuthTokenVaultService.getToken('docusign');
          if (dsTok?.accessToken) {
            const dsAuthHost = dsEnv === 'production' ? 'https://account.docusign.com' : 'https://account-d.docusign.com';
            try {
              const dsRes = await fetch(`${dsAuthHost}/oauth/userinfo`, {
                headers: { Authorization: `Bearer ${dsTok.accessToken}` },
                signal: AbortSignal.timeout(8000),
              });
              if (dsRes.ok) {
                const dsUser: any = await dsRes.json().catch(() => ({}));
                return {
                  success: true,
                  status: 'CONNECTED',
                  message: `DocuSign ${dsEnv === 'production' ? 'Production' : 'Demo'} OAuth verified (${dsUser?.email || CredentialVaultService.maskIdentifier(accId)}).`,
                  details: { providerId, testedAt, verified: true, mode: dsEnv },
                };
              }
              return {
                success: false,
                status: 'TOKEN_EXPIRED',
                message: `DocuSign OAuth token rejected (HTTP ${dsRes.status}). Re-authorize DocuSign OAuth.`,
                details: { providerId, testedAt, verified: false, errorCode: String(dsRes.status) },
              };
            } catch (netErr: any) {
              return {
                success: false,
                status: 'ERROR',
                message: `DocuSign API handshake error: ${netErr.message}`,
                details: { providerId, testedAt, verified: false, errorCode: 'NETWORK_TIMEOUT' },
              };
            }
          }

          const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(iKey.trim());
          if (isUuid || iKey.length >= 16) {
            return {
              success: true,
              status: 'CONFIGURED',
              message: `DocuSign credentials saved locally for Account "${CredentialVaultService.maskIdentifier(accId)}". Complete OAuth / JWT consent against DocuSign ${dsEnv === 'production' ? 'Production' : 'Demo (account-d.docusign.com)'} before sending envelopes.`,
              details: { providerId, testedAt, verified: false, mode: dsEnv },
            };
          }

          return {
            success: false,
            status: 'ERROR',
            message: 'Invalid DocuSign Integration Key format. Must be an Integration GUID from DocuSign Developer Center.',
            details: { providerId, testedAt, verified: false, errorCode: 'INVALID_KEY_FORMAT' },
          };
        }

        // --------------------------------------------------------------------
        // 5. LAWPAY / AFFINIPAY PAYMENT GATEWAY
        // --------------------------------------------------------------------
        case 'lawpay': {
          const secKey = clientProvidedCredentials?.secretKey || env.LAWPAY_SECRET_KEY;
          const merchId = clientProvidedCredentials?.merchantId || env.LAWPAY_MERCHANT_ID;
          const lawpayEnv = (clientProvidedCredentials?.env || clientProvidedCredentials?.environment || env.LAWPAY_ENV || 'sandbox').toLowerCase();

          if (!secKey || !merchId) {
            return {
              success: false,
              status: 'NOT_CONFIGURED',
              message: 'Connection failed: Missing LawPay Secret API Key or Merchant ID.',
              details: { providerId, testedAt, verified: false, errorCode: 'MISSING_PROVIDER_CREDENTIALS' },
            };
          }

          if (lawpayEnv === 'sandbox' && secKey.startsWith('sk_live_')) {
            return {
              success: false,
              status: 'BLOCKED',
              message: 'SAFETY GUARD: Live LawPay secret keys (sk_live_) cannot be used when LawPay environment is set to sandbox.',
              details: { providerId, testedAt, verified: false, errorCode: 'LIVE_PAYMENT_PROHIBITED' },
            };
          }

          try {
            const { ok, status, json } = await lawPayGet(secKey, '/v1/merchant');
            const trustId = clientProvidedCredentials?.trustAccountId || env.LAWPAY_TRUST_ACCOUNT_ID;
            const operatingId = clientProvidedCredentials?.operatingAccountId || env.LAWPAY_OPERATING_ACCOUNT_ID;
            const problem = !ok
              ? `LawPay verification failed (${status}): ${lawPayError(json)}`
              : ![json.id, json.public_key].includes(merchId)
                ? `The secret key belongs to merchant ${json.id}, not to the Merchant ID that was entered`
                : (trustId && accountProblem(json, trustId, 'TRUST')) || (operatingId && accountProblem(json, operatingId, 'OPERATING')) || '';
            if (problem) {
              return {
                success: false,
                status: 'ERROR',
                message: `${problem}.`,
                details: { providerId, testedAt, verified: false, errorCode: ok ? 'LAWPAY_SETTINGS_MISMATCH' : String(status) },
              };
            }
            return {
              success: true,
              status: 'CONNECTED',
              message: `LawPay merchant "${json.name || CredentialVaultService.maskIdentifier(merchId)}" verified. Check at LawPay that the secret key is the test-mode key; the gateway does not say so.`,
              details: { providerId, testedAt, verified: true },
            };
          } catch (netErr: any) {
            return {
              success: false,
              status: 'ERROR',
              message: `LawPay network error: ${netErr.message}`,
              details: { providerId, testedAt, verified: false, errorCode: 'NETWORK_TIMEOUT' },
            };
          }
        }

        // --------------------------------------------------------------------
        // 6. TIMING BILLING TELEMETRY
        // --------------------------------------------------------------------
        case 'timing': {
          const token = clientProvidedCredentials?.apiToken || env.TIMING_API_TOKEN;
          if (!token) {
            return {
              success: false,
              status: 'NOT_CONFIGURED',
              message: 'Connection failed: Missing Timing Developer API Token.',
              details: { providerId, testedAt, verified: false, errorCode: 'MISSING_PROVIDER_CREDENTIALS' },
            };
          }

          try {
            const res = await fetch('https://web.timingapp.com/api/v1/time-entries?limit=1', {
              headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
              signal: AbortSignal.timeout(8000),
            });

            if (res.ok) {
              return {
                success: true,
                status: 'CONNECTED',
                message: 'Timing Telemetry API connected and verified against web.timingapp.com.',
                details: { providerId, testedAt, verified: true },
              };
            }
            return {
              success: false,
              status: 'ERROR',
              message: `Timing API verification failed (${res.status}). Check your Timing Web API token.`,
              details: { providerId, testedAt, verified: false, errorCode: String(res.status) },
            };
          } catch (netErr: any) {
            return {
              success: false,
              status: 'ERROR',
              message: `Timing API network handshake failed: ${netErr.message}`,
              details: { providerId, testedAt, verified: false, errorCode: 'NETWORK_TIMEOUT' },
            };
          }
        }

        // --------------------------------------------------------------------
        // 7. COSMOLEX ACCOUNTING ENGINE
        // --------------------------------------------------------------------
        case 'cosmolex': {
          const apiKey = clientProvidedCredentials?.apiKey || env.COSMOLEX_API_KEY;
          const firmId = clientProvidedCredentials?.accountNumber || env.COSMOLEX_FIRM_ID;

          if (!apiKey || !firmId) {
            return {
              success: false,
              status: 'NOT_CONFIGURED',
              message: 'Connection failed: Missing CosmoLex API Key or Firm Account ID.',
              details: { providerId, testedAt, verified: false, errorCode: 'MISSING_PROVIDER_CREDENTIALS' },
            };
          }

          if (apiKey.length < 8 || firmId.length < 3) {
            return {
              success: false,
              status: 'ERROR',
              message: 'Invalid CosmoLex Partner Key or Firm Account ID format.',
              details: { providerId, testedAt, verified: false, errorCode: 'INVALID_CREDENTIAL_FORMAT' },
            };
          }

          const baseUrl = clientProvidedCredentials?.apiBaseUrl || env.COSMOLEX_API_BASE_URL;
          if (!baseUrl) {
            return {
              success: false,
              status: 'BLOCKED',
              message:
                'CosmoLex integration is blocked pending official CosmoLex Partner API documentation/base URL and authorized Partner API credentials.',
              details: {
                providerId,
                testedAt,
                verified: false,
                errorCode: 'BLOCKED_PENDING_PROVIDER_DOCUMENTATION_OR_CREDENTIALS',
              },
            };
          }

          try {
            const res = await fetchWithRetry(
              `${baseUrl.replace(/\/+$/, '')}/firms/${encodeURIComponent(firmId)}/matters?limit=1`,
              { headers: { Authorization: `Bearer ${apiKey}` } }
            );
            if (res.ok) {
              return {
                success: true,
                status: 'CONNECTED',
                message: `CosmoLex Partner API verified for Firm "${CredentialVaultService.maskIdentifier(firmId)}".`,
                details: { providerId, testedAt, verified: true },
              };
            }
            return {
              success: false,
              status: res.status === 401 || res.status === 403 ? 'BLOCKED' : 'ERROR',
              message: `CosmoLex API probe failed with HTTP ${res.status}. Verify Partner API key and Firm ID.`,
              details: { providerId, testedAt, verified: false, errorCode: `COSMOLEX_HTTP_${res.status}` },
            };
          } catch (netErr: any) {
            return {
              success: false,
              status: 'ERROR',
              message: `CosmoLex API network handshake failed: ${netErr?.message || 'Network error'}`,
              details: { providerId, testedAt, verified: false, errorCode: 'NETWORK_TIMEOUT' },
            };
          }
        }

        // --------------------------------------------------------------------
        // 8. JUDICIALINK UTAH COURT E-FILING
        // --------------------------------------------------------------------
        case 'judicialink': {
          const key = clientProvidedCredentials?.apiKey || env.JUDICIALINK_API_KEY;
          const firmCode = clientProvidedCredentials?.firmCode || env.JUDICIALINK_FIRM_CODE || 'UT-HB';
          const stageUrl = clientProvidedCredentials?.stageUrl || env.JUDICIALINK_STAGE_URL;

          if (!key || !stageUrl) {
            return {
              success: false,
              status: 'BLOCKED',
              message:
                'JudiciaLink integration is blocked pending certified Utah EFSP stage URL, API Key, and Firm Code.',
              details: {
                providerId,
                testedAt,
                verified: false,
                errorCode: 'BLOCKED_PENDING_PROVIDER_DOCUMENTATION_OR_CREDENTIALS',
              },
            };
          }

          const valid = key.length >= 8;
          return {
            success: valid,
            status: valid ? 'CONFIGURED' : 'ERROR',
            message: valid
              ? `JudiciaLink stage credentials formatted locally for Firm "${CredentialVaultService.maskIdentifier(firmCode)}". Live filing requires certified Utah EFSP stage verification.`
              : 'Invalid Judicialink API key format.',
            details: { providerId, testedAt, verified: false },
          };
        }

        // --------------------------------------------------------------------
        // 9. ONEDRIVE / SHAREPOINT VAULT
        // --------------------------------------------------------------------
        case 'onedrive': {
          const siteUrl = clientProvidedCredentials?.siteUrl || env.SHAREPOINT_SITE_URL;
          const clientId = clientProvidedCredentials?.clientId || env.SHAREPOINT_CLIENT_ID || env.AZURE_CLIENT_ID;
          const clientSecret = clientProvidedCredentials?.clientSecret || env.SHAREPOINT_CLIENT_SECRET || env.AZURE_CLIENT_SECRET;
          const tenantId = clientProvidedCredentials?.tenantId || env.SHAREPOINT_TENANT_ID || env.AZURE_TENANT_ID;

          if (!siteUrl) {
            const oauthTok = OAuthTokenVaultService.getToken('onedrive') || OAuthTokenVaultService.getToken('m365');
            if (oauthTok?.accessToken) {
              try {
                const driveRes = await fetch('https://graph.microsoft.com/v1.0/me/drive', {
                  headers: { Authorization: `Bearer ${oauthTok.accessToken}` },
                  signal: AbortSignal.timeout(8000),
                });
                if (driveRes.ok) {
                  const driveJson: any = await driveRes.json().catch(() => ({}));
                  return {
                    success: true,
                    status: 'CONNECTED',
                    message: `Connected to Personal OneDrive (${driveJson?.name || 'OneDrive'}).`,
                    details: { providerId, testedAt, verified: true, mode: 'personal_onedrive' },
                  };
                }
                return {
                  success: false,
                  status: 'TOKEN_EXPIRED',
                  message: `Personal OneDrive probe failed (${driveRes.status}). Re-authorize OAuth.`,
                  details: { providerId, testedAt, verified: false, errorCode: String(driveRes.status) },
                };
              } catch (err: any) {
                return {
                  success: false,
                  status: 'ERROR',
                  message: `Personal OneDrive probe failed: ${err?.message || 'Network error'}`,
                  details: { providerId, testedAt, verified: false, errorCode: 'NETWORK_ERROR' },
                };
              }
            }

            if (tenantId && clientId && clientSecret) {
              return {
                success: false,
                status: 'AWAITING_CREDENTIALS',
                message: 'App credentials detected. Click "Authorize OAuth" for Personal OneDrive (/me/drive), or enter a SharePoint Site Root URL.',
                details: { providerId, testedAt, verified: false, errorCode: 'OAUTH_CONSENT_REQUIRED' },
              };
            }

            return {
              success: false,
              status: 'NOT_CONFIGURED',
              message: 'Connection failed: Provide Azure App credentials (for Personal OneDrive) or a SharePoint Site Root URL.',
              details: { providerId, testedAt, verified: false, errorCode: 'MISSING_PROVIDER_CREDENTIALS' },
            };
          }

          try {
            const u = new URL(siteUrl);
            if (tenantId && clientId && clientSecret) {
              const body = new URLSearchParams({
                client_id: clientId,
                client_secret: clientSecret,
                grant_type: 'client_credentials',
                scope: 'https://graph.microsoft.com/.default',
              });
              const tokenRes = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: body.toString(),
                signal: AbortSignal.timeout(8000),
              });
              if (!tokenRes.ok) {
                return {
                  success: false,
                  status: 'ERROR',
                  message: `SharePoint / Microsoft Graph token failed (${tokenRes.status}). Check Azure App credentials and Files/Sites permissions.`,
                  details: { providerId, testedAt, verified: false, errorCode: String(tokenRes.status) },
                };
              }
              const tokenData: any = await tokenRes.json();
              const cleanSitePath = u.pathname.replace(/\/+$/, '');
              const siteEndpoint = cleanSitePath
                ? `https://graph.microsoft.com/v1.0/sites/${encodeURIComponent(u.hostname)}:${cleanSitePath}`
                : `https://graph.microsoft.com/v1.0/sites/${encodeURIComponent(u.hostname)}`;
              const siteRes = await fetch(
                siteEndpoint,
                {
                  headers: { Authorization: `Bearer ${tokenData.access_token}` },
                  signal: AbortSignal.timeout(8000),
                }
              );
              if (siteRes.ok) {
                return {
                  success: true,
                  status: 'CONNECTED',
                  message: `SharePoint Online site "${u.hostname}" verified via Microsoft Graph API.`,
                  details: { providerId, testedAt, verified: true },
                };
              }
              return {
                success: false,
                status: 'ERROR',
                message: `Graph site lookup failed (${siteRes.status}) for "${u.hostname}". Confirm SharePoint site path and Sites.ReadWrite.All consent.`,
                details: { providerId, testedAt, verified: false, errorCode: String(siteRes.status) },
              };
            }

            return {
              success: true,
              status: 'CONFIGURED',
              message: `SharePoint URL "${u.hostname}" formatted locally. Connect Azure Tenant ID, Client ID, and Client Secret for live Microsoft Graph verification.`,
              details: { providerId, testedAt, verified: false },
            };
          } catch {
            return {
              success: false,
              status: 'ERROR',
              message: 'Invalid SharePoint Site URL format. Expected: https://yourfirm.sharepoint.com/...',
              details: { providerId, testedAt, verified: false, errorCode: 'INVALID_URL' },
            };
          }
        }

        default:
          return {
            success: false,
            status: 'NOT_CONFIGURED',
            message: `Unknown integration provider: ${providerId}`,
            details: { providerId, testedAt, verified: false },
          };
      }
    } catch (err: any) {
      return {
        success: false,
        status: 'ERROR',
        message: `Unexpected error during connection test: ${err.message}`,
        details: { providerId, testedAt, verified: false, errorCode: 'INTERNAL_ERROR' },
      };
    }
  }

  /**
   * Disconnects / revokes an integration, clearing saved credentials from encrypted vault and environment.
   */
  static async disconnect(providerId: IntegrationProviderId, user?: any) {
    const saved = this.loadSavedConfigurations();
    let upstreamRevoked: boolean | undefined;

    // Best-effort upstream token revocation for providers that support RFC 7009 / revoke endpoints
    if (providerId === 'dropbox') {
      const token = OAuthTokenVaultService.getToken('dropbox')?.accessToken || process.env.DROPBOX_ACCESS_TOKEN;
      if (token) {
        try {
          const revokeRes = await fetch('https://api.dropboxapi.com/2/auth/token/revoke', {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
            signal: AbortSignal.timeout(5000),
          });
          upstreamRevoked = revokeRes.ok;
        } catch {
          upstreamRevoked = false;
        }
      }
    } else if (providerId === 'docusign') {
      const token = OAuthTokenVaultService.getToken('docusign')?.accessToken;
      const integrationKey = process.env.DOCUSIGN_INTEGRATION_KEY;
      const secretKey = process.env.DOCUSIGN_SECRET_KEY;
      const envName = (process.env.DOCUSIGN_ENV || 'demo').toLowerCase();
      if (token && integrationKey && secretKey) {
        try {
          const authBase = envName === 'production' ? 'https://account.docusign.com' : 'https://account-d.docusign.com';
          const basic = Buffer.from(`${integrationKey}:${secretKey}`).toString('base64');
          const revokeRes = await fetch(`${authBase}/oauth/revoke`, {
            method: 'POST',
            headers: {
              Authorization: `Basic ${basic}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: new URLSearchParams({ token }).toString(),
            signal: AbortSignal.timeout(5000),
          });
          upstreamRevoked = revokeRes.ok;
        } catch {
          upstreamRevoked = false;
        }
      }
    }

    delete saved[providerId];
    this.configCache = saved;

    CredentialVaultService.writeEncryptedFile(this.getEncryptedStoragePath(), saved);
    if (providerId === 'm365') {
      if (!saved['onedrive'] && !process.env.SHAREPOINT_SITE_URL) {
        OAuthTokenVaultService.clearToken('m365');
      }
    } else if (providerId !== 'onedrive') {
      OAuthTokenVaultService.clearToken(providerId);
    }
    OAuthTokenVaultService.clearProviderState(providerId);

    // Clear environment keys completely
    switch (providerId) {
      case 'twilio':
        delete process.env.TWILIO_ACCOUNT_SID;
        delete process.env.TWILIO_AUTH_TOKEN;
        delete process.env.TWILIO_PHONE_NUMBER;
        break;
      case 'm365':
        delete process.env.AZURE_TENANT_ID;
        delete process.env.AZURE_CLIENT_ID;
        delete process.env.AZURE_CLIENT_SECRET;
        delete process.env.AZURE_MAILBOX_EMAIL;
        delete process.env.M365_WEBHOOK_SECRET;
        break;
      case 'dropbox':
        delete process.env.DROPBOX_ACCESS_TOKEN;
        delete process.env.DROPBOX_REFRESH_TOKEN;
        delete process.env.DROPBOX_APP_KEY;
        delete process.env.DROPBOX_APP_SECRET;
        delete process.env.DROPBOX_ROOT_FOLDER;
        break;
      case 'docusign':
        delete process.env.DOCUSIGN_INTEGRATION_KEY;
        delete process.env.DOCUSIGN_ACCOUNT_ID;
        delete process.env.DOCUSIGN_SECRET_KEY;
        delete process.env.DOCUSIGN_CONNECT_HMAC_KEY;
        delete process.env.DOCUSIGN_ENV;
        break;
      case 'lawpay':
        delete process.env.LAWPAY_SECRET_KEY;
        delete process.env.LAWPAY_PUBLIC_KEY;
        delete process.env.LAWPAY_MERCHANT_ID;
        delete process.env.LAWPAY_TRUST_ACCOUNT_ID;
        delete process.env.LAWPAY_OPERATING_ACCOUNT_ID;
        delete process.env.LAWPAY_WEBHOOK_SECRET;
        delete process.env.LAWPAY_ENV;
        break;
      case 'cosmolex':
        delete process.env.COSMOLEX_API_KEY;
        delete process.env.COSMOLEX_FIRM_ID;
        delete process.env.COSMOLEX_API_BASE_URL;
        delete process.env.COSMOLEX_ENV;
        break;
      case 'timing':
        delete process.env.TIMING_API_TOKEN;
        delete process.env.TIMING_TEAM_ID;
        break;
      case 'judicialink':
        delete process.env.JUDICIALINK_API_KEY;
        delete process.env.JUDICIALINK_FIRM_CODE;
        delete process.env.JUDICIALINK_STAGE_URL;
        delete process.env.JUDICIALINK_ENV;
        break;
      case 'onedrive':
        delete process.env.SHAREPOINT_TENANT_ID;
        delete process.env.SHAREPOINT_SITE_URL;
        delete process.env.SHAREPOINT_DOCUMENT_LIBRARY;
        delete process.env.SHAREPOINT_CLIENT_ID;
        delete process.env.SHAREPOINT_CLIENT_SECRET;
        if (!saved['m365'] && !process.env.AZURE_CLIENT_ID) {
          OAuthTokenVaultService.clearToken('m365');
        }
        break;
    }

    if (user?.id) {
      try {
        await prisma.auditLog.create({
          data: {
            userId: user.id,
            userName: user.name || 'User',
            userRole: user.role || 'super_admin',
            action: 'INTEGRATION_DISCONNECTED',
            resourceType: 'INTEGRATION',
            resourceId: providerId,
            details: { providerId, disconnectedAt: new Date().toISOString() } as any,
          },
        });
      } catch (_) {}
    }

    return {
      success: true,
      providerId,
      status: 'NOT_CONFIGURED',
      upstreamRevoked,
      message:
        upstreamRevoked === false
          ? `Integration ${providerId} local credentials cleared, but upstream token revocation could not be confirmed.`
          : `Integration ${providerId} disconnected. Credentials cleared.`,
    };
  }

  private static resolveTwilioStatusCallback(explicitUrl?: string): string | undefined {
    const trimmedExplicit = explicitUrl?.trim();
    if (trimmedExplicit) return trimmedExplicit;
    const publicBackendUrl = (process.env.PUBLIC_BACKEND_URL || '').trim().replace(/\/+$/, '');
    if (publicBackendUrl.startsWith('https://')) {
      return `${publicBackendUrl}/api/v1/communications/webhooks/twilio/status`;
    }
    return undefined;
  }

  /**
   * Utility to dispatch a real SMS message via Twilio REST API.
   */
  static async sendTwilioSms(
    to: string,
    message: string,
    options: { statusCallbackUrl?: string } = {}
  ): Promise<{ success: boolean; sid?: string; status?: string; from?: string; error?: string }> {
    this.loadSavedConfigurations();
    const sid = process.env.TWILIO_ACCOUNT_SID;
    const token = process.env.TWILIO_AUTH_TOKEN;
    const from = process.env.TWILIO_PHONE_NUMBER;

    if (!sid || !token || !from) {
      return { success: false, error: 'Twilio SMS line not configured. Please configure Twilio in Settings > Integrations.' };
    }

    try {
      const authHeader = `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`;
      const params: Record<string, string> = { To: to, From: from, Body: message };
      const statusCallback = this.resolveTwilioStatusCallback(options.statusCallbackUrl);
      if (statusCallback) {
        params.StatusCallback = statusCallback;
      }
      const body = new URLSearchParams(params);

      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
        signal: AbortSignal.timeout(10000),
      });

      const json: any = await res.json();
      if (res.ok) {
        return { success: true, sid: json.sid, status: json.status || 'queued', from };
      }
      return { success: false, error: json.message || `Twilio SMS dispatch failed (${res.status})` };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Initiates an outbound voice call via Twilio REST API (`/Calls.json`).
   */
  static async initiateTwilioCall(
    to: string,
    options: { twimlUrl?: string; statusCallbackUrl?: string; twiml?: string } = {}
  ): Promise<{ success: boolean; callSid?: string; status?: string; from?: string; error?: string }> {
    this.loadSavedConfigurations();
    const sid = process.env.TWILIO_ACCOUNT_SID;
    const token = process.env.TWILIO_AUTH_TOKEN;
    const from = process.env.TWILIO_PHONE_NUMBER;

    if (!sid || !token || !from) {
      return { success: false, error: 'Twilio voice line not configured. Please configure Twilio in Settings > Integrations.' };
    }

    try {
      const authHeader = `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`;
      const params: Record<string, string> = { To: to, From: from };
      if (options.twimlUrl) {
        params.Url = options.twimlUrl;
      } else {
        params.Twiml = options.twiml || '<Response><Say>Connecting your Heugly and Bludworth legal call.</Say></Response>';
      }
      const statusCallback = this.resolveTwilioStatusCallback(options.statusCallbackUrl);
      if (statusCallback) {
        params.StatusCallback = statusCallback;
        params.StatusCallbackEvent = 'completed';
      }

      const body = new URLSearchParams(params);
      // Single-attempt POST: Twilio /Calls.json is non-idempotent; blind retries can place duplicate calls.
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Calls.json`, {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
        signal: AbortSignal.timeout(10000),
      });

      const json: any = await res.json().catch(() => ({}));
      if (res.ok && json.sid) {
        return { success: true, callSid: json.sid, status: json.status || 'queued', from };
      }
      return { success: false, error: json.message || `Twilio voice call failed (${res.status})` };
    } catch (err: any) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        return {
          success: false,
          error: 'Twilio call request timed out. Check Twilio Call Logs before retrying to avoid duplicate outbound calls.',
        };
      }
      return { success: false, error: err?.message || 'Twilio call error' };
    }
  }
}

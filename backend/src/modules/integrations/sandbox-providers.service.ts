/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * DocuSign, LawPay/AffiniPay & JudiciaLink Sandbox Integration Service
 *
 * STRICT SAFETY ENFORCEMENT:
 * - No live payments, live trust transactions, or live court filings permitted.
 * - Rejects production keys (`sk_live_`, non-sandbox env) in sandbox operations.
 * - Never fabricates upstream provider responses when credentials are missing.
 */

import crypto from 'crypto';
import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { IntegrationsService } from './integrations.service.js';
import { OAuthTokenVaultService } from './oauth-token-vault.service.js';
import { fetchWithRetry, generatePkcePair } from './http-retry.js';
import { StorageService } from '../documents/storage/storage.service.js';
import fs from 'fs';
import path from 'path';

export class SandboxProvidersService {
  // ===========================================================================
  // 1. DOCUSIGN SANDBOX (account-d.docusign.com / demo.docusign.net)
  // ===========================================================================

  static getDocuSignAuthorizationUrl(redirectUri: string, state: string) {
    IntegrationsService.loadSavedConfigurations();
    const integrationKey = process.env.DOCUSIGN_INTEGRATION_KEY;
    const envName = (process.env.DOCUSIGN_ENV || 'demo').toLowerCase();

    if (!integrationKey) {
      throw AppError.badRequest('DocuSign Integration Key is required before OAuth.', 'DOCUSIGN_KEY_MISSING');
    }

    const authBase =
      envName === 'production' ? 'https://account.docusign.com' : 'https://account-d.docusign.com';

    const pkce = generatePkcePair();
    const params = new URLSearchParams({
      response_type: 'code',
      scope: 'signature',
      client_id: integrationKey,
      redirect_uri: redirectUri,
      state,
      code_challenge: pkce.codeChallenge,
      code_challenge_method: pkce.codeChallengeMethod,
    });

    return {
      authUrl: `${authBase}/oauth/auth?${params.toString()}`,
      environment: envName,
      codeVerifier: pkce.codeVerifier,
    };
  }

  static async exchangeDocuSignCode(code: string, redirectUri: string, codeVerifier?: string) {
    IntegrationsService.loadSavedConfigurations();
    const integrationKey = process.env.DOCUSIGN_INTEGRATION_KEY;
    const secretKey = process.env.DOCUSIGN_SECRET_KEY;
    const envName = (process.env.DOCUSIGN_ENV || 'demo').toLowerCase();

    if (!integrationKey || !secretKey) {
      throw AppError.badRequest(
        'DocuSign Integration Key and Secret Key are required for OAuth exchange.',
        'DOCUSIGN_CREDENTIALS_MISSING'
      );
    }

    const authBase =
      envName === 'production' ? 'https://account.docusign.com' : 'https://account-d.docusign.com';

    const basic = Buffer.from(`${integrationKey}:${secretKey}`).toString('base64');
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      ...(codeVerifier ? { code_verifier: codeVerifier } : {}),
    });

    const res = await fetchWithRetry(`${authBase}/oauth/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });

    const data: any = await res.json();
    if (!res.ok || !data.access_token) {
      throw AppError.badRequest(
        `DocuSign OAuth failed (${res.status}): ${data.error_description || data.error || 'Token exchange rejected'}`,
        'DOCUSIGN_OAUTH_FAILED'
      );
    }

    const expiresAt = new Date(Date.now() + Number(data.expires_in || 28800) * 1000).toISOString();
    OAuthTokenVaultService.saveToken({
      providerId: 'docusign',
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt,
      scopes: ['signature'],
      updatedAt: new Date().toISOString(),
    });

    return { connected: true, environment: envName, expiresAt };
  }

  static async getValidDocuSignAccessToken(): Promise<string> {
    IntegrationsService.loadSavedConfigurations();
    const envName = (process.env.DOCUSIGN_ENV || 'demo').toLowerCase();
    const integrationKey = process.env.DOCUSIGN_INTEGRATION_KEY;
    const secretKey = process.env.DOCUSIGN_SECRET_KEY;
    const stored = OAuthTokenVaultService.getToken('docusign');

    if (
      stored?.accessToken &&
      (!stored.expiresAt || new Date(stored.expiresAt).getTime() > Date.now() + 60_000)
    ) {
      return stored.accessToken;
    }

    if (stored?.refreshToken && integrationKey && secretKey) {
      const authBase =
        envName === 'production' ? 'https://account.docusign.com' : 'https://account-d.docusign.com';
      const basic = Buffer.from(`${integrationKey}:${secretKey}`).toString('base64');
      const body = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: stored.refreshToken,
      });

      const res = await fetchWithRetry(`${authBase}/oauth/token`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basic}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
      });

      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data.access_token) {
        throw AppError.badRequest(
          `DocuSign token refresh failed (${res.status}): ${data.error_description || data.error || 'Refresh rejected'}`,
          'DOCUSIGN_TOKEN_REFRESH_FAILED'
        );
      }

      const expiresAt = new Date(Date.now() + Number(data.expires_in || 28800) * 1000).toISOString();
      OAuthTokenVaultService.saveToken({
        providerId: 'docusign',
        accessToken: data.access_token,
        refreshToken: data.refresh_token || stored.refreshToken,
        expiresAt,
        scopes: stored.scopes || ['signature'],
        updatedAt: new Date().toISOString(),
      });

      return data.access_token;
    }

    if (stored?.accessToken && stored.expiresAt && new Date(stored.expiresAt).getTime() <= Date.now()) {
      throw AppError.badRequest(
        'DocuSign OAuth token expired and no refresh token is available. Re-authorize DocuSign.',
        'DOCUSIGN_TOKEN_EXPIRED'
      );
    }

    if (process.env.DOCUSIGN_ACCESS_TOKEN) {
      return process.env.DOCUSIGN_ACCESS_TOKEN;
    }

    throw AppError.badRequest(
      'DocuSign OAuth Access Token is required. Complete DocuSign OAuth first.',
      'DOCUSIGN_SANDBOX_TOKEN_MISSING'
    );
  }

  static async createSandboxEnvelope(params: {
    matterId: string;
    signerName: string;
    signerEmail: string;
    documentTitle: string;
    pdfBuffer: Buffer;
    userId?: string;
    draftId?: string;
  }) {
    IntegrationsService.loadSavedConfigurations();
    const envName = (process.env.DOCUSIGN_ENV || 'demo').toLowerCase();
    if (envName === 'production') {
      throw AppError.forbidden(
        'DocuSign is set to production. Switch DOCUSIGN_ENV to demo/sandbox before running sandbox envelope tests.',
        'DOCUSIGN_SANDBOX_REQUIRED'
      );
    }

    const accountId = process.env.DOCUSIGN_ACCOUNT_ID;
    if (!accountId) {
      throw AppError.badRequest(
        'DocuSign Sandbox Account ID is required. Complete DocuSign Sandbox configuration first.',
        'DOCUSIGN_SANDBOX_TOKEN_MISSING'
      );
    }
    const accessToken = await this.getValidDocuSignAccessToken();

    const matter = await prisma.matter.findUnique({ where: { id: params.matterId } });
    if (!matter) throw AppError.notFound('Target matter not found.', 'MATTER_NOT_FOUND');

    const envelopePayload = {
      emailSubject: `[SANDBOX] Signature Request: ${params.documentTitle} (${matter.matterNumber})`,
      documents: [
        {
          documentBase64: params.pdfBuffer.toString('base64'),
          name: `${params.documentTitle}.pdf`,
          fileExtension: 'pdf',
          documentId: '1',
        },
      ],
      recipients: {
        signers: [
          {
            email: params.signerEmail,
            name: params.signerName,
            recipientId: '1',
            routingOrder: '1',
          },
        ],
      },
      status: 'sent',
    };

    const res = await fetchWithRetry(`https://demo.docusign.net/restapi/v2.1/accounts/${encodeURIComponent(accountId)}/envelopes`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(envelopePayload),
    });

    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || !data.envelopeId) {
      throw AppError.badRequest(
        `DocuSign Demo API returned HTTP ${res.status}: ${data.message || 'Envelope creation failed'}`,
        'DOCUSIGN_ENVELOPE_FAILED'
      );
    }

    OAuthTokenVaultService.setDocumentMapping(`docusign:${data.envelopeId}`, {
      provider: 'docusign',
      externalId: data.envelopeId,
      folderPath: matter.id,
      lastRev: params.draftId,
    });

    await prisma.auditLog
      .create({
        data: {
          userId: params.userId || null,
          userName: 'Sandbox Integration',
          userRole: 'super_admin',
          action: 'DOCUSIGN_SANDBOX_ENVELOPE_SENT',
          resourceType: 'MATTER',
          resourceId: matter.id,
          details: { envelopeId: data.envelopeId, status: data.status, matterNumber: matter.matterNumber } as any,
        },
      })
      .catch(() => {});

    return {
      envelopeId: data.envelopeId,
      status: data.status,
      matterNumber: matter.matterNumber,
      environment: 'demo.docusign.net',
    };
  }

  static verifyDocuSignConnectSignature(rawBody: string, signatureHeader?: string): boolean {
    const hmacSecret = process.env.DOCUSIGN_CONNECT_HMAC_KEY;
    if (!hmacSecret || !signatureHeader) return false;
    const expected = crypto.createHmac('sha256', hmacSecret).update(rawBody, 'utf8').digest('base64');
    const a = Buffer.from(expected);
    const b = Buffer.from(signatureHeader);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  static async getDocuSignEnvelopeStatus(envelopeId: string): Promise<{ envelopeId: string; status: string; completedAt?: string }> {
    IntegrationsService.loadSavedConfigurations();
    const accountId = process.env.DOCUSIGN_ACCOUNT_ID;
    if (!accountId) {
      throw AppError.badRequest('DocuSign Account ID is required.', 'DOCUSIGN_CREDENTIALS_MISSING');
    }
    const token = await this.getValidDocuSignAccessToken();

    const res = await fetchWithRetry(
      `https://demo.docusign.net/restapi/v2.1/accounts/${encodeURIComponent(accountId)}/envelopes/${encodeURIComponent(envelopeId)}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw AppError.badRequest(`DocuSign envelope status failed (${res.status}): ${data.message || 'API error'}`, 'DOCUSIGN_STATUS_FAILED');
    }
    return { envelopeId: data.envelopeId || envelopeId, status: data.status || 'unknown', completedAt: data.completedDateTime };
  }

  static async downloadSignedEnvelopeDocument(params: {
    envelopeId: string;
    matterId: string;
    draftId?: string;
    documentTitle?: string;
  }): Promise<{ documentId: string; fileName: string; storagePath: string; draftUpdated?: boolean }> {
    IntegrationsService.loadSavedConfigurations();
    const accountId = process.env.DOCUSIGN_ACCOUNT_ID;
    if (!accountId) {
      throw AppError.badRequest('DocuSign Account ID is required.', 'DOCUSIGN_CREDENTIALS_MISSING');
    }
    const token = await this.getValidDocuSignAccessToken();

    const res = await fetchWithRetry(
      `https://demo.docusign.net/restapi/v2.1/accounts/${encodeURIComponent(accountId)}/envelopes/${encodeURIComponent(params.envelopeId)}/documents/combined`,
      { headers: { Authorization: `Bearer ${token}`, Accept: 'application/pdf' } }
    );
    if (!res.ok) {
      throw AppError.badRequest(`DocuSign document download failed (${res.status}).`, 'DOCUSIGN_DOWNLOAD_FAILED');
    }

    const matter = await prisma.matter.findUnique({ where: { id: params.matterId } });
    if (!matter) {
      throw AppError.notFound(`Matter ${params.matterId} not found`, 'MATTER_NOT_FOUND');
    }

    const pdfBuffer = Buffer.from(await res.arrayBuffer());
    const safeFileName = `signed_${params.envelopeId.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
    const root = StorageService.getStorageRoot();
    const dir = path.resolve(root, 'vault', params.matterId);
    fs.mkdirSync(dir, { recursive: true });
    const fullPath = path.resolve(dir, safeFileName);
    fs.writeFileSync(fullPath, pdfBuffer);
    const storagePath = `vault/${params.matterId}/${safeFileName}`;

    const doc = await prisma.document.create({
      data: {
        documentCode: `DOC-DS-${Date.now().toString().slice(-6)}`,
        matterId: params.matterId,
        clientId: matter.clientId,
        title: params.documentTitle || `Signed DocuSign Envelope ${params.envelopeId}`,
        category: 'Executed Agreement',
      },
    });

    let draftUpdated = false;
    if (params.draftId) {
      await prisma.documentDraft
        .update({
          where: { id: params.draftId },
          data: {
            status: 'Signed',
            finalDocumentId: doc.id,
            pdfStorageKey: storagePath,
          },
        })
        .then(() => {
          draftUpdated = true;
        })
        .catch(() => {});
    }

    OAuthTokenVaultService.appendSyncLog({
      providerId: 'docusign',
      operation: 'DOWNLOAD_SIGNED_ENVELOPE',
      status: 'SUCCESS',
      matterId: params.matterId,
      externalId: params.envelopeId,
      details: `Saved signed PDF ${safeFileName} (${pdfBuffer.length} bytes)`,
    });

    return { documentId: doc.id, fileName: safeFileName, storagePath, draftUpdated };
  }

  // ===========================================================================
  // 2. LAWPAY / AFFINIPAY SANDBOX (NO LIVE CHARGES PERMITTED)
  // ===========================================================================

  static async initiateSandboxPayment(params: {
    matterId: string;
    amountCents: number;
    methodToken: string;
    accountCategory: 'TRUST' | 'OPERATING';
    reference?: string;
    userId?: string;
  }) {
    IntegrationsService.loadSavedConfigurations();
    const envName = (process.env.LAWPAY_ENV || 'sandbox').toLowerCase();
    const secretKey = process.env.LAWPAY_SECRET_KEY || '';
    const accountId =
      params.accountCategory === 'TRUST'
        ? process.env.LAWPAY_TRUST_ACCOUNT_ID || process.env.LAWPAY_MERCHANT_ID
        : process.env.LAWPAY_OPERATING_ACCOUNT_ID || process.env.LAWPAY_MERCHANT_ID;

    if (envName === 'production' || secretKey.startsWith('sk_live_')) {
      throw AppError.forbidden(
        'SAFETY GUARD: Live LawPay secret keys or production environment cannot be invoked for sandbox payment testing.',
        'LIVE_PAYMENT_PROHIBITED'
      );
    }

    if (!secretKey || !accountId) {
      throw AppError.badRequest(
        'LawPay Sandbox Secret Key (test key) and Test Account ID are required.',
        'LAWPAY_SANDBOX_CREDENTIALS_MISSING'
      );
    }

    const matter = await prisma.matter.findUnique({ where: { id: params.matterId } });
    if (!matter) throw AppError.notFound('Target matter not found.', 'MATTER_NOT_FOUND');

    const res = await fetch('https://api.affinipay.com/v1/charges', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: Math.round(params.amountCents),
        method: params.methodToken,
        account_id: accountId,
        reference: params.reference || `SANDBOX-${matter.matterNumber}`,
      }),
      signal: AbortSignal.timeout(10000),
    });

    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw AppError.badRequest(
        `AffiniPay Sandbox returned HTTP ${res.status}: ${json.messages?.[0]?.message || json.message || 'Charge rejected'}`,
        'LAWPAY_SANDBOX_ERROR'
      );
    }

    OAuthTokenVaultService.appendSyncLog({
      providerId: 'lawpay',
      operation: `SANDBOX_CHARGE_${params.accountCategory}`,
      status: 'SUCCESS',
      matterId: matter.id,
      externalId: json.id,
      details: `Sandbox ${params.accountCategory} charge ($${(params.amountCents / 100).toFixed(2)}) isolated to account ${accountId}`,
    });

    return {
      transactionId: json.id,
      status: json.status,
      accountCategory: params.accountCategory,
      isolatedAccountId: accountId,
      environment: 'sandbox',
    };
  }

  static async createLawPaySandboxPaymentLink(params: {
    matterId: string;
    amountCents: number;
    accountCategory: 'TRUST' | 'OPERATING';
    description?: string;
  }): Promise<{ paymentLinkId: string; url: string; accountCategory: string; environment: 'sandbox' }> {
    IntegrationsService.loadSavedConfigurations();
    const envName = (process.env.LAWPAY_ENV || 'sandbox').toLowerCase();
    const secretKey = process.env.LAWPAY_SECRET_KEY || '';
    const accountId = params.accountCategory === 'TRUST' ? process.env.LAWPAY_TRUST_ACCOUNT_ID : process.env.LAWPAY_OPERATING_ACCOUNT_ID;

    if (envName === 'production' || secretKey.startsWith('sk_live_')) {
      throw AppError.forbidden('SAFETY GUARD: Live LawPay payment links are strictly prohibited.', 'LIVE_PAYMENT_PROHIBITED');
    }
    if (!secretKey || !accountId) {
      throw AppError.badRequest(`LawPay Sandbox Secret Key and ${params.accountCategory} Account ID are required.`, 'LAWPAY_SANDBOX_CREDENTIALS_MISSING');
    }

    const matter = await prisma.matter.findUnique({ where: { id: params.matterId } });
    if (!matter) {
      throw AppError.notFound(`Matter ${params.matterId} not found`, 'MATTER_NOT_FOUND');
    }

    const res = await fetchWithRetry('https://api.affinipay.com/v1/payment_links', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${secretKey}:`).toString('base64')}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: params.amountCents,
        account_id: accountId,
        reference: matter.matterNumber,
        description: params.description || `Retainer / Invoice payment for ${matter.matterNumber}`,
      }),
    });

    const json: any = await res.json().catch(() => ({}));
    if (!res.ok || !json.id) {
      throw AppError.badRequest(`LawPay payment link failed (${res.status}): ${json.message || 'Gateway error'}`, 'LAWPAY_PAYMENT_LINK_FAILED');
    }

    return {
      paymentLinkId: json.id,
      url: json.url || json.payment_url || '',
      accountCategory: params.accountCategory,
      environment: 'sandbox',
    };
  }

  static async getLawPaySandboxTransactionStatus(transactionId: string): Promise<{ transactionId: string; status: string; amountCents?: number }> {
    IntegrationsService.loadSavedConfigurations();
    const envName = (process.env.LAWPAY_ENV || 'sandbox').toLowerCase();
    const secretKey = process.env.LAWPAY_SECRET_KEY || '';
    if (envName === 'production' || secretKey.startsWith('sk_live_')) {
      throw AppError.forbidden('SAFETY GUARD: Live LawPay queries prohibited in sandbox mode.', 'LIVE_PAYMENT_PROHIBITED');
    }
    if (!secretKey) {
      throw AppError.badRequest('LawPay Sandbox Secret Key is required.', 'LAWPAY_SANDBOX_CREDENTIALS_MISSING');
    }

    const res = await fetchWithRetry(`https://api.affinipay.com/v1/charges/${encodeURIComponent(transactionId)}`, {
      headers: { Authorization: `Basic ${Buffer.from(`${secretKey}:`).toString('base64')}` },
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw AppError.badRequest(`LawPay status query failed (${res.status}): ${json.message || 'Gateway error'}`, 'LAWPAY_STATUS_FAILED');
    }
    return { transactionId: json.id || transactionId, status: json.status || 'unknown', amountCents: json.amount };
  }

  // ===========================================================================
  // 3. JUDICIALINK / UTAH COURTS STAGE SANDBOX (NO LIVE COURT FILINGS)
  // ===========================================================================

  static async submitSandboxCourtFiling(params: {
    matterId: string;
    envelopeNumber: string;
    manifestJson: Record<string, any>;
    userId?: string;
  }) {
    IntegrationsService.loadSavedConfigurations();
    const envName = (process.env.JUDICIALINK_ENV || 'sandbox').toLowerCase();
    const apiKey = process.env.JUDICIALINK_API_KEY || process.env.UTAH_EFILING_API_KEY;
    const firmCode = process.env.JUDICIALINK_FIRM_CODE || process.env.UTAH_EFILING_FIRM_ID;
    const stageUrl = process.env.JUDICIALINK_STAGE_URL;

    if (envName === 'production') {
      throw AppError.forbidden(
        'SAFETY GUARD: Production court filing is strictly prohibited. Only Utah Courts Stage/Sandbox submissions are permitted.',
        'LIVE_FILING_PROHIBITED'
      );
    }

    if (!apiKey || !firmCode || !stageUrl) {
      throw AppError.badRequest(
        'JudiciaLink Stage URL, API Key, and Utah Bar Firm Code are required for sandbox e-filing submission (requires EFSP approval).',
        'JUDICIALINK_STAGE_CREDENTIALS_MISSING'
      );
    }

    const res = await fetch(`${stageUrl.replace(/\/+$/, '')}/filings`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'X-Firm-Code': firmCode,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        envelopeNumber: params.envelopeNumber,
        matterId: params.matterId,
        manifest: params.manifestJson,
      }),
      signal: AbortSignal.timeout(10000),
    });

    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw AppError.badRequest(
        `JudiciaLink Stage Gateway returned HTTP ${res.status}: ${json.message || 'Filing rejected'}`,
        'JUDICIALINK_STAGE_ERROR'
      );
    }

    OAuthTokenVaultService.appendSyncLog({
      providerId: 'judicialink',
      operation: 'SANDBOX_COURT_FILING',
      status: 'SUCCESS',
      matterId: params.matterId,
      externalId: json.filingId || params.envelopeNumber,
      details: `Stage filing acknowledged for envelope ${params.envelopeNumber}`,
    });

    return {
      filingId: json.filingId || params.envelopeNumber,
      status: json.status || 'STAGE_ACCEPTED',
      environment: 'stage',
    };
  }
}

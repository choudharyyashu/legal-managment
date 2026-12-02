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

    const params = new URLSearchParams({
      response_type: 'code',
      scope: 'signature',
      client_id: integrationKey,
      redirect_uri: redirectUri,
      state,
    });

    return { authUrl: `${authBase}/oauth/auth?${params.toString()}`, environment: envName };
  }

  static async exchangeDocuSignCode(code: string, redirectUri: string) {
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
    const body = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri });

    const res = await fetch(`${authBase}/oauth/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
      signal: AbortSignal.timeout(10000),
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

  static async createSandboxEnvelope(params: {
    matterId: string;
    signerName: string;
    signerEmail: string;
    documentTitle: string;
    pdfBuffer: Buffer;
    userId?: string;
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
    const tokenRecord = OAuthTokenVaultService.getToken('docusign');
    if (!accountId || !tokenRecord?.accessToken) {
      throw AppError.badRequest(
        'DocuSign Sandbox Account ID and OAuth Access Token are required. Complete DocuSign Sandbox OAuth first.',
        'DOCUSIGN_SANDBOX_TOKEN_MISSING'
      );
    }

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

    const res = await fetch(`https://demo.docusign.net/restapi/v2.1/accounts/${encodeURIComponent(accountId)}/envelopes`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenRecord.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(envelopePayload),
      signal: AbortSignal.timeout(12000),
    });

    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || !data.envelopeId) {
      throw AppError.badRequest(
        `DocuSign Demo API returned HTTP ${res.status}: ${data.message || 'Envelope creation failed'}`,
        'DOCUSIGN_ENVELOPE_FAILED'
      );
    }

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

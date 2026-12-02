/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * External Integrations Controller (F05)
 */

import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { AppError } from '../../errors/AppError.js';
import { IntegrationsService } from './integrations.service.js';
import { CosmolexBridgeService } from './cosmolex-bridge.service.js';
import { M365GraphService } from './m365-graph.service.js';
import { DropboxService } from './dropbox.service.js';
import { TimingService } from './timing.service.js';
import { SandboxProvidersService } from './sandbox-providers.service.js';
import { OAuthTokenVaultService } from './oauth-token-vault.service.js';
import { IntegrationProviderId } from './integrations.types.js';

const pendingOAuthStates = new Map<string, { provider: string; redirectUri: string; expiresAt: number }>();

export class IntegrationsController {
  static getStatuses(req: Request, res: Response, next: NextFunction): void {
    try {
      const data = IntegrationsService.getStatuses();
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static getSyncLogs(req: Request, res: Response, next: NextFunction): void {
    try {
      const providerId = req.query.providerId ? String(req.query.providerId) : undefined;
      const data = OAuthTokenVaultService.getSyncLogs(providerId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async getCosmolexStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await CosmolexBridgeService.getBoundaryStatus();
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async stageCosmolexBatch(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = (req as any).user;
      const { entryIds } = req.body;
      const data = await CosmolexBridgeService.stageExportBatch(entryIds, {
        userId: user?.id || 'system',
        userName: user?.name || user?.email || 'Authorized Staff',
        userRole: user?.role || 'staff',
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async transmitCosmolexBatch(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = (req as any).user;
      const { entryIds } = req.body;
      const data = await CosmolexBridgeService.transmitApprovedEntries(entryIds, {
        userId: user?.id || 'system',
        userName: user?.name || user?.email || 'Authorized Staff',
        userRole: user?.role || 'staff',
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      res.json({ success: data.transmitted, data });
    } catch (err) {
      next(err);
    }
  }

  static async reconcileCosmolexMatter(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await CosmolexBridgeService.reconcileMatterWithCosmoLex(req.params.matterId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async testConnection(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const providerId = req.params.id as IntegrationProviderId;
      const data = await IntegrationsService.testConnection(providerId, req.body);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async saveConfig(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const providerId = req.params.id as IntegrationProviderId;
      const user = (req as any).user;
      const data = await IntegrationsService.saveConfiguration(providerId, req.body, user);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async disconnect(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const providerId = req.params.id as IntegrationProviderId;
      const user = (req as any).user;
      const data = await IntegrationsService.disconnect(providerId, user);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  // ===========================================================================
  // OAUTH AUTHORIZATION & CALLBACK HANDLERS
  // ===========================================================================

  static startOAuth(req: Request, res: Response, next: NextFunction): void {
    try {
      const provider = String(req.params.provider).toLowerCase();
      const now = Date.now();
      for (const [k, v] of pendingOAuthStates.entries()) {
        if (v.expiresAt < now) pendingOAuthStates.delete(k);
      }

      const defaultCallback = `${req.protocol}://${req.get('host')}/api/v1/integrations/oauth/${provider}/callback`;
      const requestedRedirect = req.query.redirectUri ? String(req.query.redirectUri) : defaultCallback;
      const redirectUri = requestedRedirect;
      const state = crypto.randomBytes(24).toString('hex');
      const initiatorUserId = (req as any).user?.id || 'system';
      pendingOAuthStates.set(state, {
        provider,
        redirectUri,
        userId: initiatorUserId,
        expiresAt: now + 10 * 60 * 1000,
      } as any);

      let result: any;
      if (provider === 'm365' || provider === 'onedrive') {
        result = M365GraphService.getAuthorizationUrl(redirectUri, state);
      } else if (provider === 'dropbox') {
        result = DropboxService.getAuthorizationUrl(redirectUri, state);
      } else if (provider === 'docusign') {
        result = SandboxProvidersService.getDocuSignAuthorizationUrl(redirectUri, state);
      } else {
        throw AppError.badRequest(`OAuth authorization is not applicable for '${provider}'.`, 'OAUTH_NOT_SUPPORTED');
      }

      res.json({ success: true, data: { ...result, state, redirectUri } });
    } catch (err) {
      next(err);
    }
  }

  static async handleOAuthCallback(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const provider = String(req.params.provider).toLowerCase();
      const code = String(req.query.code || req.body?.code || '');
      const state = String(req.query.state || req.body?.state || '');

      if (!code || !state) {
        throw AppError.badRequest('OAuth authorization code and state are required.', 'OAUTH_PARAMS_MISSING');
      }

      const pending = pendingOAuthStates.get(state);
      if (!pending || pending.provider !== provider || pending.expiresAt < Date.now()) {
        throw AppError.forbidden('Invalid or expired OAuth state parameter.', 'INVALID_OAUTH_STATE');
      }
      pendingOAuthStates.delete(state);

      let result: any;
      if (provider === 'm365' || provider === 'onedrive') {
        result = await M365GraphService.exchangeAuthorizationCode(code, pending.redirectUri);
      } else if (provider === 'dropbox') {
        result = await DropboxService.exchangeAuthorizationCode(code, pending.redirectUri);
      } else if (provider === 'docusign') {
        result = await SandboxProvidersService.exchangeDocuSignCode(code, pending.redirectUri);
      } else {
        throw AppError.badRequest(`Unsupported OAuth callback provider '${provider}'.`, 'OAUTH_NOT_SUPPORTED');
      }

      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  // ===========================================================================
  // PRIORITY PROVIDER SYNC ACTIONS
  // ===========================================================================

  static async syncM365Emails(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = (req as any).user;
      const data = await M365GraphService.syncOutlookEmails({
        mailboxEmail: req.body?.mailboxEmail,
        top: req.body?.top ? Number(req.body.top) : undefined,
        userId: user?.id,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async syncM365CalendarEvent(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await M365GraphService.syncCalendarEventToOutlook(req.params.eventId, req.body?.mailboxEmail);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async syncSharePointDocument(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const file = (req as any).file;
      const buffer = file?.buffer || Buffer.from(req.body?.content || '', 'utf8');
      if (!req.body?.matterNumber || (!file && !req.body?.content)) {
        throw AppError.badRequest('matterNumber and file upload (or content) are required.', 'SYNC_PAYLOAD_INVALID');
      }
      const data = await M365GraphService.syncDocumentToSharePoint({
        matterNumber: req.body.matterNumber,
        matterId: req.body.matterId,
        fileName: file?.originalname || req.body.fileName || 'Document.docx',
        buffer,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async syncDropboxDocument(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const file = (req as any).file;
      const buffer = file?.buffer || Buffer.from(req.body?.content || '', 'utf8');
      if (!req.body?.matterNumber || (!file && !req.body?.content)) {
        throw AppError.badRequest('matterNumber and file upload (or content) are required.', 'SYNC_PAYLOAD_INVALID');
      }
      const data = await DropboxService.uploadOrReviseDocument({
        matterNumber: req.body.matterNumber,
        matterId: req.body.matterId,
        fileName: file?.originalname || req.body.fileName || 'Document.docx',
        buffer,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async importTimingActivities(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = (req as any).user;
      const data = await TimingService.importActivities({
        startDate: req.body?.startDate,
        endDate: req.body?.endDate,
        userId: user?.id,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async sendTwilioSms(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { to, message } = req.body;
      if (!to || !message) {
        throw AppError.badRequest('Recipient phone number (to) and SMS message are required.', 'SMS_PARAMS_REQUIRED');
      }
      const result = await IntegrationsService.sendTwilioSms(to, message);
      if (!result.success) {
        throw AppError.badRequest(result.error || 'Twilio SMS dispatch failed.', 'TWILIO_DISPATCH_FAILED');
      }
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  // ===========================================================================
  // SANDBOX ENDPOINTS (DOCUSIGN, LAWPAY, JUDICIALINK)
  // ===========================================================================

  static async createDocuSignSandboxEnvelope(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = (req as any).user;
      const file = (req as any).file;
      const pdfBuffer = file?.buffer || Buffer.from(req.body?.pdfBase64 || '', 'base64');
      const data = await SandboxProvidersService.createSandboxEnvelope({
        matterId: req.body.matterId,
        signerName: req.body.signerName,
        signerEmail: req.body.signerEmail,
        documentTitle: req.body.documentTitle || 'Retainer Agreement',
        pdfBuffer,
        userId: user?.id,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async createLawPaySandboxCharge(req: Request, res: Response, next: NextFunction): Promise<void> {
    return this.initiateLawPaySandboxCharge(req, res, next);
  }

  static async initiateLawPaySandboxCharge(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = (req as any).user;
      const data = await SandboxProvidersService.initiateSandboxPayment({
        matterId: req.body.matterId,
        amountCents: Number(req.body.amountCents),
        methodToken: req.body.methodToken,
        accountCategory: req.body.accountCategory === 'OPERATING' ? 'OPERATING' : 'TRUST',
        reference: req.body.reference,
        userId: user?.id,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async submitJudiciaLinkSandbox(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = (req as any).user;
      const data = await SandboxProvidersService.submitSandboxCourtFiling({
        matterId: req.body.matterId,
        envelopeNumber: req.body.envelopeNumber,
        manifestJson: req.body.manifest || {},
        userId: user?.id,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  // ===========================================================================
  // VERIFIED UPSTREAM WEBHOOK RECEIVERS
  // ===========================================================================

  static handleM365Webhook(req: Request, res: Response): void {
    if (req.query.validationToken) {
      res.status(200).type('text/plain').send(String(req.query.validationToken));
      return;
    }

    const notifications: any[] = Array.isArray(req.body?.value) ? req.body.value : [];
    const invalid = notifications.some((n) => !M365GraphService.verifyWebhookClientState(n?.clientState));
    if (notifications.length === 0 || invalid) {
      res.status(403).json({ success: false, error: { code: 'INVALID_M365_CLIENT_STATE', message: 'Invalid Graph clientState' } });
      return;
    }

    OAuthTokenVaultService.appendSyncLog({
      providerId: 'm365',
      operation: 'GRAPH_WEBHOOK_RECEIVED',
      status: 'SUCCESS',
      details: `Received ${notifications.length} verified Graph change notification(s).`,
    });
    res.status(202).json({ success: true, received: notifications.length });
  }

  static handleDocuSignWebhook(req: Request, res: Response): void {
    const sig = req.get('x-docusign-signature-1');
    const rawBuf = (req as any).rawBody as Buffer | undefined;
    const raw = rawBuf ? rawBuf.toString('utf8') : (typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}));
    if (!SandboxProvidersService.verifyDocuSignConnectSignature(raw, sig)) {
      res.status(403).json({ success: false, error: { code: 'INVALID_DOCUSIGN_SIGNATURE', message: 'DocuSign HMAC verification failed' } });
      return;
    }

    OAuthTokenVaultService.appendSyncLog({
      providerId: 'docusign',
      operation: 'CONNECT_STATUS_CALLBACK',
      status: 'SUCCESS',
      externalId: req.body?.data?.envelopeId || req.body?.envelopeId || null,
      details: `Envelope status event: ${req.body?.event || req.body?.status || 'updated'}`,
    });
    res.status(200).json({ success: true });
  }

  static handleLawPayWebhook(req: Request, res: Response): void {
    const webhookSecret = process.env.LAWPAY_WEBHOOK_SECRET || '';
    const sig = req.get('x-affinipay-signature') || req.get('x-lawpay-signature') || '';
    if (!webhookSecret || !sig) {
      res.status(403).json({ success: false, error: { code: 'INVALID_LAWPAY_SIGNATURE', message: 'LawPay webhook secret/signature missing' } });
      return;
    }
    const rawBuf = (req as any).rawBody as Buffer | undefined;
    const raw = rawBuf ? rawBuf.toString('utf8') : (typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}));
    const expected = crypto.createHmac('sha256', webhookSecret).update(raw, 'utf8').digest('hex');
    const a = Buffer.from(expected);
    const b = Buffer.from(sig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(403).json({ success: false, error: { code: 'INVALID_LAWPAY_SIGNATURE', message: 'LawPay HMAC verification failed' } });
      return;
    }

    OAuthTokenVaultService.appendSyncLog({
      providerId: 'lawpay',
      operation: 'LAWPAY_SANDBOX_CALLBACK',
      status: 'SUCCESS',
      externalId: req.body?.id || req.body?.transactionId || null,
      details: `LawPay webhook event: ${req.body?.event || req.body?.status || 'received'}`,
    });
    res.status(200).json({ success: true });
  }
}

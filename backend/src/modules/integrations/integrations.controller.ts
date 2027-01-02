/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * External Integrations Controller (F05)
 */

import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { IntegrationsService } from './integrations.service.js';
import { CosmolexBridgeService } from './cosmolex-bridge.service.js';
import { M365GraphService } from './m365-graph.service.js';
import { DropboxService } from './dropbox.service.js';
import { TimingService } from './timing.service.js';
import { SandboxProvidersService } from './sandbox-providers.service.js';
import { OAuthTokenVaultService } from './oauth-token-vault.service.js';
import { IntegrationSyncService, IntegrationSchedulerService } from './integration-sync.service.js';
import { IntegrationProviderId } from './integrations.types.js';
import { CommunicationService } from '../communications/communication.service.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { firmDate } from '../../utils/firm-time.js';

function buildFrontendIntegrationsUrl(params: Record<string, string>): string {
  const origin = (process.env.CLIENT_ORIGIN || 'http://localhost:3000').split(',')[0].trim().replace(/\/+$/, '');
  return `${origin}/settings/integrations?${new URLSearchParams(params).toString()}`;
}

function isAllowedOAuthRedirectUri(redirectUri: string, req: Request): boolean {
  try {
    const parsed = new URL(redirectUri);
    const reqHost = req.get('host');
    if (reqHost && parsed.host === reqHost) return true;
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') return true;
    const allowlist = (process.env.OAUTH_REDIRECT_ALLOWLIST || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return allowlist.some((allowed) => redirectUri.startsWith(allowed));
  } catch {
    return false;
  }
}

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

      const defaultCallback = `${req.protocol}://${req.get('host')}/api/v1/integrations/oauth/${provider}/callback`;
      const requestedRedirect = req.query.redirectUri ? String(req.query.redirectUri) : defaultCallback;
      if (!isAllowedOAuthRedirectUri(requestedRedirect, req)) {
        throw AppError.forbidden('OAuth redirectUri is not in the configured allowlist.', 'INVALID_OAUTH_REDIRECT_URI');
      }
      const redirectUri = requestedRedirect;
      const state = crypto.randomBytes(24).toString('hex');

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

      OAuthTokenVaultService.savePendingOAuthState(state, {
        provider,
        redirectUri,
        codeVerifier: result.codeVerifier,
        expiresAt: now + 10 * 60 * 1000,
      });

      const { codeVerifier: _omitted, ...publicResult } = result;
      res.json({ success: true, data: { ...publicResult, state, redirectUri } });
    } catch (err) {
      next(err);
    }
  }

  static async handleOAuthCallback(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const provider = String(req.params.provider).toLowerCase();
      if (req.query.error) {
        const desc = String(req.query.error_description || req.query.error);
        throw AppError.badRequest(`Provider OAuth error: ${desc}`, 'OAUTH_PROVIDER_ERROR');
      }
      const code = String(req.query.code || req.body?.code || '');
      const state = String(req.query.state || req.body?.state || '');

      if (!code || !state) {
        throw AppError.badRequest('OAuth authorization code and state are required.', 'OAUTH_PARAMS_MISSING');
      }

      const pending = OAuthTokenVaultService.consumePendingOAuthState(state);
      if (!pending || pending.provider !== provider) {
        throw AppError.forbidden('Invalid or expired OAuth state parameter.', 'INVALID_OAUTH_STATE');
      }

      let result: any;
      if (provider === 'm365' || provider === 'onedrive') {
        result = await M365GraphService.exchangeAuthorizationCode(code, pending.redirectUri, pending.codeVerifier);
      } else if (provider === 'dropbox') {
        result = await DropboxService.exchangeAuthorizationCode(code, pending.redirectUri, pending.codeVerifier);
      } else if (provider === 'docusign') {
        result = await SandboxProvidersService.exchangeDocuSignCode(code, pending.redirectUri, pending.codeVerifier);
      } else {
        throw AppError.badRequest(`Unsupported OAuth callback provider '${provider}'.`, 'OAUTH_NOT_SUPPORTED');
      }

      if (req.query.format === 'json') {
        res.json({ success: true, data: result });
        return;
      }
      res.redirect(buildFrontendIntegrationsUrl({ oauth: 'success', provider }));
    } catch (err: any) {
      if (req.query.format === 'json') {
        next(err);
        return;
      }
      res.redirect(
        buildFrontendIntegrationsUrl({
          oauth: 'error',
          provider: String(req.params.provider || ''),
          message: String(err?.message || 'OAuth authorization failed').slice(0, 200),
        })
      );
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
        daysBack: req.body?.daysBack,
        userId: user?.id,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  private static async persistOutboundTwilioCommunication(
    req: Request,
    params: {
      channel: 'SMS' | 'VOICE_CALL';
      to: string;
      from?: string;
      sid?: string;
      subject: string;
      summary: string;
      matterId?: string;
      clientId?: string;
      senderName?: string;
      logCommunication?: boolean;
    }
  ) {
    if (!params.logCommunication && !params.matterId && !params.clientId) {
      return null;
    }

    const publicBackendUrl = (process.env.PUBLIC_BACKEND_URL || '').trim();
    const initialStatus =
      params.channel === 'VOICE_CALL' && publicBackendUrl.startsWith('https://') ? 'Queued' : 'Filed';

    try {
      if (params.sid) {
        const existing = await prisma.communication.findFirst({
          where: { sourceIdentifier: params.sid },
        });
        if (existing) return existing;
      }

      let resolvedClientId = params.clientId || undefined;
      if (params.matterId && !resolvedClientId) {
        const matter = await prisma.matter.findUnique({
          where: { id: params.matterId },
          select: { clientId: true },
        });
        if (matter?.clientId) resolvedClientId = matter.clientId;
      }

      const actor = ((req as any).user || {}) as AuthenticatedUser;
      const senderLabel =
        params.senderName ||
        (params.from ? `${actor.email || 'Firm Counsel'} (${params.from})` : actor.email || 'Firm Counsel');

      return await CommunicationService.createCommunication(
        {
          clientId: resolvedClientId,
          matterId: params.matterId || undefined,
          type: params.channel === 'VOICE_CALL' ? 'Voice Call' : 'Mobile Message',
          subject: params.subject,
          sender: senderLabel,
          recipient: params.to,
          summary: params.summary,
          direction: 'OUTBOUND',
          status: initialStatus,
          sourceIdentifier: params.sid || undefined,
          date: new Date(),
        },
        actor
      );
    } catch {
      return null;
    }
  }

  static async sendTwilioSms(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { to, message, matterId, clientId, notes, senderName, subject, statusCallbackUrl, logCommunication } = req.body || {};
      if (!to || !message) {
        throw AppError.badRequest('Recipient phone number (to) and SMS message are required.', 'SMS_PARAMS_REQUIRED');
      }
      const result = await IntegrationsService.sendTwilioSms(to, message, { statusCallbackUrl });
      if (!result.success) {
        throw AppError.badRequest(result.error || 'Twilio SMS dispatch failed.', 'TWILIO_DISPATCH_FAILED');
      }
      const communication = await IntegrationsController.persistOutboundTwilioCommunication(req, {
        channel: 'SMS',
        to,
        from: result.from,
        sid: result.sid,
        subject: subject || `Outbound Twilio SMS to ${to}`,
        summary: notes || message,
        matterId,
        clientId,
        senderName,
        logCommunication: logCommunication !== false && Boolean(matterId || clientId || logCommunication),
      });
      res.json({ success: true, data: { ...result, communication } });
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
        draftId: req.body?.draftId || undefined,
        documentId: req.body?.documentId || undefined,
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

    const newNotificationKeys: string[] = [];
    for (const n of notifications) {
      const key = n?.subscriptionId && n?.resourceData?.id
        ? `m365:${n.subscriptionId}:${n.resourceData.id}:${n.changeType || 'change'}`
        : null;
      if (!key || !OAuthTokenVaultService.hasProcessedWebhookEvent(key)) {
        if (key) newNotificationKeys.push(key);
      }
    }

    if (notifications.every((n) => n?.subscriptionId && n?.resourceData?.id) && newNotificationKeys.length === 0) {
      res.status(202).json({ success: true, duplicate: true, received: notifications.length });
      return;
    }
    for (const key of newNotificationKeys) {
      OAuthTokenVaultService.markWebhookEventProcessed(key);
    }

    // Pull the new mail shortly (debounced background sync)
    IntegrationSchedulerService.triggerOutlookSync();

    OAuthTokenVaultService.appendSyncLog({
      providerId: 'm365',
      operation: 'GRAPH_WEBHOOK_RECEIVED',
      status: 'SUCCESS',
      details: `Received ${notifications.length} verified Graph change notification(s).`,
    });
    res.status(202).json({ success: true, received: notifications.length });
  }

  static async handleDocuSignWebhook(req: Request, res: Response): Promise<void> {
    const sig = req.get('x-docusign-signature-1');
    const rawBuf = (req as any).rawBody as Buffer | undefined;
    const raw = rawBuf ? rawBuf.toString('utf8') : (typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}));
    if (!SandboxProvidersService.verifyDocuSignConnectSignature(raw, sig)) {
      res.status(403).json({ success: false, error: { code: 'INVALID_DOCUSIGN_SIGNATURE', message: 'DocuSign HMAC verification failed' } });
      return;
    }

    const envelopeId = req.body?.data?.envelopeId || req.body?.envelopeId || null;
    const eventName = String(req.body?.event || req.body?.status || 'updated');
    const eventKey = envelopeId ? `docusign:${envelopeId}:${eventName}` : null;
    if (eventKey && OAuthTokenVaultService.hasProcessedWebhookEvent(eventKey)) {
      res.status(200).json({ success: true, duplicate: true });
      return;
    }
    if (eventKey) OAuthTokenVaultService.markWebhookEventProcessed(eventKey);

    if (envelopeId && /envelope-completed|completed|signed/i.test(eventName)) {
      const mapping = OAuthTokenVaultService.getDocumentMapping(`docusign:${envelopeId}`);
      const matterId = req.body?.matterId || mapping?.folderPath || null;
      const draftId = req.body?.draftId || mapping?.lastRev || undefined;

      let downloadedDocId: string | null = null;
      if (matterId && process.env.DOCUSIGN_ACCOUNT_ID) {
        try {
          const downloaded = await SandboxProvidersService.downloadSignedEnvelopeDocument({
            envelopeId: String(envelopeId),
            matterId: String(matterId),
            draftId: draftId ? String(draftId) : undefined,
          });
          downloadedDocId = downloaded.documentId;
        } catch {
          // Non-fatal: still update draft status if known and log audit
        }
      }

      if (!downloadedDocId && draftId) {
        await prisma.documentDraft
          .update({
            where: { id: String(draftId) },
            data: { status: 'Signed' },
          })
          .catch(() => {});
      }

      await prisma.auditLog
        .create({
          data: {
            userId: null,
            userName: 'DocuSign Connect',
            userRole: 'system',
            action: 'DOCUSIGN_ENVELOPE_COMPLETED',
            resourceType: 'INTEGRATION',
            resourceId: String(envelopeId),
            details: { envelopeId, event: eventName, matterId, draftId, downloadedDocId } as any,
          },
        })
        .catch(() => {});
    }

    OAuthTokenVaultService.appendSyncLog({
      providerId: 'docusign',
      operation: 'CONNECT_STATUS_CALLBACK',
      status: 'SUCCESS',
      externalId: envelopeId,
      details: `Envelope status event: ${eventName}`,
    });
    res.status(200).json({ success: true });
  }

  static async handleLawPayWebhook(req: Request, res: Response): Promise<void> {
    // LawPay does not sign its webhooks and says that anyone can post to this address. Only the event id is taken from
    // the request; the event itself is read from LawPay with the firm's key.
    const eventId = String(req.body?.id || '');
    if (!/^[\w-]{6,64}$/.test(eventId)) {
      res.status(400).json({ success: false, error: { code: 'INVALID_LAWPAY_EVENT', message: 'No event id' } });
      return;
    }
    const eventKey = `lawpay:${eventId}`;
    if (OAuthTokenVaultService.hasProcessedWebhookEvent(eventKey)) {
      res.status(200).json({ success: true, duplicate: true });
      return;
    }
    let event;
    try {
      event = await SandboxProvidersService.readLawPayEvent(eventId);
    } catch (err: any) {
      // Anything but 200 makes LawPay send the event again later.
      res.status(err?.statusCode || 502).json({ success: false, error: { code: err?.code || 'LAWPAY_EVENT_NOT_CONFIRMED', message: 'The event was not confirmed by LawPay' } });
      return;
    }
    const done = () => OAuthTokenVaultService.markWebhookEventProcessed(eventKey);
    const payment = event.data;
    const txId = payment.id || null;
    const eventName = event.type;
    const reference = String(payment.reference || '');

    if (txId && /^transaction\.(failed|voided)$/.test(eventName)) {
      await prisma.auditLog
        .create({
          data: {
            userId: null,
            userName: 'LawPay Webhook',
            userRole: 'system',
            action: 'LAWPAY_PAYMENT_FAILED',
            resourceType: 'INVOICE',
            resourceId: reference || String(txId),
            details: { transactionReference: String(txId), event: eventName } as any,
          },
        })
        .catch(() => {});

      OAuthTokenVaultService.appendSyncLog({
        providerId: 'lawpay',
        operation: 'LAWPAY_SANDBOX_CALLBACK',
        status: 'ERROR',
        externalId: txId,
        details: `LawPay payment failed/declined event: ${eventName}`,
      });
      done();
      res.status(200).json({ success: true, recorded: false, status: eventName });
      return;
    }

    // A refund is also a completed transaction; only a charge is a payment.
    if (txId && eventName === 'transaction.completed' && payment.type === 'CHARGE' && reference) {
      const amountDollars = Number(payment.amount || 0) / 100;
      if (amountDollars > 0) {
        try {
          await prisma.$transaction(async (tx) => {
            const existingPayment = await tx.paymentRecord.findFirst({
              where: { transactionReference: String(txId) },
            });
            if (existingPayment) return;

            const invoice = await tx.invoice.findFirst({
              where: { OR: [{ id: reference }, { invoiceNumber: reference }] },
            });
            if (!invoice) return;

            const fallbackUser = await tx.user.findFirst({ select: { id: true } });
            if (!fallbackUser?.id) return;

            await tx.paymentRecord.create({
              data: {
                paymentReference: `PAY-LP-${String(txId).slice(-12)}`,
                invoiceId: invoice.id,
                clientId: invoice.clientId,
                amount: amountDollars,
                paymentMethod: 'LawPay Sandbox',
                destinationAccount: process.env.LAWPAY_TRUST_ACCOUNT_ID && payment.account_id === process.env.LAWPAY_TRUST_ACCOUNT_ID ? 'TRUST' : 'OPERATING',
                transactionReference: String(txId),
                receivedDate: firmDate(),
                recordedByUserId: fallbackUser.id,
              },
            });

            const nextPaidAmount = Number((Number(invoice.paidAmount || 0) + amountDollars).toFixed(2));
            const nextBalanceDue = Number(Math.max(0, Number(invoice.totalAmount) - nextPaidAmount).toFixed(2));
            const nextStatus = nextBalanceDue <= 0.009 ? 'Paid' : 'Partially Paid';

            await tx.invoice.update({
              where: { id: invoice.id },
              data: {
                paidAmount: nextPaidAmount,
                balanceDue: nextBalanceDue,
                status: nextStatus,
              },
            });

            await tx.auditLog.create({
              data: {
                userId: null,
                userName: 'LawPay Webhook',
                userRole: 'system',
                action: 'LAWPAY_SANDBOX_PAYMENT_RECORDED',
                resourceType: 'INVOICE',
                resourceId: invoice.id,
                details: {
                  systemOfRecord: 'COSMOLEX',
                  transactionReference: String(txId),
                  amountDollars,
                  nextPaidAmount,
                  nextBalanceDue,
                  nextStatus,
                } as any,
              },
            });
          });
        } catch {
          // Not marked as done, so the payment is not lost: LawPay sends the event again.
          res.status(500).json({ success: false, error: { code: 'LAWPAY_PAYMENT_NOT_RECORDED', message: 'The payment could not be recorded' } });
          return;
        }
      }
    }

    OAuthTokenVaultService.appendSyncLog({
      providerId: 'lawpay',
      operation: 'LAWPAY_SANDBOX_CALLBACK',
      status: 'SUCCESS',
      externalId: txId,
      details: `LawPay webhook event: ${eventName}`,
    });
    done();
    res.status(200).json({ success: true });
  }

  // ===========================================================================
  // EXTENDED PROVIDER OPERATIONS
  // ===========================================================================

  static async syncDropboxMatterDocuments(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await IntegrationSyncService.syncMatterDocuments('dropbox', String(req.params.matterId));
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async syncOneDriveMatterDocuments(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await IntegrationSyncService.syncMatterDocuments('onedrive', String(req.params.matterId));
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async syncUpcomingCalendar(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await IntegrationSyncService.syncUpcomingCalendar();
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async sendM365Email(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const to = Array.isArray(req.body?.to) ? req.body.to : [String(req.body?.to || '')].filter(Boolean);
      const data = await M365GraphService.sendOutlookEmail({
        to,
        cc: Array.isArray(req.body?.cc) ? req.body.cc : undefined,
        subject: String(req.body?.subject || ''),
        bodyText: req.body?.bodyText,
        bodyHtml: req.body?.bodyHtml,
        mailboxEmail: req.body?.mailboxEmail,
        matterId: req.body?.matterId,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async ensureM365WebhookSubscription(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const defaultUrl = `${req.protocol}://${req.get('host')}/api/v1/integrations/webhooks/m365`;
      const data = await M365GraphService.ensureWebhookSubscription({
        notificationUrl: req.body?.notificationUrl || defaultUrl,
        mailboxEmail: req.body?.mailboxEmail,
        resource: req.body?.resource,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async uploadOneDrivePersonalDocument(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const file = (req as any).file;
      const { matterNumber, matterId } = req.body || {};
      if (!matterNumber) throw AppError.badRequest('matterNumber is required.', 'MISSING_MATTER_NUMBER');
      const buffer = file?.buffer || Buffer.from(String(req.body?.content || ''), 'utf8');
      const fileName = file?.originalname || req.body?.fileName || `document_${Date.now()}.txt`;
      const data = await M365GraphService.uploadDocumentToOneDrive({ matterNumber, matterId, fileName, buffer });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async listOneDrivePersonalFiles(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await M365GraphService.listOneDriveMatterFiles(String(req.params.matterNumber));
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async downloadOneDrivePersonalDocument(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { buffer, contentType } = await M365GraphService.downloadOneDriveDocument(String(req.params.itemId));
      res.status(200).type(contentType).send(buffer);
    } catch (err) {
      next(err);
    }
  }

  static async listDropboxMatterFiles(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await DropboxService.listMatterFiles(String(req.params.matterNumber));
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async downloadDropboxDocument(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const pathOrId = String(req.query.path || req.body?.path || '');
      if (!pathOrId) throw AppError.badRequest('Dropbox path or file id is required.', 'MISSING_DROPBOX_PATH');
      const { buffer } = await DropboxService.downloadDocument(pathOrId);
      res.status(200).type('application/octet-stream').send(buffer);
    } catch (err) {
      next(err);
    }
  }

  static async initiateTwilioCall(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const {
        to,
        twimlUrl,
        statusCallbackUrl,
        twiml,
        matterId,
        clientId,
        notes,
        senderName,
        subject,
        logCommunication,
      } = req.body || {};
      if (!to) throw AppError.badRequest('Recipient phone number (to) is required.', 'MISSING_RECIPIENT');
      const data = await IntegrationsService.initiateTwilioCall(to, { twimlUrl, statusCallbackUrl, twiml });
      if (!data.success) {
        res.status(400).json({ success: false, error: { code: 'TWILIO_CALL_FAILED', message: data.error } });
        return;
      }
      const communication = await IntegrationsController.persistOutboundTwilioCommunication(req, {
        channel: 'VOICE_CALL',
        to,
        from: data.from,
        sid: data.callSid,
        subject: subject || `Outbound Firm Call to ${to}`,
        summary: (notes || '').trim() || `Outbound Twilio voice call initiated (SID: ${data.callSid || 'queued'}).`,
        matterId,
        clientId,
        senderName,
        logCommunication: logCommunication !== false && Boolean(matterId || clientId || logCommunication),
      });
      res.json({ success: true, data: { ...data, communication } });
    } catch (err) {
      next(err);
    }
  }

  static async syncCosmolexMatter(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = (req as any).user;
      const data = await CosmolexBridgeService.syncMatterWithCosmoLex(String(req.params.matterId), user?.id);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async getDocuSignEnvelopeStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await SandboxProvidersService.getDocuSignEnvelopeStatus(String(req.params.envelopeId));
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async downloadDocuSignSignedDocument(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId, documentTitle } = req.body || {};
      if (!matterId) throw AppError.badRequest('matterId is required.', 'MISSING_MATTER_ID');
      const data = await SandboxProvidersService.downloadSignedEnvelopeDocument({
        envelopeId: String(req.params.envelopeId),
        matterId,
        documentTitle,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async createLawPaySandboxPaymentLink(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId, amountCents, accountCategory, description } = req.body || {};
      const data = await SandboxProvidersService.createLawPaySandboxPaymentLink({
        matterId,
        amountCents: Number(amountCents),
        accountCategory,
        description,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async getLawPaySandboxTransactionStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await SandboxProvidersService.getLawPaySandboxTransactionStatus(String(req.params.transactionId));
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}

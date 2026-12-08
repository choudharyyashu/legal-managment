/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Microsoft 365 / Outlook & OneDrive/SharePoint Microsoft Graph Service
 *
 * Implements official Microsoft Entra ID OAuth 2.0 & Microsoft Graph v1.0 endpoints:
 * - OAuth Authorization URL + Code Exchange + Refresh Token lifecycle
 * - Client Credentials fallback for background tenant services
 * - Outlook Email Retrieval + Matter Matching + Attachment Import
 * - Outlook Calendar Event Creation, Rescheduling (PATCH), and 1:1 Deduplication
 * - SharePoint / OneDrive Matter Folder Mapping, Upload/Revise, Version Verification & Permissions Preservation
 */

import crypto from 'crypto';
import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { StorageService } from '../documents/storage/storage.service.js';
import { CommunicationIngestionEngine } from '../communications/communication-ingestion.js';
import { OAuthTokenVaultService } from './oauth-token-vault.service.js';
import { IntegrationsService } from './integrations.service.js';
import { fetchWithRetry, generatePkcePair } from './http-retry.js';

const M365_DELEGATED_SCOPES = [
  'offline_access',
  'User.Read',
  'Mail.Read',
  'Mail.ReadWrite',
  'Calendars.ReadWrite',
  'Files.ReadWrite.All',
  'Sites.ReadWrite.All',
];

export class M365GraphService {
  private static getConfig() {
    IntegrationsService.loadSavedConfigurations();
    const tenantId = process.env.AZURE_TENANT_ID || process.env.SHAREPOINT_TENANT_ID;
    const clientId = process.env.AZURE_CLIENT_ID || process.env.SHAREPOINT_CLIENT_ID;
    const clientSecret = process.env.AZURE_CLIENT_SECRET || process.env.SHAREPOINT_CLIENT_SECRET;
    const mailboxEmail = process.env.AZURE_MAILBOX_EMAIL;
    const siteUrl = process.env.SHAREPOINT_SITE_URL;
    const documentLibrary = process.env.SHAREPOINT_DOCUMENT_LIBRARY || 'Matters-Legal-Vault';

    return { tenantId, clientId, clientSecret, mailboxEmail, siteUrl, documentLibrary };
  }

  static getAuthorizationUrl(
    redirectUri: string,
    state: string
  ): { authUrl: string; scopes: string[]; codeVerifier: string } {
    const { tenantId, clientId } = this.getConfig();
    if (!tenantId || !clientId) {
      throw AppError.badRequest(
        'Microsoft 365 Tenant ID and Client ID must be configured before starting OAuth.',
        'M365_CREDENTIALS_MISSING'
      );
    }

    const pkce = generatePkcePair();
    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      response_mode: 'query',
      scope: M365_DELEGATED_SCOPES.join(' '),
      state,
      code_challenge: pkce.codeChallenge,
      code_challenge_method: pkce.codeChallengeMethod,
    });

    return {
      authUrl: `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/authorize?${params.toString()}`,
      scopes: M365_DELEGATED_SCOPES,
      codeVerifier: pkce.codeVerifier,
    };
  }

  static async exchangeAuthorizationCode(code: string, redirectUri: string, codeVerifier?: string) {
    const { tenantId, clientId, clientSecret } = this.getConfig();
    if (!tenantId || !clientId || !clientSecret) {
      throw AppError.badRequest('M365 Tenant ID, Client ID, and Client Secret are required.', 'M365_CREDENTIALS_MISSING');
    }

    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      scope: M365_DELEGATED_SCOPES.join(' '),
      ...(codeVerifier ? { code_verifier: codeVerifier } : {}),
    });

    const res = await fetchWithRetry(`https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    const data: any = await res.json();
    if (!res.ok) {
      throw AppError.badRequest(
        `Microsoft OAuth token exchange failed: ${data.error_description || data.error || res.status}`,
        'M365_OAUTH_FAILED'
      );
    }

    const expiresAt = new Date(Date.now() + Number(data.expires_in || 3600) * 1000).toISOString();
    OAuthTokenVaultService.saveToken({
      providerId: 'm365',
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt,
      scopes: String(data.scope || '').split(' ').filter(Boolean),
      updatedAt: new Date().toISOString(),
    });

    return { connected: true, expiresAt, hasRefreshToken: Boolean(data.refresh_token) };
  }

  static async getValidAccessToken(): Promise<string> {
    const { tenantId, clientId, clientSecret } = this.getConfig();
    if (!tenantId || !clientId || !clientSecret) {
      throw AppError.badRequest(
        'Microsoft 365 credentials (Tenant ID, Client ID, Client Secret) are required.',
        'M365_CREDENTIALS_MISSING'
      );
    }

    const stored = OAuthTokenVaultService.getToken('m365');
    if (stored?.accessToken && stored.expiresAt && new Date(stored.expiresAt).getTime() > Date.now() + 60_000) {
      return stored.accessToken;
    }

    // Refresh delegated token if available; otherwise acquire app client_credentials token
    const body = stored?.refreshToken
      ? new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: 'refresh_token',
          refresh_token: stored.refreshToken,
          scope: M365_DELEGATED_SCOPES.join(' '),
        })
      : new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: 'client_credentials',
          scope: 'https://graph.microsoft.com/.default',
        });

    const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(10000),
    });

    const data: any = await res.json();
    if (!res.ok || !data.access_token) {
      throw AppError.badRequest(
        `Failed to obtain Microsoft Graph access token: ${data.error_description || data.error || res.status}`,
        'M365_TOKEN_FAILED'
      );
    }

    const expiresAt = new Date(Date.now() + Number(data.expires_in || 3600) * 1000).toISOString();
    OAuthTokenVaultService.saveToken({
      providerId: 'm365',
      accessToken: data.access_token,
      refreshToken: data.refresh_token || stored?.refreshToken,
      expiresAt,
      scopes: stored?.scopes,
      updatedAt: new Date().toISOString(),
    });

    return data.access_token;
  }

  /**
   * Pulls recent Outlook messages, matches sender to active legal matter,
   * imports attachments into matter vault, and prevents duplicate imports via sourceIdentifier.
   */
  static async syncOutlookEmails(
    options: { mailboxEmail?: string; top?: number; userId?: string } = {}
  ): Promise<{ imported: number; matched: number; queuedUnmatched: number; duplicatesSkipped: number; attachmentsSaved: number }> {
    const cfg = this.getConfig();
    const mailbox = options.mailboxEmail || cfg.mailboxEmail;
    if (!mailbox) {
      throw AppError.badRequest('Microsoft 365 target mailboxEmail is required.', 'M365_MAILBOX_MISSING');
    }

    const token = await this.getValidAccessToken();
    const top = Math.min(Math.max(options.top || 15, 1), 50);

    const res = await fetch(
      `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(mailbox)}/messages?$top=${top}&$orderby=receivedDateTime desc&$select=id,subject,bodyPreview,from,toRecipients,receivedDateTime,hasAttachments,internetMessageId`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10000),
      }
    );

    if (!res.ok) {
      const err: any = await res.json().catch(() => ({}));
      throw AppError.badRequest(
        `Microsoft Graph mail fetch failed (${res.status}): ${err?.error?.message || 'Verify Mail.Read permission & Admin Consent'}`,
        'M365_MAIL_SYNC_FAILED'
      );
    }

    const json: any = await res.json();
    const messages: any[] = json.value || [];

    const activeMatters = await prisma.matter.findMany({
      where: { status: 'Active' },
      select: {
        id: true,
        matterNumber: true,
        clientId: true,
        responsibleAttorneyId: true,
        client: { select: { id: true, name: true, phone: true, email: true } },
      },
    });

    const candidates = activeMatters.map((m) => ({
      id: m.id,
      matterNumber: m.matterNumber,
      clientName: m.client?.name,
      clientPhone: m.client?.phone,
      clientEmail: m.client?.email,
    }));

    let imported = 0;
    let matched = 0;
    let queuedUnmatched = 0;
    let duplicatesSkipped = 0;
    let attachmentsSaved = 0;

    for (const msg of messages) {
      const externalKey = msg.internetMessageId || msg.id;
      const existing = await prisma.communication.findFirst({ where: { sourceIdentifier: externalKey } });
      const existingUnmatched = await prisma.unmatchedCommunication.findFirst({ where: { reviewNotes: { contains: externalKey } } });
      if (existing || existingUnmatched) {
        duplicatesSkipped++;
        continue;
      }

      const senderEmail = msg.from?.emailAddress?.address || '';
      const senderName = msg.from?.emailAddress?.name || senderEmail;
      const evalResult = CommunicationIngestionEngine.evaluateMatterMatch(senderEmail, candidates);

      if (evalResult.status === 'EXACT_MATCH' && evalResult.matchedMatterId) {
        const targetMatter = activeMatters.find((m) => m.id === evalResult.matchedMatterId)!;
        await prisma.communication.create({
          data: {
            clientId: targetMatter.clientId,
            matterId: targetMatter.id,
            type: 'Email',
            subject: msg.subject || '(No Subject)',
            sender: `${senderName} <${senderEmail}>`,
            recipient: mailbox,
            summary: CommunicationIngestionEngine.sanitizePreview(msg.bodyPreview || ''),
            direction: 'INBOUND',
            date: msg.receivedDateTime ? new Date(msg.receivedDateTime) : new Date(),
            status: 'Filed',
            sourceIdentifier: externalKey,
            createdById: options.userId || targetMatter.responsibleAttorneyId || null,
          },
        });
        matched++;
        imported++;

        if (msg.hasAttachments) {
          attachmentsSaved += await this.importMessageAttachments(token, mailbox, msg.id, targetMatter, options.userId);
        }
      } else {
        await prisma.unmatchedCommunication.create({
          data: {
            type: 'email',
            senderName,
            senderEmail: senderEmail || null,
            contactNumber: null,
            subject: msg.subject || '(No Subject)',
            preview: CommunicationIngestionEngine.sanitizePreview(msg.bodyPreview || ''),
            receivedAt: msg.receivedDateTime ? new Date(msg.receivedDateTime) : new Date(),
            matchingStatus: 'Unmatched',
            reviewNotes: `${evalResult.reason} [EXT_MSG_ID:${externalKey}]`,
          },
        });
        queuedUnmatched++;
        imported++;
      }
    }

    OAuthTokenVaultService.appendSyncLog({
      providerId: 'm365',
      operation: 'SYNC_OUTLOOK_EMAILS',
      status: 'SUCCESS',
      details: `Imported ${imported}, Matched ${matched}, Unmatched ${queuedUnmatched}, Skipped ${duplicatesSkipped}, Attachments ${attachmentsSaved}`,
    });

    return { imported, matched, queuedUnmatched, duplicatesSkipped, attachmentsSaved };
  }

  private static async importMessageAttachments(
    token: string,
    mailbox: string,
    graphMessageId: string,
    matter: { id: string; clientId: string; responsibleAttorneyId: string },
    userId?: string
  ): Promise<number> {
    const res = await fetch(
      `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(mailbox)}/messages/${encodeURIComponent(graphMessageId)}/attachments`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!res.ok) return 0;

    const json: any = await res.json();
    const attachments: any[] = json.value || [];
    let count = 0;

    const uploaderId =
      userId ||
      matter.responsibleAttorneyId ||
      (await prisma.user.findFirst({ where: { status: 'Active' }, select: { id: true } }))?.id;

    for (const att of attachments) {
      if (!att.contentBytes || att.isInline) continue;
      const buffer = Buffer.from(att.contentBytes, 'base64');
      const docCode = `DOC-M365-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const safeName = String(att.name || 'attachment.bin').replace(/[^a-zA-Z0-9._-]/g, '_');

      const doc = await prisma.document.create({
        data: {
          documentCode: docCode,
          matterId: matter.id,
          clientId: matter.clientId,
          title: att.name || 'Outlook Attachment',
          category: 'Correspondence Attachment',
          currentVersion: 'v1.0',
          isPrivileged: false,
        },
      });

      const meta = await StorageService.writeFile(`vault/${matter.id}/${docCode}/v1.0_${safeName}`, buffer);
      if (uploaderId) {
        await prisma.documentVersion.create({
          data: {
            documentId: doc.id,
            versionLabel: 'v1.0',
            fileName: att.name || safeName,
            fileType: att.contentType || 'application/octet-stream',
            fileSizeBytes: BigInt(meta.fileSizeBytes),
            s3StorageKey: meta.storageKey,
            sha256Checksum: meta.sha256Checksum,
            uploadedByUserId: uploaderId,
            revisionNotes: `Imported automatically from Outlook Graph message ${graphMessageId}`,
          },
        });
      }
      count++;
    }
    return count;
  }

  /**
   * Creates or Reschedules (PATCH) an Outlook calendar event for a local CalendarEvent.
   * Uses 1:1 mapping in OAuthTokenVaultService so rescheduling updates the same event and creates zero duplicates.
   */
  static async syncCalendarEventToOutlook(
    calendarEventId: string,
    mailboxOverride?: string
  ): Promise<{ action: 'CREATED' | 'UPDATED'; outlookEventId: string; localEventId: string }> {
    const cfg = this.getConfig();
    const mailbox = mailboxOverride || cfg.mailboxEmail;
    if (!mailbox) {
      throw AppError.badRequest('Microsoft 365 mailboxEmail is required for calendar sync.', 'M365_MAILBOX_MISSING');
    }

    const event = await prisma.calendarEvent.findUnique({
      where: { id: calendarEventId },
      include: { matter: { select: { matterNumber: true, title: true } } },
    });
    if (!event) {
      throw AppError.notFound(`CalendarEvent '${calendarEventId}' not found.`, 'CALENDAR_EVENT_NOT_FOUND');
    }

    const token = await this.getValidAccessToken();
    const existingMapping = OAuthTokenVaultService.getCalendarMapping(calendarEventId);

    const graphBody = {
      subject: event.matter ? `[${event.matter.matterNumber}] ${event.title}` : event.title,
      body: {
        contentType: 'Text',
        content: `LegalPro Event Type: ${event.eventType}${event.judge ? `\nJudge: ${event.judge}` : ''}`,
      },
      start: { dateTime: event.startTime.toISOString(), timeZone: 'UTC' },
      end: { dateTime: event.endTime.toISOString(), timeZone: 'UTC' },
      location: { displayName: event.location || 'Third Judicial District Court' },
      transactionId: `legalpro-cal-${event.id}`,
    };

    if (existingMapping?.outlookEventId) {
      const patchRes = await fetch(
        `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(mailbox)}/events/${encodeURIComponent(existingMapping.outlookEventId)}`,
        {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(graphBody),
          signal: AbortSignal.timeout(10000),
        }
      );

      if (patchRes.ok) {
        const updated: any = await patchRes.json();
        OAuthTokenVaultService.appendSyncLog({
          providerId: 'm365',
          operation: 'RESCHEDULE_OUTLOOK_EVENT',
          status: 'SUCCESS',
          matterId: event.matterId,
          externalId: updated.id || existingMapping.outlookEventId,
          details: `Updated existing Outlook event (zero duplicates) for ${event.title}`,
        });
        return { action: 'UPDATED', outlookEventId: updated.id || existingMapping.outlookEventId, localEventId: event.id };
      }

      if (patchRes.status !== 404) {
        const err: any = await patchRes.json().catch(() => ({}));
        throw AppError.badRequest(
          `Outlook event update failed (${patchRes.status}): ${err?.error?.message || 'Graph PATCH error'}`,
          'M365_CALENDAR_PATCH_FAILED'
        );
      }
    }

    const createRes = await fetch(
      `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(mailbox)}/events`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(graphBody),
        signal: AbortSignal.timeout(10000),
      }
    );

    const created: any = await createRes.json().catch(() => ({}));
    if (!createRes.ok || !created.id) {
      throw AppError.badRequest(
        `Outlook event creation failed (${createRes.status}): ${created?.error?.message || 'Verify Calendars.ReadWrite'}`,
        'M365_CALENDAR_CREATE_FAILED'
      );
    }

    OAuthTokenVaultService.setCalendarMapping(event.id, created.id, mailbox);
    OAuthTokenVaultService.appendSyncLog({
      providerId: 'm365',
      operation: 'CREATE_OUTLOOK_EVENT',
      status: 'SUCCESS',
      matterId: event.matterId,
      externalId: created.id,
      details: `Created Outlook event for ${event.title}`,
    });

    return { action: 'CREATED', outlookEventId: created.id, localEventId: event.id };
  }

  /**
   * Saves or revises a document inside SharePoint / OneDrive matter folder,
   * preserving version history and existing permissions without duplicate files.
   */
  static async syncDocumentToSharePoint(params: {
    matterNumber: string;
    matterId?: string;
    fileName: string;
    buffer: Buffer;
  }): Promise<{ itemId: string; webUrl: string; versionCount: number; folderPath: string }> {
    const cfg = this.getConfig();
    if (!cfg.siteUrl) {
      throw AppError.badRequest('SharePoint Site Root URL is not configured.', 'SHAREPOINT_URL_MISSING');
    }

    const u = new URL(cfg.siteUrl);
    const token = await this.getValidAccessToken();
    const cleanSitePath = u.pathname.replace(/\/+$/, '');
    const siteLookupUrl = cleanSitePath
      ? `https://graph.microsoft.com/v1.0/sites/${encodeURIComponent(u.hostname)}:${cleanSitePath}`
      : `https://graph.microsoft.com/v1.0/sites/${encodeURIComponent(u.hostname)}`;

    const siteRes = await fetch(siteLookupUrl, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!siteRes.ok) {
      throw AppError.badRequest(`SharePoint site lookup failed (${siteRes.status}).`, 'SHAREPOINT_SITE_ERROR');
    }
    const site: any = await siteRes.json();

    const drivesRes = await fetch(`https://graph.microsoft.com/v1.0/sites/${site.id}/drives`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10000),
    });
    const drivesJson: any = await drivesRes.json();
    const drives: any[] = drivesJson.value || [];
    const targetDrive =
      drives.find((d) => d.name === cfg.documentLibrary) || drives[0];
    if (!targetDrive) {
      throw AppError.badRequest('No accessible SharePoint document library drive found.', 'SHAREPOINT_DRIVE_MISSING');
    }

    const safeFolder = String(params.matterNumber || 'GENERAL').replace(/[^a-zA-Z0-9._-]/g, '_');
    const safeFile = params.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const folderPath = `Matters/${safeFolder}`;
    const itemPath = `${folderPath}/${safeFile}`;
    const encodedItemPath = `Matters/${encodeURIComponent(safeFolder)}/${encodeURIComponent(safeFile)}`;

    // PUT .../content with conflictBehavior=replace updates existing file (new SharePoint version, same item ID, preserves ACLs)
    const uploadRes = await fetch(
      `https://graph.microsoft.com/v1.0/drives/${targetDrive.id}/root:/${encodedItemPath}:/content?@microsoft.graph.conflictBehavior=replace`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/octet-stream',
        },
        body: new Uint8Array(params.buffer),
        signal: AbortSignal.timeout(15000),
      }
    );

    const uploaded: any = await uploadRes.json().catch(() => ({}));
    if (!uploadRes.ok || !uploaded.id) {
      throw AppError.badRequest(
        `SharePoint upload failed (${uploadRes.status}): ${uploaded?.error?.message || 'Upload error'}`,
        'SHAREPOINT_UPLOAD_FAILED'
      );
    }

    const versionsRes = await fetch(
      `https://graph.microsoft.com/v1.0/drives/${targetDrive.id}/items/${uploaded.id}/versions`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) }
    );
    const versionsJson: any = versionsRes.ok ? await versionsRes.json() : { value: [] };
    const versionCount = Array.isArray(versionsJson.value) ? versionsJson.value.length : 1;

    OAuthTokenVaultService.setDocumentMapping(`sp:${params.matterNumber}:${safeFile}`, {
      provider: 'onedrive',
      externalId: uploaded.id,
      folderPath,
      lastRev: String(versionCount),
    });

    OAuthTokenVaultService.appendSyncLog({
      providerId: 'onedrive',
      operation: 'SYNC_SHAREPOINT_DOCUMENT',
      status: 'SUCCESS',
      matterId: params.matterId,
      externalId: uploaded.id,
      details: `Uploaded/revised '${safeFile}' into '${folderPath}' (Versions: ${versionCount})`,
    });

    return {
      itemId: uploaded.id,
      webUrl: uploaded.webUrl || '',
      versionCount,
      folderPath,
    };
  }

  /**
   * Validates Microsoft Graph subscription clientState safely.
   */
  static verifyWebhookClientState(clientState?: string): boolean {
    const expectedSecret = process.env.M365_WEBHOOK_SECRET || '';
    if (!expectedSecret || !clientState) return false;
    const a = Buffer.from(clientState);
    const b = Buffer.from(expectedSecret);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  /**
   * Sends an outbound email via Microsoft Graph (`/users/{mailbox}/sendMail` or `/me/sendMail`).
   */
  static async sendOutlookEmail(params: {
    to: string[];
    cc?: string[];
    subject: string;
    bodyText?: string;
    bodyHtml?: string;
    mailboxEmail?: string;
    matterId?: string;
  }): Promise<{ sent: boolean; mailbox: string }> {
    const token = await this.getValidAccessToken();
    const { mailboxEmail: defaultMailbox } = this.getConfig();
    const mailbox = params.mailboxEmail || defaultMailbox;
    const endpoint = mailbox
      ? `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(mailbox)}/sendMail`
      : 'https://graph.microsoft.com/v1.0/me/sendMail';

    const content = params.bodyHtml || params.bodyText || '';
    const contentType = params.bodyHtml ? 'HTML' : 'Text';

    const payload = {
      message: {
        subject: params.subject,
        body: { contentType, content },
        toRecipients: params.to.map((address) => ({ emailAddress: { address } })),
        ...(params.cc?.length
          ? { ccRecipients: params.cc.map((address) => ({ emailAddress: { address } })) }
          : {}),
      },
      saveToSentItems: true,
    };

    const res = await fetchWithRetry(endpoint, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const err: any = await res.json().catch(() => ({}));
      throw AppError.badRequest(
        `Outlook sendMail failed (${res.status}): ${err?.error?.message || 'Graph API error'}`,
        'M365_SEND_MAIL_FAILED'
      );
    }

    OAuthTokenVaultService.appendSyncLog({
      providerId: 'm365',
      operation: 'SEND_OUTLOOK_EMAIL',
      status: 'SUCCESS',
      matterId: params.matterId,
      details: `Sent email '${params.subject}' to ${params.to.join(', ')}`,
    });

    return { sent: true, mailbox: mailbox || 'me' };
  }

  /**
   * Creates or renews a Microsoft Graph change-notification webhook subscription for Outlook messages.
   */
  static async ensureWebhookSubscription(params: {
    notificationUrl: string;
    mailboxEmail?: string;
    resource?: string;
  }): Promise<{ subscriptionId: string; expiresAt: string; renewed: boolean }> {
    const token = await this.getValidAccessToken();
    const clientState = process.env.M365_WEBHOOK_SECRET || '';
    if (!clientState) {
      throw AppError.badRequest('M365_WEBHOOK_SECRET must be configured before creating subscriptions.', 'M365_WEBHOOK_SECRET_MISSING');
    }

    const { mailboxEmail: defaultMailbox } = this.getConfig();
    const mailbox = params.mailboxEmail || defaultMailbox;
    const resource = params.resource || (mailbox ? `users/${mailbox}/messages` : 'me/messages');
    const expirationDateTime = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();

    const existing = OAuthTokenVaultService.getWebhookSubscription('m365');
    if (existing?.id) {
      const renewRes = await fetchWithRetry(`https://graph.microsoft.com/v1.0/subscriptions/${encodeURIComponent(existing.id)}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ expirationDateTime }),
      });
      if (renewRes.ok) {
        const updated: any = await renewRes.json();
        const nextExpiry = updated.expirationDateTime || expirationDateTime;
        OAuthTokenVaultService.saveWebhookSubscription({
          ...existing,
          expiresAt: nextExpiry,
        });
        return { subscriptionId: existing.id, expiresAt: nextExpiry, renewed: true };
      }
    }

    const createRes = await fetchWithRetry('https://graph.microsoft.com/v1.0/subscriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        changeType: 'created,updated',
        notificationUrl: params.notificationUrl,
        resource,
        expirationDateTime,
        clientState,
      }),
    });

    const created: any = await createRes.json().catch(() => ({}));
    if (!createRes.ok || !created.id) {
      throw AppError.badRequest(
        `Failed to create Microsoft Graph webhook subscription (${createRes.status}): ${created?.error?.message || 'Graph API error'}`,
        'M365_SUBSCRIPTION_FAILED'
      );
    }

    const nextExpiry = created.expirationDateTime || expirationDateTime;
    OAuthTokenVaultService.saveWebhookSubscription({
      id: created.id,
      providerId: 'm365',
      resource,
      notificationUrl: params.notificationUrl,
      clientState,
      expiresAt: nextExpiry,
    });

    return { subscriptionId: created.id, expiresAt: nextExpiry, renewed: false };
  }

  /**
   * Downloads a file from a SharePoint drive item.
   */
  static async downloadSharePointDocument(params: {
    driveId: string;
    itemId: string;
  }): Promise<{ buffer: Buffer; contentType: string }> {
    const token = await this.getValidAccessToken();
    const res = await fetchWithRetry(
      `https://graph.microsoft.com/v1.0/drives/${encodeURIComponent(params.driveId)}/items/${encodeURIComponent(params.itemId)}/content`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) {
      throw AppError.badRequest(`SharePoint download failed (${res.status}).`, 'SHAREPOINT_DOWNLOAD_FAILED');
    }
    const arrayBuffer = await res.arrayBuffer();
    return {
      buffer: Buffer.from(arrayBuffer),
      contentType: res.headers.get('content-type') || 'application/octet-stream',
    };
  }

  /**
   * Ensures a matter folder exists in personal OneDrive (`/me/drive/root:/LegalPro/{matterNumber}`).
   */
  static async ensureOneDriveMatterFolder(matterNumber: string): Promise<{ folderId: string; folderPath: string }> {
    const token = await this.getValidAccessToken();
    const rootFolder = 'LegalPro';
    const checkRoot = await fetchWithRetry(
      `https://graph.microsoft.com/v1.0/me/drive/root:/${rootFolder}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (checkRoot.status === 404) {
      await fetchWithRetry('https://graph.microsoft.com/v1.0/me/drive/root/children', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: rootFolder, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }),
      });
    }

    const folderPath = `${rootFolder}/${matterNumber}`;
    const checkMatter = await fetchWithRetry(
      `https://graph.microsoft.com/v1.0/me/drive/root:/${encodeURIComponent(rootFolder)}/${encodeURIComponent(matterNumber)}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (checkMatter.ok) {
      const existing: any = await checkMatter.json();
      return { folderId: existing.id, folderPath };
    }

    const createRes = await fetchWithRetry(
      `https://graph.microsoft.com/v1.0/me/drive/root:/${encodeURIComponent(rootFolder)}:/children`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: matterNumber, folder: {}, '@microsoft.graph.conflictBehavior': 'rename' }),
      }
    );
    const created: any = await createRes.json().catch(() => ({}));
    if (!createRes.ok || !created.id) {
      throw AppError.badRequest(
        `OneDrive matter folder creation failed (${createRes.status}): ${created?.error?.message || 'Graph API error'}`,
        'ONEDRIVE_FOLDER_FAILED'
      );
    }
    return { folderId: created.id, folderPath };
  }

  /**
   * Uploads or revises a document inside the user's personal OneDrive matter folder (`/me/drive`).
   */
  static async uploadDocumentToOneDrive(params: {
    matterNumber: string;
    matterId?: string;
    fileName: string;
    buffer: Buffer;
  }): Promise<{ itemId: string; webUrl: string; folderPath: string }> {
    const token = await this.getValidAccessToken();
    const { folderPath } = await this.ensureOneDriveMatterFolder(params.matterNumber);
    const safeName = params.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');

    const uploadRes = await fetchWithRetry(
      `https://graph.microsoft.com/v1.0/me/drive/root:/${encodeURIComponent('LegalPro')}/${encodeURIComponent(params.matterNumber)}/${encodeURIComponent(safeName)}:/content`,
      {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' },
        body: new Uint8Array(params.buffer),
      }
    );
    const uploaded: any = await uploadRes.json().catch(() => ({}));
    if (!uploadRes.ok || !uploaded.id) {
      throw AppError.badRequest(
        `OneDrive upload failed (${uploadRes.status}): ${uploaded?.error?.message || 'Upload error'}`,
        'ONEDRIVE_UPLOAD_FAILED'
      );
    }

    OAuthTokenVaultService.setDocumentMapping(`od:${params.matterNumber}:${safeName}`, {
      provider: 'onedrive',
      externalId: uploaded.id,
      folderPath,
    });

    OAuthTokenVaultService.appendSyncLog({
      providerId: 'onedrive',
      operation: 'UPLOAD_ONEDRIVE_DOCUMENT',
      status: 'SUCCESS',
      matterId: params.matterId,
      externalId: uploaded.id,
      details: `Uploaded '${safeName}' to OneDrive folder '${folderPath}'`,
    });

    return { itemId: uploaded.id, webUrl: uploaded.webUrl || '', folderPath };
  }

  /**
   * Lists files in a personal OneDrive matter folder.
   */
  static async listOneDriveMatterFiles(matterNumber: string): Promise<Array<{ id: string; name: string; size: number; webUrl?: string }>> {
    const token = await this.getValidAccessToken();
    const res = await fetchWithRetry(
      `https://graph.microsoft.com/v1.0/me/drive/root:/LegalPro/${encodeURIComponent(matterNumber)}:/children`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (res.status === 404) return [];
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw AppError.badRequest(`OneDrive list files failed (${res.status}): ${data?.error?.message || 'Graph API error'}`, 'ONEDRIVE_LIST_FAILED');
    }
    return Array.isArray(data.value)
      ? data.value.map((item: any) => ({ id: item.id, name: item.name, size: Number(item.size || 0), webUrl: item.webUrl }))
      : [];
  }

  /**
   * Downloads a file from personal OneDrive (`/me/drive/items/{itemId}/content`).
   */
  static async downloadOneDriveDocument(itemId: string): Promise<{ buffer: Buffer; contentType: string }> {
    const token = await this.getValidAccessToken();
    const res = await fetchWithRetry(
      `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(itemId)}/content`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) {
      throw AppError.badRequest(`OneDrive download failed (${res.status}).`, 'ONEDRIVE_DOWNLOAD_FAILED');
    }
    const arrayBuffer = await res.arrayBuffer();
    return {
      buffer: Buffer.from(arrayBuffer),
      contentType: res.headers.get('content-type') || 'application/octet-stream',
    };
  }
}

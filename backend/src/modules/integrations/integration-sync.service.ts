/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Integration Sync Orchestration & Background Scheduler
 *
 * - Matter document mirroring to Dropbox / OneDrive / SharePoint (checksum-based, no duplicate uploads)
 * - Upcoming CalendarEvent -> Outlook sync (hash-based, only new/changed events)
 * - Background scheduler for Outlook inbox sync, Timing import and Graph webhook subscription renewal
 *
 * The scheduler only acts for providers that already hold a valid stored authorization/credentials.
 * It never creates payments, signing invitations, SMS, calls or court filings.
 */

import crypto from 'crypto';
import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { logger } from '../../utils/logger.js';
import { StorageService } from '../documents/storage/storage.service.js';
import { IntegrationsService } from './integrations.service.js';
import { OAuthTokenVaultService } from './oauth-token-vault.service.js';
import { M365GraphService } from './m365-graph.service.js';
import { DropboxService } from './dropbox.service.js';
import { TimingService } from './timing.service.js';

export interface MatterDocumentSyncResult {
  provider: 'dropbox' | 'onedrive';
  matterNumber: string;
  totalDocuments: number;
  uploaded: number;
  unchanged: number;
  failed: Array<{ documentCode: string; error: string }>;
}

export class IntegrationSyncService {
  /**
   * Mirrors the latest version of every document of a matter to Dropbox or OneDrive/SharePoint.
   * Documents whose latest checksum was already synced are skipped (idempotent).
   */
  static async syncMatterDocuments(
    provider: 'dropbox' | 'onedrive',
    matterId: string
  ): Promise<MatterDocumentSyncResult> {
    IntegrationsService.loadSavedConfigurations();

    const matter = await prisma.matter.findUnique({ where: { id: matterId } });
    if (!matter) {
      throw AppError.notFound(`Matter ${matterId} not found`, 'MATTER_NOT_FOUND');
    }

    const documents = await prisma.document.findMany({
      where: { matterId },
      include: { versions: { orderBy: { uploadedAt: 'desc' }, take: 1 } },
    });

    const result: MatterDocumentSyncResult = {
      provider,
      matterNumber: matter.matterNumber,
      totalDocuments: documents.length,
      uploaded: 0,
      unchanged: 0,
      failed: [],
    };

    for (const doc of documents) {
      const version = doc.versions[0];
      if (!version) continue;

      const mappingKey = `docsync:${provider}:${doc.id}`;
      const previous = OAuthTokenVaultService.getDocumentMapping(mappingKey);
      if (previous?.lastRev === version.sha256Checksum) {
        result.unchanged++;
        continue;
      }

      try {
        const buffer = await StorageService.readFile(version.s3StorageKey);
        let externalId = '';
        let folderPath = '';

        if (provider === 'dropbox') {
          const up = await DropboxService.uploadOrReviseDocument({
            matterNumber: matter.matterNumber,
            matterId,
            fileName: version.fileName,
            buffer,
          });
          externalId = up.fileId;
          folderPath = up.pathDisplay;
        } else if (process.env.SHAREPOINT_SITE_URL) {
          const up = await M365GraphService.syncDocumentToSharePoint({
            matterNumber: matter.matterNumber,
            matterId,
            fileName: version.fileName,
            buffer,
          });
          externalId = up.itemId;
          folderPath = up.folderPath;
        } else {
          const up = await M365GraphService.uploadDocumentToOneDrive({
            matterNumber: matter.matterNumber,
            matterId,
            fileName: version.fileName,
            buffer,
          });
          externalId = up.itemId;
          folderPath = up.folderPath;
        }

        OAuthTokenVaultService.setDocumentMapping(mappingKey, {
          provider,
          externalId,
          folderPath,
          lastRev: version.sha256Checksum,
        });
        result.uploaded++;
      } catch (err: any) {
        result.failed.push({ documentCode: doc.documentCode, error: String(err?.message || err) });
      }
    }

    return result;
  }

  /**
   * Syncs upcoming (next 60 days) calendar events to Outlook. Only new or changed events are sent.
   */
  static async syncUpcomingCalendar(): Promise<{ checked: number; synced: number; unchanged: number; failed: number }> {
    const from = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const to = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);

    const events = await prisma.calendarEvent.findMany({
      where: { startTime: { gte: from, lte: to } },
      orderBy: { startTime: 'asc' },
      take: 500,
    });

    let synced = 0;
    let unchanged = 0;
    let failed = 0;

    for (const ev of events) {
      const hash = crypto
        .createHash('sha256')
        .update(
          [ev.title, ev.eventType, ev.startTime.toISOString(), ev.endTime.toISOString(), ev.location || '', ev.judge || ''].join('|')
        )
        .digest('hex');
      const key = `calsync:${ev.id}`;
      const previous = OAuthTokenVaultService.getDocumentMapping(key);
      if (previous?.lastRev === hash) {
        unchanged++;
        continue;
      }

      try {
        const out = await M365GraphService.syncCalendarEventToOutlook(ev.id);
        OAuthTokenVaultService.setDocumentMapping(key, {
          provider: 'm365',
          externalId: out.outlookEventId,
          folderPath: 'calendar',
          lastRev: hash,
        });
        synced++;
      } catch {
        failed++;
      }
    }

    return { checked: events.length, synced, unchanged, failed };
  }
}

/**
 * Background scheduler. Runs every INTEGRATION_AUTO_SYNC_MINUTES (default 15, min 5).
 * Disable with INTEGRATION_AUTO_SYNC=false.
 */
export class IntegrationSchedulerService {
  private static timer: NodeJS.Timeout | null = null;
  private static running = false;
  private static outlookDebounce: NodeJS.Timeout | null = null;
  private static lastErrors = new Map<string, string>();

  static start(): void {
    if (process.env.INTEGRATION_AUTO_SYNC === 'false' || this.timer) return;

    const minutes = Math.max(5, Number(process.env.INTEGRATION_AUTO_SYNC_MINUTES || 15));
    this.timer = setInterval(() => {
      void this.runCycle();
    }, minutes * 60 * 1000);
    this.timer.unref();

    // First pass shortly after boot
    const first = setTimeout(() => void this.runCycle(), 30_000);
    first.unref();

    logger.info('Integration auto-sync scheduler started', { everyMinutes: minutes });
  }

  static stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Called by the verified Microsoft Graph webhook to pull new mail soon (debounced). */
  static triggerOutlookSync(): void {
    if (this.outlookDebounce) return;
    this.outlookDebounce = setTimeout(() => {
      this.outlookDebounce = null;
      void this.runTask('outlook-sync', () => this.syncOutlook());
    }, 10_000);
    this.outlookDebounce.unref();
  }

  static async runCycle(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      IntegrationsService.loadSavedConfigurations();
      await this.runTask('outlook-sync', () => this.syncOutlook());
      await this.runTask('calendar-sync', () => this.syncCalendar());
      await this.runTask('timing-import', () => this.importTiming());
      await this.runTask('m365-subscription', () => this.renewSubscription());
    } finally {
      this.running = false;
    }
  }

  private static hasM365Token(): boolean {
    try {
      return Boolean(OAuthTokenVaultService.getToken('m365')?.accessToken);
    } catch {
      return false;
    }
  }

  private static async syncOutlook(): Promise<string | null> {
    if (!this.hasM365Token() || !process.env.AZURE_MAILBOX_EMAIL) return null;
    const r = await M365GraphService.syncOutlookEmails({ top: 25 });
    return r.imported > 0 ? `Outlook auto-sync imported ${r.imported} message(s).` : null;
  }

  private static async syncCalendar(): Promise<string | null> {
    if (!this.hasM365Token() || !process.env.AZURE_MAILBOX_EMAIL) return null;
    const r = await IntegrationSyncService.syncUpcomingCalendar();
    return r.synced > 0 ? `Calendar auto-sync sent ${r.synced} event(s) to Outlook.` : null;
  }

  private static async importTiming(): Promise<string | null> {
    if (!process.env.TIMING_API_TOKEN) return null;
    const startDate = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    const r = await TimingService.importActivities({ startDate });
    return r.imported > 0 ? `Timing auto-import staged ${r.imported} activity entries.` : null;
  }

  private static async renewSubscription(): Promise<string | null> {
    const publicUrl = (process.env.PUBLIC_BACKEND_URL || '').replace(/\/+$/, '');
    if (!this.hasM365Token() || !process.env.M365_WEBHOOK_SECRET || !publicUrl.startsWith('https://')) return null;

    const existing = OAuthTokenVaultService.getWebhookSubscription('m365');
    const soon = Date.now() + 12 * 60 * 60 * 1000;
    if (existing && new Date(existing.expiresAt).getTime() > soon) return null;

    const r = await M365GraphService.ensureWebhookSubscription({
      notificationUrl: `${publicUrl}/api/v1/integrations/webhooks/m365`,
    });
    return `Graph webhook subscription ${r.renewed ? 'renewed' : 'created'} (${r.subscriptionId}).`;
  }

  private static async runTask(name: string, fn: () => Promise<string | null>): Promise<void> {
    try {
      const message = await fn();
      this.lastErrors.delete(name);
      if (message) {
        OAuthTokenVaultService.appendSyncLog({
          providerId: name.startsWith('timing') ? 'timing' : 'm365',
          operation: `AUTO_${name.toUpperCase().replace(/-/g, '_')}`,
          status: 'SUCCESS',
          details: message,
        });
      }
    } catch (err: any) {
      const msg = String(err?.message || err);
      if (this.lastErrors.get(name) !== msg) {
        this.lastErrors.set(name, msg);
        OAuthTokenVaultService.appendSyncLog({
          providerId: name.startsWith('timing') ? 'timing' : 'm365',
          operation: `AUTO_${name.toUpperCase().replace(/-/g, '_')}`,
          status: 'ERROR',
          details: msg.slice(0, 300),
        });
      }
    }
  }
}

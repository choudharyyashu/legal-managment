/**
 * Saves the pictures and files of incoming text messages (Twilio MMS) as documents of the matter.
 *
 * A message with attachments starts with a note, "[2 attachments, not saved yet]". The note is part of the saved
 * message, so an attachment that could not be fetched, or a server restart, is noticed and tried again.
 */
import { prisma } from '../../config/database.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { setClientVisible } from '../../utils/late-columns.js';
import { logger } from '../../utils/logger.js';
import { OcrQueue } from '../documents/ocr/ocr-queue.service.js';
import { StorageService } from '../documents/storage/storage.service.js';
import { fetchWithRetry } from '../integrations/http-retry.js';
import { IntegrationsService } from '../integrations/integrations.service.js';

const TWILIO = 'https://api.twilio.com';
const MESSAGE_SID = /^(SM|MM)[0-9a-f]{32}$/i;
const WAITING = 'not saved yet]';
const MAX_BYTES = 25 * 1024 * 1024;
const RETRY_DAYS = 7;
const UNMATCHED = 'UNMATCHED:';

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/heic': 'heic',
  'image/heif': 'heif', 'image/bmp': 'bmp', 'image/tiff': 'tif', 'application/pdf': 'pdf', 'text/plain': 'txt',
  'text/vcard': 'vcf', 'text/x-vcard': 'vcf', 'text/calendar': 'ics', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a',
  'audio/amr': 'amr', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'video/mp4': 'mp4', 'video/3gpp': '3gp', 'video/quicktime': 'mov',
};

const label = (count: number) => `${count} attachment${count === 1 ? '' : 's'}`;

export class TextAttachments {
  private static running = new Map<string, Promise<void>>();
  private static timer: NodeJS.Timeout | null = null;

  /** The text to save for a message, with the note in front so that shortening the text cannot remove it. */
  static withNote(text: string, body: Record<string, any>): string {
    const count = Number(body.NumMedia) || 0;
    return count > 0 ? `[${label(count)}, ${WAITING} ${text}`.trim() : text;
  }

  /** Fetches the attachments of a filed message. Never throws: the note stays until everything is saved. */
  static save(communicationId: string): Promise<void> {
    const current = this.running.get(communicationId);
    if (current) return current;
    const work = this.saveAll(communicationId)
      .catch((err) => logger.warn('Text message attachments not saved', { communicationId, error: String(err?.message || err) }))
      .finally(() => this.running.delete(communicationId));
    this.running.set(communicationId, work);
    return work;
  }

  /** Tries again for messages of the last days whose note says that something is missing. */
  static async retry(now: Date = new Date()): Promise<void> {
    const waiting = await prisma.communication.findMany({
      where: {
        type: 'Mobile Message',
        matterId: { not: null },
        summary: { startsWith: '[', contains: WAITING },
        createdAt: { gte: new Date(now.getTime() - RETRY_DAYS * 24 * 60 * 60 * 1000) },
      },
      select: { id: true },
      take: 50,
    });
    for (const { id } of waiting) await this.save(id);
  }

  static start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      IntegrationsService.loadSavedConfigurations();
      if (!process.env.TWILIO_ACCOUNT_SID || !process.env.TWILIO_AUTH_TOKEN) return;
      this.retry().catch((err) => logger.warn('Text attachment check failed', { error: String(err) }));
    }, 15 * 60 * 1000);
    this.timer.unref();
  }

  private static async messageSid(sourceIdentifier: string | null): Promise<string | null> {
    let sid = sourceIdentifier || '';
    if (sid.startsWith(UNMATCHED)) {
      const item = await prisma.unmatchedCommunication.findUnique({
        where: { id: sid.slice(UNMATCHED.length) },
        select: { reviewNotes: true },
      });
      sid = /\[EXT_MSG_ID:([^\]]+)\]/.exec(item?.reviewNotes || '')?.[1] || '';
    }
    return MESSAGE_SID.test(sid) ? sid : null;
  }

  private static async saveAll(communicationId: string): Promise<void> {
    const message = await prisma.communication.findUnique({
      where: { id: communicationId },
      include: { matter: { select: { id: true, clientId: true, matterNumber: true, responsibleAttorneyId: true } } },
    });
    if (!message?.matter || !/^\[\d+ attachments?, not saved yet\]/.test(message.summary)) return;
    const messageSid = await this.messageSid(message.sourceIdentifier);
    if (!messageSid) return;

    IntegrationsService.loadSavedConfigurations();
    const { TWILIO_ACCOUNT_SID: account, TWILIO_AUTH_TOKEN: token } = process.env;
    if (!account || !token) throw new Error('Twilio is not set up');
    const base = `${TWILIO}/2010-04-01/Accounts/${account}/Messages/${messageSid}/Media`;
    const headers = { Authorization: `Basic ${Buffer.from(`${account}:${token}`).toString('base64')}` };

    const list = await fetchWithRetry(`${base}.json`, { headers });
    if (!list.ok) throw new Error(`Twilio answered ${list.status} for the list of attachments`);
    const media: Array<{ sid: string; content_type?: string }> = ((await list.json()) as any).media_list || [];
    const expected = Number(/^\[(\d+)/.exec(message.summary)![1]);
    if (media.length < expected) throw new Error(`Twilio lists ${media.length} of ${expected} attachments`);

    for (const [index, item] of media.entries()) {
      if (!/^ME[0-9a-f]{32}$/i.test(item.sid)) throw new Error('Twilio gave an unknown attachment number');
      // One document per attachment, however often this runs
      const documentCode = `DOC-MMS-${item.sid}`;
      if (await prisma.document.findUnique({ where: { documentCode }, select: { id: true } })) continue;

      const res = await fetchWithRetry(`${base}/${item.sid}`, { headers }, { timeoutMs: 60_000 });
      if (!res.ok) throw new Error(`Twilio answered ${res.status} for an attachment`);
      if (Number(res.headers.get('content-length')) > MAX_BYTES) throw new Error('An attachment is too large');
      const content = Buffer.from(await res.arrayBuffer());
      if (content.length === 0 || content.length > MAX_BYTES) throw new Error('An attachment is empty or too large');

      const fileType = (item.content_type || '').split(';')[0].trim().toLowerCase() || 'application/octet-stream';
      const fileName = `text-${message.date.toISOString().slice(0, 10)}-${index + 1}.${EXTENSIONS[fileType] || 'bin'}`;
      const stored = await StorageService.writeFile(`vault/${message.matter.id}/${documentCode}/v1.0_${fileName}`, content);
      const document = await prisma.document.create({
        data: {
          documentCode,
          matterId: message.matter.id,
          clientId: message.matter.clientId,
          title: `${message.subject} - attachment ${index + 1}`.slice(0, 255),
          category: 'Correspondence Attachment',
          currentVersion: 'v1.0',
          versions: {
            create: {
              versionLabel: 'v1.0',
              fileName,
              fileType,
              fileSizeBytes: BigInt(stored.fileSizeBytes),
              s3StorageKey: stored.storageKey,
              sha256Checksum: stored.sha256Checksum,
              uploadedByUserId: message.matter.responsibleAttorneyId,
              revisionNotes: `Saved automatically from text message ${messageSid}`,
            },
          },
        },
      });
      // The sender may not be the client. Staff can share it in the portal.
      await setClientVisible(document.id, false).catch((err) =>
        logger.warn('Text attachment could not be hidden from the portal', { documentId: document.id, error: String(err) })
      );
      if (fileType === 'application/pdf' || /^image\/(jpeg|png|bmp|webp|tiff)$/.test(fileType)) {
        OcrQueue.add({ documentId: document.id, versionLabel: 'v1.0', storageKey: stored.storageKey, fileName, fileType });
      }
    }

    await prisma.communication.update({
      where: { id: communicationId },
      data: { summary: message.summary.replace(/^\[[^\]]*\]/, `[${label(media.length)}, saved in the documents of ${message.matter.matterNumber}]`) },
    });
    await createAuditLog({
      userName: 'Twilio',
      userRole: 'system',
      action: 'TEXT_ATTACHMENTS_SAVED',
      resourceType: 'COMMUNICATION',
      resourceId: communicationId,
      details: { matterId: message.matter.id, count: media.length },
    });
  }
}

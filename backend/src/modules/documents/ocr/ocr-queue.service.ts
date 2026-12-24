/**
 * Reads long scanned files after the upload has been answered, one file at a time.
 * The queue lives in memory. After a server restart, "Run OCR" on the document starts the reading again.
 */
import { prisma } from '../../../config/database.js';
import { logger } from '../../../utils/logger.js';
import { StorageService } from '../storage/storage.service.js';
import { OcrService } from './ocr.service.js';

export interface OcrQueueItem {
  documentId: string;
  versionLabel: string;
  storageKey: string;
  fileName: string;
  fileType: string;
}

const BACKGROUND_TIME_LIMIT_MS = 45 * 60 * 1000;

export class OcrQueue {
  private static waiting = new Set<string>();
  private static last: Promise<void> = Promise.resolve();

  static add(item: OcrQueueItem): void {
    const key = `${item.documentId}:${item.versionLabel}`;
    if (this.waiting.has(key)) return;
    this.waiting.add(key);
    this.last = this.last.then(() => this.read(item)).finally(() => this.waiting.delete(key));
  }

  /** Resolves when everything queued so far has been read. */
  static idle(): Promise<void> {
    return this.last;
  }

  private static async read(item: OcrQueueItem): Promise<void> {
    try {
      const buffer = await StorageService.readFile(item.storageKey);
      const result = await OcrService.extract(buffer, item.fileName, item.fileType, {
        ocrTimeLimitMs: BACKGROUND_TIME_LIMIT_MS,
      });
      if (result.text) {
        // A newer version may have been uploaded while this one was being read
        await prisma.document.updateMany({
          where: { id: item.documentId, currentVersion: item.versionLabel },
          data: { ocrContent: result.text },
        });
      }
      logger.info('Scanned document read', {
        documentId: item.documentId,
        pageCount: result.pageCount,
        wordCount: result.wordCount,
        pagesNotRead: result.pagesNotRead,
      });
    } catch (err) {
      logger.warn('Scanned document could not be read', { documentId: item.documentId, error: String(err) });
    }
  }
}

/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Files that go out with a letter.
 *
 * The exact file version is chosen when it is attached and kept with its checksum, so what is packed later is what was
 * chosen, even if someone uploads a newer version in between. The package is a ZIP with the letter first and the
 * enclosures numbered after it.
 */

import PizZip from 'pizzip';
import { prisma } from '../../../config/database.js';
import { AppError } from '../../../errors/AppError.js';
import { createAuditLog } from '../../../utils/auditLogger.js';
import { AuthenticatedUser } from '../../auth/auth.types.js';
import { StorageService } from '../storage/storage.service.js';
import { DraftService } from './draft.service.js';
import { DraftEnclosure } from './draft.types.js';

const MAX_PACKAGE_BYTES = 100 * 1024 * 1024;
const TYPE = 'ENCLOSURES';

function parse(raw: unknown): any[] {
  try {
    const flags = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(flags) ? flags : [];
  } catch {
    return [];
  }
}

export function enclosuresOf(rawFlags: unknown): DraftEnclosure[] {
  return parse(rawFlags).find((f) => f?.type === TYPE)?.items || [];
}

function withEnclosures(rawFlags: unknown, items: DraftEnclosure[]): any[] {
  const others = parse(rawFlags).filter((f) => f?.type !== TYPE);
  return items.length ? [...others, { type: TYPE, items }] : others;
}

type Context = { ipAddress?: string; userAgent?: string };

export class DraftEnclosureService {
  static async set(draftId: string, documentIds: string[], user: AuthenticatedUser, context: Context = {}) {
    const draft = await DraftService.getDraftById(draftId, user);
    if (['Sent', 'Signed', 'Rejected', 'Superseded', 'Archived'].includes(draft.status)) {
      throw AppError.conflict(`Enclosures of a draft that is '${draft.status}' cannot be changed.`, 'DRAFT_CLOSED');
    }
    if (draft.reviewState === 'ATTORNEY_APPROVED' && !['attorney', 'super_admin'].includes(user.role)) {
      throw AppError.forbidden('The attorney has approved this letter. Only an attorney can change what goes with it.', 'ATTORNEY_ONLY');
    }

    const ids = [...new Set(documentIds)];
    if (draft.finalDocumentId && ids.includes(draft.finalDocumentId)) {
      throw AppError.badRequest('A letter cannot be its own enclosure.', 'INVALID_ENCLOSURE');
    }
    const documents = await prisma.document.findMany({
      where: { id: { in: ids }, matterId: draft.matterId },
      include: { versions: { orderBy: { uploadedAt: 'desc' }, take: 1 } },
    });
    const byId = new Map(documents.map((d) => [d.id, d]));
    const items: DraftEnclosure[] = ids.map((id) => {
      const document = byId.get(id);
      if (!document) throw AppError.badRequest('An enclosure was not found on this matter.', 'DOCUMENT_NOT_IN_MATTER', { documentId: id });
      if (document.isPrivileged) {
        throw AppError.conflict(`"${document.title}" is privileged and cannot be sent out.`, 'PRIVILEGED_DOCUMENT');
      }
      const version = document.versions[0];
      if (!version?.s3StorageKey) {
        throw AppError.badRequest(`"${document.title}" has no file to attach.`, 'STORAGE_FILE_NOT_FOUND', { documentId: id });
      }
      return {
        documentId: id,
        versionId: version.id,
        documentCode: document.documentCode,
        title: document.title,
        fileName: version.fileName,
        fileSizeBytes: Number(version.fileSizeBytes),
        sha256Checksum: version.sha256Checksum,
      };
    });
    this.assertSize(items);

    const raw = await prisma.documentDraft.findUniqueOrThrow({ where: { id: draft.id }, select: { missingFieldsFlags: true, updatedAt: true } });
    const saved = await prisma.documentDraft.updateMany({
      where: { id: draft.id, updatedAt: raw.updatedAt },
      data: { missingFieldsFlags: withEnclosures(raw.missingFieldsFlags, items) as any },
    });
    if (saved.count !== 1) throw AppError.conflict('The draft was changed by someone else just now. Try again.', 'DRAFT_CHANGED');

    await createAuditLog({
      userId: user.id,
      userRole: user.role,
      action: 'DOCUMENT_DRAFT_ENCLOSURES_SET',
      resourceType: 'DOCUMENT_DRAFT',
      resourceId: draft.id,
      details: { draftCode: draft.draftCode, enclosures: items.map((i) => ({ documentCode: i.documentCode, sha256Checksum: i.sha256Checksum })) },
      ...context,
    });
    return DraftService.getDraftById(draft.id, user);
  }

  /** A regenerated letter keeps the enclosures of the one it replaces. */
  static async copy(fromFlags: unknown, toDraftId: string): Promise<void> {
    const items = enclosuresOf(fromFlags);
    if (items.length === 0) return;
    const target = await prisma.documentDraft.findUniqueOrThrow({ where: { id: toDraftId }, select: { missingFieldsFlags: true } });
    await prisma.documentDraft.update({
      where: { id: toDraftId },
      data: { missingFieldsFlags: withEnclosures(target.missingFieldsFlags, items) as any },
    });
  }

  private static assertSize(items: DraftEnclosure[]): void {
    if (items.reduce((sum, i) => sum + i.fileSizeBytes, 0) > MAX_PACKAGE_BYTES) {
      throw AppError.badRequest('The enclosures are larger than 100 MB together. Attach fewer files.', 'ENCLOSURES_TOO_LARGE');
    }
  }

  /** The chosen files, after checking that each may still go out and is unchanged. */
  static async readFiles(items: DraftEnclosure[]): Promise<Array<DraftEnclosure & { buffer: Buffer }>> {
    if (items.length === 0) return [];
    this.assertSize(items);
    const versions = await prisma.documentVersion.findMany({
      where: { id: { in: items.map((i) => i.versionId) } },
      select: { id: true, s3StorageKey: true, document: { select: { isPrivileged: true } } },
    });
    const byId = new Map(versions.map((v) => [v.id, v]));
    const files: Array<DraftEnclosure & { buffer: Buffer }> = [];
    for (const item of items) {
      const version = byId.get(item.versionId);
      if (!version) throw AppError.conflict(`Enclosure "${item.title}" was deleted. Remove it from the letter.`, 'ENCLOSURE_UNAVAILABLE');
      if (version.document.isPrivileged) {
        throw AppError.conflict(`Enclosure "${item.title}" is now marked privileged and cannot be sent out.`, 'PRIVILEGED_DOCUMENT');
      }
      const file = await StorageService.verifyIntegrity(version.s3StorageKey, item.sha256Checksum);
      if (!file.exists || !file.verified) {
        throw AppError.conflict(`The file of enclosure "${item.title}" is missing or was changed after it was attached.`, 'ENCLOSURE_UNAVAILABLE');
      }
      files.push({ ...item, buffer: await StorageService.readFile(version.s3StorageKey) });
    }
    return files;
  }

  static async package(draftId: string, user: AuthenticatedUser, context: Context = {}) {
    const draft = await DraftService.getDraftById(draftId, user);
    const enclosures = await this.readFiles(draft.enclosures);
    const letter = await DraftService.downloadDraft(draft.id, 'pdf', user, context);

    const zip = new PizZip();
    const width = String(enclosures.length).length;
    const numbered = enclosures.map((e, i) => ({
      ...e,
      name: `Enclosure ${String(i + 1).padStart(width, '0')} - ${e.fileName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')}`,
    }));
    zip.file(letter.fileName, letter.buffer);
    numbered.forEach((e) => zip.file(e.name, e.buffer));
    zip.file(
      'Contents.txt',
      [
        `Letter: ${letter.fileName}`,
        `Status: ${draft.reviewState === 'ATTORNEY_APPROVED' ? 'Approved' : 'DRAFT - not approved, do not send'}`,
        '',
        ...numbered.map((e, i) => `Enclosure ${i + 1}: ${e.title} (${e.documentCode})\r\n  File: ${e.name}\r\n  SHA-256: ${e.sha256Checksum}`),
      ].join('\r\n')
    );

    await createAuditLog({
      userId: user.id,
      userRole: user.role,
      action: 'DOCUMENT_DRAFT_PACKAGE_DOWNLOADED',
      resourceType: 'DOCUMENT_DRAFT',
      resourceId: draft.id,
      details: { draftCode: draft.draftCode, enclosures: enclosures.map((e) => e.documentCode) },
      ...context,
    });
    return { buffer: zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }) as Buffer, fileName: letter.fileName.replace(/\.pdf$/, '.zip') };
  }
}

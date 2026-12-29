import crypto from 'crypto';
import path from 'path';
import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { hiddenFromClient, setClientVisible } from '../../utils/late-columns.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { logger } from '../../utils/logger.js';
import { CreateDocumentInput, UpdateDocumentInput, UploadVersionInput } from './document.validation.js';
import { decodeBase64Document, validateDocumentFile } from './document-upload.validation.js';
import { DocumentResponse, DocumentListQuery, DocumentVersionResponse } from './document.types.js';
import { StorageService } from './storage/storage.service.js';
import { OcrService, OcrExtractionResult } from './ocr/ocr.service.js';
import { OcrQueue } from './ocr/ocr-queue.service.js';
import { MatterService } from '../matters/matter.service.js';
import { AuthenticatedUser } from '../auth/auth.types.js';

export class DocumentService {
  private static numbering: Promise<unknown> = Promise.resolve();

  /**
   * Taking the next document number and storing the document is done by one request at a time, and tried again when
   * another server took the number. Two approvals at the same moment would otherwise end in an error for one of them.
   */
  public static withDocumentNumber<T>(work: () => Promise<T>): Promise<T> {
    const attempt = async (left: number): Promise<T> => {
      try {
        return await work();
      } catch (err: any) {
        const numberTaken = err?.code === 'P2002' && /document_?code/i.test(`${JSON.stringify(err.meta ?? '')} ${err.message}`);
        if ((!numberTaken && err?.code !== 'P2034') || left <= 0) throw err;
        await new Promise((done) => setTimeout(done, 20 + Math.random() * 80));
        return attempt(left - 1);
      }
    };
    const run = this.numbering.then(() => attempt(5));
    this.numbering = run.catch(() => undefined);
    return run;
  }

  public static async generateDocumentCode(client: any = prisma): Promise<string> {
    const year = new Date().getFullYear().toString().slice(-2);
    let attempts = 0;
    while (attempts < 10) {
      attempts++;
      const count = await client.document.count();
      const sequence = String(count + attempts).padStart(4, '0');
      const candidate = `DOC-${year}-${sequence}`;
      const existing = await client.document.findUnique({ where: { documentCode: candidate } });
      if (!existing) return candidate;
    }
    return `DOC-${year}-${Date.now().toString().slice(-4)}`;
  }

  private static sanitizeFileName(fileName: string): string {
    return path.basename(fileName || 'document.bin').replace(/[^a-zA-Z0-9._-]/g, '_');
  }

  private static async removeStoredFileAfterFailure(storageKey: string, documentCode: string): Promise<void> {
    let lastError: unknown = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        await StorageService.deleteFile(storageKey);
        return;
      } catch (err) {
        lastError = err;
      }
    }
    logger.error('Document upload failed and its stored file could not be removed', {
      documentCode,
      error: String(lastError),
    });
    throw new AppError('Document upload failed and temporary file cleanup could not be confirmed.', 500, 'DOCUMENT_FILE_CLEANUP_FAILED');
  }

  private static formatVersion(version: any): DocumentVersionResponse {
    return {
      id: version.id,
      versionLabel: version.versionLabel,
      fileName: version.fileName,
      fileType: version.fileType,
      fileSizeBytes: version.fileSizeBytes <= BigInt(Number.MAX_SAFE_INTEGER)
        ? Number(version.fileSizeBytes)
        : version.fileSizeBytes.toString(),
      s3StorageKey: version.s3StorageKey,
      sha256Checksum: version.sha256Checksum,
      uploadedByUserId: version.uploadedByUserId,
      uploadedByName: version.uploadedByUser?.name || null,
      revisionNotes: version.revisionNotes || null,
      uploadedAt: version.uploadedAt.toISOString(),
    };
  }

  private static formatResponse(doc: any): DocumentResponse {
    return {
      id: doc.id,
      documentCode: doc.documentCode,
      matterId: doc.matterId,
      matterNumber: doc.matter?.matterNumber || null,
      matterTitle: doc.matter?.title || null,
      clientId: doc.clientId,
      clientNumber: doc.client?.clientNumber || null,
      clientName: doc.client?.name || null,
      title: doc.title,
      category: doc.category,
      currentVersion: doc.currentVersion,
      isPrivileged: doc.isPrivileged,
      privilegeType: doc.privilegeType || null,
      ocrContent: doc.ocrContent || null,
      batesNumberStart: doc.batesNumberStart || null,
      batesNumberEnd: doc.batesNumberEnd || null,
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
      versions: doc.versions ? doc.versions.map((v: any) => DocumentService.formatVersion(v)) : undefined,
    };
  }

  static async getDocuments(
    query: DocumentListQuery,
    currentUser?: AuthenticatedUser
  ): Promise<{ documents: DocumentResponse[]; pagination: any }> {
    if (currentUser && query.matterId) {
      await MatterService.getMatterByIdOrNumber(query.matterId, currentUser);
    }

    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));
    const skip = (page - 1) * limit;

    const where: any = {};
    if (query.matterId) where.matterId = query.matterId;
    if (query.clientId) where.clientId = query.clientId;
    if (query.category) where.category = query.category;
    if (query.isPrivileged !== undefined) where.isPrivileged = query.isPrivileged;
    if (query.search) {
      const orConditions: any[] = [
        { title: { contains: query.search } },
        { documentCode: { contains: query.search } },
        { batesNumberStart: { contains: query.search } },
        { batesNumberEnd: { contains: query.search } },
        {
          versions: {
            some: {
              OR: [
                { fileName: { contains: query.search } },
                { sha256Checksum: { contains: query.search } },
                { revisionNotes: { contains: query.search } },
              ],
            },
          },
        },
      ];
      if (query.ocrSearch !== false) {
        orConditions.push({ ocrContent: { contains: query.search } });
      }
      where.OR = orConditions;
    }

    const [total, records] = await Promise.all([
      prisma.document.count({ where }),
      prisma.document.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          matter: {
            select: {
              id: true,
              matterNumber: true,
              title: true,
              description: true,
              responsibleAttorneyId: true,
              staffAssignments: { select: { userId: true } },
            },
          },
          client: { select: { id: true, clientNumber: true, name: true } },
          versions: {
            orderBy: { uploadedAt: 'desc' },
            include: { uploadedByUser: { select: { id: true, name: true } } },
          },
        },
      }),
    ]);

    const visibleRecords =
      currentUser && currentUser.role !== 'super_admin'
        ? records.filter((doc: any) => !doc.matter || MatterService.isUserAuthorizedForMatter(doc.matter, currentUser))
        : records;

    const hidden = await hiddenFromClient([...new Set(visibleRecords.map((doc: any) => doc.matterId).filter(Boolean))] as string[]);
    return {
      documents: visibleRecords.map((doc) => ({ ...DocumentService.formatResponse(doc), clientVisible: !hidden.has(doc.id) })),
      pagination: {
        page,
        limit,
        total: visibleRecords.length < records.length ? visibleRecords.length : total,
        totalPages: Math.ceil((visibleRecords.length < records.length ? visibleRecords.length : total) / limit) || 1,
      },
    };
  }

  static async getDocumentByIdOrCode(idOrCode: string, currentUser?: AuthenticatedUser): Promise<DocumentResponse> {
    const doc = await prisma.document.findFirst({
      where: {
        OR: [{ id: idOrCode }, { documentCode: idOrCode }],
      },
      include: {
        matter: { select: { id: true, matterNumber: true, title: true } },
        client: { select: { id: true, clientNumber: true, name: true } },
        versions: {
          orderBy: { uploadedAt: 'desc' },
          include: { uploadedByUser: { select: { id: true, name: true } } },
        },
      },
    });

    if (!doc) {
      throw AppError.notFound(`Document '${idOrCode}' not found.`, 'DOCUMENT_NOT_FOUND');
    }

    // Enforce matter-level authorization & ethical walls
    if (currentUser) {
      await MatterService.getMatterByIdOrNumber(doc.matterId, currentUser);
    }

    return this.formatResponse(doc);
  }

  private static actorFromContext(
    context: { userId: string; userRole: string },
    currentUser?: AuthenticatedUser
  ): AuthenticatedUser {
    return (
      currentUser ||
      ({
        id: context.userId,
        role: context.userRole as AuthenticatedUser['role'],
        email: '',
        name: '',
        initials: '',
        userCode: '',
        permissions: [],
      } as unknown as AuthenticatedUser)
    );
  }

  static async createDocument(
    input: CreateDocumentInput,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string },
    currentUser?: AuthenticatedUser
  ): Promise<DocumentResponse> {
    const actor = this.actorFromContext(context, currentUser);
    const matter = await MatterService.getMatterByIdOrNumber(input.matterId, actor);

    if (input.clientId !== matter.clientId) {
      throw AppError.badRequest('The selected client does not belong to the selected matter.', 'CLIENT_MATTER_MISMATCH');
    }

    const client = await prisma.client.findUnique({ where: { id: input.clientId } });
    if (!client) throw AppError.badRequest('Referenced client not found.', 'CLIENT_NOT_FOUND');

    const created = await this.withDocumentNumber(async () => prisma.document.create({
      data: {
        documentCode: await this.generateDocumentCode(),
        matterId: matter.id,
        clientId: input.clientId,
        title: input.title,
        category: input.category,
        isPrivileged: input.isPrivileged,
        privilegeType: input.privilegeType,
        batesNumberStart: input.batesNumberStart,
        batesNumberEnd: input.batesNumberEnd,
        ocrContent: input.ocrContent || null,
        currentVersion: 'v1.0',
      },
      include: {
        matter: { select: { id: true, matterNumber: true, title: true } },
        client: { select: { id: true, clientNumber: true, name: true } },
      },
    }));

    await createAuditLog({
      userId: context.userId,
      userRole: context.userRole,
      action: 'DOCUMENT_CREATED',
      resourceType: 'DOCUMENT',
      resourceId: created.id,
      details: { documentCode: created.documentCode, title: input.title, matterNumber: matter.matterNumber },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return this.formatResponse(created);
  }

  /**
   * Single-step document creation + v1.0 binary upload + automatic OCR & entity extraction.
   */
  static async createAndUploadDocument(
    input: {
      matterId: string;
      clientId?: string;
      title: string;
      category: string;
      isPrivileged?: boolean;
      privilegeType?: string;
      revisionNotes?: string;
      fileName: string;
      fileType: string;
      fileBuffer?: Buffer;
      fileContentBase64?: string;
    },
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string },
    currentUser?: AuthenticatedUser
  ): Promise<{ document: DocumentResponse; version: DocumentVersionResponse; ocrExtraction: OcrExtractionResult }> {
    const actor = this.actorFromContext(context, currentUser);
    const rawBuffer = input.fileBuffer && input.fileBuffer.length > 0
      ? input.fileBuffer
      : input.fileContentBase64
        ? decodeBase64Document(input.fileContentBase64)
        : null;
    if (!rawBuffer) throw AppError.badRequest('A file attachment or base64 payload is required.', 'FILE_REQUIRED');
    const upload = validateDocumentFile(input.fileName, input.fileType, rawBuffer);
    const matter = await MatterService.getMatterByIdOrNumber(input.matterId, actor);

    const clientId = input.clientId || matter.clientId;
    if (clientId !== matter.clientId) {
      throw AppError.badRequest('The selected client does not belong to the selected matter.', 'CLIENT_MATTER_MISMATCH');
    }

    // OCR is run before writing bytes or creating DB rows, so validation/OCR failures leave no partial upload.
    const ocrExtraction = await OcrService.extract(upload.buffer, upload.fileName, upload.fileType);
    const classification = ocrExtraction.text ? OcrService.classifyDocument(ocrExtraction.text) : null;

    return this.withDocumentNumber(async () => {
      const documentCode = await this.generateDocumentCode();
      const versionLabel = 'v1.0';
      const relativeKey = `vault/${matter.id}/${documentCode}/${versionLabel}_${crypto.randomUUID()}_${upload.fileName}`;
      let storedKey = relativeKey;
      let committed: any;

      try {
        const stored = await StorageService.writeFile(relativeKey, upload.buffer);
        storedKey = stored.storageKey;

        committed = await prisma.$transaction(async (tx: any) => {
          const created = await tx.document.create({
            data: {
              documentCode,
              matterId: matter.id,
              clientId,
              title: input.title,
              category: input.category || 'Other',
              isPrivileged: Boolean(input.isPrivileged),
              privilegeType: input.privilegeType,
              currentVersion: versionLabel,
              ocrContent: ocrExtraction.text || null,
            },
            include: {
              matter: { select: { id: true, matterNumber: true, title: true } },
              client: { select: { id: true, clientNumber: true, name: true } },
            },
          });
          const version = await tx.documentVersion.create({
            data: {
              documentId: created.id,
              versionLabel,
              fileName: upload.fileName,
              fileType: upload.fileType,
              fileSizeBytes: BigInt(stored.fileSizeBytes),
              s3StorageKey: stored.storageKey,
              sha256Checksum: stored.sha256Checksum,
              uploadedByUserId: context.userId,
              revisionNotes: input.revisionNotes || 'Initial document upload & OCR indexing.',
            },
            include: { uploadedByUser: { select: { id: true, name: true } } },
          });
          await createAuditLog({
            userId: context.userId,
            userRole: context.userRole,
            action: 'DOCUMENT_CREATED',
            resourceType: 'DOCUMENT',
            resourceId: created.id,
            details: { documentCode, title: input.title, matterNumber: matter.matterNumber },
            ipAddress: context.ipAddress,
            userAgent: context.userAgent,
            client: tx,
            throwOnError: true,
          });
          await createAuditLog({
            userId: context.userId,
            userRole: context.userRole,
            action: 'DOCUMENT_VERSION_UPLOADED',
            resourceType: 'DOCUMENT',
            resourceId: created.id,
            details: {
              documentCode,
              versionLabel,
              fileName: upload.fileName,
              sha256: stored.sha256Checksum,
              ocrMethod: ocrExtraction.method,
              ocrWords: ocrExtraction.wordCount,
              ...(classification ? { ocrDocumentType: classification.category, ocrConfidence: classification.confidence } : {}),
            },
            ipAddress: context.ipAddress,
            userAgent: context.userAgent,
            client: tx,
            throwOnError: true,
          });
          return { created, version };
        });
      } catch (err) {
        await this.removeStoredFileAfterFailure(storedKey, documentCode);
        throw err;
      }

      if (ocrExtraction.pagesNotRead) {
        try {
          OcrQueue.add({
            documentId: committed.created.id,
            versionLabel,
            storageKey: storedKey,
            fileName: upload.fileName,
            fileType: upload.fileType,
          });
        } catch (err) {
          logger.warn('Document OCR retry could not be queued', { documentCode, error: String(err) });
        }
      }

      return {
        document: this.formatResponse(committed.created),
        version: { ...this.formatVersion(committed.version), ocrExtraction, ...(classification ? { classification } : {}) } as any,
        ocrExtraction,
      };
    });
  }

  static async uploadVersion(
    documentId: string,
    input: UploadVersionInput,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string },
    rawFileBuffer?: Buffer,
    currentUser?: AuthenticatedUser
  ): Promise<DocumentVersionResponse & { ocrExtraction: OcrExtractionResult }> {
    const actor = this.actorFromContext(context, currentUser);
    const doc = await this.getDocumentByIdOrCode(documentId, actor);

    const existingVersions = await prisma.documentVersion.count({ where: { documentId: doc.id } });
    const versionNumber = existingVersions + 1;
    const versionLabel = `v${versionNumber}.0`;

    let rawBuffer: Buffer;
    if (rawFileBuffer && rawFileBuffer.length > 0) {
      rawBuffer = rawFileBuffer;
    } else if (input.fileContentBase64) {
      rawBuffer = decodeBase64Document(input.fileContentBase64);
    } else {
      throw AppError.badRequest('A file attachment or base64 payload is required.', 'FILE_REQUIRED');
    }

    const upload = validateDocumentFile(input.fileName, input.fileType, rawBuffer);
    if (input.fileSizeBytes !== undefined && BigInt(input.fileSizeBytes) !== BigInt(upload.buffer.length)) {
      throw AppError.badRequest('Provided file size does not match the uploaded content.', 'FILE_SIZE_MISMATCH');
    }

    // Automatically run OCR & heuristic document classification on uploaded content
    const ocrExtraction = await OcrService.extract(upload.buffer, upload.fileName, upload.fileType);
    const classification = ocrExtraction.text
      ? OcrService.classifyDocument(ocrExtraction.text)
      : null;

    const relativeKey = `vault/${doc.matterId}/${doc.documentCode}/${versionLabel}_${crypto.randomUUID()}_${upload.fileName}`;
    let storedKey = relativeKey;
    let version: any;
    try {
      const stored = await StorageService.writeFile(relativeKey, upload.buffer);
      storedKey = stored.storageKey;
      version = await prisma.$transaction(async (tx: any) => {
        const created = await tx.documentVersion.create({
          data: {
            documentId: doc.id,
            versionLabel,
            fileName: upload.fileName,
            fileType: upload.fileType,
            fileSizeBytes: BigInt(stored.fileSizeBytes),
            s3StorageKey: stored.storageKey,
            sha256Checksum: stored.sha256Checksum,
            uploadedByUserId: context.userId,
            revisionNotes: input.revisionNotes,
          },
          include: { uploadedByUser: { select: { id: true, name: true } } },
        });
        await tx.document.update({
          where: { id: doc.id },
          data: {
            currentVersion: versionLabel,
            ...(ocrExtraction.text ? { ocrContent: ocrExtraction.text } : {}),
          },
        });
        await createAuditLog({
          userId: context.userId,
          userRole: context.userRole,
          action: 'DOCUMENT_VERSION_UPLOADED',
          resourceType: 'DOCUMENT',
          resourceId: doc.id,
          details: {
            documentCode: doc.documentCode,
            versionLabel,
            fileName: upload.fileName,
            sha256: stored.sha256Checksum,
            ocrMethod: ocrExtraction.method,
            ocrWords: ocrExtraction.wordCount,
            ...(classification ? { ocrDocumentType: classification.category, ocrConfidence: classification.confidence } : {}),
          },
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
          client: tx,
          throwOnError: true,
        });
        return created;
      });
    } catch (err) {
      await this.removeStoredFileAfterFailure(storedKey, doc.documentCode);
      throw err;
    }

    if (ocrExtraction.pagesNotRead) {
      try {
        OcrQueue.add({
          documentId: doc.id,
          versionLabel,
          storageKey: storedKey,
          fileName: upload.fileName,
          fileType: upload.fileType,
        });
      } catch (err) {
        logger.warn('Document OCR retry could not be queued', { documentCode: doc.documentCode, error: String(err) });
      }
    }

    return {
      ...this.formatVersion(version),
      ocrExtraction,
      ...(classification ? { classification } : {}),
    };
  }

  static async getVersions(documentId: string, currentUser?: AuthenticatedUser): Promise<DocumentVersionResponse[]> {
    const doc = await this.getDocumentByIdOrCode(documentId, currentUser);
    const versions = await prisma.documentVersion.findMany({
      where: { documentId: doc.id },
      orderBy: { uploadedAt: 'desc' },
      include: { uploadedByUser: { select: { id: true, name: true } } },
    });
    return versions.map((v) => this.formatVersion(v));
  }

  static async downloadDocument(
    documentId: string,
    versionIdOrLabel?: string,
    currentUser?: AuthenticatedUser
  ): Promise<{ version: DocumentVersionResponse; content: Buffer }> {
    const doc = await this.getDocumentByIdOrCode(documentId, currentUser);

    const targetVersion = versionIdOrLabel
      ? await prisma.documentVersion.findFirst({
          where: {
            documentId: doc.id,
            OR: [{ id: versionIdOrLabel }, { versionLabel: versionIdOrLabel }],
          },
          include: { uploadedByUser: { select: { id: true, name: true } } },
        })
      : await prisma.documentVersion.findFirst({
          where: { documentId: doc.id },
          orderBy: { uploadedAt: 'desc' },
          include: { uploadedByUser: { select: { id: true, name: true } } },
        });

    if (!targetVersion) {
      throw AppError.notFound('No matching file version has been uploaded for this document record.', 'VERSION_NOT_FOUND');
    }

    const legacyRelative = `${doc.matterId}/${doc.documentCode}/${targetVersion.versionLabel}_${targetVersion.fileName}`;
    const content = await StorageService.readFile(targetVersion.s3StorageKey, legacyRelative).catch(() => {
      // Never hand out a stand-in under the name of a legal document.
      throw AppError.notFound(`The stored file of '${doc.documentCode}' (${targetVersion.versionLabel})`, 'DOCUMENT_FILE_MISSING');
    });

    return {
      version: this.formatVersion(targetVersion),
      content,
    };
  }

  /**
   * Non-destructively restores a historical version by promoting its exact binary
   * into a new immutable version (preserving full audit trail).
   */
  static async restoreVersion(
    documentId: string,
    versionIdOrLabel: string,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string },
    currentUser?: AuthenticatedUser
  ): Promise<DocumentVersionResponse> {
    const actor = this.actorFromContext(context, currentUser);
    const doc = await this.getDocumentByIdOrCode(documentId, actor);
    const targetVersion = await prisma.documentVersion.findFirst({
      where: {
        documentId: doc.id,
        OR: [{ id: versionIdOrLabel }, { versionLabel: versionIdOrLabel }],
      },
    });

    if (!targetVersion) {
      throw AppError.notFound(`Version '${versionIdOrLabel}' not found for document '${doc.documentCode}'.`, 'VERSION_NOT_FOUND');
    }

    const legacyRelative = `${doc.matterId}/${doc.documentCode}/${targetVersion.versionLabel}_${targetVersion.fileName}`;
    const buffer = await StorageService.readFile(targetVersion.s3StorageKey, legacyRelative);

    const restored = await this.uploadVersion(
      doc.id,
      {
        fileName: targetVersion.fileName,
        fileType: targetVersion.fileType,
        fileSizeBytes: buffer.length,
        revisionNotes: `Restored from historical version ${targetVersion.versionLabel} (${targetVersion.fileName}).`,
      },
      context,
      buffer,
      actor
    );

    await createAuditLog({
      userId: context.userId,
      userRole: context.userRole,
      action: 'DOCUMENT_VERSION_RESTORED',
      resourceType: 'DOCUMENT',
      resourceId: doc.id,
      details: {
        documentCode: doc.documentCode,
        restoredFromVersion: targetVersion.versionLabel,
        newVersionLabel: restored.versionLabel,
      },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return restored;
  }

  static async runOcrExtraction(
    documentId: string,
    versionIdOrLabel: string | undefined,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string },
    currentUser?: AuthenticatedUser
  ): Promise<{
    documentId: string;
    documentCode: string;
    versionLabel: string;
    ocrContent: string;
    extraction: OcrExtractionResult;
  }> {
    const actor = this.actorFromContext(context, currentUser);
    const doc = await this.getDocumentByIdOrCode(documentId, actor);
    const { version, content } = await this.downloadDocument(doc.id, versionIdOrLabel, actor);
    const extraction = await OcrService.extract(content, version.fileName, version.fileType);

    // An unfinished reading must not replace a longer one. The rest is read in the background.
    const savedText = doc.ocrContent || '';
    const ocrContent = extraction.pagesNotRead && savedText.length > extraction.text.length
      ? savedText
      : extraction.text || savedText;
    await prisma.document.update({ where: { id: doc.id }, data: { ocrContent } });
    if (extraction.pagesNotRead) {
      const file = await prisma.documentVersion.findUnique({ where: { id: version.id }, select: { s3StorageKey: true } });
      if (file) {
        OcrQueue.add({
          documentId: doc.id,
          versionLabel: version.versionLabel,
          storageKey: file.s3StorageKey,
          fileName: version.fileName,
          fileType: version.fileType,
        });
      }
    }

    await createAuditLog({
      userId: context.userId,
      userRole: context.userRole,
      action: 'DOCUMENT_OCR_EXTRACTED',
      resourceType: 'DOCUMENT',
      resourceId: doc.id,
      details: {
        documentCode: doc.documentCode,
        versionLabel: version.versionLabel,
        method: extraction.method,
        wordCount: extraction.wordCount,
      },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return {
      documentId: doc.id,
      documentCode: doc.documentCode,
      versionLabel: version.versionLabel,
      ocrContent,
      extraction,
    };
  }

  static async getOcrDetails(documentId: string, currentUser?: AuthenticatedUser): Promise<{
    documentId: string;
    documentCode: string;
    title: string;
    ocrContent: string;
    extractedFields: ReturnType<typeof OcrService.extractStructuredEntities>;
  }> {
    const doc = await this.getDocumentByIdOrCode(documentId, currentUser);
    const text = doc.ocrContent || '';
    return {
      documentId: doc.id,
      documentCode: doc.documentCode,
      title: doc.title,
      ocrContent: text,
      extractedFields: OcrService.extractStructuredEntities(text),
    };
  }

  static async verifyDocumentIntegrity(documentId: string, currentUser?: AuthenticatedUser): Promise<{
    documentId: string;
    documentCode: string;
    allVerified: boolean;
    versions: Array<{
      versionId: string;
      versionLabel: string;
      fileName: string;
      exists: boolean;
      verified: boolean;
      expectedSha256: string;
      actualSha256: string | null;
      fileSizeBytes: number;
    }>;
  }> {
    const doc = await this.getDocumentByIdOrCode(documentId, currentUser);
    const versions = doc.versions || [];

    const checks = await Promise.all(
      versions.map(async (v) => {
        const legacyRelative = `${doc.matterId}/${doc.documentCode}/${v.versionLabel}_${v.fileName}`;
        const check = await StorageService.verifyIntegrity(v.s3StorageKey, v.sha256Checksum, legacyRelative);
        return {
          versionId: v.id,
          versionLabel: v.versionLabel,
          fileName: v.fileName,
          ...check,
        };
      })
    );

    return {
      documentId: doc.id,
      documentCode: doc.documentCode,
      allVerified: checks.length > 0 && checks.every((c) => c.exists && c.verified),
      versions: checks,
    };
  }

  static async getStorageStats() {
    const [diskStats, documentsCount, versionsCount, draftsCount, templatesCount] = await Promise.all([
      StorageService.getStorageStats(),
      prisma.document.count(),
      prisma.documentVersion.count(),
      prisma.documentDraft.count(),
      prisma.documentTemplate.count(),
    ]);

    return {
      ...diskStats,
      databaseCounts: {
        documentsCount,
        versionsCount,
        draftsCount,
        templatesCount,
      },
    };
  }

  /**
   * F-0700: Updates editable display metadata (title, privilege tag, Bates range)
   * while preserving immutable documentCode, origin versions, and SHA-256 checksums.
   */
  static async updateDocumentMetadata(
    idOrCode: string,
    input: UpdateDocumentInput,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string },
    currentUser?: AuthenticatedUser
  ): Promise<DocumentResponse> {
    const actor = this.actorFromContext(context, currentUser);
    const existing = await this.getDocumentByIdOrCode(idOrCode, actor);

    const updated = await prisma.document.update({
      where: { id: existing.id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.isPrivileged !== undefined ? { isPrivileged: input.isPrivileged } : {}),
        ...(input.privilegeType !== undefined ? { privilegeType: input.privilegeType } : {}),
        ...(input.batesNumberStart !== undefined ? { batesNumberStart: input.batesNumberStart } : {}),
        ...(input.batesNumberEnd !== undefined ? { batesNumberEnd: input.batesNumberEnd } : {}),
      },
      include: {
        matter: { select: { id: true, matterNumber: true, title: true } },
        client: { select: { id: true, clientNumber: true, name: true } },
        versions: {
          orderBy: { uploadedAt: 'desc' },
          include: { uploadedByUser: { select: { id: true, name: true } } },
        },
      },
    });

    await createAuditLog({
      userId: context.userId,
      userRole: context.userRole,
      action: 'DOCUMENT_METADATA_UPDATED',
      resourceType: 'DOCUMENT',
      resourceId: existing.id,
      details: {
        documentCode: existing.documentCode,
        previousTitle: existing.title,
        changes: input,
      },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return this.formatResponse(updated);
  }

  /** Shows a document in the client portal or hides it. A privileged document is never shown there, whatever this says. */
  static async setClientVisibility(
    idOrCode: string,
    visible: boolean,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string },
    currentUser?: AuthenticatedUser
  ): Promise<DocumentResponse> {
    const document = await this.getDocumentByIdOrCode(idOrCode, this.actorFromContext(context, currentUser));
    if (visible && document.isPrivileged) {
      throw AppError.conflict('A privileged document cannot be shown to the client. Remove the privilege mark first.', 'PRIVILEGED_DOCUMENT');
    }
    await setClientVisible(document.id, visible);
    await createAuditLog({
      userId: context.userId,
      userRole: context.userRole,
      action: visible ? 'DOCUMENT_SHOWN_TO_CLIENT' : 'DOCUMENT_HIDDEN_FROM_CLIENT',
      resourceType: 'DOCUMENT',
      resourceId: document.id,
      details: { documentCode: document.documentCode, title: document.title },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });
    return { ...document, clientVisible: visible };
  }

  static async deleteDocument(
    id: string,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string },
    currentUser?: AuthenticatedUser
  ): Promise<void> {
    const actor = this.actorFromContext(context, currentUser);
    const existing = await this.getDocumentByIdOrCode(id, actor);

    await prisma.document.delete({ where: { id: existing.id } });

    await createAuditLog({
      userId: context.userId,
      userRole: context.userRole,
      action: 'DOCUMENT_DELETED',
      resourceType: 'DOCUMENT',
      resourceId: existing.id,
      details: { documentCode: existing.documentCode, title: existing.title },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });
  }
}

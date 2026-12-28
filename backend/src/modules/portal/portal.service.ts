import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { prisma } from '../../config/database.js';
import { config } from '../../config/env.js';
import { AppError } from '../../errors/AppError.js';
import { TokenService } from '../auth/token.service.js';
import { StorageService } from '../documents/storage/storage.service.js';
import { OcrService } from '../documents/ocr/ocr.service.js';
import { OcrQueue } from '../documents/ocr/ocr-queue.service.js';
import { PortalCredentialService } from './portal-credential.service.js';
import { MailerService } from '../../utils/mailer.js';
import { logger } from '../../utils/logger.js';
import { hiddenFromClient, setClientVisible } from '../../utils/late-columns.js';
import { withCurrentIncident } from '../../utils/incident-summary.js';
import { MatterService } from '../matters/matter.service.js';
import { BrandingService } from '../settings/branding.service.js';
import {
  ClientPortalUser,
  ClientPortalAuthToken,
  ClientPortalMatterSummary,
  ClientPortalDocument,
  ClientPortalMessage,
  ClientPortalInvoiceSummary,
  ClientPortalSignaturePayload,
} from './portal.types.js';

export class ClientPortalService {
  /**
   * Independent Client Portal Authentication.
   * Requires email + valid bcrypt-verified accessCode/password and portalAccessEnabled=true.
   */
  static async authenticateClient(
    email: string,
    accessCodeOrPin?: string
  ): Promise<ClientPortalAuthToken> {
    if (!email || !email.trim()) {
      throw AppError.badRequest('Client email is required for portal login.', 'EMAIL_REQUIRED');
    }

    if (!accessCodeOrPin || !accessCodeOrPin.trim()) {
      throw AppError.unauthorized('Portal password or access code is required.', 'ACCESS_CODE_REQUIRED');
    }

    const normalizedEmail = email.trim().toLowerCase();
    const matchingClients = await prisma.client.findMany({
      where: {
        email: normalizedEmail,
        status: 'Active',
      },
      take: 20,
    });

    if (matchingClients.length === 0) {
      throw AppError.unauthorized('Invalid email or portal access code/password.', 'CLIENT_NOT_FOUND');
    }

    // Ignore unconverted intake placeholder rows (e.g. CLT-INT-*) where portalAccessEnabled is false
    const portalEnabledClients = matchingClients.filter((c) => Boolean(c.portalAccessEnabled));

    if (portalEnabledClients.length === 0) {
      throw AppError.forbidden(
        'Client portal access is currently disabled for your account. Please contact your responsible attorney at Heugly & Bludworth.',
        'PORTAL_ACCESS_DISABLED'
      );
    }

    if (portalEnabledClients.length > 1) {
      throw AppError.conflict(
        'Multiple client accounts share this email address. Please contact firm staff to resolve your portal login.',
        'AMBIGUOUS_CLIENT_EMAIL'
      );
    }

    const client = portalEnabledClients[0];

    await PortalCredentialService.verifyClientCredential(client.id, accessCodeOrPin);

    const portalUser: ClientPortalUser = {
      id: client.id,
      clientId: client.id,
      email: client.email,
      name: client.name,
      clientNumber: client.clientNumber,
      role: 'client',
    };

    const token = TokenService.generateAccessToken(
      {
        userId: client.id,
        userCode: client.clientNumber,
        email: client.email,
        role: 'client',
        permissions: ['portal:read', 'portal:write', 'portal:sign'],
        tokenVersion: await PortalCredentialService.credentialVersion(client.id),
      },
      '1h'
    );

    await prisma.auditLog
      .create({
        data: {
          userId: null,
          userName: client.name,
          userRole: 'client',
          action: 'CLIENT_PORTAL_LOGIN',
          resourceType: 'CLIENT',
          resourceId: client.id,
          details: { clientNumber: client.clientNumber, email: client.email } as any,
        },
      })
      .catch(() => {});

    return {
      token,
      expiresIn: '1h',
      client: portalUser,
    };
  }

  /**
   * Admin/Staff helper to set or rotate a client's portal PIN/password.
   */
  static async setClientCredential(
    clientId: string,
    accessCode: string,
    adminUser?: { id?: string; name?: string; role?: string }
  ): Promise<{ success: boolean; clientId: string; message: string }> {
    const client = await prisma.client.findUnique({ where: { id: clientId } });
    if (!client) {
      throw AppError.notFound(`Client '${clientId}' not found.`, 'CLIENT_NOT_FOUND');
    }

    await PortalCredentialService.setClientCredential(client.id, accessCode);

    if (adminUser?.id) {
      await prisma.auditLog
        .create({
          data: {
            userId: adminUser.id,
            userName: adminUser.name || 'Authorized Staff',
            userRole: adminUser.role || 'attorney',
            action: 'CLIENT_PORTAL_CREDENTIAL_UPDATED',
            resourceType: 'CLIENT',
            resourceId: client.id,
            details: { clientNumber: client.clientNumber } as any,
          },
        })
        .catch(() => {});
    }

    return {
      success: true,
      clientId: client.id,
      message: `Client portal access credential updated securely for ${client.name}.`,
    };
  }

  /**
   * Logs out client session by revoking active portal token.
   */
  static async logoutClient(token: string, clientId?: string): Promise<void> {
    if (token) {
      await TokenService.revoke(token, 60 * 60 * 1000, { tokenType: 'access', userId: clientId || null });
    }
    if (clientId) {
      await prisma.auditLog
        .create({
          data: {
            userId: null,
            userName: 'Client (Portal)',
            userRole: 'client',
            action: 'CLIENT_PORTAL_LOGOUT',
            resourceType: 'CLIENT',
            resourceId: clientId,
            details: { clientId } as any,
          },
        })
        .catch(() => {});
    }
  }

  /**
   * Initiates client portal password/PIN reset flow without enumerating accounts.
   */
  static async forgotPortalPassword(email: string): Promise<{ message: string; resetToken?: string }> {
    const client = await prisma.client.findFirst({
      where: {
        email: email.trim().toLowerCase(),
        status: 'Active',
        portalAccessEnabled: true,
      },
    });

    let resetToken: string | undefined;
    let emailDelivered = false;
    if (client) {
      resetToken = TokenService.generatePortalResetToken(client.id, client.email);
      const fallbackOrigin = (process.env.CLIENT_ORIGIN || '').split(',')[0].trim();
      const baseOrigin = (process.env.FRONTEND_URL || fallbackOrigin || 'http://localhost:3000').replace(/\/+$/, '');
      const resetUrl = `${baseOrigin}/portal/login?resetToken=${encodeURIComponent(resetToken)}`;

      const mailRes = await MailerService.sendEmail({
        to: client.email,
        subject: 'Heugly & Bludworth Client Portal — Password Reset',
        text: [
          `Hello ${client.name},`,
          '',
          'We received a request to reset your LegalPro Client Portal access password.',
          `Use this single-use link (valid for 1 hour): ${resetUrl}`,
          '',
          'If you did not request this change, please contact our firm immediately.',
        ].join('\n'),
        html: `<p>Hello ${client.name},</p><p>Click the single-use link below to reset your LegalPro Client Portal password (valid for 1 hour):</p><p><a href="${resetUrl}">Reset Client Portal Password</a></p>`,
      }).catch(() => ({ sent: false, provider: 'none' }));

      emailDelivered = Boolean(mailRes?.sent);

      await prisma.auditLog
        .create({
          data: {
            userId: null,
            userName: client.name,
            userRole: 'client',
            action: 'CLIENT_PORTAL_RESET_REQUESTED',
            resourceType: 'CLIENT',
            resourceId: client.id,
            details: { clientNumber: client.clientNumber, emailDelivered } as any,
          },
        })
        .catch(() => {});
    }

    const response: { message: string; resetToken?: string } = {
      message: 'If an active portal account exists with that email, password reset instructions have been prepared.',
    };

    if (
      !config.isProduction &&
      config.nodeEnv === 'development' &&
      process.env.EXPOSE_RESET_TOKEN_FOR_TEST === 'true' &&
      resetToken
    ) {
      response.resetToken = resetToken;
    }

    return response;
  }

  /**
   * Resets client portal credential with a valid single-use reset token.
   */
  static async resetPortalPassword(token: string, newAccessCode: string): Promise<{ message: string }> {
    const payload = await TokenService.verifyPortalResetToken(token);
    const client = await prisma.client.findUnique({ where: { id: payload.clientId } });

    if (!client || client.status !== 'Active' || !client.portalAccessEnabled) {
      throw AppError.forbidden('Client portal account is unavailable or disabled.', 'PORTAL_ACCESS_DISABLED');
    }

    await PortalCredentialService.setClientCredential(client.id, newAccessCode);
    await TokenService.revoke(token, 60 * 60 * 1000, { tokenType: 'portal_reset', userId: client.id });

    await prisma.auditLog
      .create({
        data: {
          userId: null,
          userName: client.name,
          userRole: 'client',
          action: 'CLIENT_PORTAL_PASSWORD_RESET',
          resourceType: 'CLIENT',
          resourceId: client.id,
          details: { clientId: client.id } as any,
        },
      })
      .catch(() => {});

    return { message: 'Your client portal access credential has been updated.' };
  }

  /**
   * Enforces server-side matter-level access check.
   * Client can ONLY view non-archived matters strictly belonging to their clientId.
   */
  static async verifyMatterOwnership(clientId: string, matterId: string): Promise<any> {
    const matter = await prisma.matter.findUnique({
      where: { id: matterId },
      include: {
        practiceArea: true,
        currentStage: true,
        responsibleAttorney: { select: { id: true, name: true, email: true } },
      },
    });

    if (!matter || matter.status === 'Archived') {
      throw AppError.notFound(`Matter '${matterId}' not found.`, 'MATTER_NOT_FOUND');
    }

    if (matter.clientId !== clientId) {
      throw AppError.forbidden(
        'Cross-client access denied. You are not authorized to view or access this legal matter.',
        'CROSS_CLIENT_ACCESS_DENIED'
      );
    }

    return matter;
  }

  /**
   * List authorized matters for the authenticated client ONLY.
   */
  static async getAuthorizedMatters(clientId: string): Promise<ClientPortalMatterSummary[]> {
    const matters = await prisma.matter.findMany({
      where: { clientId, status: { not: 'Archived' } },
      include: {
        practiceArea: true,
        currentStage: true,
        responsibleAttorney: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return (await withCurrentIncident(matters)).map((m) => ({
      id: m.id,
      matterNumber: m.matterNumber,
      title: m.title,
      practiceArea: m.practiceArea?.name || 'General Legal',
      status: m.status,
      responsibleAttorney: m.responsibleAttorney
        ? {
            id: m.responsibleAttorney.id,
            name: m.responsibleAttorney.name,
            email: m.responsibleAttorney.email,
          }
        : null,
      openedDate: m.openDate.toISOString().split('T')[0],
      stageName: m.currentStage?.stageName || m.status,
      billingType: m.billingType,
      courtName: m.courtName || null,
      judge: m.judge || null,
      caseDocketNumber: m.caseDocketNumber || null,
      nextCourtDate: m.nextCourtDate ? m.nextCourtDate.toISOString() : null,
      description: MatterService.parseEthicalWall(m.description).cleanDescription || null,
    }));
  }

  /**
   * Public firm branding metadata read from firm_settings table in DB.
   */
  static async getPortalBranding() {
    const branding = await BrandingService.getFirmBranding();
    return {
      firmName: branding.firmName,
      tagline: branding.tagline,
      primaryPhone: branding.primaryPhone,
      primaryEmail: branding.primaryEmail,
      address: branding.address,
      logoUrl: branding.logoUrl,
      primaryColor: branding.primaryColor,
      secondaryColor: branding.secondaryColor,
      accentColor: branding.accentColor,
    };
  }

  /**
   * Get single matter detail with strict ownership verification.
   */
  static async getMatterDetail(clientId: string, matterId: string): Promise<ClientPortalMatterSummary> {
    const [matter] = await withCurrentIncident([await this.verifyMatterOwnership(clientId, matterId)]);
    let upcomingEvents: ClientPortalMatterSummary['upcomingEvents'] = [];
    if (typeof (prisma.calendarEvent as any)?.findMany === 'function') {
      const events = await prisma.calendarEvent
        .findMany({
          where: { matterId: matter.id },
          orderBy: { startTime: 'asc' },
          take: 10,
        })
        .catch(() => []);
      upcomingEvents = events.map((ev: any) => ({
        id: ev.id,
        title: ev.title,
        eventType: ev.eventType,
        startTime: ev.startTime instanceof Date ? ev.startTime.toISOString() : String(ev.startTime),
        location: ev.location || null,
        isCourtAppearance: Boolean(ev.isCourtAppearance),
      }));
    }

    return {
      id: matter.id,
      matterNumber: matter.matterNumber,
      title: matter.title,
      practiceArea: matter.practiceArea?.name || 'General Legal',
      status: matter.status,
      responsibleAttorney: matter.responsibleAttorney
        ? {
            id: matter.responsibleAttorney.id,
            name: matter.responsibleAttorney.name,
            email: matter.responsibleAttorney.email,
          }
        : null,
      openedDate: matter.openDate.toISOString().split('T')[0],
      stageName: matter.currentStage?.stageName || matter.status,
      billingType: matter.billingType,
      courtName: matter.courtName || null,
      judge: matter.judge || null,
      caseDocketNumber: matter.caseDocketNumber || null,
      nextCourtDate: matter.nextCourtDate ? matter.nextCourtDate.toISOString() : null,
      description: MatterService.parseEthicalWall(matter.description).cleanDescription || null,
      upcomingEvents,
    };
  }

  /**
   * List non-privileged documents for an authorized matter.
   * Explicitly excludes privileged attorney work product (isPrivileged: false) and anything the firm has hidden.
   */
  static async getMatterDocuments(clientId: string, matterId: string): Promise<ClientPortalDocument[]> {
    await this.verifyMatterOwnership(clientId, matterId);

    const [records, hidden] = await Promise.all([
      prisma.document.findMany({
        where: {
          matterId,
          clientId,
          isPrivileged: false,
        },
        include: {
          versions: {
            orderBy: { uploadedAt: 'desc' },
            take: 1,
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      hiddenFromClient([matterId]),
    ]);
    const documents = records.filter((d) => !hidden.has(d.id));

    const docIds = documents.map((d) => d.id);
    const signedAudits =
      docIds.length > 0
        ? await prisma.auditLog.findMany({
            where: {
              action: 'CLIENT_PORTAL_DOCUMENT_ESIGNED',
              resourceId: { in: docIds },
            },
            orderBy: { timestamp: 'desc' },
          })
        : [];

    const signedByDocId = new Map<string, any>();
    for (const log of signedAudits) {
      if (log.resourceId && !signedByDocId.has(log.resourceId)) {
        signedByDocId.set(log.resourceId, log);
      }
    }

    return documents.map((d) => {
      const latestVersion = d.versions?.[0];
      const signLog = signedByDocId.get(d.id);
      const signDetails = (signLog?.details || {}) as Record<string, any>;
      const titleAndCat = `${d.title} ${d.category}`.toLowerCase();
      const requiresSignature = /(retainer|engagement|authorization|hipaa|closing statement|agreement)/i.test(
        titleAndCat
      );

      return {
        id: d.id,
        matterId: d.matterId,
        title: d.title,
        documentType: d.category || 'General Document',
        fileName: latestVersion?.fileName,
        mimeType: latestVersion?.fileType,
        hasBinaryFile: Boolean(latestVersion?.s3StorageKey),
        fileSizeBytes: latestVersion ? Number(latestVersion.fileSizeBytes) : 0,
        uploadedAt: d.createdAt.toISOString(),
        requiresSignature,
        isSigned: Boolean(signLog),
        signedAt: signLog ? signLog.timestamp.toISOString() : undefined,
        signedBy: signDetails.signerName || undefined,
      };
    });
  }

  /**
   * Client Document Upload: Persists real uploaded file buffer + DocumentVersion + attorney review Task.
   */
  private static validatePortalUploadBuffer(buffer: Buffer, originalname: string): string {
    if (!buffer || buffer.length === 0) {
      throw AppError.badRequest('Uploaded file cannot be empty.', 'EMPTY_PORTAL_UPLOAD');
    }

    const baseName = path.basename(originalname || 'upload.bin');
    const safeName = baseName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const ext = path.extname(safeName).toLowerCase();

    // Block executable / script signatures regardless of extension
    const headAscii = buffer.subarray(0, Math.min(buffer.length, 64)).toString('utf8').trimStart().toLowerCase();
    if (
      (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a) || // MZ (Windows PE/EXE/DLL)
      (buffer.length >= 4 && buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) || // ELF
      headAscii.startsWith('#!') ||
      headAscii.startsWith('<script') ||
      headAscii.startsWith('<?php')
    ) {
      throw AppError.badRequest(
        'Executable or script file content is prohibited in client portal uploads.',
        'DISALLOWED_EXECUTABLE_UPLOAD'
      );
    }

    const isPdf = buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    const isPng =
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a;
    const isJpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const isZip = buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
    const isOleDoc =
      buffer.length >= 8 &&
      buffer[0] === 0xd0 &&
      buffer[1] === 0xcf &&
      buffer[2] === 0x11 &&
      buffer[3] === 0xe0 &&
      buffer[4] === 0xa1 &&
      buffer[5] === 0xb1 &&
      buffer[6] === 0x1a &&
      buffer[7] === 0xe1;

    if (ext === '.pdf' && !isPdf) {
      throw AppError.badRequest('File extension .pdf does not match PDF file header.', 'PORTAL_FILE_MIME_MISMATCH');
    }
    if (ext === '.png' && !isPng) {
      throw AppError.badRequest('File extension .png does not match PNG image header.', 'PORTAL_FILE_MIME_MISMATCH');
    }
    if ((ext === '.jpg' || ext === '.jpeg') && !isJpeg) {
      throw AppError.badRequest('File extension does not match JPEG image header.', 'PORTAL_FILE_MIME_MISMATCH');
    }
    if (ext === '.docx' && !isZip) {
      throw AppError.badRequest('File extension .docx does not match Office Open XML header.', 'PORTAL_FILE_MIME_MISMATCH');
    }
    if (ext === '.doc' && !isOleDoc) {
      throw AppError.badRequest('File extension .doc does not match Word 97-2003 document header.', 'PORTAL_FILE_MIME_MISMATCH');
    }
    if (ext === '.txt' && buffer.includes(0x00)) {
      throw AppError.badRequest('Text upload contains binary null bytes.', 'PORTAL_FILE_MIME_MISMATCH');
    }

    return safeName;
  }

  private static validateAndDecodeSignatureImage(rawBase64: string): { buffer: Buffer; ext: 'png' | 'jpg'; sha256: string } {
    const stripped = rawBase64.replace(/^data:image\/(png|jpeg|jpg);base64,/i, '').trim();
    if (!stripped) {
      throw AppError.badRequest('Signature image data is empty.', 'INVALID_SIGNATURE_IMAGE');
    }
    const buffer = Buffer.from(stripped, 'base64');
    if (buffer.length === 0 || buffer.length > 200 * 1024) {
      throw AppError.badRequest('Signature image payload exceeds maximum allowed size (200 KB).', 'SIGNATURE_IMAGE_TOO_LARGE');
    }
    const isPng =
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a;
    const isJpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    if (!isPng && !isJpeg) {
      throw AppError.badRequest(
        'Invalid signature image format. Only valid PNG or JPEG image data is accepted.',
        'INVALID_SIGNATURE_IMAGE'
      );
    }
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    return { buffer, ext: isPng ? 'png' : 'jpg', sha256 };
  }

  static async uploadDocument(
    clientId: string,
    matterId: string,
    payload: {
      title?: string;
      category?: string;
      fileSizeBytes?: number;
      file?: { buffer: Buffer; originalname: string; mimetype: string; size: number };
    }
  ): Promise<ClientPortalDocument> {
    const matter = await this.verifyMatterOwnership(clientId, matterId);
    const resolvedTitle = payload.title?.trim() || payload.file?.originalname || '';
    if (!resolvedTitle) {
      throw AppError.badRequest('Document title or file is required.', 'DOCUMENT_TITLE_REQUIRED');
    }

    const docCode = `DOC-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

    const doc = await prisma.document.create({
      data: {
        documentCode: docCode,
        matterId: matter.id,
        clientId,
        title: resolvedTitle,
        category: payload.category || 'Client Upload',
        currentVersion: 'v1.0',
        isPrivileged: false,
      },
    });
    // The client keeps seeing the files they sent in themselves.
    await setClientVisible(doc.id, true).catch((err) =>
      logger.warn('Client upload could not be shown in the portal', { documentId: doc.id, error: String(err) })
    );

    let storedFileSize = payload.file?.size || payload.fileSizeBytes || 0;
    let storedFileName = payload.file?.originalname;
    let storedMime = payload.file?.mimetype;
    let hasBinaryFile = false;

    const systemUser =
      matter.responsibleAttorneyId ||
      (await prisma.user.findFirst({ where: { status: 'Active' }, select: { id: true } }))?.id;

    if (payload.file && payload.file.buffer) {
      let writtenKey: string | null = null;
      try {
        if (!systemUser) {
          throw new AppError(
            'No active firm custodian user is available to record portal binary document upload.',
            500,
            'PORTAL_UPLOAD_SYSTEM_USER_MISSING'
          );
        }
        const safeName = this.validatePortalUploadBuffer(payload.file.buffer, payload.file.originalname);
        const relativeKey = `vault/${matter.id}/${docCode}/v1.0_${safeName}`;
        const meta = await StorageService.writeFile(relativeKey, payload.file.buffer);
        writtenKey = meta.storageKey;
        storedFileSize = meta.fileSizeBytes;
        hasBinaryFile = true;

        let ocrSummaryNote = '';
        let hasUnreadPages = false;
        try {
          // The client does not wait for scanned pages. They are read after the upload.
          const ocrResult = await OcrService.extract(payload.file.buffer, safeName, payload.file.mimetype, { ocrTimeLimitMs: 0 });
          hasUnreadPages = Boolean(ocrResult?.pagesNotRead);
          if (ocrResult?.wordCount > 0) {
            ocrSummaryNote = ` [OCR: ${ocrResult.wordCount} words via ${ocrResult.method}]`;
            await prisma.document.update({ where: { id: doc.id }, data: { ocrContent: ocrResult.text } });
          }
        } catch {
          // Optional OCR extraction must never block valid client document upload
        }

        await prisma.documentVersion.create({
          data: {
            documentId: doc.id,
            versionLabel: 'v1.0',
            fileName: safeName,
            fileType: payload.file.mimetype || 'application/octet-stream',
            fileSizeBytes: BigInt(meta.fileSizeBytes),
            s3StorageKey: meta.storageKey,
            sha256Checksum: meta.sha256Checksum,
            uploadedByUserId: systemUser,
            revisionNotes: `Uploaded via Independent Client Portal by Client ${clientId}${ocrSummaryNote}`,
          },
        });
        if (hasUnreadPages) {
          OcrQueue.add({
            documentId: doc.id,
            versionLabel: 'v1.0',
            storageKey: meta.storageKey,
            fileName: safeName,
            fileType: payload.file.mimetype || 'application/pdf',
          });
        }
      } catch (uploadErr) {
        if (writtenKey) {
          await fs.unlink(StorageService.resolvePath(writtenKey)).catch(() => {});
        }
        await prisma.document.delete({ where: { id: doc.id } }).catch(() => {});
        throw uploadErr;
      }
    }

    // Create attorney triage task for uploaded client document
    if (systemUser) {
      const dueDate = new Date();
      dueDate.setDate(dueDate.getDate() + 2);
      await prisma.task
        .create({
          data: {
            taskCode: `TSK-PORTAL-${Date.now()}-${Math.floor(Math.random() * 100)}`,
            matterId: matter.id,
            title: `Review Client Portal Upload: ${resolvedTitle}`,
            description: `Client uploaded '${resolvedTitle}' via Independent Client Portal on ${matter.matterNumber}.`,
            assignedToUserId: systemUser,
            createdByUserId: systemUser,
            dueDate,
            priority: 'Medium',
            status: 'Not Started',
          },
        })
        .catch(() => {});
    }

    await prisma.auditLog
      .create({
        data: {
          userId: null,
          userName: 'Client (Portal)',
          userRole: 'client',
          action: 'CLIENT_PORTAL_DOCUMENT_UPLOADED',
          resourceType: 'DOCUMENT',
          resourceId: doc.id,
          details: { matterId: matter.id, title: resolvedTitle, hasBinaryFile } as any,
        },
      })
      .catch(() => {});

    return {
      id: doc.id,
      matterId: matter.id,
      title: doc.title,
      documentType: doc.category || 'Client Upload',
      fileName: storedFileName,
      mimeType: storedMime,
      hasBinaryFile,
      fileSizeBytes: storedFileSize,
      uploadedAt: doc.createdAt.toISOString(),
      requiresSignature: false,
      isSigned: false,
    };
  }

  /**
   * Downloads a non-privileged client-authorized document binary from StorageService.
   */
  static async downloadDocument(
    clientId: string,
    matterId: string,
    documentId: string
  ): Promise<{ buffer: Buffer; fileName: string; mimeType: string }> {
    await this.verifyMatterOwnership(clientId, matterId);

    const doc = await prisma.document.findFirst({
      where: {
        id: documentId,
        matterId,
        clientId,
        isPrivileged: false,
      },
      include: {
        versions: {
          orderBy: { uploadedAt: 'desc' },
          take: 1,
        },
      },
    });

    if (!doc || (await hiddenFromClient([matterId])).has(doc.id)) {
      throw AppError.notFound('Document not found or access restricted.', 'DOC_NOT_FOUND');
    }

    const latestVersion = doc.versions?.[0];
    if (!latestVersion || !latestVersion.s3StorageKey) {
      throw AppError.notFound('No binary file uploaded for this document record.', 'STORAGE_FILE_NOT_FOUND');
    }

    const buffer = await StorageService.readFile(latestVersion.s3StorageKey);
    return {
      buffer,
      fileName: latestVersion.fileName,
      mimeType: latestVersion.fileType || 'application/octet-stream',
    };
  }

  /**
   * Exchange Messages: Get non-internal conversation messages for authorized matter.
   * Explicitly excludes internal staff notes (type != 'Internal Note', direction != 'INTERNAL').
   */
  static async getMatterMessages(clientId: string, matterId: string): Promise<ClientPortalMessage[]> {
    await this.verifyMatterOwnership(clientId, matterId);

    const communications = await prisma.communication.findMany({
      where: {
        matterId,
        type: { not: 'Internal Note' },
        direction: { not: 'INTERNAL' },
      },
      orderBy: { date: 'asc' },
    });

    return communications.map((c) => ({
      id: c.id,
      matterId: c.matterId || matterId,
      senderType: c.direction === 'INBOUND' ? 'CLIENT' : 'ATTORNEY',
      senderName: c.sender || 'Staff',
      body: c.summary || c.subject || '',
      timestamp: c.date.toISOString(),
      isRead: c.status !== 'UNREAD',
    }));
  }

  /**
   * Exchange Messages: Send client message linked to authorized matter and create attorney triage task.
   */
  static async sendMatterMessage(
    clientId: string,
    matterId: string,
    body: string
  ): Promise<ClientPortalMessage> {
    if (!body || !body.trim()) {
      throw AppError.badRequest('Message body cannot be empty.', 'EMPTY_MESSAGE');
    }

    const matter = await this.verifyMatterOwnership(clientId, matterId);
    let clientDisplayName = 'Client';
    if (typeof (prisma.client as any)?.findUnique === 'function') {
      const clientRow = await prisma.client
        .findUnique({ where: { id: clientId }, select: { name: true } })
        .catch(() => null);
      if (clientRow?.name) clientDisplayName = clientRow.name;
    }

    const comm = await prisma.communication.create({
      data: {
        matterId: matter.id,
        clientId,
        type: 'Mobile Message',
        direction: 'INBOUND',
        sender: clientDisplayName,
        recipient: matter.responsibleAttorney?.name || 'Legal Staff',
        subject: `Portal Message: Matter ${matter.matterNumber}`,
        summary: body.trim(),
        status: 'UNREAD',
        date: new Date(),
      },
    });

    const systemUser =
      matter.responsibleAttorneyId ||
      (await prisma.user.findFirst({ where: { status: 'Active' }, select: { id: true } }))?.id;

    if (systemUser) {
      const dueDate = new Date();
      dueDate.setDate(dueDate.getDate() + 1);
      await prisma.task
        .create({
          data: {
            taskCode: `TSK-MSG-${Date.now()}-${Math.floor(Math.random() * 100)}`,
            matterId: matter.id,
            title: `Client Portal Message: ${matter.matterNumber}`,
            description: body.trim().slice(0, 500),
            assignedToUserId: systemUser,
            createdByUserId: systemUser,
            dueDate,
            priority: 'High',
            status: 'Not Started',
          },
        })
        .catch(() => {});
    }

    return {
      id: comm.id,
      matterId: matter.id,
      senderType: 'CLIENT',
      senderName: clientDisplayName,
      body: comm.summary || '',
      timestamp: comm.date.toISOString(),
      isRead: false,
    };
  }

  /**
   * E-Signature Workflow: Securely signs non-privileged client document with cryptographic SHA-256 hash.
   */
  static async signDocument(
    clientId: string,
    payload: ClientPortalSignaturePayload
  ): Promise<{ success: boolean; signatureHash: string; signedAt: string; documentId: string }> {
    if (!payload.documentId) {
      throw AppError.badRequest('Document ID is required for e-signature.', 'DOCUMENT_ID_REQUIRED');
    }
    if (!payload.signerName || !payload.signerName.trim()) {
      throw AppError.badRequest('Legal signer name is required.', 'SIGNER_NAME_REQUIRED');
    }

    const doc = await prisma.document.findUnique({
      where: { id: payload.documentId },
      include: { matter: { select: { id: true, status: true } } },
    });

    if (!doc || doc.isPrivileged || doc.matter?.status === 'Archived') {
      throw AppError.notFound(`Document '${payload.documentId}' not found.`, 'DOC_NOT_FOUND');
    }

    if (doc.clientId !== clientId) {
      throw AppError.forbidden('Access denied. You cannot sign documents that do not belong to you.', 'SIGN_FORBIDDEN');
    }

    if ((await hiddenFromClient([doc.matterId])).has(doc.id)) {
      throw AppError.notFound(`Document '${payload.documentId}' not found.`, 'DOC_NOT_FOUND');
    }

    let signatureStorageKey: string | undefined;
    let signatureImageSha256: string | undefined;
    if (payload.signatureImageBase64) {
      const decoded = this.validateAndDecodeSignatureImage(payload.signatureImageBase64);
      const sigKey = `vault/${doc.matterId}/signatures/${doc.id}_${Date.now()}.${decoded.ext}`;
      const storedSig = await StorageService.writeFile(sigKey, decoded.buffer);
      signatureStorageKey = storedSig.storageKey;
      signatureImageSha256 = decoded.sha256;
    }

    const signedAt = new Date().toISOString();
    const hashData = `${payload.documentId}:${clientId}:${payload.signerName.trim()}:${signedAt}:${payload.ipAddress || '127.0.0.1'}`;
    const signatureHash = crypto.createHash('sha256').update(hashData).digest('hex');

    await prisma.auditLog.create({
      data: {
        userId: null,
        userName: payload.signerName.trim(),
        userRole: 'client',
        action: 'CLIENT_PORTAL_DOCUMENT_ESIGNED',
        resourceType: 'DOCUMENT',
        resourceId: doc.id,
        details: {
          clientId,
          signatureHash,
          signerName: payload.signerName.trim(),
          documentTitle: doc.title,
          signedAt,
          ...(signatureStorageKey ? { signatureStorageKey, signatureImageSha256 } : {}),
        } as any,
        ipAddress: payload.ipAddress || '127.0.0.1',
        userAgent: payload.userAgent || 'LegalPro-ClientPortal',
      },
    });

    return {
      success: true,
      signatureHash,
      signedAt,
      documentId: doc.id,
    };
  }

  /**
   * List Issued/Active Invoices for Authenticated Client (strictly excludes Draft and Void).
   */
  static async getClientInvoices(clientId: string): Promise<ClientPortalInvoiceSummary[]> {
    const invoices = await prisma.invoice.findMany({
      where: {
        clientId,
        status: { notIn: ['Draft', 'Void', 'Cancelled'] },
      },
      include: { matter: { select: { matterNumber: true } } },
      orderBy: { issueDate: 'desc' },
    });

    return invoices.map((inv) => ({
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      matterNumber: inv.matter?.matterNumber || 'N/A',
      issueDate: inv.issueDate.toISOString().split('T')[0],
      dueDate: inv.dueDate.toISOString().split('T')[0],
      totalAmount: Number(inv.totalAmount || 0),
      balanceDue: Number(inv.balanceDue || 0),
      status: inv.status as any,
    }));
  }

  /**
   * List Payments for Authenticated Client
   */
  static async getClientPayments(clientId: string): Promise<any[]> {
    const payments = await prisma.paymentRecord.findMany({
      where: { clientId },
      include: {
        invoice: {
          select: {
            invoiceNumber: true,
            matter: { select: { matterNumber: true } },
          },
        },
      },
      orderBy: { receivedDate: 'desc' },
    });

    return payments.map((p: any) => ({
      id: p.id,
      referenceNumber: p.paymentReference,
      invoiceNumber: p.invoice?.invoiceNumber || null,
      matterNumber: p.invoice?.matter?.matterNumber || null,
      amount: Number(p.amount || 0),
      paymentMethod: p.paymentMethod,
      destinationAccount: p.destinationAccount || null,
      transactionReference: p.transactionReference || null,
      paymentDate: p.receivedDate.toISOString().split('T')[0],
      status: 'Recorded',
    }));
  }

  /**
   * Lists open attorney document requests ([DOC_REQ] tasks) for an authorized client matter.
   */
  static async getMatterDocumentRequests(
    clientId: string,
    matterId: string
  ): Promise<
    Array<{
      id: string;
      taskCode: string;
      title: string;
      description: string;
      dueDate: string;
      priority: string;
      status: string;
    }>
  > {
    await this.verifyMatterOwnership(clientId, matterId);

    const tasks = await prisma.task.findMany({
      where: {
        matterId,
        status: { not: 'Completed' },
        OR: [
          { description: { contains: '[DOC_REQ]' } },
          { title: { contains: 'Document Request' } },
        ],
      },
      orderBy: { dueDate: 'asc' },
    });

    return tasks.map((t) => ({
      id: t.id,
      taskCode: t.taskCode,
      title: t.title.replace(/^\[?DOC_REQ\]?\s*:?\s*/i, ''),
      description: (t.description || '').replace(/\[DOC_REQ\]\s*/gi, '').trim(),
      dueDate: t.dueDate.toISOString().split('T')[0],
      priority: t.priority,
      status: t.status,
    }));
  }
}

import fs from 'fs/promises';
import fsSync from 'fs';
import path from 'path';
import crypto from 'crypto';
import { prisma } from '../../../config/database.js';
import { screenedMatterConditions } from '../../../middleware/matterAccess.js';
import { AppError } from '../../../errors/AppError.js';
import { actorName, createAuditLog } from '../../../utils/auditLogger.js';
import { logger } from '../../../utils/logger.js';
import { setClientVisible } from '../../../utils/late-columns.js';
import { MatterService } from '../../matters/matter.service.js';
import { AuthenticatedUser } from '../../auth/auth.types.js';
import { DraftDataResolver } from './draft.data-resolver.js';
import { describeConflict, findWordingConflicts, matterFacts, typedIncidentDateConflict, typedFactConflicts, typedTexts } from './wording-consistency.js';
import { DraftEngine } from './draft.engine.js';
import { DraftEnclosureService, enclosuresOf } from './draft-enclosures.service.js';
import { TaskService } from '../../tasks/task.service.js';
import { DocumentService } from '../document.service.js';
import { StorageService } from '../storage/storage.service.js';
import { OcrService } from '../ocr/ocr.service.js';
import { AutomationCatalogService } from '../catalog/automation-catalog.service.js';
import { CATALOG_CONTENT_VERSION, carriesAiNote, LEFT_OUT_HELP, specOf, staffLinesNotWritten, wordingLeftOut } from '../catalog/catalog-content.js';
import { TemplateWordingService, assertNoTags } from '../catalog/wording.service.js';
import { isGlobalTemplate as isGlobalTemplateRecord } from '../../templates/template-scope.js';
import {
  ValidateDraftInput,
  GenerateDraftInput,
  CreateFollowUpTaskInput,
  DraftQueryInput,
  ApproveDraftInput,
  RejectDraftInput,
  SendDraftInput,
} from './draft.validation.js';
import {
  DraftValidationResult,
  DocumentDraftResponse,
  DraftReviewState,
  TransmissionEvidence,
  DraftApprovalResult,
  DraftRejectionResult,
  DraftSendResult,
} from './draft.types.js';
import { addDays, firmDateIn, firmDay } from '../../../utils/firm-time.js';

export class DraftService {
  public static resolveStoragePath(storageKey: string): string {
    if (!storageKey) return '';
    return StorageService.resolvePath(storageKey);
  }

  /** One more than the highest number used this year. Two drafts made at once may collide; the caller retries. */
  private static numbering: Promise<unknown> = Promise.resolve();

  /**
   * Taking the next draft number and storing the draft is done by one request at a time. Drafts made at the same
   * moment would otherwise keep taking each other's number until one of them gave up.
   */
  private static whenNumberingIsFree<T>(work: () => Promise<T>): Promise<T> {
    const run = this.numbering.then(work);
    this.numbering = run.catch(() => undefined);
    return run;
  }

  private static async generateDraftCode(): Promise<string> {
    const prefix = `DFT-${new Date().getFullYear().toString().slice(-2)}-`;
    const rows = await prisma.documentDraft.findMany({
      where: { draftCode: { startsWith: prefix } },
      select: { draftCode: true },
    });
    const highest = rows.reduce((max: number, r: any) => {
      const n = /^\d+$/.test(r.draftCode.slice(prefix.length)) ? Number(r.draftCode.slice(prefix.length)) : 0;
      return Math.max(max, n);
    }, 0);
    return `${prefix}${String(highest + 1).padStart(4, '0')}`;
  }

  /**
   * What was typed in for a draft is kept with it, so a lost file can be rebuilt and a candidate can start from the
   * same answers. It sits in the draft's JSON notes and is never a reason to block approval.
   */
  static getDraftInputs(rawFlags: unknown): Record<string, any> {
    let flags: any = rawFlags;
    if (typeof flags === 'string') {
      try {
        flags = JSON.parse(flags);
      } catch {
        flags = [];
      }
    }
    const entry = Array.isArray(flags) ? flags.find((x: any) => x?.type === 'DRAFT_INPUTS') : null;
    return entry?.inputs && typeof entry.inputs === 'object' ? entry.inputs : {};
  }

  private static withInputs(flags: any[], inputs?: Record<string, any>): any[] {
    const kept = Object.fromEntries(Object.entries(inputs || {}).filter(([, v]) => v !== undefined && v !== null && v !== ''));
    const others = (flags || []).filter((x: any) => x?.type !== 'DRAFT_INPUTS');
    return Object.keys(kept).length ? [...others, { type: 'DRAFT_INPUTS', inputs: kept }] : others;
  }

  /**
   * Keeps the exact values rendered into a draft so later candidate comparisons diff against what the draft actually
   * contained rather than re-resolving the live matter record.
   */
  static getResolvedSnapshot(rawFlags: unknown): Record<string, any> | null {
    let flags: any = rawFlags;
    if (typeof flags === 'string') {
      try {
        flags = JSON.parse(flags);
      } catch {
        flags = [];
      }
    }
    const entry = Array.isArray(flags) ? flags.find((x: any) => x?.type === 'RESOLVED_SNAPSHOT') : null;
    return entry?.data && typeof entry.data === 'object' ? entry.data : null;
  }

  /** The value a template tag prints: by its full name, otherwise inside its group, as the document engine reads it. */
  static printedValue(data: Record<string, any>, tag: string): unknown {
    if (data?.[tag] !== undefined) return data[tag];
    return tag.includes('.') ? tag.split('.').reduce((at: any, part) => at?.[part], data) : undefined;
  }

  /** `printed`: the tags in the template file. Most stand inside a group (Settlement, Client), so each is kept by name. */
  private static withSnapshot(flags: any[], resolvedData?: Record<string, any>, printed: string[] = []): any[] {
    const others = (flags || []).filter((x: any) => x?.type !== 'RESOLVED_SNAPSHOT');
    if (!resolvedData || typeof resolvedData !== 'object') return others;
    const flat: Record<string, any> = {};
    for (const [k, v] of Object.entries(resolvedData)) {
      if (v === null || v === undefined || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        flat[k] = v;
      }
    }
    for (const tag of printed) {
      const value = this.printedValue(resolvedData, tag);
      if (flat[tag] === undefined && ['string', 'number', 'boolean'].includes(typeof value)) flat[tag] = value;
    }
    return Object.keys(flat).length ? [...others, { type: 'RESOLVED_SNAPSHOT', data: flat }] : others;
  }

  /**
   * The Word file exactly as it was made is kept with the draft. A server update can empty the disk, and a file made
   * again from today's records would not be the document that was drafted. The catalog documents are 2 to 3 KB. A much
   * larger file is left to the disk alone, so that lists of drafts stay light for MySQL to sort and send.
   */
  private static readonly KEPT_FILE_MAX_BYTES = 8 * 1024;

  private static withKeptFile(flags: any[], docx: Buffer): any[] {
    const others = (flags || []).filter((x: any) => x?.type !== 'KEPT_FILE');
    if (docx.length > this.KEPT_FILE_MAX_BYTES) {
      logger.warn('Draft file is too large to keep with its record; only the stored file holds it', { bytes: docx.length });
      return others;
    }
    return [...others, { type: 'KEPT_FILE', docx: docx.toString('base64') }];
  }

  private static getKeptFile(rawFlags: unknown): Buffer | null {
    const entry = this.parseFlags(rawFlags).find((x: any) => x?.type === 'KEPT_FILE');
    return typeof entry?.docx === 'string' && entry.docx ? Buffer.from(entry.docx, 'base64') : null;
  }

  /** A draft record as it may leave the server: the kept file has no draft mark, so it never goes out with it. */
  static withoutKeptFile<T extends { missingFieldsFlags?: unknown } | null>(draft: T): T {
    if (!draft) return draft;
    return { ...draft, missingFieldsFlags: this.parseFlags(draft.missingFieldsFlags).filter((x: any) => x?.type !== 'KEPT_FILE') };
  }

  /** Legal wording typed into a draft counts as the firm's only when an attorney supplies it. */
  static assertMaySupplyWording(overrides: Record<string, any> | undefined, user: AuthenticatedUser): void {
    if (overrides?.approvedWording && !['attorney', 'super_admin'].includes(user.role)) {
      throw AppError.forbidden('Only an attorney can supply approved legal wording.', 'ATTORNEY_WORDING_ONLY');
    }
  }

  /** Only a published version may be used. A version waiting for the attorney's decision never reaches a document. */
  private static usableVersion<V extends { id: string; status: string }>(
    template: { templateCode: string; versions: V[] },
    requestedId?: string
  ): V {
    const version = requestedId
      ? template.versions.find((v) => v.id === requestedId)
      : template.versions.find((v) => v.status === 'Published');
    if (!version) {
      throw AppError.badRequest(`Template '${template.templateCode}' has no published version to use.`, 'NO_TEMPLATE_VERSIONS');
    }
    if (version.status !== 'Published') {
      throw AppError.badRequest(
        `This version of template '${template.templateCode}' is '${version.status}' and cannot be used for documents.`,
        'TEMPLATE_VERSION_NOT_PUBLISHED'
      );
    }
    return version;
  }

  /** The filled-in document, with the AI note if it is an information document. */
  private static fillTemplate(templateFile: Buffer, resolvedData: Record<string, any>, templateCode?: string | null): Buffer {
    const file = DraftEngine.generateDocx(templateFile, resolvedData);
    return carriesAiNote(templateCode) ? DraftEngine.addAiNote(file) : file;
  }

  /** What a PDF of this draft shows besides its text. Approved: nothing of the software's own. */
  private static pdfInfo(
    draft: { title: string; draftCode: string; templateCode?: string | null; matterNumber?: string | null; clientName?: string | null },
    approved = false
  ) {
    let letterhead = true;
    if (/^CAT-\d{3}$/.test(draft.templateCode || '')) {
      try {
        // CAT-143 and CAT-144 print the firm's name in their own text.
        letterhead = specOf({ catalogId: draft.templateCode! }).to !== 'court' && !['CAT-143', 'CAT-144'].includes(draft.templateCode!);
      } catch {
        // Not a catalog document: keeps the letterhead.
      }
    }
    return {
      title: draft.title,
      isDraft: !approved,
      letterhead,
      ...(approved
        ? {}
        : { draftCode: draft.draftCode, matterNumber: draft.matterNumber || undefined, clientName: draft.clientName || undefined }),
    };
  }

  private static parseFlags(raw: unknown): any[] {
    try {
      const flags = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return Array.isArray(flags) ? flags : [];
    } catch {
      return [];
    }
  }

  private static reviewStateOf(draft: any, flags: any[], blocking: any[]): DraftReviewState {
    switch (draft.status) {
      case 'Approved':
      case 'Sent':
      case 'Signed':
      case 'Finalized':
        return 'ATTORNEY_APPROVED';
      case 'Rejected':
        return [...flags].reverse().find((x) => x?.type === 'REJECTION_NOTICE')?.needsCorrection ? 'NEEDS_CORRECTION' : 'REJECTED';
      case 'Candidate':
        return 'CANDIDATE';
      case 'Superseded':
      case 'Archived':
        return 'REPLACED';
    }
    if (draft.isStale) return 'NEEDS_CORRECTION';
    if (flags.some((x) => x?.type === 'REVIEW_REQUEST')) return 'AWAITING_ATTORNEY_REVIEW';
    return blocking.length ? 'DRAFT' : 'TECHNICALLY_GENERATED';
  }

  /** Reads the template file; a catalog template of the current content version can also be rebuilt from its source. */
  private static async readTemplateFile(version: any, templateCode?: string | null): Promise<Buffer> {
    if (version?.docxStorageKey) {
      try {
        return await StorageService.readFile(version.docxStorageKey);
      } catch {
        // Not on this disk: see below.
      }
    }
    const item = AutomationCatalogService.loadCatalog().items.find(
      (i) => i.templateCode === templateCode || i.catalogId === templateCode
    );
    if (item && version?.versionNumber === CATALOG_CONTENT_VERSION) return AutomationCatalogService.buildCatalogTemplateDocx(item);
    const firmFile = item ? await TemplateWordingService.rebuildFile(version, item) : null;
    if (firmFile) return firmFile;
    throw AppError.notFound(
      `Template document binary file could not be read from storage ('${version?.docxStorageKey || 'no file'}').`,
      'TEMPLATE_FILE_NOT_FOUND'
    );
  }

  private static tagsIn(templateFile: Buffer): string[] {
    return DraftEngine.extractPlaceholdersFromDocx(templateFile).map((tag) => tag.slice(2, -2).trim());
  }

  /** For comparing two drafts: the tags of a draft's template, and the paragraphs of its document. Writes nothing. */
  static async readForComparison(
    draft: any,
    version: any,
    templateCode: string,
    resolvedData: Record<string, any>
  ): Promise<{ tags: string[]; text: string[] | null }> {
    const templateFile = await this.readTemplateFile(version, templateCode).catch(() => null);
    let file: Buffer | null = null;
    if (draft.docxStorageKey && StorageService.exists(draft.docxStorageKey)) {
      file = await StorageService.readFile(draft.docxStorageKey).catch(() => null);
    }
    file = file ?? this.getKeptFile(draft.missingFieldsFlags);
    // A draft from before the kept copies: made in memory from the records, as its download is.
    if (!file && templateFile && !draft.finalDocumentId) file = DraftEngine.generateDocx(templateFile, resolvedData);
    return { tags: templateFile ? this.tagsIn(templateFile) : [], text: file ? DraftEngine.extractTextFromDocx(file) : null };
  }

  private static formatDraft(draft: any): DocumentDraftResponse {
    const missingFlags = this.parseFlags(draft.missingFieldsFlags);
    const blocking = this.getBlockingDraftFlags(missingFlags);
    const isWording = (x: any) => x?.reason === 'APPROVED_WORDING_REQUIRED';
    const request = missingFlags.find((x: any) => x?.type === 'REVIEW_REQUEST');
    const latestTransmission = [...missingFlags].reverse().find((x: any) => x?.type === 'TRANSMISSION_EVIDENCE') || null;
    const latestSignature = [...missingFlags].reverse().find((x: any) => x?.type === 'SIGNATURE_EVIDENCE') || null;

    return {
      id: draft.id,
      draftCode: draft.draftCode,
      matterId: draft.matterId,
      matterNumber: draft.matter?.matterNumber || null,
      matterTitle: draft.matter?.title || null,
      clientId: draft.clientId,
      clientNumber: draft.client?.clientNumber || null,
      clientName: draft.client?.name || null,
      templateId: draft.templateId,
      templateCode: draft.template?.templateCode || null,
      templateName: draft.template?.templateName || null,
      templateVersionId: draft.templateVersionId,
      versionNumber: draft.templateVersion?.versionNumber || null,
      settlementVersionId: draft.settlementVersionId ?? null,
      settlementVersionNumber: draft.settlementVersionNumber ?? null,
      title: draft.title,
      status: draft.status,
      docxStorageKey: draft.docxStorageKey,
      pdfStorageKey: draft.pdfStorageKey,
      hasPdf: Boolean(draft.pdfStorageKey),
      reviewState: this.reviewStateOf(draft, missingFlags, blocking),
      missingDataCount: blocking.filter((x) => !isWording(x)).length,
      pendingWording: blocking.filter(isWording).map((x) => ({ key: x.sourceField, label: x.label || x.sourceField })),
      submittedForReview: request ? { byName: request.submittedByName || null, at: request.submittedAt, notes: request.notes || null } : null,
      missingFieldsFlags: missingFlags.filter((x: any) => !['DRAFT_INPUTS', 'REVIEW_REQUEST', 'ENCLOSURES', 'RESOLVED_SNAPSHOT', 'KEPT_FILE'].includes(x?.type)),
      enclosures: enclosuresOf(missingFlags),
      generatedByUserId: draft.generatedByUserId,
      generatedByName: draft.generatedByUser?.name || null,
      reviewedByUserId: draft.reviewedByUserId || null,
      reviewedByName: draft.reviewedByUser?.name || null,
      reviewedAt: draft.reviewedAt ? draft.reviewedAt.toISOString() : null,
      hasManualEdits: draft.hasManualEdits,
      isStale: draft.isStale,
      finalDocumentId: draft.finalDocumentId || null,
      createdAt: draft.createdAt.toISOString(),
      updatedAt: draft.updatedAt.toISOString(),
      transmissionEvidence: latestTransmission,
      signatureEvidence: latestSignature,
    };
  }

  /**
   * Shared matter loader for draft validation, generation, and missing-file regeneration.
   * Enforces matter-level access and Ethical Wall screening first.
   */
  static async loadMatterForDraftResolution(
    matterIdOrNumber: string,
    currentUser: AuthenticatedUser
  ): Promise<any> {
    await MatterService.getMatterByIdOrNumber(matterIdOrNumber, currentUser);

    const matter: any = await (prisma.matter.findFirst as any)({
      where: {
        OR: [{ id: matterIdOrNumber }, { matterNumber: matterIdOrNumber }],
      },
      include: {
        client: true,
        responsibleAttorney: true,
        practiceArea: true,
        originatingIntakes: { take: 1, orderBy: { createdAt: 'desc' } },
        incidents: { take: 1, orderBy: { createdAt: 'desc' } },
        insurancePolicies: { orderBy: { createdAt: 'desc' } },
        medicalProviders: { orderBy: { createdAt: 'desc' } },
        demandPackages: { take: 1, orderBy: { createdAt: 'desc' } },
        damagesRecords: { orderBy: { createdAt: 'desc' } },
        wageLossRecords: { orderBy: { createdAt: 'desc' } },
        medicalBillingSummaries: { orderBy: { createdAt: 'desc' } },
        liens: { orderBy: { createdAt: 'desc' } },
        expenses: { orderBy: { createdAt: 'desc' } },
        settlementDisbursements: {
          include: {
            versions: {
              orderBy: { versionNumber: 'desc' },
              include: { executionRecord: { include: { lines: { orderBy: { createdAt: 'asc' } } } } },
            },
          },
          orderBy: { updatedAt: 'desc' },
        },
        trustSubLedger: {
          include: {
            transactions: { take: 20, orderBy: { createdAt: 'desc' } },
          },
        },
        litigationCase: { include: { hearings: true, discoveryRequests: true } },
        bankruptcyCase: { include: { creditors: true, schedules: true } },
        immigrationCase: { include: { parties: true, receipts: true } },
        probateCase: { include: { beneficiaries: true, assets: true } },
        familyLawCase: { include: { orders: true } },
        criminalCase: { include: { charges: true } },
        appealsCase: true,
        evictionsCase: true,
        staffAssignments: { include: { user: { select: { name: true, role: true } } } },
        relatedParties: { orderBy: { createdAt: 'asc' } },
        // Every open task: a cut-off list, or one filled by the drafts' own review tasks, would hide real work.
        tasks: {
          where: { status: { notIn: ['Completed', 'Cancelled'] }, NOT: { title: { startsWith: 'Review Document Draft' } } },
          orderBy: { dueDate: 'asc' },
        },
        invoices: { orderBy: { dueDate: 'asc' } },
        medicalRecordRequests: { orderBy: { createdAt: 'desc' } },
        documentDrafts: {
          where: { template: { templateCode: 'CAT-002' }, status: { notIn: ['Archived', 'Candidate', 'Superseded', 'Rejected'] } },
          select: { status: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    if (!matter) {
      throw AppError.notFound(`Matter '${matterIdOrNumber}' not found.`, 'MATTER_NOT_FOUND');
    }

    return matter;
  }

  /**
   * Validates document generation prerequisites without writing files to disk.
   */
  static async validateDraft(
    input: ValidateDraftInput,
    currentUser: AuthenticatedUser
  ): Promise<DraftValidationResult> {
    const matter = await this.loadMatterForDraftResolution(input.matterId, currentUser);

    if (!matter.responsibleAttorney && matter.responsibleAttorneyId) {
      matter.responsibleAttorney = await prisma.user.findUnique({
        where: { id: matter.responsibleAttorneyId },
      });
    }

    // 2. Retrieve Template & Version
    const template = await prisma.documentTemplate.findFirst({
      where: {
        OR: [{ id: input.templateId }, { templateCode: input.templateId }],
      },
      include: {
        practiceArea: true,
        versions: {
          orderBy: { createdAt: 'desc' },
          include: { fieldMappings: true },
        },
      },
    });

    if (!template) {
      throw AppError.notFound(`Template '${input.templateId}' not found.`, 'TEMPLATE_NOT_FOUND');
    }

    if (!template.isActive) {
      throw AppError.badRequest(
        `Template '${template.templateCode}' is currently deactivated and cannot be used for generation.`,
        'INACTIVE_TEMPLATE'
      );
    }

    // Validate Practice Area compatibility (Master/Retainer agreements apply globally)
    // Shared rule (template-scope.ts): legacy templates flagged isSystemDefault are NOT global
    const isGlobalTemplate = isGlobalTemplateRecord(template);

    if (!isGlobalTemplate && matter.practiceAreaId && template.practiceAreaId && template.practiceAreaId !== matter.practiceAreaId) {
      throw AppError.badRequest(
        `Template '${template.templateCode}' (${template.templateName}) is designated for '${template.practiceArea?.name || template.practiceAreaId}' matters and cannot be applied to matter '${matter.matterNumber}' (${matter.practiceArea?.name || matter.practiceAreaId}).`,
        'INCOMPATIBLE_PRACTICE_AREA'
      );
    }

    const version = this.usableVersion(template, input.templateVersionId);

    // 3. Resolve Field Mappings
    const resolved = DraftDataResolver.resolve(
      matter,
      { ...(version as any), templateCode: template.templateCode },
      input.customOverrides
    );

    // Build preview dictionary
    const preview: Record<string, any> = {};
    Object.keys(resolved.resolvedData).forEach((key) => {
      const v = resolved.resolvedData[key];
      if (typeof v === 'string' && /^\[(MISSING:|FIRM-APPROVED)/.test(v)) return;
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        preview[key] = v;
      }
    });

    return {
      isValid: resolved.isValid,
      canGenerate: resolved.canGenerate,
      templateCode: template.templateCode,
      templateName: template.templateName,
      versionNumber: version.versionNumber,
      matterNumber: matter.matterNumber,
      clientName: matter.client.name,
      totalFieldsCount: resolved.totalFieldsCount,
      missingFieldsCount: resolved.missingFieldsCount,
      missingRequiredCount: resolved.missingRequiredCount,
      missingOptionalCount: resolved.missingOptionalCount,
      missingFields: resolved.missingFields,
      optionalMissingFields: resolved.optionalMissingFields,
      resolvedPreview: preview,
    };
  }

  /**
   * Generates a physical populated DOCX draft and records it in document_drafts.
   */
  static async generateDraft(
    input: GenerateDraftInput,
    currentUser: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string },
    /** The wording comes from the draft being made again; whoever added to it has already been checked. */
    wordingIsCarried = false
  ): Promise<DocumentDraftResponse> {
    if (!wordingIsCarried) this.assertMaySupplyWording(input.customOverrides, currentUser);
    assertNoTags(input.customOverrides, 'customOverrides');
    const matter = await this.loadMatterForDraftResolution(input.matterId, currentUser);

    if (!matter.responsibleAttorney && matter.responsibleAttorneyId) {
      matter.responsibleAttorney = await prisma.user.findUnique({
        where: { id: matter.responsibleAttorneyId },
      });
    }

    // A matter with no attorney keeps none: the name is reported as missing, never filled with another attorney.

    // 2. Load Template and Target Version
    const template = await prisma.documentTemplate.findFirst({
      where: {
        OR: [{ id: input.templateId }, { templateCode: input.templateId }],
      },
      include: {
        practiceArea: true,
        versions: {
          orderBy: { createdAt: 'desc' },
          include: { fieldMappings: true },
        },
      },
    });

    if (!template) {
      throw AppError.notFound(`Template '${input.templateId}' not found.`, 'TEMPLATE_NOT_FOUND');
    }

    if (!template.isActive) {
      throw AppError.badRequest(
        `Template '${template.templateCode}' is currently deactivated and cannot be used for generation.`,
        'INACTIVE_TEMPLATE'
      );
    }

    // Validate Practice Area compatibility (Master/Retainer agreements apply globally)
    // Shared rule (template-scope.ts): legacy templates flagged isSystemDefault are NOT global
    const isGlobalTemplate = isGlobalTemplateRecord(template);

    if (!isGlobalTemplate && matter.practiceAreaId && template.practiceAreaId && template.practiceAreaId !== matter.practiceAreaId) {
      throw AppError.badRequest(
        `Template '${template.templateCode}' (${template.templateName}) is designated for '${template.practiceArea?.name || template.practiceAreaId}' matters and cannot be applied to matter '${matter.matterNumber}' (${matter.practiceArea?.name || matter.practiceAreaId}).`,
        'INCOMPATIBLE_PRACTICE_AREA'
      );
    }

    const version = this.usableVersion(template, input.templateVersionId);

    const given = input.customOverrides?.approvedWording;
    if (given && typeof given === 'object') {
      const known = new Set((version as any).fieldMappings.filter((x: any) => x.sourceEntity === 'Content').map((x: any) => x.sourceField));
      const unknown = Object.keys(given).filter((k) => !known.has(k));
      if (unknown.length && wordingIsCarried) {
        // The template has its own approved text for these sections now.
        unknown.forEach((k) => delete given[k]);
      } else if (unknown.length) {
        throw AppError.badRequest(`No open wording section named '${unknown[0]}' in this template.`, 'UNKNOWN_WORDING_SECTION');
      }
    }

    // 3. Resolve Data & Validate Required Information
    const resolved = DraftDataResolver.resolve(
      matter,
      { ...(version as any), templateCode: template.templateCode },
      input.customOverrides
    );

    const financialBlockers = (resolved.missingFields || []).filter((f: any) =>
      ['SOURCE_DATA_MISMATCH', 'ARITHMETIC_IMBALANCE', 'FINANCIAL_SAFEGUARD'].includes(String(f?.type || f?.code || '')) ||
      /mismatch|imbalance/i.test(String(f?.message || f?.label || ''))
    );
    if (financialBlockers.length > 0) {
      throw AppError.unprocessable(
        `Cannot generate financial closing document due to source-data mismatch or arithmetic imbalance (${financialBlockers.length} issue(s)).`,
        { missingFields: financialBlockers },
        'FINANCIAL_SOURCE_MISMATCH'
      );
    }

    if (!resolved.isValid && !input.allowIncomplete) {
      throw AppError.unprocessable(
        `Cannot generate complete legal document. ${resolved.missingFields.length} required field(s) are missing from matter records.`,
        { missingFields: resolved.missingFields },
        'MISSING_REQUIRED_LEGAL_DATA'
      );
    }

    // 4. Read Template DOCX Binary from Storage
    const templateBuffer = await this.readTemplateFile(version, template.templateCode);

    // 5. Generate Populated Output DOCX
    const generatedBuffer = this.fillTemplate(templateBuffer, resolved.resolvedData, template.templateCode);
    const title = input.title || `${template.templateName} - ${matter.title}`;
    const status = input.initialStatus || (resolved.isValid ? 'Draft' : 'Under Review');
    const pdfInfoFor = (draftCode: string) =>
      this.pdfInfo({ title, draftCode, templateCode: template.templateCode, matterNumber: matter.matterNumber, clientName: matter.client?.name });
    // Extra flags are added to the missing fields; they never replace them.
    const initialFlags: any = this.withKeptFile(
      this.withSnapshot(
        this.withInputs(
          [...(resolved.missingFields as any[]), ...(Array.isArray(input.missingFieldsFlags) ? input.missingFieldsFlags : [])],
          input.customOverrides
        ),
        resolved.resolvedData,
        this.tagsIn(templateBuffer)
      ),
      generatedBuffer
    );

    const resolvedVersionNumRaw =
      input.customOverrides?.settlementVersionNumber ??
      resolved.resolvedData?.['Settlement.VersionNumber'];
    const resolvedSettlementVersionNumber =
      resolvedVersionNumRaw !== undefined &&
      resolvedVersionNumRaw !== null &&
      resolvedVersionNumRaw !== '' &&
      Number.isFinite(Number(resolvedVersionNumRaw))
        ? Number(resolvedVersionNumRaw)
        : null;

    const allSettlementVersions: any[] = (matter as any).settlementDisbursements?.[0]?.versions || [];
    const matchedSettlementVersion =
      (input.customOverrides?.settlementVersionId &&
        allSettlementVersions.find((v: any) => v.id === input.customOverrides?.settlementVersionId)) ||
      (resolvedSettlementVersionNumber !== null &&
        allSettlementVersions.find((v: any) => Number(v.versionNumber) === resolvedSettlementVersionNumber)) ||
      null;
    const resolvedSettlementVersionId =
      matchedSettlementVersion?.id ||
      (typeof input.customOverrides?.settlementVersionId === 'string'
        ? input.customOverrides.settlementVersionId
        : null);

    // 6. Prevent duplicate active drafts for the same matter, template, and settlement version
    if (input.initialStatus !== 'Candidate' && resolvedSettlementVersionNumber !== null) {
      const existingActive = await prisma.documentDraft.findFirst({
        where: {
          matterId: matter.id,
          templateId: template.id,
          settlementVersionNumber: resolvedSettlementVersionNumber,
          isStale: false,
          status: { in: ['Draft', 'Under Review'] },
        },
        orderBy: { updatedAt: 'desc' },
      });

      if (existingActive) {
        // New files under a new name: if the attorney approves the draft at this very moment, the approved file stays.
        const base = `drafts/${matter.id}/${existingActive.draftCode}_${Date.now()}`;
        let existingPdfKey: string | null = null;
        try {
          const pdf = await DraftEngine.convertDocxToPdf(generatedBuffer, existingActive.draftCode, pdfInfoFor(existingActive.draftCode));
          existingPdfKey = (await StorageService.writeFile(`${base}.pdf`, pdf)).storageKey;
        } catch (pdfErr) {
          logger.warn('Draft PDF could not be prepared; it is made when someone asks for it', { draftCode: existingActive.draftCode, error: String(pdfErr) });
        }
        const existingDocxKey = (await StorageService.writeFile(`${base}.docx`, generatedBuffer)).storageKey;

        const claim = await prisma.documentDraft.updateMany({
          where: { id: existingActive.id, status: existingActive.status, updatedAt: existingActive.updatedAt },
          data: {
            title,
            status,
            templateVersionId: version.id,
            settlementVersionId: resolvedSettlementVersionId,
            settlementVersionNumber: resolvedSettlementVersionNumber,
            docxStorageKey: existingDocxKey,
            pdfStorageKey: existingPdfKey,
            missingFieldsFlags: initialFlags,
          },
        });
        if (claim.count !== 1) {
          throw AppError.conflict(`Draft '${existingActive.draftCode}' changed a moment ago. Try again.`, 'DRAFT_CHANGED');
        }
        const updatedExisting: any = await prisma.documentDraft.findUnique({
          where: { id: existingActive.id },
          include: {
            matter: { select: { id: true, matterNumber: true, title: true } },
            client: { select: { id: true, clientNumber: true, name: true } },
            template: { select: { id: true, templateCode: true, templateName: true } },
            templateVersion: { select: { id: true, versionNumber: true } },
            generatedByUser: { select: { id: true, name: true } },
          },
        });

        await createAuditLog({
          userId: currentUser.id,
          userRole: currentUser.role,
          action: 'DOCUMENT_DRAFT_REGENERATED',
          resourceType: 'DOCUMENT_DRAFT',
          resourceId: updatedExisting.id,
          details: {
            draftCode: updatedExisting.draftCode,
            templateCode: template.templateCode,
            matterNumber: matter.matterNumber,
            settlementVersionNumber: resolvedSettlementVersionNumber,
            settlementVersionId: resolvedSettlementVersionId,
          },
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
        });

        return this.formatDraft(updatedExisting);
      }
    }

    // 7. Write Generated DOCX & PDF using finalized unique draftCode (prevents filename collision on P2002 retry)
    const initialDraftCode = await this.generateDraftCode();

    let pdfBuffer: Buffer | null = null;
    try {
      pdfBuffer = await DraftEngine.convertDocxToPdf(generatedBuffer, initialDraftCode, pdfInfoFor(initialDraftCode));
    } catch (pdfErr) {
      console.warn(`[DraftService] Companion PDF auto-generation warning for ${initialDraftCode}:`, pdfErr);
    }

    let draft: any;
    let createAttempts = 0;
    let currentDraftCode = initialDraftCode;
    while (createAttempts < 8) {
      try {
        await this.whenNumberingIsFree(async () => {
          currentDraftCode = await this.generateDraftCode();
          const targetDocxKey = `drafts/${matter.id}/${currentDraftCode}.docx`;
          const targetPdfKey = pdfBuffer ? `drafts/${matter.id}/${currentDraftCode}.pdf` : null;
          await prisma.$transaction(async (tx) => {
            // An intake conversion may be moving this matter to another client right now. The shared lock waits for it.
            const [current] = await tx.$queryRaw<{ client_id: string }[]>`SELECT client_id FROM matters WHERE id = ${matter.id} LOCK IN SHARE MODE`;
            const clientId = current?.client_id || matter.clientId;
            draft = await tx.documentDraft.create({
              data: {
                draftCode: currentDraftCode,
                matterId: matter.id,
                clientId,
                templateId: template.id,
                templateVersionId: version.id,
                settlementVersionId: resolvedSettlementVersionId,
                settlementVersionNumber: resolvedSettlementVersionNumber,
                title,
                status,
                docxStorageKey: targetDocxKey,
                pdfStorageKey: targetPdfKey,
                missingFieldsFlags: initialFlags,
                generatedByUserId: currentUser.id,
                hasManualEdits: false,
                // Printed for the client the matter had a moment ago: it must be made again.
                isStale: clientId !== matter.clientId,
              },
              include: {
                matter: { select: { id: true, matterNumber: true, title: true } },
                client: { select: { id: true, clientNumber: true, name: true } },
                template: { select: { id: true, templateCode: true, templateName: true } },
                templateVersion: { select: { id: true, versionNumber: true } },
                generatedByUser: { select: { id: true, name: true } },
              },
            });
          });
        });
        break;
      } catch (err: any) {
        // P2002: another draft took this number. P2034: MySQL chose this insert as a deadlock victim.
        const isDeadlock = err.code === 'P2034' || (err.code === 'P2010' && /1213|deadlock/i.test(String(err.message)));
        if ((err.code === 'P2002' || isDeadlock) && createAttempts < 7) {
          createAttempts++;
          await new Promise((done) => setTimeout(done, 20 + Math.random() * 80 * createAttempts));
          continue;
        }
        throw err;
      }
    }
    try {
      await StorageService.writeFile(draft.docxStorageKey, generatedBuffer);
      if (pdfBuffer && draft.pdfStorageKey) {
        // The PDF header prints the draft code, so it is made again if the code changed on the way.
        if (currentDraftCode !== initialDraftCode) {
          pdfBuffer = await DraftEngine.convertDocxToPdf(generatedBuffer, currentDraftCode, pdfInfoFor(currentDraftCode));
        }
        await StorageService.writeFile(draft.pdfStorageKey, pdfBuffer);
      }
    } catch (err) {
      // A record without its file would look like a finished draft.
      await prisma.documentDraft.delete({ where: { id: draft.id } });
      logger.error('Draft file could not be stored; the draft record was removed', { draftCode: draft.draftCode, error: String(err) });
      throw AppError.internal('The document file could not be stored, so no draft was created. Try again.', 'DRAFT_FILE_NOT_STORED');
    }

    await createAuditLog({
      userId: currentUser.id,
      userRole: currentUser.role,
      action: 'DOCUMENT_DRAFT_GENERATED',
      resourceType: 'DOCUMENT_DRAFT',
      resourceId: draft.id,
      details: {
        draftCode: draft.draftCode,
        templateCode: template.templateCode,
        matterNumber: matter.matterNumber,
        isComplete: resolved.isValid,
        missingFieldsCount: resolved.missingFields.length,
        // Who supplied the legal text of this draft, and for which sections.
        ...(given ? { [wordingIsCarried ? 'wordingCarriedFor' : 'wordingSuppliedFor']: typeof given === 'object' ? Object.keys(given) : 'whole document' } : {}),
      },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return this.formatDraft(draft);
  }

  /**
   * Converts an existing DOCX draft into a PDF using LibreOffice headless.
   */
  static async convertDraftToPdf(
    draftId: string,
    currentUser: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<DocumentDraftResponse> {
    const draft = await prisma.documentDraft.findUnique({
      where: { id: draftId },
      include: {
        matter: { select: { id: true, matterNumber: true, title: true } },
        client: { select: { id: true, clientNumber: true, name: true } },
        template: { select: { id: true, templateCode: true, templateName: true } },
        templateVersion: { select: { id: true, versionNumber: true } },
        generatedByUser: { select: { id: true, name: true } },
      },
    });

    if (!draft) {
      throw AppError.notFound(`Draft '${draftId}' not found.`, 'DRAFT_NOT_FOUND');
    }

    // Authorize matter access
    await MatterService.getMatterByIdOrNumber(draft.matterId, currentUser);

    if (['Approved', 'Sent', 'Signed'].includes(draft.status)) {
      throw AppError.conflict(`Draft '${draft.draftCode}' is approved. Its PDF is not made again.`, 'DRAFT_ALREADY_APPROVED');
    }

    if (!draft.docxStorageKey) {
      throw AppError.badRequest('Draft does not have a valid DOCX file for PDF conversion.', 'NO_DOCX_FILE');
    }

    const docxAbsolutePath = this.resolveStoragePath(draft.docxStorageKey);
    let docxBuffer: Buffer;
    try {
      docxBuffer = await fs.readFile(docxAbsolutePath);
    } catch {
      throw AppError.notFound('Source DOCX draft file could not be read from storage.', 'DOCX_NOT_FOUND');
    }

    // Convert to PDF using DraftEngine
    const pdfBuffer = await DraftEngine.convertDocxToPdf(
      docxBuffer,
      draft.draftCode,
      this.pdfInfo({
        title: draft.title,
        draftCode: draft.draftCode,
        templateCode: draft.template?.templateCode,
        matterNumber: draft.matter?.matterNumber,
        clientName: draft.client?.name,
      })
    );

    // Save PDF to storage
    const storedPdf = await StorageService.writeFile(`drafts/${draft.matterId}/${draft.draftCode}.pdf`, pdfBuffer);
    const pdfStorageKey = storedPdf.storageKey;

    // Update database
    const updated = await prisma.documentDraft.update({
      where: { id: draft.id },
      data: { pdfStorageKey },
      include: {
        matter: { select: { id: true, matterNumber: true, title: true } },
        client: { select: { id: true, clientNumber: true, name: true } },
        template: { select: { id: true, templateCode: true, templateName: true } },
        templateVersion: { select: { id: true, versionNumber: true } },
        generatedByUser: { select: { id: true, name: true } },
      },
    });

    await createAuditLog({
      userId: currentUser.id,
      userRole: currentUser.role,
      action: 'DOCUMENT_DRAFT_PDF_CONVERTED',
      resourceType: 'DOCUMENT_DRAFT',
      resourceId: draft.id,
      details: { draftCode: draft.draftCode, pdfStorageKey },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return this.formatDraft(updated);
  }

  static async getDrafts(
    query: DraftQueryInput,
    currentUser: AuthenticatedUser
  ): Promise<{ drafts: DocumentDraftResponse[]; pagination: any }> {
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));
    const skip = (page - 1) * limit;

    const where: any = {};
    if (query.matterId) where.matterId = query.matterId;
    if (query.clientId) where.clientId = query.clientId;
    if (query.status) where.status = query.status;
    if (query.search) {
      const s = query.search.trim();
      where.OR = [
        { draftCode: { contains: s } },
        { title: { contains: s } },
      ];
    }

    // Ethical wall: same rule as single-draft access, including the excluded-role case
    where.AND = await screenedMatterConditions(currentUser);

    const [total, records] = await Promise.all([
      prisma.documentDraft.count({ where }),
      prisma.documentDraft.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          matter: { select: { id: true, matterNumber: true, title: true } },
          client: { select: { id: true, clientNumber: true, name: true } },
          template: { select: { id: true, templateCode: true, templateName: true } },
          templateVersion: { select: { id: true, versionNumber: true } },
          generatedByUser: { select: { id: true, name: true } },
        },
      }),
    ]);

    return {
      drafts: records.map((d) => this.formatDraft(d)),
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  static async getDraftById(
    draftId: string,
    currentUser: AuthenticatedUser
  ): Promise<DocumentDraftResponse> {
    const draft = await prisma.documentDraft.findFirst({
      where: {
        OR: [{ id: draftId }, { draftCode: draftId }],
      },
      include: {
        matter: { select: { id: true, matterNumber: true, title: true } },
        client: { select: { id: true, clientNumber: true, name: true } },
        template: { select: { id: true, templateCode: true, templateName: true } },
        templateVersion: { select: { id: true, versionNumber: true } },
        generatedByUser: { select: { id: true, name: true } },
        reviewedByUser: { select: { id: true, name: true } },
      },
    });

    if (!draft) {
      throw AppError.notFound(`Draft '${draftId}' not found.`, 'DRAFT_NOT_FOUND');
    }

    // Authorize matter access
    await MatterService.getMatterByIdOrNumber(draft.matterId, currentUser);

    return { ...this.formatDraft(draft), inputs: this.getDraftInputs(draft.missingFieldsFlags) };
  }

  /**
   * Reads a draft's DOCX binary from storage. If the file is missing (e.g. ephemeral cloud disk), the copy kept with
   * the draft is put back. Only a draft older than those copies is made again from the matter + template version.
   */
  private static async ensureDraftDocxBuffer(
    draft: any,
    currentUser: AuthenticatedUser
  ): Promise<Buffer> {
    if (draft.docxStorageKey && StorageService.exists(draft.docxStorageKey)) {
      try {
        return await StorageService.readFile(draft.docxStorageKey);
      } catch {
        // Fall through to on-the-fly regeneration if read fails
      }
    }

    const dbDraft = await prisma.documentDraft.findUnique({
      where: { id: draft.id },
      include: {
        template: true,
        templateVersion: { include: { fieldMappings: true } },
      },
    });

    if (!dbDraft) {
      throw AppError.notFound('Draft physical document file could not be read from disk.', 'FILE_NOT_FOUND');
    }

    const regeneratedBuffer = this.getKeptFile(dbDraft.missingFieldsFlags) ?? (await this.remakeDocx(dbDraft, draft.templateCode, currentUser));

    // An approved document is what the attorney read. A rebuilt file counts only if it is identical to that one.
    if (dbDraft.finalDocumentId) {
      const checksum = crypto.createHash('sha256').update(regeneratedBuffer).digest('hex');
      const approved = await prisma.documentVersion.findFirst({ where: { documentId: dbDraft.finalDocumentId, sha256Checksum: checksum } });
      if (!approved) {
        throw AppError.conflict(
          `The approved file of '${dbDraft.draftCode}' is missing from storage and cannot be rebuilt exactly. Restore it from a backup, or make and approve a new version.`,
          'APPROVED_FILE_MISSING'
        );
      }
    }

    const targetKey = dbDraft.docxStorageKey || `drafts/${dbDraft.matterId}/${dbDraft.draftCode}.docx`;
    const stored = await StorageService.writeFile(targetKey, regeneratedBuffer);
    if (!dbDraft.docxStorageKey) {
      await prisma.documentDraft.update({
        where: { id: dbDraft.id },
        data: { docxStorageKey: stored.storageKey },
      }).catch(() => {});
      draft.docxStorageKey = stored.storageKey;
    }

    return regeneratedBuffer;
  }

  /** Makes a lost file again from the records as they are now, for a draft that has no kept copy. */
  private static async remakeDocx(dbDraft: any, templateCode: string, currentUser: AuthenticatedUser): Promise<Buffer> {
    if (!dbDraft.templateVersion) {
      throw AppError.notFound('Draft physical document file could not be read from disk.', 'FILE_NOT_FOUND');
    }

    const templateBuffer = await this.readTemplateFile(dbDraft.templateVersion, dbDraft.template?.templateCode).catch(() => {
      throw AppError.notFound('Draft physical document file could not be read from disk.', 'FILE_NOT_FOUND');
    });

    const matter = await this.loadMatterForDraftResolution(dbDraft.matterId, currentUser);
    const versionOverrides: Record<string, any> = { ...this.getDraftInputs(dbDraft.missingFieldsFlags) };
    if (dbDraft.settlementVersionId) {
      versionOverrides.settlementVersionId = dbDraft.settlementVersionId;
    }
    if (dbDraft.settlementVersionNumber !== null && dbDraft.settlementVersionNumber !== undefined) {
      versionOverrides.settlementVersionNumber = dbDraft.settlementVersionNumber;
    }
    const resolved = DraftDataResolver.resolve(
      matter,
      { ...(dbDraft.templateVersion as any), templateCode },
      versionOverrides,
      dbDraft.createdAt
    );
    return this.fillTemplate(templateBuffer, resolved.resolvedData, templateCode);
  }

  static async downloadDraft(
    draftId: string,
    format: 'docx' | 'pdf',
    currentUser: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string } = {}
  ): Promise<{ buffer: Buffer; fileName: string; contentType: string; draftCode: string }> {
    const draft = await this.getDraftById(draftId, currentUser);

    const isPdf = format.toLowerCase() === 'pdf';
    const approved = draft.reviewState === 'ATTORNEY_APPROVED';

    let buffer: Buffer;
    if (isPdf && approved && draft.pdfStorageKey && StorageService.exists(draft.pdfStorageKey)) {
      buffer = await StorageService.readFile(draft.pdfStorageKey);
    } else {
      const docxBuffer = await this.ensureDraftDocxBuffer(draft, currentUser);
      // Until an attorney approves it, every copy that leaves the system says that it is a draft.
      if (isPdf) buffer = await DraftEngine.convertDocxToPdf(docxBuffer, draft.draftCode, this.pdfInfo(draft, approved));
      else buffer = approved ? docxBuffer : DraftEngine.markDocxAsDraft(docxBuffer);
    }

    await createAuditLog({
      userId: currentUser.id,
      userRole: currentUser.role,
      action: 'DOCUMENT_DRAFT_DOWNLOADED',
      resourceType: 'DOCUMENT_DRAFT',
      resourceId: draft.id,
      details: { draftCode: draft.draftCode, format: isPdf ? 'pdf' : 'docx', reviewState: draft.reviewState },
      ...context,
    });

    const ext = isPdf ? 'pdf' : 'docx';
    const contentType = isPdf
      ? 'application/pdf'
      : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

    return {
      buffer,
      fileName: `${approved ? '' : 'DRAFT_'}${draft.draftCode}_${draft.title.replace(/[^a-zA-Z0-9_-]/g, '_')}.${ext}`,
      contentType,
      draftCode: draft.draftCode,
    };
  }

  /**
   * Creates a structured follow-up task directly from missing document information.
   * Prevents duplicate open tasks for the same unresolved issue.
   * Enforces matter-level access and Utah RPC 1.10 Ethical Wall restrictions.
   */
  static async createFollowUpTask(
    input: CreateFollowUpTaskInput,
    currentUser: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<any> {
    // 1. Authorize matter access (Ethical Wall enforcement)
    await MatterService.getMatterByIdOrNumber(input.matterId, currentUser);

    const fullMatter = await prisma.matter.findFirst({
      where: { OR: [{ id: input.matterId }, { matterNumber: input.matterId }] },
      include: { responsibleAttorney: true },
    });

    if (!fullMatter) {
      throw AppError.notFound(`Matter '${input.matterId}' not found.`, 'MATTER_NOT_FOUND');
    }

    // 2. Resolve Assignee (defaults to matter's lead attorney or current user)
    let assigneeId = input.assignedToUserId;
    if (!assigneeId) {
      assigneeId = fullMatter.responsibleAttorneyId || currentUser.id;
    }

    const assignee = await prisma.user.findUnique({
      where: { id: assigneeId },
      select: { id: true, name: true, status: true },
    });

    if (!assignee || assignee.status !== 'Active') {
      throw AppError.badRequest('Assigned staff member is invalid or inactive.', 'INVALID_ASSIGNEE');
    }

    // 3. Resolve Title and Description with issue tag
    const fieldTag = `${input.missingField.sourceEntity}.${input.missingField.sourceField}`;
    const taskTitle = input.title || `Follow-up: Missing ${input.missingField.sourceEntity} ${input.missingField.sourceField}`;
    const issueMarker = `[ISSUE:${fieldTag}]`;
    const taskDescription = input.description
      ? `${issueMarker} ${input.description}`
      : `${issueMarker} Required document generation field '${input.missingField.placeholderTag}' is missing from matter records. ${input.missingField.description || ''}`.trim();

    // 4. Duplicate Open Task Prevention
    const existingOpenTask = await prisma.task.findFirst({
      where: {
        matterId: fullMatter.id,
        status: { not: 'Completed' },
        OR: [
          { title: taskTitle },
          { description: { contains: issueMarker } },
        ],
      },
      include: {
        assignee: { select: { id: true, name: true } },
        matter: { select: { id: true, matterNumber: true, title: true } },
      },
    });

    if (existingOpenTask) {
      throw AppError.conflict(
        `An open follow-up task already exists for this unresolved issue ('${existingOpenTask.taskCode}' - ${existingOpenTask.title}).`,
        'DUPLICATE_OPEN_TASK'
      );
    }

    // 5. Default Due Date (7 days from today if not provided)
    let dueDateStr = input.dueDate;
    if (!dueDateStr) {
      dueDateStr = addDays(firmDay(), 7);
    }

    // 6. Create Task via TaskService
    const createdTask = await TaskService.createTask(
      {
        matterId: fullMatter.id,
        title: taskTitle,
        description: taskDescription,
        assignedToUserId: assignee.id,
        dueDate: dueDateStr,
        priority: input.priority || 'High',
        reminderSetting: '1 day prior',
      },
      {
        userId: currentUser.id,
        userRole: currentUser.role,
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      }
    );

    // 7. Immutable Audit Log
    await createAuditLog({
      userId: currentUser.id,
      action: 'CREATE',
      resourceType: 'tasks',
      resourceId: createdTask.id,
      details: {
        purpose: 'DOCUMENT_MISSING_INFO_FOLLOWUP',
        matterId: fullMatter.id,
        taskCode: createdTask.taskCode,
        missingField: input.missingField,
      },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return createdTask;
  }

  // In-flight mutex to serialize simultaneous concurrent send requests for the same draft
  private static inFlightSends = new Map<string, Promise<DraftSendResult>>();

  // Fallback in-memory cache for fast lookups
  public static transmissionRegistry = new Map<string, TransmissionEvidence>();

  /**
   * Extracts persisted transmission evidence from document draft metadata (JSON source of truth)
   */
  public static extractTransmissionEvidence(draft: any): TransmissionEvidence | null {
    if (!draft || !draft.missingFieldsFlags) return null;
    let flags: any[] = [];
    try {
      flags = typeof draft.missingFieldsFlags === 'string'
        ? JSON.parse(draft.missingFieldsFlags)
        : draft.missingFieldsFlags;
    } catch {
      return null;
    }
    if (!Array.isArray(flags)) return null;
    const entry = flags.slice().reverse().find((f) => f && f.type === 'TRANSMISSION_EVIDENCE');
    if (!entry) return null;
    return {
      transmissionId: entry.transmissionId,
      draftId: entry.draftId || draft.id,
      documentId: entry.documentId || draft.finalDocumentId,
      draftCode: entry.draftCode || draft.draftCode,
      versionLabel: entry.versionLabel,
      sha256Checksum: entry.sha256Checksum,
      channel: entry.channel,
      recipient: entry.recipient,
      sentByUserId: entry.sentByUserId,
      sentByName: entry.sentByName,
      sentAt: entry.sentAt,
      sendStatus: entry.sendStatus,
      deliveryStatus: entry.deliveryStatus,
      notes: entry.notes,
      ...(entry.enclosures ? { enclosures: entry.enclosures } : {}),
    };
  }

  /**
   * Approves a document draft upon attorney review (Utah RPC 1.1 / 1.3 / 5.3)
   * Finalizes the draft into a permanent Document record and completes associated review tasks.
   */
  static async approveDraft(
    draftId: string,
    input: ApproveDraftInput,
    currentUser: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string } = {}
  ): Promise<DraftApprovalResult> {
    // 1. Fetch draft with relations
    const draft = await prisma.documentDraft.findFirst({
      where: {
        OR: [{ id: draftId }, { draftCode: draftId }],
      },
      include: {
        matter: {
          select: {
            id: true,
            matterNumber: true,
            title: true,
            responsibleAttorneyId: true,
            // The facts the text is compared with before it is approved.
            client: { select: { name: true } },
            incidents: { select: { incidentDate: true, reportNumber: true } },
            caseDocketNumber: true,
            insurancePolicies: { select: { insuranceCompany: true, insuredName: true, claimNumber: true, policyNumber: true, adjusterName: true } },
            demandPackages: { select: { claimNumber: true, demandedAmount: true, recipientCarrier: true, deadlineDate: true } },
            medicalProviders: { select: { providerName: true, facilityAddress: true } },
            wageLossRecords: { select: { employerName: true } },
            liens: { select: { lienholderName: true } },
            litigationCase: { select: { caseDocketNumber: true } },
            bankruptcyCase: { select: { caseNumber: true, trusteeName: true, chapter: true, meeting341Date: true, monthlyGrossIncome: true } },
            immigrationCase: { select: { visaCategory: true, beneficiaryName: true } },
            probateCase: { select: { decedentName: true, dateOfDeath: true, personalRepName: true, courtCaseNumber: true } },
            familyLawCase: { select: { courtDocketNumber: true, custodyArrangement: true } },
            criminalCase: { select: { defendantName: true, prosecutingAgency: true, caseDocketNumber: true } },
            appealsCase: { select: { appellateCourt: true, openingBriefDeadline: true, appellateDocketNumber: true, lowerCourtDocketNumber: true } },
            evictionsCase: { select: { tenantName: true, landlordName: true, propertyAddress: true, monthlyRent: true } },
            settlementDisbursements: { select: { versions: { select: { grossSettlementAmount: true } } } },
          },
        },
        client: { select: { id: true, clientNumber: true, name: true } },
        template: { select: { id: true, templateCode: true, templateName: true, category: true } },
        templateVersion: {
          select: { id: true, versionNumber: true, changeSummary: true, fieldMappings: { select: { sourceEntity: true, sourceField: true } } },
        },
        generatedByUser: { select: { id: true, name: true } },
        reviewedByUser: { select: { id: true, name: true } },
      },
    });

    if (!draft) {
      throw AppError.notFound(`Draft '${draftId}' not found.`, 'DRAFT_NOT_FOUND');
    }

    // 2. Authorize matter access with Ethical Wall screening (Utah RPC 1.10)
    await MatterService.getMatterByIdOrNumber(draft.matterId, currentUser);

    // 3. Validate state transitions & eligibility
    if (draft.status === 'Approved') {
      throw AppError.badRequest(`Draft '${draft.draftCode}' has already been approved.`, 'DRAFT_ALREADY_APPROVED');
    }
    if (['Sent', 'Signed'].includes(draft.status)) {
      throw AppError.badRequest(`Draft '${draft.draftCode}' has already been sent or signed and is immutable.`, 'INVALID_STATE_TRANSITION');
    }
    if (['Candidate', 'Superseded', 'Archived'].includes(draft.status)) {
      throw AppError.badRequest(`Draft '${draft.draftCode}' is '${draft.status}'. Only the active draft can be approved.`, 'INVALID_STATE_TRANSITION');
    }
    if (draft.status === 'Rejected') {
      throw AppError.badRequest(`Draft '${draft.draftCode}' is currently rejected. Regenerate or revise the draft before approval.`, 'INVALID_STATE_TRANSITION');
    }
    if (draft.isStale) {
      throw AppError.badRequest(`Draft '${draft.draftCode}' is marked stale due to underlying matter data changes. Regenerate before approval.`, 'DRAFT_STALE');
    }

    const blockingFlags = this.getBlockingDraftFlags(draft.missingFieldsFlags);
    if (blockingFlags.length > 0) {
      throw AppError.unprocessable(
        `Cannot approve draft '${draft.draftCode}' while ${blockingFlags.length} required field(s) or validation flag(s) remain unresolved. Complete the missing data and regenerate before approval.`,
        { missingFields: blockingFlags },
        'MISSING_REQUIRED_LEGAL_DATA'
      );
    }

    // A draft made before wording was tracked has no flag for it.
    const leftOut = wordingLeftOut(draft.template?.templateCode, draft.templateVersion);
    if (leftOut.length > 0) {
      throw AppError.unprocessable(
        `Cannot approve draft '${draft.draftCode}': the firm's wording is missing (${leftOut.map((x) => x.title).join('; ')}). ${LEFT_OUT_HELP}`,
        undefined,
        'MISSING_REQUIRED_LEGAL_DATA'
      );
    }

    // A draft made before staff wrote these lines has no flag for them either.
    const unwritten = staffLinesNotWritten(draft.template?.templateCode, draft.templateVersion?.fieldMappings, this.getDraftInputs(draft.missingFieldsFlags));
    if (unwritten.length > 0) {
      throw AppError.unprocessable(
        `Cannot approve draft '${draft.draftCode}': staff must write ${unwritten.map((x) => `"${x.replace(/_/g, ' ')}"`).join(', ')}. Fill it in under Fill In & Correct, then make a new version.`,
        undefined,
        'MISSING_REQUIRED_LEGAL_DATA'
      );
    }

    // 4. PREPARATION (outside any database transaction): file read, checksum and OCR.
    //    Slow file I/O / OCR must never run while an interactive DB transaction is open.
    const isPdf = Boolean(
      (draft.pdfStorageKey && !draft.docxStorageKey) ||
      (draft.docxStorageKey && draft.docxStorageKey.toLowerCase().endsWith('.pdf'))
    );
    const resolvedFileName = isPdf
      ? (draft.pdfStorageKey ? path.basename(draft.pdfStorageKey) : `${draft.draftCode}.pdf`)
      : (draft.docxStorageKey ? path.basename(draft.docxStorageKey) : `${draft.draftCode}.docx`);
    const resolvedFileType = isPdf
      ? 'application/pdf'
      : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

    let fileBuffer: Buffer;
    try {
      fileBuffer = isPdf && draft.pdfStorageKey && StorageService.exists(draft.pdfStorageKey)
        ? await StorageService.readFile(draft.pdfStorageKey)
        : await this.ensureDraftDocxBuffer(draft, currentUser);
    } catch (err: any) {
      // Fail closed: never create a legal Document/Version pointing at a file that cannot be read.
      if (err instanceof AppError) throw err;
      throw AppError.notFound(
        `Draft '${draft.draftCode}' file could not be read, so nothing was approved. The file was`,
        'DRAFT_FILE_UNAVAILABLE'
      );
    }
    // The file itself is what the attorney approves. One made again after its file was lost can have new gaps.
    if (!isPdf && DraftEngine.extractTextFromDocx(fileBuffer).some((line) => line.includes('[MISSING:'))) {
      throw AppError.unprocessable(
        `Cannot approve draft '${draft.draftCode}': its file still has a line marked [MISSING]. Complete the missing data and make a new version.`,
        undefined,
        'MISSING_REQUIRED_LEGAL_DATA'
      );
    }
    this.assertAgreesWithRecord(draft, isPdf ? [] : DraftEngine.extractTextFromDocx(fileBuffer));
    const resolvedStorageKey = isPdf
      ? (draft.pdfStorageKey || draft.docxStorageKey || '')
      : (draft.docxStorageKey || '');
    const fileSizeBytes = BigInt(fileBuffer.length);
    const sha256Checksum = crypto.createHash('sha256').update(fileBuffer).digest('hex');

    let extractedOcrText: string | null = null;
    try {
      const ocr = await OcrService.extract(fileBuffer, resolvedFileName, resolvedFileType);
      if (ocr.text) extractedOcrText = ocr.text;
    } catch (err) {
      // OCR is best-effort enrichment and never blocks approval.
      logger.warn('Draft approval OCR extraction failed; continuing without OCR text', {
        draftId: draft.id,
        error: String(err),
      });
    }

    // The approved PDF is a new file without the draft mark; the draft's own PDF stays as it was.
    let approvedPdfKey: string | null = null;
    if (!isPdf) {
      try {
        const pdf = await DraftEngine.convertDocxToPdf(
          fileBuffer,
          draft.draftCode,
          this.pdfInfo({ title: draft.title, draftCode: draft.draftCode, templateCode: draft.template?.templateCode }, true)
        );
        approvedPdfKey = (await StorageService.writeFile(`drafts/${draft.matterId}/${draft.draftCode}_approved.pdf`, pdf)).storageKey;
      } catch (err) {
        // The approved DOCX is the record. Its PDF is then made when someone asks for it, never the marked draft copy.
        logger.warn('Approved PDF could not be prepared', { draftId: draft.id, error: String(err) });
      }
    }

    // Snapshot of the draft AFTER preparation (preparation may restore missing docxStorageKey).
    const snapshot = await prisma.documentDraft.findFirst({ where: { id: draft.id } });
    if (!snapshot) {
      throw AppError.notFound(`Draft '${draftId}' not found.`, 'DRAFT_NOT_FOUND');
    }
    const snapshotFingerprint = this.draftApprovalFingerprint(snapshot);
    const approverName = (await actorName(currentUser.id)) || currentUser.email || currentUser.id;

    // 5. ATOMIC APPROVAL: re-verify state, authorization, and file hash inside one transaction
    //    so Document + DocumentVersion + draft update + audit record commit or roll back together.
    const { finalizedDoc, updatedDraft } = await DocumentService.withDocumentNumber(() => prisma.$transaction(
      async (tx) => {
        const current = await tx.documentDraft.findFirst({ where: { id: draft.id } });
        if (!current) {
          throw AppError.notFound(`Draft '${draftId}' not found.`, 'DRAFT_NOT_FOUND');
        }
        if (current.matterId !== draft.matterId) {
          throw AppError.conflict('Draft matter association changed during approval.', 'DRAFT_CHANGED_DURING_APPROVAL');
        }

        // Re-validate authorization / Ethical Wall at commit time.
        await MatterService.getMatterByIdOrNumber(current.matterId, currentUser);

        // Re-validate state, staleness and required data.
        if (current.status === 'Approved' || current.finalDocumentId) {
          throw AppError.badRequest(`Draft '${current.draftCode}' has already been approved.`, 'DRAFT_ALREADY_APPROVED');
        }
        if (['Sent', 'Signed', 'Rejected', 'Candidate', 'Superseded', 'Archived'].includes(current.status)) {
          throw AppError.badRequest(
            `Draft '${current.draftCode}' is '${current.status}' and cannot be approved.`,
            'INVALID_STATE_TRANSITION'
          );
        }
        if (current.isStale) {
          throw AppError.badRequest(
            `Draft '${current.draftCode}' is marked stale due to underlying matter data changes. Regenerate before approval.`,
            'DRAFT_STALE'
          );
        }
        const txBlocking = this.getBlockingDraftFlags(current.missingFieldsFlags);
        if (txBlocking.length > 0) {
          throw AppError.unprocessable(
            `Cannot approve draft '${current.draftCode}' while ${txBlocking.length} required field(s) or validation flag(s) remain unresolved.`,
            { missingFields: txBlocking },
            'MISSING_REQUIRED_LEGAL_DATA'
          );
        }
        if (this.draftApprovalFingerprint(current) !== snapshotFingerprint) {
          throw AppError.conflict(
            `Draft '${current.draftCode}' changed after approval preparation. Retry the approval.`,
            'DRAFT_CHANGED_DURING_APPROVAL'
          );
        }

        // Re-check file identity/hash so pre-transaction OCR cannot bind to a modified file.
        if (resolvedStorageKey) {
          let integrity;
          try {
            integrity = await StorageService.verifyIntegrity(resolvedStorageKey, sha256Checksum);
          } catch {
            throw AppError.conflict(
              `Draft '${current.draftCode}' file could not be verified before commit. Retry the approval.`,
              'DRAFT_FILE_UNAVAILABLE'
            );
          }
          if (!integrity.exists || !integrity.verified) {
            throw AppError.conflict(
              `Draft '${current.draftCode}' file changed after OCR preparation. Retry the approval.`,
              'DRAFT_FILE_CHANGED'
            );
          }
        }

        const docCode = await DocumentService.generateDocumentCode(tx);

        const doc = await tx.document.create({
          data: {
            documentCode: docCode,
            matterId: draft.matterId,
            clientId: draft.clientId,
            title: draft.title,
            category: (draft.template as any)?.category || 'Legal Draft',
            currentVersion: 'v1.0',
            isPrivileged: false,
            ocrContent: extractedOcrText,
          },
        });

        await tx.documentVersion.create({
          data: {
            documentId: doc.id,
            versionLabel: 'v1.0',
            fileName: resolvedFileName,
            fileType: resolvedFileType,
            fileSizeBytes,
            s3StorageKey: resolvedStorageKey,
            sha256Checksum,
            uploadedByUserId: currentUser.id,
            revisionNotes: `Approved and finalized from draft '${draft.draftCode}' by ${approverName} (${currentUser.role}).`,
          },
        });

        const claim = await tx.documentDraft.updateMany({
          where: {
            id: draft.id,
            status: current.status,
            isStale: false,
            finalDocumentId: null,
            updatedAt: current.updatedAt,
          },
          data: {
            status: 'Approved',
            reviewedByUserId: currentUser.id,
            reviewedAt: new Date(),
            finalDocumentId: doc.id,
            ...(isPdf ? {} : { pdfStorageKey: approvedPdfKey }),
          },
        });
        if (claim.count !== 1) {
          throw AppError.conflict(
            `Draft '${draft.draftCode}' was modified or approved concurrently. Retry the approval.`,
            'DRAFT_CHANGED_DURING_APPROVAL'
          );
        }

        const approved = await tx.documentDraft.findFirst({
          where: { id: draft.id },
          include: {
            matter: { select: { id: true, matterNumber: true, title: true } },
            client: { select: { id: true, clientNumber: true, name: true } },
            template: { select: { id: true, templateCode: true, templateName: true } },
            templateVersion: { select: { id: true, versionNumber: true } },
            generatedByUser: { select: { id: true, name: true } },
            reviewedByUser: { select: { id: true, name: true } },
          },
        });
        if (!approved) {
          throw AppError.internal('Approved draft could not be re-read inside the approval transaction.', 'DRAFT_REREAD_FAILED');
        }

        await createAuditLog({
          userId: currentUser.id,
          userName: approverName,
          userRole: currentUser.role,
          action: 'DOCUMENT_DRAFT_APPROVED',
          resourceType: 'DOCUMENT_DRAFT',
          resourceId: draft.id,
          details: {
            draftCode: draft.draftCode,
            finalDocumentId: doc.id,
            finalDocumentCode: docCode,
            reviewedByUserId: currentUser.id,
            reviewedByName: approverName,
            reviewedAt: new Date().toISOString(),
            notes: input.notes,
            // What exactly was approved.
            sha256Checksum,
            templateCode: draft.template?.templateCode,
            templateVersion: draft.templateVersion?.versionNumber,
            ...(input.approvalEvidence ? { approvalEvidence: input.approvalEvidence } : {}),
          },
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
          client: tx,
          throwOnError: true,
        });

        return { finalizedDoc: doc, updatedDraft: approved };
      },
      { maxWait: 10000, timeout: 20000 }
    ));

    // 6. POST-COMMIT, NON-BLOCKING: auto-complete associated review tasks.
    let completedTasksCount = 0;
    try {
      const reviewTasks = await prisma.task.findMany({
        where: {
          matterId: draft.matterId,
          status: { in: ['Not Started', 'Pending', 'In Progress'] },
          OR: [
            { description: { contains: draft.draftCode } },
            { title: { contains: draft.draftCode } },
            { title: { contains: draft.title } },
          ],
        },
      });

      for (const t of reviewTasks) {
        try {
          await prisma.task.update({
            where: { id: t.id },
            data: {
              status: 'Completed',
              completedAt: new Date(),
            },
          });
          completedTasksCount++;
        } catch (taskErr) {
          logger.error('Post-approval review task completion failed for one task (approval already committed)', {
            draftId: draft.id,
            taskId: t.id,
            error: String(taskErr),
          });
        }
      }
    } catch (taskErr) {
      logger.error('Post-approval review task lookup failed (approval already committed; tasks can be completed manually)', {
        draftId: draft.id,
        draftCode: draft.draftCode,
        error: String(taskErr),
      });
    }

    return {
      draft: this.formatDraft(updatedDraft),
      finalDocument: finalizedDoc,
      completedTasksCount,
    };
  }

  private static getBlockingDraftFlags(rawFlags: unknown): any[] {
    let parsedFlags: any[] = [];
    if (rawFlags) {
      try {
        parsedFlags = typeof rawFlags === 'string'
          ? JSON.parse(rawFlags)
          : (Array.isArray(rawFlags) ? rawFlags : []);
      } catch {
        parsedFlags = [];
      }
    }
    return parsedFlags.filter((f: any) => {
      const t = String(f?.type || '');
      return !['REJECTION_NOTICE', 'TRANSMISSION_EVIDENCE', 'SIGNATURE_EVIDENCE', 'STALE_SOURCE_NOTICE', 'DRAFT_INPUTS', 'REVIEW_REQUEST', 'ENCLOSURES', 'RESOLVED_SNAPSHOT', 'KEPT_FILE'].includes(t);
    });
  }

  /**
   * Stops the approval of a document that contradicts the matter record or itself. It reads the file as well as the
   * typed text, so it also covers wording kept in the template and drafts made before this check existed.
   */
  private static assertAgreesWithRecord(draft: any, lines: string[]): void {
    const facts = matterFacts(draft.matter);
    const inputs = this.getDraftInputs(draft.missingFieldsFlags);
    const typedDate = typedIncidentDateConflict(inputs, facts);
    const found = [
      ...(typedDate ? [typedDate] : []),
      ...typedFactConflicts(inputs, draft.matter),
      ...typedTexts(inputs).flatMap((x) => findWordingConflicts(x.text, facts)),
      // A finished document may rightly list other matters, as a conflict report does.
      ...lines.flatMap((line) => findWordingConflicts(line, { ...facts, matterNumbers: [], caseNumbers: [] })),
    ];
    const conflicts = found.filter((c, i) => found.findIndex((x) => x.kind === c.kind && x.found === c.found) === i);
    if (conflicts.length > 0) {
      throw AppError.unprocessable(
        `Cannot approve draft '${draft.draftCode}': ${conflicts.map(describeConflict).join('; ')}. Correct the text or the record, then make a new version.`,
        { conflicts },
        'DOCUMENT_CONTRADICTS_RECORD'
      );
    }
  }

  private static draftApprovalFingerprint(d: any): string {
    return JSON.stringify([
      d.matterId,
      d.status,
      Boolean(d.isStale),
      d.finalDocumentId ?? null,
      d.docxStorageKey ?? null,
      d.pdfStorageKey ?? null,
      d.updatedAt ? new Date(d.updatedAt).getTime() : null,
      typeof d.missingFieldsFlags === 'string' ? d.missingFieldsFlags : JSON.stringify(d.missingFieldsFlags ?? null),
    ]);
  }

  /**
   * Asks the attorney to review a draft. Facts must be complete first; wording may still be open, because it is the
   * attorney who supplies it.
   */
  static async submitForReview(
    draftId: string,
    input: { notes?: string },
    currentUser: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string } = {}
  ): Promise<{ draft: DocumentDraftResponse; reviewTask: any }> {
    const draft = await prisma.documentDraft.findFirst({
      where: { OR: [{ id: draftId }, { draftCode: draftId }] },
      include: { matter: true, template: { select: { templateName: true } } },
    });
    if (!draft) throw AppError.notFound(`Draft '${draftId}' not found.`, 'DRAFT_NOT_FOUND');
    await MatterService.getMatterByIdOrNumber(draft.matterId, currentUser);
    if (!['Draft', 'Under Review'].includes(draft.status)) {
      throw AppError.badRequest(`Draft '${draft.draftCode}' is '${draft.status}' and cannot be submitted for review.`, 'INVALID_STATE_TRANSITION');
    }
    if (draft.isStale) {
      throw AppError.badRequest(`The matter changed after draft '${draft.draftCode}' was made. Make it again before review.`, 'DRAFT_STALE');
    }
    const flags = this.parseFlags(draft.missingFieldsFlags);
    if (flags.some((x) => x?.type === 'REVIEW_REQUEST')) {
      throw AppError.conflict(`Draft '${draft.draftCode}' is already waiting for the attorney.`, 'ALREADY_SUBMITTED');
    }
    const missing = this.getBlockingDraftFlags(flags).filter((x) => x?.reason !== 'APPROVED_WORDING_REQUIRED');
    if (missing.length) {
      throw AppError.unprocessable(
        `Fill in ${missing.length} missing field(s) before sending draft '${draft.draftCode}' to the attorney.`,
        { missingFields: missing },
        'MISSING_REQUIRED_LEGAL_DATA'
      );
    }

    const user = await prisma.user.findUnique({ where: { id: currentUser.id }, select: { name: true } });
    const request = {
      type: 'REVIEW_REQUEST',
      submittedByUserId: currentUser.id,
      submittedByName: user?.name || null,
      submittedAt: new Date().toISOString(),
      notes: input.notes?.trim() || null,
    };
    await prisma.$transaction(async (tx) => {
      const claim = await tx.documentDraft.updateMany({
        where: { id: draft.id, status: draft.status, isStale: false, updatedAt: draft.updatedAt },
        data: { status: 'Under Review', missingFieldsFlags: [...flags, request] as any },
      });
      if (claim.count !== 1) throw AppError.conflict(`Draft '${draft.draftCode}' changed a moment ago. Try again.`, 'DRAFT_CHANGED');
      await createAuditLog({
        userId: currentUser.id,
        userName: user?.name,
        userRole: currentUser.role,
        action: 'DOCUMENT_DRAFT_SUBMITTED_FOR_REVIEW',
        resourceType: 'DOCUMENT_DRAFT',
        resourceId: draft.id,
        details: { draftCode: draft.draftCode, notes: request.notes },
        ...context,
        client: tx,
        throwOnError: true,
      });
    });
    const { AutoDraftService } = await import('../events/auto-draft.service.js');
    const task = await AutoDraftService.createDraftReviewTask(draft.matter, draft, draft.template.templateName, currentUser, context);
    return { draft: await this.getDraftById(draft.id, currentUser), reviewTask: task?.task || null };
  }

  /**
   * Rejects a document draft with mandatory reason and creates a correction task (Utah RPC 1.1 / 5.3)
   */
  static async rejectDraft(
    draftId: string,
    input: RejectDraftInput,
    currentUser: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string } = {}
  ): Promise<DraftRejectionResult> {
    const rejectionReason = (input.rejectionReason || '').trim();
    if (!rejectionReason || rejectionReason.length < 3) {
      throw AppError.badRequest('A non-empty rejectionReason of at least 3 characters is required.', 'REJECTION_REASON_REQUIRED');
    }

    // 1. Fetch draft with relations
    const draft = await prisma.documentDraft.findFirst({
      where: {
        OR: [{ id: draftId }, { draftCode: draftId }],
      },
      include: {
        matter: { select: { id: true, matterNumber: true, title: true, responsibleAttorneyId: true } },
        client: { select: { id: true, clientNumber: true, name: true } },
        template: { select: { id: true, templateCode: true, templateName: true } },
        templateVersion: { select: { id: true, versionNumber: true } },
        generatedByUser: { select: { id: true, name: true } },
        reviewedByUser: { select: { id: true, name: true } },
      },
    });

    if (!draft) {
      throw AppError.notFound(`Draft '${draftId}' not found.`, 'DRAFT_NOT_FOUND');
    }

    // 2. Authorize matter access with Ethical Wall screening (Utah RPC 1.10)
    await MatterService.getMatterByIdOrNumber(draft.matterId, currentUser);

    // 3. Validate state transitions & eligibility
    if (['Sent', 'Signed'].includes(draft.status)) {
      throw AppError.badRequest(`Draft '${draft.draftCode}' has already been transmitted or signed and is immutable. Rejection is prohibited.`, 'INVALID_STATE_TRANSITION');
    }
    if (draft.status === 'Approved') {
      throw AppError.badRequest(`Draft '${draft.draftCode}' has already been approved and finalized. Rejecting finalized documents is not permitted.`, 'INVALID_STATE_TRANSITION');
    }
    if (draft.status === 'Rejected') {
      throw AppError.badRequest(`Draft '${draft.draftCode}' is already in Rejected status.`, 'DRAFT_ALREADY_REJECTED');
    }

    // 4. Preserve existing missingFieldsFlags and append rejection history
    let existingFlags: any[] = [];
    if (draft.missingFieldsFlags) {
      try {
        existingFlags = typeof draft.missingFieldsFlags === 'string'
          ? JSON.parse(draft.missingFieldsFlags)
          : draft.missingFieldsFlags;
        if (!Array.isArray(existingFlags)) existingFlags = [];
      } catch {
        existingFlags = [];
      }
    }

    const rejectionEntry = {
      type: 'REJECTION_NOTICE',
      needsCorrection: Boolean(input.needsCorrection),
      rejectionReason,
      rejectedByUserId: currentUser.id,
      rejectedAt: new Date().toISOString(),
      notes: input.notes,
    };
    existingFlags.push(rejectionEntry);

    // 5. Update draft status
    const updatedDraft = await prisma.documentDraft.update({
      where: { id: draft.id },
      data: {
        status: 'Rejected',
        reviewedByUserId: currentUser.id,
        reviewedAt: new Date(),
        missingFieldsFlags: existingFlags as any,
      },
      include: {
        matter: { select: { id: true, matterNumber: true, title: true } },
        client: { select: { id: true, clientNumber: true, name: true } },
        template: { select: { id: true, templateCode: true, templateName: true } },
        templateVersion: { select: { id: true, versionNumber: true } },
        generatedByUser: { select: { id: true, name: true } },
        reviewedByUser: { select: { id: true, name: true } },
      },
    });

    // 6. Complete active review task
    try {
      const reviewTasks = await prisma.task.findMany({
        where: {
          matterId: draft.matterId,
          status: { in: ['Not Started', 'Pending', 'In Progress'] },
          OR: [
            { description: { contains: draft.draftCode } },
            { title: { contains: draft.draftCode } },
            { title: { contains: draft.title } },
          ],
        },
      });
      for (const t of reviewTasks) {
        await prisma.task.update({
          where: { id: t.id },
          data: {
            status: 'Completed',
            completedAt: new Date(),
          },
        });
      }
    } catch {
      // Non-blocking
    }

    // 7. Create or reuse correction task for paralegal/drafter (idempotent)
    const dueDate = firmDateIn(2);

    let correctionTask: any = await prisma.task.findFirst({
      where: {
        matterId: draft.matterId,
        status: { not: 'Completed' },
        OR: [
          { description: { contains: `[IDEMPOTENCY_KEY: DRAFT_CORRECTION_${draft.draftCode}]` } },
          { description: { contains: draft.draftCode } },
          { title: `Draft Correction Required: ${draft.title}` },
        ],
      },
    });

    if (!correctionTask) {
      correctionTask = await TaskService.createTask(
        {
          matterId: draft.matterId,
          assignedToUserId: draft.generatedByUserId || currentUser.id,
          title: `Draft Correction Required: ${draft.title}`,
          description: `Draft '${draft.draftCode}' (${draft.template?.templateName || 'Document'}) was REJECTED by attorney ${(currentUser as any).name || currentUser.email || currentUser.id}.\nReason: "${rejectionReason}"\n\nPlease correct missing/inaccurate information and regenerate the draft. [IDEMPOTENCY_KEY: DRAFT_CORRECTION_${draft.draftCode}]`,
          dueDate: dueDate.toISOString().split('T')[0],
          priority: 'High',
          reminderSetting: '1 day prior',
        },
        {
          userId: currentUser.id,
          userRole: currentUser.role,
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
        }
      );
    }

    // 8. Audit Logging
    await createAuditLog({
      userId: currentUser.id,
      userRole: currentUser.role,
      action: 'DOCUMENT_DRAFT_REJECTED',
      resourceType: 'DOCUMENT_DRAFT',
      resourceId: draft.id,
      details: {
        draftCode: draft.draftCode,
        rejectionReason,
        rejectedByUserId: currentUser.id,
        rejectedAt: new Date().toISOString(),
        correctionTaskId: correctionTask.id,
        correctionTaskCode: correctionTask.taskCode,
      },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return {
      draft: this.formatDraft(updatedDraft),
      correctionTask,
      rejectionReason,
    };
  }

  /**
   * Transmits an approved document draft to recipient with verifiable transmission evidence.
   * Serializes concurrent duplicate requests via in-flight mutex.
   * Persists evidence into database metadata to guarantee cross-instance idempotency.
   * Embeds exact finalized DocumentVersion label and cryptographic SHA-256 checksum.
   */
  static async sendDraft(
    draftId: string,
    input: SendDraftInput,
    currentUser: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string } = {}
  ): Promise<DraftSendResult> {
    const lockKey = String(draftId);

    // Concurrency Mutex: Attach to in-flight promise if active
    if (this.inFlightSends.has(lockKey)) {
      return await this.inFlightSends.get(lockKey)!;
    }

    const sendPromise = this.executeSendDraft(draftId, input, currentUser, context);
    this.inFlightSends.set(lockKey, sendPromise);

    try {
      return await sendPromise;
    } finally {
      this.inFlightSends.delete(lockKey);
    }
  }

  private static async executeSendDraft(
    draftId: string,
    input: SendDraftInput,
    currentUser: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string } = {}
  ): Promise<DraftSendResult> {
    // 1. Fetch draft with relations
    const draft = await prisma.documentDraft.findFirst({
      where: {
        OR: [{ id: draftId }, { draftCode: draftId }],
      },
      include: {
        matter: { select: { id: true, matterNumber: true, title: true, responsibleAttorneyId: true } },
        client: { select: { id: true, clientNumber: true, name: true, email: true } },
        template: { select: { id: true, templateCode: true, templateName: true } },
        templateVersion: { select: { id: true, versionNumber: true } },
        generatedByUser: { select: { id: true, name: true } },
        reviewedByUser: { select: { id: true, name: true } },
      },
    });

    if (!draft) {
      throw AppError.notFound(`Draft '${draftId}' not found.`, 'DRAFT_NOT_FOUND');
    }

    // 2. Authorize matter access with Ethical Wall screening (Utah RPC 1.10)
    await MatterService.getMatterByIdOrNumber(draft.matterId, currentUser);

    // 3. Persistent Database Idempotency Check:
    // If draft is already Sent, retrieve the persisted transmission record from the database JSON
    // Guaranteed to work across multiple backend instances even with empty process memory.
    if (draft.status === 'Sent') {
      const persistedTx = this.extractTransmissionEvidence(draft);
      if (persistedTx) {
        return {
          draft: this.formatDraft(draft),
          transmission: persistedTx,
        };
      }

      const cachedTx = this.transmissionRegistry.get(draft.id);
      if (cachedTx) {
        return {
          draft: this.formatDraft(draft),
          transmission: cachedTx,
        };
      }

      throw AppError.badRequest(`Draft '${draft.draftCode}' has already been transmitted and sent.`, 'DRAFT_ALREADY_SENT');
    }

    if (draft.status === 'Signed') {
      throw AppError.badRequest(`Draft '${draft.draftCode}' has already been signed and executed.`, 'DRAFT_ALREADY_SIGNED');
    }

    // 4. Verify eligibility: MUST be 'Approved'
    if (draft.status !== 'Approved') {
      throw AppError.badRequest(
        `Draft '${draft.draftCode}' cannot be sent in '${draft.status}' status. Only Approved drafts may be transmitted.`,
        'DRAFT_NOT_APPROVED'
      );
    }

    // 5. Document Integrity Evidence: Retrieve exact finalized DocumentVersion
    let versionLabel = 'v1.0';
    let sha256Checksum = 'pending-checksum';

    if (draft.finalDocumentId) {
      const docVersion = await prisma.documentVersion.findFirst({
        where: { documentId: draft.finalDocumentId },
        orderBy: { uploadedAt: 'desc' },
      });
      if (docVersion) {
        versionLabel = docVersion.versionLabel;
        sha256Checksum = docVersion.sha256Checksum;
      }
    }

    // Every file that goes with the letter must still be there, unchanged and not privileged.
    const enclosures = enclosuresOf(draft.missingFieldsFlags);
    await DraftEnclosureService.readFiles(enclosures);

    // 6. Construct Transmission Evidence
    const transmissionId = `TX-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
    const sentAt = new Date().toISOString();

    const transmission: TransmissionEvidence = {
      transmissionId,
      draftId: draft.id,
      documentId: draft.finalDocumentId,
      draftCode: draft.draftCode,
      versionLabel,
      sha256Checksum,
      channel: input.channel,
      recipient: input.recipient,
      sentByUserId: currentUser.id,
      sentByName: (currentUser as any).name || currentUser.email || currentUser.id,
      sentAt,
      sendStatus: 'SENT',
      deliveryStatus: 'PENDING_CONFIRMATION',
      notes: input.notes || 'Transmitted via compliant practice management transmission workflow.',
      ...(enclosures.length ? { enclosures } : {}),
    };

    // 7. Persist transmission evidence into database metadata
    let existingFlags: any[] = [];
    if (draft.missingFieldsFlags) {
      try {
        existingFlags = typeof draft.missingFieldsFlags === 'string'
          ? JSON.parse(draft.missingFieldsFlags)
          : draft.missingFieldsFlags;
        if (!Array.isArray(existingFlags)) existingFlags = [];
      } catch {
        existingFlags = [];
      }
    }
    existingFlags.push({
      type: 'TRANSMISSION_EVIDENCE',
      ...transmission,
    });

    // Store in process memory cache
    this.transmissionRegistry.set(draft.id, transmission);

    // 8. Update draft status and persistent metadata in database
    const updatedDraft = await prisma.documentDraft.update({
      where: { id: draft.id },
      data: {
        status: 'Sent',
        missingFieldsFlags: existingFlags as any,
      },
      include: {
        matter: { select: { id: true, matterNumber: true, title: true } },
        client: { select: { id: true, clientNumber: true, name: true } },
        template: { select: { id: true, templateCode: true, templateName: true } },
        templateVersion: { select: { id: true, versionNumber: true } },
        generatedByUser: { select: { id: true, name: true } },
        reviewedByUser: { select: { id: true, name: true } },
      },
    });

    // Sending it to the client through the portal is also the decision to show it there, with what goes with it.
    const toClient = [draft.client?.email, draft.client?.name].some(
      (own, i) => own && own.trim().toLowerCase() === (i ? input.recipient.name : input.recipient.email)?.trim().toLowerCase()
    );
    if (input.channel === 'PORTAL' && toClient && draft.finalDocumentId) {
      for (const id of [draft.finalDocumentId, ...enclosures.map((e) => e.documentId)]) await setClientVisible(id, true);
    }

    // 9. Audit Logging (with exact cryptographic hash and version)
    await createAuditLog({
      userId: currentUser.id,
      userRole: currentUser.role,
      action: 'DOCUMENT_DRAFT_SENT',
      resourceType: 'DOCUMENT_DRAFT',
      resourceId: draft.id,
      details: {
        draftCode: draft.draftCode,
        transmissionId,
        versionLabel,
        sha256Checksum,
        channel: input.channel,
        recipient: input.recipient,
        sendStatus: 'SENT',
        deliveryStatus: 'PENDING_CONFIRMATION',
        ...(enclosures.length ? { enclosures: enclosures.map((e) => e.documentCode) } : {}),
      },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return {
      draft: this.formatDraft(updatedDraft),
      transmission,
    };
  }

  /**
   * Records wet-ink / offline execution in the database without fabricating attorney approval.
   * Links execution evidence to the approved/sent draft and/or matter Document + DocumentVersion + AuditLog.
   */
  static async recordWetInkExecution(
    input: {
      matterId?: string;
      draftId?: string;
      documentId?: string;
      signerName: string;
      signerEmail?: string;
      signedAt?: string;
      documentTitle?: string;
      notes?: string;
      fileName?: string;
      fileType?: string;
      fileBuffer?: Buffer;
      fileContentBase64?: string;
    },
    currentUser: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string } = {}
  ) {
    const signerName = String(input.signerName || '').trim();
    if (signerName.length < 2) {
      throw AppError.badRequest('Signer name (at least 2 characters) is required to record wet-ink execution.', 'SIGNER_NAME_REQUIRED');
    }

    const signedAtDate = input.signedAt ? new Date(input.signedAt) : new Date();
    if (Number.isNaN(signedAtDate.getTime())) {
      throw AppError.badRequest('Invalid execution date provided for wet-ink signature.', 'INVALID_SIGNED_DATE');
    }
    const isoSignedAt = signedAtDate.toISOString();

    let rawBuffer: Buffer | null = null;
    if (input.fileBuffer && input.fileBuffer.length > 0) {
      rawBuffer = input.fileBuffer;
    } else if (input.fileContentBase64 && input.fileContentBase64.trim()) {
      const cleaned = input.fileContentBase64.includes(',')
        ? input.fileContentBase64.split(',')[1]
        : input.fileContentBase64;
      const decoded = Buffer.from(cleaned, 'base64');
      if (decoded.length > 0) rawBuffer = decoded;
    }

    if (!input.draftId && !input.documentId && !(input.matterId && rawBuffer)) {
      throw AppError.badRequest(
        'An approved draft/document reference or a matter reference with an attached signed PDF scan is required to record wet-ink execution.',
        'SIGNATURE_TARGET_REQUIRED'
      );
    }

    let draft: any = null;
    if (input.draftId) {
      draft = await prisma.documentDraft.findFirst({
        where: { OR: [{ id: input.draftId }, { draftCode: input.draftId }] },
      });
      if (!draft) {
        throw AppError.notFound(`Draft '${input.draftId}' not found.`, 'DRAFT_NOT_FOUND');
      }
      if (input.matterId) {
        const requestedMatter = await prisma.matter.findFirst({
          where: { OR: [{ id: input.matterId }, { matterNumber: input.matterId }] },
          select: { id: true },
        });
        if (!requestedMatter || requestedMatter.id !== draft.matterId) {
          throw AppError.badRequest('Draft does not belong to the specified matter.', 'DRAFT_MATTER_MISMATCH');
        }
      }
      await MatterService.getMatterByIdOrNumber(draft.matterId, currentUser);
      if (draft.isStale) {
        throw AppError.badRequest(
          `Draft '${draft.draftCode}' is marked stale after matter changes. Regenerate and approve before recording execution.`,
          'DRAFT_STALE'
        );
      }
      if (draft.status === 'Signed') {
        throw AppError.conflict(`Draft '${draft.draftCode}' is already recorded as Signed.`, 'DRAFT_ALREADY_SIGNED');
      }
      if (!['Approved', 'Sent'].includes(draft.status)) {
        throw AppError.badRequest(
          `Draft '${draft.draftCode}' must be approved by an attorney before recording signature execution (current status: ${draft.status}).`,
          'DRAFT_NOT_APPROVED'
        );
      }
    }

    const explicitDocId = input.documentId || draft?.finalDocumentId || undefined;
    let targetDoc: any = null;
    if (explicitDocId) {
      targetDoc = await prisma.document.findFirst({
        where: { OR: [{ id: explicitDocId }, { documentCode: explicitDocId }] },
      });
      if (!targetDoc) {
        throw AppError.notFound(`Document '${explicitDocId}' not found.`, 'DOCUMENT_NOT_FOUND');
      }
      if (draft && targetDoc.matterId !== draft.matterId) {
        throw AppError.badRequest('Document and draft matter references do not match.', 'DOCUMENT_MATTER_MISMATCH');
      }
      await MatterService.getMatterByIdOrNumber(targetDoc.matterId, currentUser);
    }

    const matterRef = draft?.matterId || targetDoc?.matterId || input.matterId!;
    const matter = await MatterService.getMatterByIdOrNumber(matterRef, currentUser);

    let storedFileMeta: { storageKey: string; sha256Checksum: string; fileSizeBytes: number; fileName: string; fileType: string } | null = null;
    if (rawBuffer) {
      const safeName = path.basename(input.fileName || `${draft?.draftCode || 'executed'}_wet_ink_signed.pdf`).replace(/[^a-zA-Z0-9._-]/g, '_');
      const keySuffix = `${Date.now()}_${safeName}`;
      const relativeKey = `vault/${matter.id}/executed/${keySuffix}`;
      const written = await StorageService.writeFile(relativeKey, rawBuffer);
      storedFileMeta = {
        storageKey: written.storageKey,
        sha256Checksum: written.sha256Checksum,
        fileSizeBytes: written.fileSizeBytes,
        fileName: safeName,
        fileType: input.fileType || 'application/pdf',
      };
    }

    const actorUser = await prisma.user.findUnique({
      where: { id: currentUser.id },
      select: { name: true },
    }).catch(() => null);
    const actorName = actorUser?.name || (currentUser as any).name || currentUser.email || currentUser.id;
    const recordedAt = new Date().toISOString();

    const txResult = await DocumentService.withDocumentNumber(() => prisma.$transaction(async (tx) => {
      let persistedDoc = targetDoc;
      let createdVersion: any = null;

      if (storedFileMeta) {
        if (!persistedDoc) {
          const docCode = await DocumentService.generateDocumentCode(tx);
          persistedDoc = await tx.document.create({
            data: {
              documentCode: docCode,
              matterId: matter.id,
              clientId: matter.clientId,
              title: String(input.documentTitle || draft?.title || 'Executed Agreement (Wet-Ink Signed)').trim(),
              category: 'Executed Agreement',
              currentVersion: 'v1.0',
              isPrivileged: false,
            },
          });
        }

        const existingCount = await tx.documentVersion.count({ where: { documentId: persistedDoc.id } });
        const versionLabel = `v${existingCount + 1}.0`;
        createdVersion = await tx.documentVersion.create({
          data: {
            documentId: persistedDoc.id,
            versionLabel,
            fileName: storedFileMeta.fileName,
            fileType: storedFileMeta.fileType,
            fileSizeBytes: BigInt(storedFileMeta.fileSizeBytes),
            s3StorageKey: storedFileMeta.storageKey,
            sha256Checksum: storedFileMeta.sha256Checksum,
            uploadedByUserId: currentUser.id,
            revisionNotes: `Wet-ink executed by ${signerName} on ${isoSignedAt}.${input.notes ? ` Notes: ${input.notes}` : ''}`,
          },
        });

        persistedDoc = await tx.document.update({
          where: { id: persistedDoc.id },
          data: { currentVersion: versionLabel },
        });
      }

      const signatureEvidence = {
        type: 'SIGNATURE_EVIDENCE',
        executionMethod: 'WET_INK' as const,
        signerName,
        signerEmail: input.signerEmail?.trim() || null,
        signedAt: isoSignedAt,
        envelopeId: null,
        documentId: persistedDoc?.id || null,
        versionLabel: createdVersion?.versionLabel || persistedDoc?.currentVersion || null,
        sha256Checksum: storedFileMeta?.sha256Checksum || null,
        recordedByUserId: currentUser.id,
        recordedByName: actorName,
        recordedAt,
        notes: input.notes?.trim() || null,
      };

      if (draft) {
        const flags = this.parseFlags(draft.missingFieldsFlags);
        const claim = await tx.documentDraft.updateMany({
          where: {
            id: draft.id,
            status: draft.status,
            isStale: false,
            updatedAt: draft.updatedAt,
          },
          data: {
            status: 'Signed',
            ...(persistedDoc?.id && !draft.finalDocumentId ? { finalDocumentId: persistedDoc.id } : {}),
            missingFieldsFlags: [...flags, signatureEvidence] as any,
          },
        });
        if (claim.count !== 1) {
          throw AppError.conflict(`Draft '${draft.draftCode}' was updated concurrently. Retry recording execution.`, 'DRAFT_CHANGED');
        }
      }

      await createAuditLog({
        userId: currentUser.id,
        userName: actorName,
        userRole: currentUser.role,
        action: 'DOCUMENT_WET_INK_EXECUTED',
        resourceType: draft ? 'DOCUMENT_DRAFT' : 'DOCUMENT',
        resourceId: draft?.id || persistedDoc?.id || matter.id,
        details: {
          matterId: matter.id,
          matterNumber: matter.matterNumber,
          draftId: draft?.id || null,
          draftCode: draft?.draftCode || null,
          documentId: persistedDoc?.id || null,
          documentCode: persistedDoc?.documentCode || null,
          versionLabel: createdVersion?.versionLabel || null,
          signerName,
          signedAt: isoSignedAt,
          executionMethod: 'WET_INK',
        },
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
        client: tx,
        throwOnError: true,
      });

      return { persistedDoc, createdVersion, signatureEvidence };
    }));

    const refreshedDraft = draft ? await this.getDraftById(draft.id, currentUser) : null;
    const refreshedDocument = txResult.persistedDoc
      ? await DocumentService.getDocumentByIdOrCode(txResult.persistedDoc.id, currentUser)
      : null;

    return {
      status: 'Signed',
      executionMethod: 'WET_INK',
      signedAt: isoSignedAt,
      signerName,
      draft: refreshedDraft,
      document: refreshedDocument,
      signatureEvidence: txResult.signatureEvidence,
    };
  }
}


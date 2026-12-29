import crypto from 'crypto';
import { prisma } from '../../../config/database.js';
import { AppError } from '../../../errors/AppError.js';
import { createAuditLog } from '../../../utils/auditLogger.js';
import { AuthenticatedUser } from '../../auth/auth.types.js';
import { StorageService } from '../storage/storage.service.js';
import { AutomationCatalogService, CatalogAutomationItem } from './automation-catalog.service.js';
import {
  CATALOG_CONTENT_VERSION,
  FirmText,
  catalogFieldMappings,
  catalogRequirements,
  CATALOG_MADE,
  requiredWording,
  sectionsOf,
  specOf,
  wordingTags,
} from './catalog-content.js';

type Context = { ipAddress?: string; userAgent?: string };

/**
 * NOT_NEEDED: the document needs no firm wording. PER_DRAFT: all of its wording depends on the matter, so an attorney
 * writes it in each draft and the template has nothing to approve. AWAITING_WORDING: nothing supplied yet. INCOMPLETE: some sections
 * supplied. AWAITING_REVIEW, APPROVED, REJECTED: the attorney's decision on a complete version. NO_APPROVAL_RECORD: a
 * firm-made version is in use, but the software holds no attorney decision about it.
 */
export type AttorneyReviewStatus =
  | 'NOT_NEEDED' | 'PER_DRAFT' | 'AWAITING_WORDING' | 'INCOMPLETE' | 'AWAITING_REVIEW' | 'APPROVED' | 'REJECTED' | 'NO_APPROVAL_RECORD';

export interface AttorneyReview {
  status: AttorneyReviewStatus;
  versionNumber: string | null;
  /** Taken from the approval record only. */
  reviewerName: string | null;
  approvedAt: string | null;
}

const SAVED = 'TEMPLATE_WORDING_SAVED';
const APPROVED = 'TEMPLATE_WORDING_APPROVED';
const REJECTED = 'TEMPLATE_WORDING_REJECTED';
const RESOURCE = 'TEMPLATE_VERSION';

export function assertAttorney(user: AuthenticatedUser, what: string): void {
  if (!['attorney', 'super_admin'].includes(user.role)) {
    throw AppError.forbidden(`Only an attorney can ${what}.`, 'ATTORNEY_WORDING_ONLY');
  }
}

/** Raw template tags in typed text would reach the finished document as they are. */
export function assertNoTags(value: unknown, where: string): void {
  if (typeof value === 'string') {
    if (/\{\{|\}\}/.test(value)) {
      throw AppError.badRequest(`'${where}' contains {{ or }}, which would print as a raw field name.`, 'INVALID_FIELD_VALUE');
    }
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) assertNoTags(v, k);
  }
}

/**
 * Firm wording that is the same in every matter. Each save makes a new template version; none is ever overwritten.
 * The text is also kept in the audit record of the save, so the version's file can be rebuilt if the disk loses it.
 */
export class TemplateWordingService {
  private static async templateOf(item: CatalogAutomationItem) {
    return prisma.documentTemplate.findFirst({
      where: { OR: [{ templateCode: item.templateCode }, { templateCode: item.catalogId }] },
      include: { versions: { orderBy: { createdAt: 'desc' }, include: { createdByUser: { select: { name: true } } } } },
    });
  }

  private static async savedText(versionId: string): Promise<FirmText | null> {
    const row = await prisma.auditLog.findFirst({ where: { action: SAVED, resourceType: RESOURCE, resourceId: versionId } });
    const sections = (row?.details as any)?.sections;
    return sections && typeof sections === 'object' ? sections : null;
  }

  /** The file of a firm wording version, rebuilt from the saved text. Refused if it is not exactly what was approved. */
  static async rebuildFile(version: any, item: CatalogAutomationItem): Promise<Buffer | null> {
    const text = version?.id ? await this.savedText(version.id) : null;
    if (!text) return null;
    const buffer = AutomationCatalogService.buildCatalogTemplateDocx(item, text);
    return crypto.createHash('sha256').update(buffer).digest('hex') === version.sha256Checksum ? buffer : null;
  }

  static async reviewStates(items: CatalogAutomationItem[]): Promise<Map<string, AttorneyReview>> {
    const versions = await prisma.templateVersion.findMany({
      where: { template: { templateCode: { in: items.map((i) => i.templateCode) } } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, versionNumber: true, status: true, changeSummary: true, template: { select: { templateCode: true } } },
    });
    const firm = versions.filter((v) => !CATALOG_MADE.test(v.changeSummary || '') && !['Superseded', 'Archived'].includes(v.status));
    const approvals = firm.length
      ? await prisma.auditLog.findMany({
          where: { action: APPROVED, resourceType: RESOURCE, resourceId: { in: firm.map((v) => v.id) } },
          select: { resourceId: true, userName: true, timestamp: true },
        })
      : [];
    const approvalOf = new Map(approvals.map((a) => [a.resourceId, a]));
    const out = new Map<string, AttorneyReview>();
    for (const item of items) {
      const own = firm.filter((v) => v.template.templateCode === item.templateCode);
      // The version in use decides; a newer proposal is shown only while nothing is approved.
      const shown = own.find((v) => v.status === 'Published') || own[0];
      const record = shown ? approvalOf.get(shown.id) : undefined;
      const sections = sectionsOf(item);
      let status: AttorneyReviewStatus = !sections.length ? 'NOT_NEEDED' : sections.every((x) => x.perMatter) ? 'PER_DRAFT' : 'AWAITING_WORDING';
      if (shown?.status === 'Published') status = record ? 'APPROVED' : 'NO_APPROVAL_RECORD';
      else if (shown?.status === 'Under Review') status = 'AWAITING_REVIEW';
      else if (shown?.status === 'Rejected') status = 'REJECTED';
      else if (shown?.status === 'Draft') status = 'INCOMPLETE';
      out.set(item.templateCode, {
        status,
        versionNumber: shown?.versionNumber || null,
        reviewerName: record?.userName || null,
        approvedAt: record?.timestamp.toISOString() || null,
      });
    }
    return out;
  }

  static async getWording(idOrCode: string) {
    const item = AutomationCatalogService.findItem(idOrCode);
    const template = await this.templateOf(item);
    const firm = (template?.versions || []).filter((v) => !CATALOG_MADE.test(v.changeSummary || ''));
    const log = firm.length
      ? await prisma.auditLog.findMany({
          where: { action: { in: [SAVED, APPROVED, REJECTED] }, resourceType: RESOURCE, resourceId: { in: firm.map((v) => v.id) } },
        })
      : [];
    const entry = (id: string, ...actions: string[]) => log.find((l) => l.resourceId === id && actions.includes(l.action));
    const latest = firm.find((v) => !['Rejected'].includes(v.status)) || firm[0];
    const text: FirmText = latest ? (entry(latest.id, SAVED)?.details as any)?.sections || {} : {};
    return {
      catalogId: item.catalogId,
      title: item.title,
      review: (await this.reviewStates([item])).get(item.templateCode)!,
      sections: sectionsOf(item).map((x) => ({ key: x.key, title: x.title, perMatter: x.perMatter, text: text[x.key] || '' })),
      allowedFields: wordingTags(item),
      versions: firm.map((v) => {
        const decision = entry(v.id, APPROVED, REJECTED);
        return {
          id: v.id,
          versionNumber: v.versionNumber,
          status: v.status,
          savedByName: v.createdByUser?.name || null,
          savedAt: v.createdAt.toISOString(),
          decision: decision ? (decision.action === APPROVED ? 'APPROVED' : 'REJECTED') : null,
          reviewerName: decision?.userName || null,
          reviewedAt: decision?.timestamp.toISOString() || null,
          notes: (decision?.details as any)?.notes || null,
        };
      }),
    };
  }

  /** Saves the attorney's text as a new version. It is not used for any document until it is approved. */
  static async saveWording(
    idOrCode: string,
    input: { sections: FirmText; notes?: string },
    user: AuthenticatedUser,
    context: Context = {}
  ) {
    assertAttorney(user, 'supply firm wording');
    const item = AutomationCatalogService.findItem(idOrCode);
    const shared = sectionsOf(item).filter((x) => !x.perMatter);
    if (!shared.length) {
      throw AppError.badRequest(`${item.catalogId} has no section with text that is the same in every matter.`, 'NO_SHARED_WORDING');
    }
    const keys = new Set(shared.map((x) => x.key));
    const allowed = new Set(wordingTags(item).map((t) => t.toLowerCase()));
    for (const [key, text] of Object.entries(input.sections)) {
      if (!keys.has(key)) throw AppError.badRequest(`'${key}' is not a shared wording section of ${item.catalogId}.`, 'UNKNOWN_WORDING_SECTION');
      const rest = text.replace(/\{\{([^{}]*)\}\}/g, (_, tag) => {
        if (allowed.has(String(tag).trim().toLowerCase()) && tag === tag.trim()) return '';
        throw AppError.badRequest(`{{${tag}}} is not a field of ${item.catalogId}.`, 'UNKNOWN_FIELD_IN_WORDING');
      });
      assertNoTags(rest, key);
    }

    await AutomationCatalogService.ensureTemplateMaterialized(item, user.id);
    const template = (await this.templateOf(item))!;
    const firm = template.versions.filter((v) => !CATALOG_MADE.test(v.changeSummary || '') && v.status !== 'Rejected');
    const earlier = firm[0] ? await this.savedText(firm[0].id) : null;
    const text: FirmText = {};
    for (const { key } of shared) {
      const value = (input.sections[key] ?? earlier?.[key] ?? '').trim();
      if (value) text[key] = value;
    }
    if (!Object.keys(text).length) throw AppError.badRequest('No wording was supplied.', 'WORDING_REQUIRED');

    const status = shared.every((x) => text[x.key]) ? 'Under Review' : 'Draft';
    const buffer = AutomationCatalogService.buildCatalogTemplateDocx(item, text);
    const prefix = `${CATALOG_CONTENT_VERSION}-F`;
    const used = template.versions.map((v) => (v.versionNumber.startsWith(prefix) ? Number(v.versionNumber.slice(prefix.length)) || 0 : 0));
    const versionNumber = `${prefix}${Math.max(0, ...used) + 1}`;
    const name = await this.nameOf(user);
    const stored = await StorageService.writeFile(`templates/${item.templateCode}/template_${item.templateCode}_${versionNumber}.docx`, buffer);

    try {
      await prisma.$transaction(async (tx) => {
        // An older proposal that nobody decided on is replaced by this one. Its version stays on record.
        await tx.templateVersion.updateMany({
          where: { templateId: template.id, versionNumber: { startsWith: prefix }, status: { in: ['Draft', 'Under Review'] } },
          data: { status: 'Superseded' },
        });
        const version = await tx.templateVersion.create({
          data: {
            templateId: template.id,
            versionNumber,
            docxStorageKey: stored.storageKey,
            sha256Checksum: stored.sha256Checksum,
            status,
            changeSummary: `Firm wording supplied by ${name}. Not in use until an attorney approves it.`,
            createdById: user.id,
            fieldMappings: { create: catalogFieldMappings(item, text) },
          },
        });
        await createAuditLog({
          userId: user.id,
          userName: name,
          userRole: user.role,
          action: SAVED,
          resourceType: RESOURCE,
          resourceId: version.id,
          details: { catalogId: item.catalogId, versionNumber, sha256Checksum: stored.sha256Checksum, sections: text, notes: input.notes || null },
          ...context,
          client: tx,
          throwOnError: true,
        });
      });
    } catch (err: any) {
      if (err?.code === 'P2002') throw AppError.conflict('Another version was saved at the same moment. Load the wording again and retry.', 'WORDING_CHANGED');
      throw err;
    }
    return this.getWording(item.catalogId);
  }

  /** The attorney's decision on one version. Reviewer and date come from the signed-in user and the clock, never from the request. */
  static async review(
    idOrCode: string,
    versionId: string,
    decision: 'APPROVE' | 'REJECT',
    input: { confirm?: boolean; notes?: string },
    user: AuthenticatedUser,
    context: Context = {}
  ) {
    assertAttorney(user, 'decide on firm wording');
    const item = AutomationCatalogService.findItem(idOrCode);
    const template = await this.templateOf(item);
    const version = template?.versions.find((v) => v.id === versionId);
    if (!template || !version) throw AppError.notFound('This wording version', 'VERSION_NOT_FOUND');
    if (version.status !== 'Under Review') {
      throw AppError.conflict(`Version ${version.versionNumber} is '${version.status}', not waiting for a decision.`, 'NOT_UNDER_REVIEW');
    }
    const notes = (input.notes || '').trim();
    if (decision === 'REJECT' && notes.length < 3) throw AppError.badRequest('Give the reason for the rejection.', 'REJECTION_REASON_REQUIRED');
    if (decision === 'APPROVE') {
      if (input.confirm !== true) {
        throw AppError.badRequest('Send confirm: true to state that you read and approve this text.', 'CONFIRMATION_REQUIRED');
      }
      const newer = template.versions.find((v) => v.status === 'Published' && v.createdAt > version.createdAt);
      if (newer) {
        throw AppError.conflict(`Version ${newer.versionNumber} is newer and already in use. Save the wording again to approve it.`, 'NEWER_VERSION_IN_USE');
      }
      const file = await StorageService.verifyIntegrity(version.docxStorageKey, version.sha256Checksum);
      if (!file.verified) {
        const rebuilt = file.exists ? null : await this.rebuildFile(version, item);
        if (!rebuilt) throw AppError.conflict('The file of this version is missing or was changed, so it cannot be approved.', 'TEMPLATE_FILE_CHANGED');
        await StorageService.writeFile(version.docxStorageKey, rebuilt);
      }
    }

    const name = await this.nameOf(user);
    await prisma.$transaction(async (tx) => {
      const claim = await tx.templateVersion.updateMany({
        where: { id: version.id, status: 'Under Review' },
        data: { status: decision === 'APPROVE' ? 'Published' : 'Rejected' },
      });
      if (claim.count !== 1) throw AppError.conflict('Someone else decided on this version a moment ago.', 'NOT_UNDER_REVIEW');
      if (decision === 'APPROVE') {
        await tx.documentTemplate.update({ where: { id: template.id }, data: { currentVersion: version.versionNumber } });
      }
      await createAuditLog({
        userId: user.id,
        userName: name,
        userRole: user.role,
        action: decision === 'APPROVE' ? APPROVED : REJECTED,
        resourceType: RESOURCE,
        resourceId: version.id,
        details: { catalogId: item.catalogId, versionNumber: version.versionNumber, sha256Checksum: version.sha256Checksum, notes: notes || null },
        ...context,
        client: tx,
        throwOnError: true,
      });
    });
    return this.getWording(item.catalogId);
  }

  /** One row per document for the attorney: what is needed, and what has really been decided so far. */
  static async reviewPackage(all = false) {
    const items = AutomationCatalogService.loadCatalog().items.filter((i) => all || requiredWording(i));
    const states = await this.reviewStates(items);
    return items.map((item) => {
      const spec = specOf(item);
      const review = states.get(item.templateCode)!;
      const fields = catalogRequirements(item);
      return {
        code: item.catalogId,
        title: item.title,
        practiceArea: item.practiceArea,
        kind: spec.kind,
        purpose: spec.purpose,
        recipient: spec.recipient || spec.to,
        sections: sectionsOf(item).map(({ key, title, perMatter }) => ({ key, title, perMatter })),
        requiredFields: fields.filter((x) => x.required).map((x) => x.label),
        optionalFields: fields.filter((x) => !x.required).map((x) => x.label),
        signatures: spec.sign || [],
        attachments: spec.attach || [],
        attorneyReviewStatus: review.status,
        approvalDate: review.approvedAt,
        reviewer: review.reviewerName,
      };
    });
  }

  private static async nameOf(user: AuthenticatedUser): Promise<string> {
    const row = await prisma.user.findUnique({ where: { id: user.id }, select: { name: true } });
    return row?.name || user.email;
  }
}

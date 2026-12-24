/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * What starts each document on one matter, and the steps a person records.
 */

import { prisma } from '../../../config/database.js';
import { AppError } from '../../../errors/AppError.js';
import { createAuditLog } from '../../../utils/auditLogger.js';
import { AuthenticatedUser } from '../../auth/auth.types.js';
import { MatterService } from '../../matters/matter.service.js';
import { AutomationCatalogService } from '../catalog/automation-catalog.service.js';
import { AutoDraftService } from './auto-draft.service.js';
import { readDateSettings } from './catalog-date-triggers.js';
import { DATE_RULES, needsAttorney, RECORD_RULES, startKind } from './catalog-start-rules.js';

export class MatterStepsService {
  static async list(matterIdOrNumber: string, user: AuthenticatedUser) {
    const matter = await MatterService.getMatterByIdOrNumber(matterIdOrNumber, user);
    const items = AutomationCatalogService.loadCatalog().items.filter((i) => i.isGlobal || i.practiceAreaId === matter.practiceAreaId);
    const drafts = await prisma.documentDraft.findMany({
      where: { matterId: matter.id, template: { templateCode: { in: items.map((i) => i.templateCode) } } },
      select: { draftCode: true, status: true, template: { select: { templateCode: true } } },
      orderBy: { createdAt: 'desc' },
    });
    const latest = new Map<string, { draftCode: string; status: string }>();
    for (const d of drafts) {
      const code = d.template.templateCode;
      if (!latest.has(code)) latest.set(code, { draftCode: d.draftCode, status: d.status });
    }
    const dates = readDateSettings();
    const attorney = this.mayDecide(user);

    return items.map((i) => {
      const kind = startKind(i.catalogId);
      const forAttorney = needsAttorney(i.catalogId);
      return {
        catalogId: i.catalogId,
        title: i.title,
        trigger: i.trigger,
        isGlobal: i.isGlobal,
        kind,
        startsWhen: this.startsWhen(i.catalogId, dates.get(i.catalogId)),
        switchedOn: kind !== 'DATE' || dates.has(i.catalogId),
        needsAttorney: forAttorney,
        canRecord: !forAttorney || attorney,
        draft: latest.get(i.templateCode) || null,
      };
    });
  }

  /** A person states that the step was taken. That is kept in the audit log, and the document is drafted for review. */
  static async record(
    input: { matterId: string; catalogId: string; note?: string },
    user: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string } = {}
  ) {
    const matter = await MatterService.getMatterByIdOrNumber(input.matterId, user);
    const item = AutomationCatalogService.loadCatalog().items.find((i) => i.catalogId === input.catalogId.toUpperCase());
    if (!item || !(item.isGlobal || item.practiceAreaId === matter.practiceAreaId)) {
      throw AppError.badRequest('This step does not belong to the practice area of the matter.', 'STEP_NOT_FOR_MATTER');
    }
    if (needsAttorney(item.catalogId) && !this.mayDecide(user)) {
      throw AppError.forbidden('This step is a legal decision. An attorney must record it.', 'ATTORNEY_DECISION_REQUIRED');
    }

    await createAuditLog({
      userId: user.id,
      userRole: user.role,
      action: 'DOCUMENT_STEP_RECORDED',
      resourceType: 'MATTER',
      resourceId: matter.id,
      details: { catalogId: item.catalogId, step: item.trigger, document: item.title, note: input.note || null },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });
    const result = await AutoDraftService.handleCatalogEvent(item.catalogId, { matterId: matter.id }, user, context);
    if (result.errors.length) throw AppError.badRequest(`The step was recorded, but the draft failed: ${result.errors.join('; ')}`, 'STEP_DRAFT_FAILED');
    return { step: item.trigger, title: item.title, created: result.draftsCreated[0] || null, skipped: result.skipped[0]?.reason || null };
  }

  private static mayDecide(user: AuthenticatedUser): boolean {
    return user.role === 'super_admin' || (user.permissions || []).includes('documents:approve');
  }

  private static startsWhen(catalogId: string, number?: number): string | null {
    const dated = DATE_RULES[catalogId];
    if (dated) return dated.when.replace('{n}', number ? String(number) : 'a number of').replace('$a number of', 'an amount');
    const rules = [...new Set(RECORD_RULES.filter((r) => r.id === catalogId).map((r) => r.when))];
    return rules.length ? rules.join(', or: ') : null;
  }
}

/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Saved versions of a practice area's workflow: its stages, checklists, automatic tasks and rules.
 *
 * Versions are kept in the audit log, which is never edited. Restoring one first saves the workflow as it is now,
 * so a restore can itself be undone. Stages added after the version was saved are left as they are, because matters
 * may be in them.
 */

import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { isMissingStructure } from '../../utils/late-columns.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { WORKFLOW_RULE_TYPES, WorkflowRulesService } from './workflow-rules.service.js';

const ACTION = 'WORKFLOW_VERSION_SAVED';
const RESOURCE = 'WORKFLOW_VERSION';

export class WorkflowVersionsService {
  private static async current(practiceAreaId: string) {
    const [stages, rules] = await Promise.all([
      prisma.workflowStage.findMany({ where: { practiceAreaId }, orderBy: { stageOrder: 'asc' } }),
      WorkflowRulesService.list(practiceAreaId).catch((err) => {
        if (err?.code === 'DATABASE_UPDATE_REQUIRED' || isMissingStructure(err)) return [];
        throw err;
      }),
    ]);
    if (stages.length === 0) throw AppError.notFound('This practice area has no workflow.', 'PRACTICE_AREA_NOT_FOUND');
    return {
      stages: stages.map(({ id, stageName, stageCode, stageOrder, requiredFields, autoTasks, isActive }) => ({
        id, stageName, stageCode, stageOrder, requiredFields, autoTasks, isActive,
      })),
      rules: rules.map(({ id, stageId, ruleType, name, config, isActive }) => ({ id, stageId, ruleType, name, config, isActive })),
    };
  }

  static async save(practiceAreaId: string, note: string, user: AuthenticatedUser) {
    const snapshot = await this.current(practiceAreaId);
    await createAuditLog({
      userId: user.id,
      userName: user.email,
      userRole: user.role,
      action: ACTION,
      resourceType: RESOURCE,
      resourceId: practiceAreaId,
      details: JSON.parse(JSON.stringify({ note, ...snapshot })),
      throwOnError: true,
    });
    return (await this.list(practiceAreaId))[0];
  }

  static async list(practiceAreaId: string) {
    const [rows, total] = await Promise.all([
      prisma.auditLog.findMany({
        where: { action: ACTION, resourceType: RESOURCE, resourceId: practiceAreaId },
        orderBy: { timestamp: 'desc' },
        take: 30,
      }),
      prisma.auditLog.count({ where: { action: ACTION, resourceType: RESOURCE, resourceId: practiceAreaId } }),
    ]);
    return rows.map((row, index) => {
      const details = row.details as any;
      return {
        id: row.id,
        number: total - index,
        savedAt: row.timestamp.toISOString(),
        savedBy: row.userName,
        note: details?.note || '',
        stageCount: details?.stages?.length || 0,
        checklistCount: (details?.stages || []).reduce((n: number, s: any) => n + (s.requiredFields?.length || 0), 0),
        taskCount: (details?.stages || []).reduce((n: number, s: any) => n + (s.autoTasks?.length || 0), 0),
        ruleCount: details?.rules?.length || 0,
        stages: details?.stages || [],
        rules: details?.rules || [],
      };
    });
  }

  static async restore(practiceAreaId: string, versionId: string, user: AuthenticatedUser) {
    const row = await prisma.auditLog.findFirst({
      where: { id: versionId, action: ACTION, resourceType: RESOURCE, resourceId: practiceAreaId },
    });
    if (!row) throw AppError.notFound('Workflow version not found.', 'WORKFLOW_VERSION_NOT_FOUND');
    const version = row.details as any;
    await this.save(practiceAreaId, `Before restoring the version of ${row.timestamp.toISOString().slice(0, 16).replace('T', ' ')} UTC`, user);

    const existing = await prisma.workflowStage.findMany({ where: { practiceAreaId }, select: { id: true } });
    const known = new Set(existing.map((s) => s.id));
    const missing = version.stages.filter((s: any) => !known.has(s.id)).map((s: any) => s.stageName);
    await prisma.$transaction(async (tx) => {
      for (const { id, ...stage } of version.stages) {
        if (known.has(id)) await tx.workflowStage.update({ where: { id }, data: stage });
      }
      if (!(tx as any).workflowRule) return;
      await tx.workflowRule.deleteMany({ where: { practiceAreaId, ruleType: { in: [...WORKFLOW_RULE_TYPES] } } });
      const rules = version.rules.filter((r: any) => !r.stageId || known.has(r.stageId));
      if (rules.length) {
        await tx.workflowRule.createMany({
          data: rules.map((r: any) => ({ ...r, config: r.config as Prisma.InputJsonValue, practiceAreaId, updatedByUserId: user.id })),
        });
      }
    });
    const saved = await this.save(practiceAreaId, `Restored the version of ${row.timestamp.toISOString().slice(0, 16).replace('T', ' ')} UTC`, user);
    return { version: saved, stagesNotRestored: missing };
  }
}

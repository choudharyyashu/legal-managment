/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Workflow rules of a practice area, and what they do.
 *
 * - BRANCH: a matter may go straight from one stage to a named later stage, skipping the ones between.
 * - PARALLEL_TASK: created together with the stage's automatic tasks when a matter enters the stage.
 * - ESCALATION: when a task is overdue, or a matter has stayed in a stage, for a number of days, a task goes to a supervisor.
 *
 * The firm's trust approval rule lives in the same table but is not a workflow rule: it is never listed or changed here.
 */

import crypto from 'crypto';
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { databaseUpdateRequired, isMissingStructure } from '../../utils/late-columns.js';
import { logger } from '../../utils/logger.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { CalendarService } from '../calendar/calendar.service.js';
import { MatterService } from '../matters/matter.service.js';
import { TaskService } from '../tasks/task.service.js';
import { addDays, firmDate, firmDay, firmMoment } from '../../utils/firm-time.js';

export const WORKFLOW_RULE_TYPES = ['BRANCH', 'PARALLEL_TASK', 'ESCALATION'] as const;
const ROLES = ['attorney', 'paralegal', 'billing', 'supervisor', 'super_admin'] as const;
const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'] as const;

const name = z.string().trim().min(3, 'Give the rule a name (at least 3 characters)').max(200);
const stageId = z.string().min(1).max(50);
const base = { practiceAreaId: z.string().min(1).max(50), name, isActive: z.boolean().default(true) };

export const workflowRuleSchema = z.discriminatedUnion('ruleType', [
  z.object({
    ...base,
    ruleType: z.literal('BRANCH'),
    stageId,
    config: z.object({ targetStageId: stageId, action: z.string().trim().max(500).default('') }),
  }),
  z.object({
    ...base,
    ruleType: z.literal('PARALLEL_TASK'),
    stageId,
    config: z.object({
      role: z.enum(ROLES),
      dueDays: z.number().int().min(1).max(365),
      priority: z.enum(PRIORITIES).default('Medium'),
      track: z.string().trim().max(100).default(''),
    }),
  }),
  z.object({
    ...base,
    ruleType: z.literal('ESCALATION'),
    stageId: stageId.nullable().default(null),
    config: z.object({
      trigger: z.enum(['TASK_OVERDUE', 'STAGE_STALLED']),
      days: z.number().int().min(1).max(3650),
      role: z.enum(ROLES),
      priority: z.enum(PRIORITIES).default('High'),
    }),
  }),
]);
export type WorkflowRuleInput = z.infer<typeof workflowRuleSchema>;

const DAY = 86_400_000;
const MAX_ESCALATIONS_PER_RULE = 50;
const isoDay = (time: number) => new Date(time).toISOString().split('T')[0];
const fingerprint = (...parts: string[]) => crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 32);

type Actor = { userId: string; userRole: string };
type AssignableMatter = {
  id: string;
  description: string | null;
  responsibleAttorneyId: string;
  staffAssignments: { userId: string; assignmentRole?: string }[];
};
const ASSIGNABLE = {
  id: true,
  matterNumber: true,
  title: true,
  courtName: true,
  description: true,
  responsibleAttorneyId: true,
  staffAssignments: { select: { userId: true, assignmentRole: true } },
} as const;

export class WorkflowRulesService {
  private static get table() {
    if (!(prisma as any).workflowRule) throw databaseUpdateRequired();
    return prisma.workflowRule;
  }

  static async list(practiceAreaId?: string) {
    return this.table.findMany({
      where: { ruleType: { in: [...WORKFLOW_RULE_TYPES] }, ...(practiceAreaId ? { practiceAreaId } : {}) },
      orderBy: { createdAt: 'asc' },
    });
  }

  /** Rules in force. Before the database update there are none. */
  private static async active(ruleType: string, where: Record<string, any> = {}): Promise<any[]> {
    const table = (prisma as any).workflowRule;
    if (!table) return [];
    try {
      return (await table.findMany({ where: { ruleType, isActive: true, ...where }, orderBy: { createdAt: 'asc' } })) || [];
    } catch (err) {
      if (isMissingStructure(err)) return [];
      throw err;
    }
  }

  private static async checkStages(input: WorkflowRuleInput): Promise<void> {
    const stages = await prisma.workflowStage.findMany({
      where: { practiceAreaId: input.practiceAreaId },
      select: { id: true, stageOrder: true },
    });
    if (stages.length === 0) throw AppError.badRequest('This practice area has no stages.', 'PRACTICE_AREA_NOT_FOUND');
    const order = new Map(stages.map((s) => [s.id, s.stageOrder]));
    if (input.stageId && !order.has(input.stageId)) {
      throw AppError.badRequest('The stage does not belong to this practice area.', 'INVALID_STAGE');
    }
    if (input.ruleType === 'BRANCH') {
      const target = order.get(input.config.targetStageId);
      if (target === undefined) throw AppError.badRequest('The target stage does not belong to this practice area.', 'INVALID_STAGE');
      if (target <= order.get(input.stageId)!) {
        throw AppError.badRequest('A branch leads to a later stage. Going back is always allowed and needs no rule.', 'INVALID_BRANCH');
      }
    }
  }

  static async save(id: string | null, input: WorkflowRuleInput, user: AuthenticatedUser) {
    await this.checkStages(input);
    const before = id ? await this.find(id) : null;
    if (before && before.ruleType !== input.ruleType) {
      throw AppError.badRequest('The kind of a rule cannot be changed. Remove it and add a new one.', 'RULE_TYPE_FIXED');
    }
    const data = {
      practiceAreaId: input.practiceAreaId,
      stageId: input.stageId,
      ruleType: input.ruleType,
      name: input.name,
      config: input.config as any,
      isActive: input.isActive,
      updatedByUserId: user.id,
    };
    const saved = id ? await this.table.update({ where: { id }, data }) : await this.table.create({ data });
    await this.audit(id ? 'WORKFLOW_RULE_UPDATED' : 'WORKFLOW_RULE_CREATED', saved, user, { before, after: saved });
    return saved;
  }

  static async remove(id: string, user: AuthenticatedUser) {
    const rule = await this.find(id);
    await this.table.delete({ where: { id } });
    await this.audit('WORKFLOW_RULE_DELETED', rule, user, { removed: rule });
    return { id };
  }

  private static async find(id: string) {
    const rule = await this.table.findFirst({ where: { id, ruleType: { in: [...WORKFLOW_RULE_TYPES] } } });
    if (!rule) throw AppError.notFound('Workflow rule not found.', 'WORKFLOW_RULE_NOT_FOUND');
    return rule;
  }

  private static audit(action: string, rule: any, user: AuthenticatedUser, details: Record<string, any>) {
    return createAuditLog({
      userId: user.id,
      userRole: user.role,
      action,
      resourceType: 'WORKFLOW_RULE',
      resourceId: rule.id,
      details: JSON.parse(JSON.stringify(details)),
    });
  }

  /** The branch that lets a matter skip from one stage to another, if the firm has set one. */
  static async branchBetween(fromStageId: string, toStageId: string): Promise<{ id: string; name: string } | null> {
    const rules = await this.active('BRANCH', { stageId: fromStageId });
    return rules.find((r) => r.config?.targetStageId === toStageId) || null;
  }

  /**
   * Who gets a task meant for a role: people already on the matter come first. Someone screened from the matter
   * never does. When nobody with the role is available, the responsible attorney gets it.
   */
  private static async assignee(matter: AssignableMatter, role: string): Promise<string> {
    const wanted = role.toLowerCase();
    if (wanted === 'attorney') return matter.responsibleAttorneyId;
    const users = await prisma.user.findMany({
      where: { role: wanted, status: 'Active' },
      select: { id: true, role: true },
      orderBy: { createdAt: 'asc' },
    });
    const allowed = users.filter(
      (u) => u.role === 'super_admin' || MatterService.isUserAuthorizedForMatter(matter as any, { id: u.id, role: u.role } as any)
    );
    const onMatter = allowed.find((u) => matter.staffAssignments.some((s) => s.userId === u.id));
    return (onMatter || allowed[0])?.id || matter.responsibleAttorneyId;
  }

  /** Creates the tasks of the stage a matter has just entered. A task that is still open is not created again. */
  static async createStageTasks(matterId: string, stage: any, actor: Actor): Promise<{ created: string[]; failed: string[] }> {
    const matter = await prisma.matter.findUniqueOrThrow({ where: { id: matterId }, select: ASSIGNABLE });
    const automatic = (Array.isArray(stage.autoTasks) ? stage.autoTasks : []).map((t: any) => ({
      title: String(t.title || ''),
      role: String(t.role || 'paralegal'),
      dueDays: Number(t.dueDays) || 7,
      priority: t.priority || 'High',
      note: `Created automatically when the matter entered "${stage.stageName}".`,
    }));
    const parallel = (await this.active('PARALLEL_TASK', { stageId: stage.id })).map((r) => ({
      title: r.name,
      role: r.config.role,
      dueDays: r.config.dueDays,
      priority: r.config.priority,
      note: `Parallel task${r.config.track ? ` (${r.config.track})` : ''}, created when the matter entered "${stage.stageName}".`,
    }));
    const wanted = [...automatic, ...parallel].filter((t) => t.title);
    if (wanted.length === 0) return { created: [], failed: [] };

    const open = await prisma.task.findMany({
      where: { matterId, title: { in: wanted.map((t) => t.title) }, status: { not: 'Completed' } },
      select: { title: true },
    });
    const existing = new Set(open.map((t) => t.title));
    const created: string[] = [];
    const failed: string[] = [];
    for (const task of wanted) {
      if (existing.has(task.title)) continue;
      existing.add(task.title);
      try {
        await TaskService.createTask(
          {
            matterId,
            title: task.title,
            description: task.note,
            assignedToUserId: await this.assignee(matter, task.role),
            dueDate: addDays(firmDay(), task.dueDays),
            priority: task.priority,
          } as any,
          actor
        );
        created.push(task.title);
      } catch (err) {
        logger.error('Workflow task was not created', { matterId, stage: stage.id, title: task.title, error: String(err) });
        failed.push(task.title);
      }
    }

    if (created.length && automatic.length) {
      const day = addDays(firmDay(), Math.min(...automatic.map((t: any) => t.dueDays)));
      await CalendarService.createEvent(
        {
          matterId,
          title: `${stage.stageName} Milestone`,
          eventType: 'Filing Deadline',
          startTime: firmMoment(day, '09:00').toISOString(),
          endTime: firmMoment(day, '09:30').toISOString(),
          location: matter.courtName || 'Matter Workflow Milestone',
          isCourtAppearance: false,
        },
        actor
      ).catch((err) => logger.error('Workflow milestone was not added to the calendar', { matterId, error: String(err) }));
    }
    return { created, failed };
  }

  /**
   * Checks every escalation rule. Each overdue task or stalled stage is escalated once per rule: the task code is made
   * from the rule and the thing it is about, so a second run (or a second server) finds it already there.
   */
  static async runEscalations(options: { dryRun?: boolean; practiceAreaId?: string; now?: number } = {}) {
    const now = options.now ?? Date.now();
    const rules = await this.active('ESCALATION', options.practiceAreaId ? { practiceAreaId: options.practiceAreaId } : {});
    const results: { ruleId: string; name: string; due: number; created: number; remaining: number }[] = [];

    for (const rule of rules) {
      const due = rule.config.trigger === 'STAGE_STALLED' ? await this.stalled(rule, now) : await this.overdue(rule, now);
      const known = await prisma.task.findMany({ where: { taskCode: { in: due.map((d) => d.code) } }, select: { taskCode: true } });
      const done = new Set(known.map((t) => t.taskCode));
      const fresh = due.filter((d) => !done.has(d.code));
      let created = 0;
      if (!options.dryRun) {
        for (const item of fresh.slice(0, MAX_ESCALATIONS_PER_RULE)) {
          if (await this.escalate(rule, item, now)) created++;
        }
      }
      results.push({ ruleId: rule.id, name: rule.name, due: fresh.length, created, remaining: fresh.length - created });
    }
    return { dryRun: Boolean(options.dryRun), rules: results, created: results.reduce((n, r) => n + r.created, 0) };
  }

  private static matterFilter(rule: any) {
    return {
      practiceAreaId: rule.practiceAreaId,
      status: { notIn: ['Concluded', 'Archived'] },
      ...(rule.stageId ? { currentStageId: rule.stageId } : {}),
    };
  }

  private static async overdue(rule: any, now: number) {
    const tasks = await prisma.task.findMany({
      where: {
        status: { not: 'Completed' },
        // Escalations are not escalated themselves.
        taskCode: { not: { startsWith: 'ESC-' } },
        dueDate: { lte: new Date(addDays(firmDay(now), -rule.config.days)) },
        matter: this.matterFilter(rule),
      },
      select: { id: true, title: true, dueDate: true, matter: { select: ASSIGNABLE }, assignee: { select: { name: true } } },
      orderBy: { dueDate: 'asc' },
    });
    return tasks.map((t) => ({
      code: `ESC-${fingerprint(rule.id, t.id, isoDay(t.dueDate.getTime()))}`,
      matter: t.matter,
      title: `Overdue: ${t.title}`,
      text: `"${t.title}" was due on ${isoDay(t.dueDate.getTime())} and is not completed. It is assigned to ${t.assignee.name}.`,
    }));
  }

  private static async stalled(rule: any, now: number) {
    const matters = await prisma.matter.findMany({
      where: { ...this.matterFilter(rule), currentStageId: rule.stageId || { not: null } },
      select: {
        ...ASSIGNABLE,
        createdAt: true,
        currentStageId: true,
        currentStage: { select: { stageName: true } },
        stageHistories: { orderBy: { transitionedAt: 'desc' }, select: { id: true, toStageId: true, transitionedAt: true } },
      },
    });
    return matters.flatMap((m) => {
      const entry = m.stageHistories.find((h) => h.toStageId === m.currentStageId);
      const since = (entry?.transitionedAt || m.createdAt).getTime();
      const days = Math.floor((now - since) / DAY);
      if (days < rule.config.days) return [];
      return [{
        code: `ESC-${fingerprint(rule.id, m.id, String(m.currentStageId), entry?.id || 'opened')}`,
        matter: m,
        title: `No movement: ${m.currentStage?.stageName}`,
        text: `The matter has been in "${m.currentStage?.stageName}" since ${firmDay(since)} (${days} days).`,
      }];
    });
  }

  private static async escalate(rule: any, item: { code: string; matter: any; title: string; text: string }, now: number): Promise<boolean> {
    const assignedToUserId = await this.assignee(item.matter, rule.config.role);
    try {
      const task = await prisma.task.create({
        data: {
          taskCode: item.code,
          matterId: item.matter.id,
          title: item.title.slice(0, 255),
          description: `${item.text}\nEscalation rule: ${rule.name}`,
          assignedToUserId,
          createdByUserId: rule.updatedByUserId || assignedToUserId,
          dueDate: firmDate(now),
          priority: rule.config.priority,
          status: 'Not Started',
        },
      });
      await createAuditLog({
        action: 'WORKFLOW_ESCALATED',
        resourceType: 'TASK',
        resourceId: task.id,
        details: { ruleId: rule.id, ruleName: rule.name, matterNumber: item.matter.matterNumber, reason: item.text },
      });
      return true;
    } catch (err: any) {
      if (err?.code === 'P2002') return false; // another server escalated it just now
      logger.error('Escalation was not created', { ruleId: rule.id, matterId: item.matter.id, error: String(err) });
      return false;
    }
  }
}

/** Checks the escalation rules once an hour. Turn off with WORKFLOW_ESCALATIONS=false. */
export class EscalationScheduler {
  private static timer: NodeJS.Timeout | null = null;
  private static running = false;

  static start(): void {
    if (process.env.WORKFLOW_ESCALATIONS === 'false' || this.timer) return;
    this.timer = setInterval(() => void this.run(), 60 * 60 * 1000);
    this.timer.unref();
    setTimeout(() => void this.run(), 60_000).unref();
  }

  static stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private static async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const { created } = await WorkflowRulesService.runEscalations();
      if (created) logger.info('Workflow escalations created', { created });
    } catch (err) {
      logger.error('Workflow escalation check failed', { error: String(err) });
    } finally {
      this.running = false;
    }
  }
}

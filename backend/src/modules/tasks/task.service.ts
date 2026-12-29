import { prisma } from '../../config/database.js';
import { screenedMatterConditions } from '../../middleware/matterAccess.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { AppError } from '../../errors/AppError.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { RecordTriggers } from '../documents/events/catalog-record-triggers.js';
import { CreateTaskInput, UpdateTaskInput, UpdateTaskStatusInput } from './task.validation.js';
import { TaskResponse, TaskListQuery } from './task.types.js';

export class TaskService {
  private static async generateTaskCode(): Promise<string> {
    const year = new Date().getFullYear().toString().slice(-2);
    let attempts = 0;
    while (attempts < 10) {
      attempts++;
      const count = await prisma.task.count();
      const sequence = String(count + attempts).padStart(4, '0');
      const candidate = `TSK-${year}-${sequence}`;
      const existing = await prisma.task.findUnique({ where: { taskCode: candidate } });
      if (!existing) return candidate;
    }
    return `TSK-${year}-${Date.now().toString().slice(-4)}`;
  }

  private static formatResponse(task: any): TaskResponse {
    const formatDt = (dt: any) => {
      if (!dt) return null;
      if (typeof dt?.toISOString === 'function') return dt.toISOString();
      return String(dt);
    };

    const formatDateOnly = (dt: any) => {
      if (!dt) return null;
      if (typeof dt?.toISOString === 'function') return dt.toISOString().split('T')[0];
      return String(dt).split('T')[0];
    };

    return {
      id: task.id,
      taskCode: task.taskCode,
      matterId: task.matterId,
      matterNumber: task.matter?.matterNumber || null,
      matterTitle: task.matter?.title || null,
      title: task.title,
      description: task.description || null,
      assignedToUserId: task.assignedToUserId,
      assignedToName: task.assignee?.name || null,
      createdByUserId: task.createdByUserId,
      createdByName: task.creator?.name || null,
      dueDate: formatDateOnly(task.dueDate) || '',
      priority: task.priority,
      status: task.status,
      completedAt: formatDt(task.completedAt),
      reminderSetting: task.reminderSetting || null,
      urcpRuleReference: task.urcpRuleReference || null,
      createdAt: formatDt(task.createdAt) || new Date().toISOString(),
      updatedAt: formatDt(task.updatedAt) || new Date().toISOString(),
    };
  }

  static async getTasks(query: TaskListQuery, currentUser: AuthenticatedUser): Promise<{ tasks: TaskResponse[]; pagination: any }> {
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));
    const skip = (page - 1) * limit;

    const where: any = {};
    const andFilters: any[] = await screenedMatterConditions(currentUser);
    if (query.matterId) where.matterId = query.matterId;
    if (query.restrictToUserId) {
      andFilters.push({
        OR: [
          { assignedToUserId: query.restrictToUserId },
          { createdByUserId: query.restrictToUserId },
        ],
      });
    } else if (query.assignedToUserId) {
      where.assignedToUserId = query.assignedToUserId;
    }
    if (query.status) where.status = query.status;
    if (query.priority) where.priority = query.priority;
    if (query.search) {
      andFilters.push({
        OR: [
          { title: { contains: query.search } },
          { taskCode: { contains: query.search } },
          { description: { contains: query.search } },
        ],
      });
    }
    if (andFilters.length > 0) {
      where.AND = andFilters;
    }

    const [total, records] = await Promise.all([
      prisma.task.count({ where }),
      prisma.task.findMany({
        where,
        skip,
        take: limit,
        // The id breaks ties, so no row is repeated or missed between pages
        orderBy: [{ [query.sortBy || 'dueDate']: query.sortOrder || 'asc' }, { id: 'asc' }],
        include: {
          matter: { select: { id: true, matterNumber: true, title: true } },
          assignee: { select: { id: true, name: true } },
          creator: { select: { id: true, name: true } },
        },
      }),
    ]);

    return {
      tasks: records.map(this.formatResponse),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  static async getTaskByIdOrCode(idOrCode: string, restrictToUserId?: string): Promise<TaskResponse> {
    const task = await prisma.task.findFirst({
      where: {
        OR: [{ id: idOrCode }, { taskCode: idOrCode }],
      },
      include: {
        matter: { select: { id: true, matterNumber: true, title: true } },
        assignee: { select: { id: true, name: true } },
        creator: { select: { id: true, name: true } },
      },
    });

    if (!task) {
      throw AppError.notFound(`Task '${idOrCode}' not found.`, 'TASK_NOT_FOUND');
    }
    if (
      restrictToUserId &&
      task.assignedToUserId !== restrictToUserId &&
      task.createdByUserId !== restrictToUserId
    ) {
      throw AppError.forbidden(
        'You do not have permission to access or modify another staff member\'s task.',
        'TASK_ACCESS_DENIED'
      );
    }
    return this.formatResponse(task);
  }

  static async createTask(
    input: CreateTaskInput,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<TaskResponse> {
    // Validate matter exists by ID or matterNumber
    // Never fall back to another matter: the task would show one client's work under another.
    const matter = await prisma.matter.findFirst({
      where: {
        OR: [
          { id: input.matterId },
          { matterNumber: input.matterId },
        ],
      },
    });

    if (!matter) throw AppError.badRequest('Referenced legal matter was not found.', 'MATTER_NOT_FOUND');

    // Validate assignee exists
    let assignee = await prisma.user.findFirst({
      where: {
        OR: [
          { id: input.assignedToUserId },
          { userCode: input.assignedToUserId },
          { email: input.assignedToUserId },
        ],
      },
    });

    if (!assignee) {
      const legacyMap: Record<string, string> = {
        'usr-1': 'e.heugly@utahslawyers.com',
        'usr-2': 't.bludworth@utahslawyers.com',
        'usr-3': 's.jenkins@utahslawyers.com',
        'usr-4': 'm.vance@utahslawyers.com',
        'usr-5': 'r.adams@utahslawyers.com',
      };
      const mappedEmail = legacyMap[input.assignedToUserId];
      if (mappedEmail) {
        assignee = await prisma.user.findFirst({
          where: {
            OR: [
              { email: mappedEmail },
              { userCode: input.assignedToUserId.replace('usr-', 'usr-demo-') },
            ],
          },
        });
      }
    }

    if (!assignee && matter.responsibleAttorneyId) {
      assignee = await prisma.user.findUnique({ where: { id: matter.responsibleAttorneyId } });
    }
    if (!assignee && context.userId) {
      assignee = await prisma.user.findUnique({ where: { id: context.userId } });
    }
    if (!assignee || assignee.status !== 'Active') {
      throw AppError.badRequest('Assigned staff member is invalid or inactive.', 'INVALID_ASSIGNEE');
    }

    const taskCode = await this.generateTaskCode();

    let created: any;
    let attempts = 0;
    let currentTaskCode = taskCode;
    while (attempts < 5) {
      try {
        created = await prisma.task.create({
          data: {
            taskCode: currentTaskCode,
            matterId: matter.id,
            title: input.title,
            description: input.description,
            assignedToUserId: assignee.id,
            createdByUserId: context.userId,
            dueDate: new Date(input.dueDate),
            priority: input.priority,
            reminderSetting: input.reminderSetting,
            urcpRuleReference: input.urcpRuleReference,
            status: 'Not Started',
          },
          include: {
            matter: { select: { id: true, matterNumber: true, title: true } },
            assignee: { select: { id: true, name: true } },
            creator: { select: { id: true, name: true } },
          },
        });
        break;
      } catch (err: any) {
        if (err.code === 'P2002' && attempts < 4) {
          attempts++;
          currentTaskCode = `TSK-${new Date().getFullYear().toString().slice(-2)}-${Date.now().toString().slice(-4)}${Math.floor(Math.random() * 10)}`;
          continue;
        }
        throw err;
      }
    }

    await createAuditLog({
      userId: context.userId,
      userRole: context.userRole,
      action: 'TASK_CREATED',
      resourceType: 'TASK',
      resourceId: created.id,
      details: { taskCode, title: input.title, matterNumber: matter.matterNumber },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });
    RecordTriggers.taskAdded(created, { id: context.userId, role: context.userRole });

    return this.formatResponse(created);
  }

  static async updateTask(
    id: string,
    input: UpdateTaskInput,
    context: { userId: string; userRole: string; restrictToUserId?: string; ipAddress?: string; userAgent?: string }
  ): Promise<TaskResponse> {
    const existing = await this.getTaskByIdOrCode(id, context.restrictToUserId);

    const data: any = { ...input };
    if (input.assignedToUserId) {
      let assignee = await prisma.user.findFirst({
        where: {
          OR: [
            { id: input.assignedToUserId },
            { userCode: input.assignedToUserId },
            { email: input.assignedToUserId },
          ],
        },
        select: { id: true, status: true },
      });
      if (!assignee) {
        assignee = await prisma.user.findFirst({
          where: {
            userCode: input.assignedToUserId.replace('usr-', 'usr-demo-'),
          },
          select: { id: true, status: true },
        });
      }
      if (!assignee || assignee.status !== 'Active') {
        throw AppError.badRequest('Assigned staff member is invalid or inactive.', 'INVALID_ASSIGNEE');
      }
      data.assignedToUserId = assignee.id;
    }
    if (input.dueDate) data.dueDate = new Date(input.dueDate);
    if (input.status === 'Completed' && existing.status !== 'Completed') {
      data.completedAt = new Date();
    } else if (input.status && input.status !== 'Completed' && existing.status === 'Completed') {
      data.completedAt = null;
    }

    const updated = await prisma.task.update({
      where: { id: existing.id },
      data,
      include: {
        matter: { select: { id: true, matterNumber: true, title: true } },
        assignee: { select: { id: true, name: true } },
        creator: { select: { id: true, name: true } },
      },
    });

    await createAuditLog({
      userId: context.userId,
      userRole: context.userRole,
      action: 'TASK_UPDATED',
      resourceType: 'TASK',
      resourceId: updated.id,
      details: {
        taskCode: updated.taskCode,
        title: updated.title,
        changedFields: Object.keys(data),
        ...(existing.status !== updated.status
          ? { previousStatus: existing.status, newStatus: updated.status }
          : {}),
        ...(existing.assignedToUserId !== updated.assignedToUserId
          ? { previousAssigneeId: existing.assignedToUserId, newAssigneeId: updated.assignedToUserId }
          : {}),
      },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return this.formatResponse(updated);
  }

  static async updateStatus(
    id: string,
    input: UpdateTaskStatusInput,
    context: { userId: string; userRole: string; restrictToUserId?: string; ipAddress?: string; userAgent?: string }
  ): Promise<TaskResponse> {
    const existing = await this.getTaskByIdOrCode(id, context.restrictToUserId);

    const completedAt = input.status === 'Completed' ? new Date() : null;

    const updated = await prisma.task.update({
      where: { id: existing.id },
      data: {
        status: input.status,
        completedAt,
      },
      include: {
        matter: { select: { id: true, matterNumber: true, title: true } },
        assignee: { select: { id: true, name: true } },
        creator: { select: { id: true, name: true } },
      },
    });

    await createAuditLog({
      userId: context.userId,
      userRole: context.userRole,
      action: 'TASK_STATUS_UPDATED',
      resourceType: 'TASK',
      resourceId: updated.id,
      details: { taskCode: updated.taskCode, status: input.status },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return this.formatResponse(updated);
  }

  static async deleteTask(
    id: string,
    context: { userId: string; userRole: string; restrictToUserId?: string; ipAddress?: string; userAgent?: string }
  ): Promise<void> {
    const existing = await this.getTaskByIdOrCode(id, context.restrictToUserId);

    await prisma.task.delete({ where: { id: existing.id } });

    await createAuditLog({
      userId: context.userId,
      userRole: context.userRole,
      action: 'TASK_DELETED',
      resourceType: 'TASK',
      resourceId: existing.id,
      details: { taskCode: existing.taskCode, title: existing.title },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });
  }
}


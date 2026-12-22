import { Router } from 'express';
import { TaskController } from './task.controller.js';
import { PersonalInjuryController } from '../personal-injury/pi.controller.js';
import { requireAuth, requirePermission, requireAnyPermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { guardMatterReference, guardRecordParam } from '../../middleware/matterAccess.js';
import { prisma } from '../../config/database.js';
import {
  createTaskSchema,
  updateTaskSchema,
  updateTaskStatusSchema,
  taskQuerySchema,
} from './task.validation.js';

export const taskRouter = Router();

taskRouter.use(requireAuth, blockDemoFirmDataAccess);
taskRouter.use(guardMatterReference);
taskRouter.param(
  'id',
  guardRecordParam(async (id) =>
    (await prisma.task.findFirst({ where: { OR: [{ id }, { taskCode: id }] }, select: { matterId: true } }))?.matterId
  )
);

taskRouter.get(
  '/',
  requireAnyPermission(['tasks:view_own', 'tasks:view_team']),
  validateRequest({ query: taskQuerySchema }),
  TaskController.getTasks
);

taskRouter.post(
  '/process-reminders',
  requirePermission('tasks:edit'),
  PersonalInjuryController.processScheduledReminders
);

taskRouter.post(
  '/process-overdue',
  requirePermission('tasks:edit'),
  PersonalInjuryController.processOverdueTasks
);

taskRouter.get(
  '/:id',
  requireAnyPermission(['tasks:view_own', 'tasks:view_team']),
  TaskController.getTaskById
);

taskRouter.post(
  '/',
  requirePermission('tasks:create'),
  validateRequest({ body: createTaskSchema }),
  TaskController.createTask
);

taskRouter.put(
  '/:id',
  requirePermission('tasks:edit'),
  validateRequest({ body: updateTaskSchema }),
  TaskController.updateTask
);

taskRouter.patch(
  '/:id/status',
  requirePermission('tasks:edit'),
  validateRequest({ body: updateTaskStatusSchema }),
  TaskController.updateStatus
);

taskRouter.delete(
  '/:id',
  requirePermission('tasks:delete'),
  TaskController.deleteTask
);


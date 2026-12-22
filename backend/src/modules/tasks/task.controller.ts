import { Response, NextFunction } from 'express';
import { TaskService } from './task.service.js';
import { AuthenticatedRequest } from '../auth/auth.types.js';

export class TaskController {
  private static hasTeamScope(user: AuthenticatedRequest['user']): boolean {
    if (!user) return false;
    if (user.role === 'super_admin') return true;
    const perms = Array.isArray(user.permissions) ? user.permissions : [];
    return perms.includes('tasks:view_team');
  }

  static async getTasks(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const restrictToUserId = TaskController.hasTeamScope(req.user) ? undefined : req.user!.id;
      const result = await TaskService.getTasks({
        ...(req.query as any),
        restrictToUserId,
      }, req.user!);
      res.status(200).json({
        success: true,
        data: result.tasks,
        pagination: result.pagination,
      });
    } catch (err) {
      next(err);
    }
  }

  static async getTaskById(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const restrictToUserId = TaskController.hasTeamScope(req.user) ? undefined : req.user!.id;
      const task = await TaskService.getTaskByIdOrCode(req.params.id, restrictToUserId);
      res.status(200).json({
        success: true,
        data: { task },
      });
    } catch (err) {
      next(err);
    }
  }

  static async createTask(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const task = await TaskService.createTask(req.body, {
        userId: req.user!.id,
        userRole: req.user!.role,
        ipAddress: req.ip,
        userAgent: typeof req.get === 'function' ? req.get('user-agent') : undefined,
      });

      res.status(201).json({
        success: true,
        message: `Task record created successfully with code ${task.taskCode}.`,
        data: { task },
      });
    } catch (err) {
      next(err);
    }
  }

  static async updateTask(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const restrictToUserId = TaskController.hasTeamScope(req.user) ? undefined : req.user!.id;
      const task = await TaskService.updateTask(req.params.id, req.body, {
        userId: req.user!.id,
        userRole: req.user!.role,
        restrictToUserId,
        ipAddress: req.ip,
        userAgent: typeof req.get === 'function' ? req.get('user-agent') : undefined,
      });

      res.status(200).json({
        success: true,
        message: `Task '${task.taskCode}' updated successfully.`,
        data: { task },
      });
    } catch (err) {
      next(err);
    }
  }

  static async updateStatus(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const restrictToUserId = TaskController.hasTeamScope(req.user) ? undefined : req.user!.id;
      const task = await TaskService.updateStatus(req.params.id, req.body, {
        userId: req.user!.id,
        userRole: req.user!.role,
        restrictToUserId,
        ipAddress: req.ip,
        userAgent: typeof req.get === 'function' ? req.get('user-agent') : undefined,
      });

      res.status(200).json({
        success: true,
        message: `Task '${task.taskCode}' status changed to '${task.status}'.`,
        data: { task },
      });
    } catch (err) {
      next(err);
    }
  }

  static async deleteTask(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const restrictToUserId = TaskController.hasTeamScope(req.user) ? undefined : req.user!.id;
      await TaskService.deleteTask(req.params.id, {
        userId: req.user!.id,
        userRole: req.user!.role,
        restrictToUserId,
        ipAddress: req.ip,
        userAgent: typeof req.get === 'function' ? req.get('user-agent') : undefined,
      });

      res.status(200).json({
        success: true,
        message: `Task record deleted successfully.`,
      });
    } catch (err) {
      next(err);
    }
  }
}


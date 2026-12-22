import { Response, NextFunction } from 'express';
import { IntakeService } from './intake.service.js';
import { AuthenticatedRequest } from '../auth/auth.types.js';

export class IntakeController {
  static async getIntakes(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await IntakeService.getIntakes(req.query as any, req.user!);
      res.status(200).json({
        success: true,
        data: result.intakes,
        pagination: result.pagination,
      });
    } catch (err) {
      next(err);
    }
  }

  static async getIntakeById(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const intake = await IntakeService.getIntakeByIdOrNumber(req.params.id);
      res.status(200).json({
        success: true,
        data: { intake },
      });
    } catch (err) {
      next(err);
    }
  }

  static async createIntake(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const intake = await IntakeService.createIntake(req.body, {
        userId: req.user!.id,
        userRole: req.user!.role,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(201).json({
        success: true,
        message: `Prospective intake registered with ID ${intake.intakeNumber}.`,
        data: { intake },
      });
    } catch (err) {
      next(err);
    }
  }

  static async updateIntake(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const intake = await IntakeService.updateIntake(req.params.id, req.body, {
        userId: req.user!.id,
        userRole: req.user!.role,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(200).json({
        success: true,
        message: `Intake '${intake.intakeNumber}' updated successfully.`,
        data: { intake },
      });
    } catch (err) {
      next(err);
    }
  }

  static async runConflictCheck(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await IntakeService.runConflictCheck(req.params.id, {
        userId: req.user!.id,
        userRole: req.user!.role,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(200).json({
        success: true,
        message: result.hasConflicts
          ? `Potential Match: Found ${result.matches.length} prospective conflict match(es). Attorney review required.`
          : 'Automated Conflict Search Complete: Zero matches identified across searched categories. Pending reviewer sign-off.',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async getConflictLogs(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const skipScan = req.query?.skipScan === 'true';
      const result = await IntakeService.getConflictLogs(req.params.id, { skipScan });
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async clearConflict(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const intake = await IntakeService.clearConflict(req.params.id, req.body, {
        userId: req.user!.id,
        userRole: req.user!.role,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(200).json({
        success: true,
        message: `Intake conflict status updated to '${intake.conflictStatus}'.`,
        data: { intake },
      });
    } catch (err) {
      next(err);
    }
  }

  static async convertToClient(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await IntakeService.convertToClient(req.params.id, req.body, {
        userId: req.user!.id,
        userName: req.user!.email,
        userRole: req.user!.role,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(201).json({
        success: true,
        message: `Intake successfully converted to new client record '${result.client.clientNumber}'.`,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async convertToMatter(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await IntakeService.convertToMatter(req.params.id, req.body, {
        userId: req.user!.id,
        userName: req.user!.email,
        userRole: req.user!.role,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(201).json({
        success: true,
        message: `Intake successfully converted to new legal matter '${result.matter.matterNumber}'.`,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async linkConversion(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await IntakeService.linkExistingConversion(
        req.params.id,
        req.body,
        {
          userId: req.user!.id,
          userName: req.user!.email,
          userRole: req.user!.role,
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
        }
      );

      res.status(200).json({
        success: true,
        message: `Intake '${result.intakeNumber}' successfully linked to existing client and matter records.`,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }
}


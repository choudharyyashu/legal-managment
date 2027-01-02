import { Response, NextFunction } from 'express';
import { ReportService } from './report.service.js';
import { AuthenticatedRequest } from '../auth/auth.types.js';

export class ReportController {
  static async getDashboardSummary(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const summary = await ReportService.getDashboardSummary(req.user!);
      res.status(200).json({
        success: true,
        data: summary,
      });
    } catch (err) {
      next(err);
    }
  }

  static async getBillingSummary(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const { from, to } = req.query as { from: string; to: string };
      res.status(200).json({ success: true, data: await ReportService.getBillingSummary(from, to, req.user!) });
    } catch (err) {
      next(err);
    }
  }

  static async getArAging(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const ar = await ReportService.getArAging(req.user!);
      res.status(200).json({
        success: true,
        data: ar,
      });
    } catch (err) {
      next(err);
    }
  }

  static async getAuditLogs(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const limit = req.query.limit ? Number(req.query.limit) : 50;
      const logs = await ReportService.getAuditLogs(limit, req.user!);
      res.status(200).json({
        success: true,
        data: logs,
      });
    } catch (err) {
      next(err);
    }
  }
}


/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Appeals Controller
 */

import { Request, Response, NextFunction } from 'express';
import { AppError } from '../../errors/AppError.js';
import { SpecialtyWorkflowsService } from '../specialty/specialty-workflows.service.js';
import { AppealsService } from './appeals.service.js';

export class AppealsController {
  static async getAppealsCase(req: Request, res: Response, next: NextFunction) {
    try {
      const { matterId } = req.params;
      const data = await AppealsService.getAppealsCase(matterId);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async saveAppealsCase(req: Request, res: Response, next: NextFunction) {
    try {
      const { matterId } = req.params;
      const data = await AppealsService.saveAppealsCase(matterId, req.body, (req as any).user);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async calculateDeadlines(req: Request, res: Response, next: NextFunction) {
    try {
      const { orderDate, noticeFilingDate } = req.body || {};
      if (!orderDate || typeof orderDate !== 'string' || Number.isNaN(new Date(orderDate).getTime())) {
        throw AppError.badRequest('A valid orderDate or trigger date (YYYY-MM-DD) is required.', 'INVALID_APPEAL_DATE');
      }
      if (noticeFilingDate && Number.isNaN(new Date(noticeFilingDate).getTime())) {
        throw AppError.badRequest('noticeFilingDate must be a valid date when provided.', 'INVALID_NOTICE_DATE');
      }
      const schedule = SpecialtyWorkflowsService.computeAppellateDeadlines(orderDate, noticeFilingDate);
      res.json({ success: true, data: schedule });
    } catch (error) {
      next(error);
    }
  }
}

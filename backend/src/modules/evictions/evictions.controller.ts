/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Evictions Controller
 */

import { Request, Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../auth/auth.types.js';
import { EvictionsService } from './evictions.service.js';

export class EvictionsController {
  static async getEvictionsCase(req: Request, res: Response, next: NextFunction) {
    try {
      const { matterId } = req.params;
      const data = await EvictionsService.getEvictionsCase(matterId);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async saveEvictionsCase(req: Request, res: Response, next: NextFunction) {
    try {
      const { matterId } = req.params;
      const data = await EvictionsService.saveEvictionsCase(matterId, req.body, (req as any).user);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async reviewClosure(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await EvictionsService.reviewClosure(req.params.matterId, req.body || {}, req.user!, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      res.status(200).json({ success: true, message: 'Closure figures recorded for the closing letter.', data });
    } catch (err) {
      next(err);
    }
  }
}

import { Response, NextFunction } from 'express';
import { TrustService } from './trust.service.js';
import { AuthenticatedRequest } from '../auth/auth.types.js';

export class TrustController {
  static async getLedgers(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await TrustService.getLedgers(req.query as any, req.user!);
      res.status(200).json({
        success: true,
        data: result.ledgers,
        pagination: result.pagination,
      });
    } catch (err) {
      next(err);
    }
  }

  static async getLedgerById(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const ledger = await TrustService.getLedgerByIdOrMatter(req.params.id, req.user!);
      res.status(200).json({
        success: true,
        data: { ledger },
      });
    } catch (err) {
      next(err);
    }
  }

  static async depositToTrust(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await TrustService.depositToTrust(req.body, {
        userId: req.user!.id,
        userRole: req.user!.role,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(201).json({
        success: true,
        message: `IOLTA Trust Deposit of $${result.transaction.amount} recorded successfully.`,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async disburseFromTrust(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await TrustService.disburseFromTrust(req.body, {
        userId: req.user!.id,
        userRole: req.user!.role,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(201).json({
        success: true,
        message: `IOLTA Trust Disbursement of $${result.transaction.amount} recorded successfully.`,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async reverseTransaction(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await TrustService.reverseTransaction(req.params.id, req.body, req.user!, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      res.status(201).json({
        success: true,
        message: `Trust transaction reversed: $${result.transaction.amount.toFixed(2)}.`,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async getTransactions(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await TrustService.getTransactions(req.query as any, req.user!);
      res.status(200).json({
        success: true,
        data: result.transactions,
        transactions: result.transactions,
        pagination: result.pagination,
      });
    } catch (err) {
      next(err);
    }
  }

  static async clearPendingDeposit(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await TrustService.clearPendingDeposit(req.params.id, req.user!, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      res.status(200).json({
        success: true,
        message: 'Pending trust deposit marked cleared and available.',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async markDepositReturned(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await TrustService.markDepositReturned(req.params.id, req.body, req.user!, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      res.status(201).json({
        success: true,
        message: 'Trust deposit marked returned / NSF and reversed in GL.',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }
}


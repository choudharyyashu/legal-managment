import { NextFunction, Response, Router } from 'express';
import { AuthenticatedRequest } from '../auth/auth.types.js';
import { TrustController } from './trust.controller.js';
import { TrustApprovalPolicy } from './trust-approval-policy.js';
import { TrustRequestsService } from './trust-requests.service.js';
import { TrustService } from './trust.service.js';
import { requireAuth, requireRole, requirePermission, requireAnyPermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import {
  approveTrustRequestSchema,
  createTrustBankAccountSchema,
  createTrustDepositSchema,
  createTrustDisbursementSchema,
  createTrustRequestSchema,
  createTrustTransferSchema,
  rejectTrustRequestSchema,
  returnTrustTransactionSchema,
  trustApprovalPolicySchema,
  reverseTrustTransactionSchema,
  trustLedgerQuerySchema,
  updateTrustBankAccountSchema,
} from './trust.validation.js';

export const trustRouter = Router();

trustRouter.use(requireAuth, blockDemoFirmDataAccess);

trustRouter.get(
  '/ledgers',
  requirePermission('trust:view'),
  validateRequest({ query: trustLedgerQuerySchema }),
  TrustController.getLedgers
);

trustRouter.get(
  '/ledgers/:id',
  requirePermission('trust:view'),
  TrustController.getLedgerById
);

trustRouter.post(
  '/deposits',
  requireAnyPermission(['payments:record']),
  validateRequest({ body: createTrustDepositSchema }),
  TrustController.depositToTrust
);

trustRouter.post(
  '/disbursements',
  requireAnyPermission(['invoices:manage', 'payments:record']),
  validateRequest({ body: createTrustDisbursementSchema }),
  TrustController.disburseFromTrust
);

const meta = (req: AuthenticatedRequest) => ({ ipAddress: req.ip, userAgent: req.get('user-agent') });
const handle =
  (status: number, work: (req: AuthenticatedRequest) => Promise<unknown>) =>
  async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.status(status).json({ success: true, data: await work(req) });
    } catch (err) {
      next(err);
    }
  };
const PAYS = requireAnyPermission(['invoices:manage', 'payments:record']);

// Move money between two matters of the same client.
trustRouter.post(
  '/transfers',
  PAYS,
  validateRequest({ body: createTrustTransferSchema }),
  handle(201, (req) => TrustService.transferBetweenMatters(req.body, req.user!, meta(req)))
);

// Second-person approval of payments out of trust.
trustRouter.get('/approval-policy', requirePermission('trust:view'), handle(200, () => TrustApprovalPolicy.get()));
trustRouter.put(
  '/approval-policy',
  requireRole(['super_admin']),
  validateRequest({ body: trustApprovalPolicySchema }),
  handle(200, (req) => TrustApprovalPolicy.set(req.body, req.user!))
);
trustRouter.get('/requests', requirePermission('trust:view'), handle(200, (req) => TrustRequestsService.list(req.query as any, req.user!)));
trustRouter.post(
  '/requests',
  PAYS,
  validateRequest({ body: createTrustRequestSchema }),
  handle(201, (req) => TrustRequestsService.create(req.body, req.user!, meta(req)))
);
trustRouter.post(
  '/requests/:id/approve',
  requirePermission('payments:record'),
  validateRequest({ body: approveTrustRequestSchema }),
  handle(200, (req) => TrustRequestsService.approve(req.params.id, req.body.note, req.user!, meta(req)))
);
trustRouter.post(
  '/requests/:id/reject',
  requirePermission('payments:record'),
  validateRequest({ body: rejectTrustRequestSchema }),
  handle(200, (req) => TrustRequestsService.reject(req.params.id, req.body.note, req.user!, meta(req)))
);
trustRouter.post('/requests/:id/cancel', PAYS, handle(200, (req) => TrustRequestsService.cancel(req.params.id, req.user!, meta(req))));

trustRouter.post(
  '/transactions/:id/reverse',
  requirePermission('payments:record'),
  validateRequest({ body: reverseTrustTransactionSchema }),
  TrustController.reverseTransaction
);

trustRouter.post(
  '/transactions/:id/clear',
  requirePermission('payments:record'),
  TrustController.clearPendingDeposit
);

trustRouter.post(
  '/transactions/:id/return',
  requirePermission('payments:record'),
  validateRequest({ body: returnTrustTransactionSchema }),
  TrustController.markDepositReturned
);

trustRouter.get(
  '/bank-accounts',
  requirePermission('trust:view'),
  handle(200, () => TrustService.listBankAccounts())
);

trustRouter.post(
  '/bank-accounts',
  requireAnyPermission(['payments:record', 'invoices:manage']),
  validateRequest({ body: createTrustBankAccountSchema }),
  handle(201, (req) => TrustService.createBankAccount(req.body, req.user!))
);

trustRouter.patch(
  '/bank-accounts/:id',
  requireAnyPermission(['payments:record', 'invoices:manage']),
  validateRequest({ body: updateTrustBankAccountSchema }),
  handle(200, (req) => TrustService.updateBankAccount(req.params.id, req.body, req.user!))
);

trustRouter.get(
  '/transactions',
  requirePermission('trust:view'),
  TrustController.getTransactions
);


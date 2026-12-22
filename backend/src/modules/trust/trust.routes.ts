import { Router } from 'express';
import { TrustController } from './trust.controller.js';
import { requireAuth, requirePermission, requireAnyPermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import {
  createTrustDepositSchema,
  createTrustDisbursementSchema,
  reverseTrustTransactionSchema,
  trustLedgerQuerySchema,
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

trustRouter.post(
  '/transactions/:id/reverse',
  requirePermission('payments:record'),
  validateRequest({ body: reverseTrustTransactionSchema }),
  TrustController.reverseTransaction
);

trustRouter.get(
  '/transactions',
  requirePermission('trust:view'),
  TrustController.getTransactions
);


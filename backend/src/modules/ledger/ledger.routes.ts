import { Router } from 'express';
import { LedgerController } from './ledger.controller.js';
import { requireAuth, requireAnyPermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { createJournalSchema, createAccountSchema, periodQuerySchema, asOfQuerySchema } from './ledger.validation.js';

export const ledgerRouter = Router();

ledgerRouter.use(requireAuth, blockDemoFirmDataAccess);

ledgerRouter.get(
  '/accounts',
  requireAnyPermission(['operating:view', 'trust:view']),
  LedgerController.getChartOfAccounts
);

ledgerRouter.get(
  '/trial-balance',
  requireAnyPermission(['operating:view', 'trust:view', 'reports:financial_view']),
  validateRequest({ query: asOfQuerySchema }),
  LedgerController.getTrialBalance
);

ledgerRouter.get(
  '/profit-and-loss',
  requireAnyPermission(['operating:view', 'reports:financial_view']),
  validateRequest({ query: periodQuerySchema }),
  LedgerController.getProfitAndLoss
);

ledgerRouter.get(
  '/balance-sheet',
  requireAnyPermission(['operating:view', 'reports:financial_view']),
  validateRequest({ query: asOfQuerySchema }),
  LedgerController.getBalanceSheet
);

ledgerRouter.post(
  '/accounts',
  requireAnyPermission(['invoices:manage', 'payments:record']),
  validateRequest({ body: createAccountSchema }),
  LedgerController.createAccount
);

ledgerRouter.get(
  '/journals',
  requireAnyPermission(['operating:view', 'trust:view']),
  LedgerController.getJournals
);

ledgerRouter.get(
  '/journals/:id',
  requireAnyPermission(['operating:view', 'trust:view']),
  LedgerController.getJournalById
);

ledgerRouter.post(
  '/journals',
  requireAnyPermission(['invoices:manage', 'payments:record']),
  validateRequest({ body: createJournalSchema }),
  LedgerController.createJournal
);


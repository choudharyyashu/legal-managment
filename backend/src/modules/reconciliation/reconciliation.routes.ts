import { Router } from 'express';
import { ReconciliationController } from './reconciliation.controller.js';
import { requireAuth, requireAnyPermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import {
  liveReconciliationQuerySchema,
  submitReconciliationSchema,
  clearanceQuerySchema,
  setClearanceSchema,
  operatingReconciliationQuerySchema,
  saveOperatingDraftSchema,
  finalizeOperatingSchema,
  importBankStatementSchema,
  statementImportsQuerySchema,
} from './reconciliation.validation.js';

export const reconciliationRouter = Router();

reconciliationRouter.use(requireAuth, blockDemoFirmDataAccess);

// =========================================================================
// TRUST THREE-WAY RECONCILIATION ROUTES (ACCOUNT 2100 / 1020 / SUB-LEDGERS)
// =========================================================================

reconciliationRouter.get(
  '/status',
  requireAnyPermission(['trust:view', 'reports:financial_view']),
  validateRequest({ query: liveReconciliationQuerySchema }),
  ReconciliationController.getLiveStatus
);

reconciliationRouter.post(
  '/',
  requireAnyPermission(['payments:record', 'invoices:manage']),
  validateRequest({ body: submitReconciliationSchema }),
  ReconciliationController.submitReconciliation
);

reconciliationRouter.get(
  '/history',
  requireAnyPermission(['trust:view', 'reports:financial_view']),
  ReconciliationController.getHistory
);

reconciliationRouter.get(
  '/clearance',
  requireAnyPermission(['trust:view', 'reports:financial_view']),
  validateRequest({ query: clearanceQuerySchema }),
  ReconciliationController.getClearance
);

reconciliationRouter.put(
  '/clearance',
  requireAnyPermission(['payments:record', 'invoices:manage']),
  validateRequest({ body: setClearanceSchema }),
  ReconciliationController.setClearance
);

// =========================================================================
// OPERATING BANK RECONCILIATION ROUTES (ACCOUNT 1010)
// Strictly segregated from Trust Three-Way Reconciliation
// =========================================================================

reconciliationRouter.get(
  '/operating/status',
  requireAnyPermission(['billing:view', 'reports:financial_view', 'trust:view']),
  validateRequest({ query: operatingReconciliationQuerySchema }),
  ReconciliationController.getOperatingStatus
);

reconciliationRouter.post(
  '/operating/draft',
  requireAnyPermission(['payments:record', 'invoices:manage']),
  validateRequest({ body: saveOperatingDraftSchema }),
  ReconciliationController.saveOperatingDraft
);

reconciliationRouter.post(
  '/operating/finalize',
  requireAnyPermission(['payments:record', 'invoices:manage']),
  validateRequest({ body: finalizeOperatingSchema }),
  ReconciliationController.finalizeOperating
);

reconciliationRouter.get(
  '/operating/history',
  requireAnyPermission(['billing:view', 'reports:financial_view', 'trust:view']),
  ReconciliationController.getOperatingHistory
);

// =========================================================================
// BANK STATEMENT CSV IMPORT & DUPLICATE DETECTION
// =========================================================================

reconciliationRouter.post(
  '/import-statement',
  requireAnyPermission(['payments:record', 'invoices:manage']),
  validateRequest({ body: importBankStatementSchema }),
  ReconciliationController.importBankStatement
);

reconciliationRouter.get(
  '/imports',
  requireAnyPermission(['trust:view', 'billing:view', 'reports:financial_view']),
  validateRequest({ query: statementImportsQuerySchema }),
  ReconciliationController.getStatementImports
);



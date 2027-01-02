import { Router } from 'express';
import { ReportController } from './report.controller.js';
import { requireAuth, requirePermission, requireAnyPermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';

import { validateRequest } from '../../middleware/validate.js';
import { periodQuerySchema } from '../ledger/ledger.validation.js';

export const reportRouter = Router();

reportRouter.use(requireAuth, blockDemoFirmDataAccess);

reportRouter.get(
  '/dashboard',
  requirePermission('dashboard:view'),
  ReportController.getDashboardSummary
);

reportRouter.get(
  '/billing-summary',
  requireAnyPermission(['billing:reports_view', 'reports:financial_view']),
  validateRequest({ query: periodQuerySchema }),
  ReportController.getBillingSummary
);

reportRouter.get(
  '/ar-aging',
  requirePermission('reports:financial_view'),
  ReportController.getArAging
);

reportRouter.get(
  '/audit-logs',
  requirePermission('audit_logs:view'),
  ReportController.getAuditLogs
);


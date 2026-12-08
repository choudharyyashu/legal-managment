import { Router } from 'express';
import { ReportController } from './report.controller.js';
import { requireAuth, requirePermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';

export const reportRouter = Router();

reportRouter.use(requireAuth, blockDemoFirmDataAccess);

reportRouter.get(
  '/dashboard',
  requirePermission('dashboard:view'),
  ReportController.getDashboardSummary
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


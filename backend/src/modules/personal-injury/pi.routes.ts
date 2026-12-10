/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Personal Injury Routes
 */

import { Router } from 'express';
import { requireAuth, requirePermission, requireAnyPermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { PersonalInjuryController } from './pi.controller.js';
import { signAuthorizationSchema } from './pi.validation.js';

export const piRouter = Router();

piRouter.use(requireAuth, blockDemoFirmDataAccess);

piRouter.get('/matters/:matterId/incident', requirePermission('matters:view'), PersonalInjuryController.getIncident);
piRouter.post('/matters/:matterId/incident', requirePermission('matters:edit'), PersonalInjuryController.saveIncident);

piRouter.get('/matters/:matterId/providers', requirePermission('matters:view'), PersonalInjuryController.getProviders);
piRouter.post('/matters/:matterId/providers', requirePermission('matters:edit'), PersonalInjuryController.addProvider);

piRouter.get('/matters/:matterId/insurance', requirePermission('matters:view'), PersonalInjuryController.getInsurance);
piRouter.post('/matters/:matterId/insurance', requirePermission('matters:edit'), PersonalInjuryController.createInsurance);

piRouter.get('/matters/:matterId/demands', requirePermission('matters:view'), PersonalInjuryController.getDemands);
piRouter.post('/matters/:matterId/demands', requirePermission('matters:edit'), PersonalInjuryController.createDemand);

// Liens & Subrogation
piRouter.get('/matters/:matterId/liens', requireAnyPermission(['matters:view', 'billing:overview_view']), PersonalInjuryController.getLiens);
piRouter.post('/matters/:matterId/liens', requirePermission('matters:edit'), PersonalInjuryController.createLien);
piRouter.patch('/matters/:matterId/liens/:lienId', requirePermission('matters:edit'), PersonalInjuryController.updateLien);

// Client Damages, Diagnostics & Wage Loss
piRouter.get('/matters/:matterId/damages', requireAnyPermission(['matters:view', 'billing:overview_view']), PersonalInjuryController.getDamages);
piRouter.post('/matters/:matterId/damages', requirePermission('matters:edit'), PersonalInjuryController.createDamage);
piRouter.delete('/matters/:matterId/damages/:damageId', requirePermission('matters:edit'), PersonalInjuryController.deleteDamage);

// Settlement Calculations & Disbursements
piRouter.get('/matters/:matterId/settlements', requireAnyPermission(['matters:view', 'billing:overview_view', 'trust:view']), PersonalInjuryController.getSettlements);
piRouter.post('/matters/:matterId/settlements', requirePermission('matters:edit'), PersonalInjuryController.createSettlement);
piRouter.post('/matters/:matterId/settlements/:versionId/execute', requireAnyPermission(['payments:record', 'invoices:manage']), PersonalInjuryController.executeSettlement);

// Vendors & Case Vendor Assignments
piRouter.get('/vendors', requirePermission('matters:view'), PersonalInjuryController.getVendors);
piRouter.post('/vendors', requirePermission('matters:edit'), PersonalInjuryController.createVendor);
piRouter.get('/matters/:matterId/vendors', requirePermission('matters:view'), PersonalInjuryController.getVendorAssignments);
piRouter.post('/matters/:matterId/vendors', requirePermission('matters:edit'), PersonalInjuryController.createVendorAssignment);

// Aggregated PI Dashboard Metrics
piRouter.get('/dashboard-metrics', requireAnyPermission(['matters:view', 'dashboard:view']), PersonalInjuryController.getPIDashboardMetrics);

piRouter.post('/records-requests/:id/incomplete', requirePermission('matters:edit'), PersonalInjuryController.markRecordsIncomplete);
piRouter.post('/matters/:matterId/records-requests/:id/incomplete', requirePermission('matters:edit'), PersonalInjuryController.markRecordsIncomplete);

// Medical Authorization Signature Evidence Endpoint
piRouter.post(
  '/matters/:matterId/records-requests/:requestId/sign-authorization',
  requirePermission('matters:edit'),
  validateRequest({ body: signAuthorizationSchema }),
  PersonalInjuryController.signAuthorization
);

// Records Request Status Update (Enforces Authorization Readiness Gate)
piRouter.patch(
  '/matters/:matterId/records-requests/:requestId/status',
  requirePermission('matters:edit'),
  PersonalInjuryController.updateRecordRequestStatus
);

// Matter PI Workflow Tasks & Reminders Inspector
piRouter.get(
  '/matters/:matterId/workflow/tasks',
  requirePermission('matters:view'),
  PersonalInjuryController.getMatterWorkflowTasks
);

piRouter.get(
  '/matters/:matterId/pi-tasks',
  requirePermission('matters:view'),
  PersonalInjuryController.getMatterWorkflowTasks
);

// Scheduled Reminders & Overdue Processing Endpoints
piRouter.post(
  '/tasks/process-reminders',
  requirePermission('tasks:edit'),
  PersonalInjuryController.processScheduledReminders
);

piRouter.post(
  '/tasks/process-overdue',
  requirePermission('tasks:edit'),
  PersonalInjuryController.processOverdueTasks
);

/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Personal Injury Routes
 */

import { NextFunction, Request, Response, Router } from 'express';
import { requireAuth, requirePermission, requireAnyPermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { PersonalInjuryController } from './pi.controller.js';
import { PITreatmentService } from './pi-treatment.service.js';
import { signAuthorizationSchema, updateVendorAssignmentSchema } from './pi.validation.js';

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
piRouter.patch(
  '/matters/:matterId/vendors/:assignmentId',
  requirePermission('matters:edit'),
  validateRequest({ body: updateVendorAssignmentSchema }),
  PersonalInjuryController.updateVendorAssignment
);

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

// Corrections, and the treatment billing register
const reply = (status: number, work: (req: Request) => Promise<any>) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(status).json({ success: true, data: await work(req) });
  } catch (err) {
    next(err);
  }
};
const edit = requirePermission('matters:edit');
const userOf = (req: Request) => (req as any).user;

piRouter.patch('/matters/:matterId/providers/:providerId', edit, reply(200, (req) =>
  PITreatmentService.updateProvider(req.params.matterId, req.params.providerId, req.body, userOf(req))));
piRouter.patch('/matters/:matterId/insurance/:policyId', edit, reply(200, (req) =>
  PITreatmentService.updatePolicy(req.params.matterId, req.params.policyId, req.body, userOf(req))));
piRouter.patch('/matters/:matterId/demands/:demandId', edit, reply(200, (req) =>
  PITreatmentService.updateDemand(req.params.matterId, req.params.demandId, req.body, userOf(req))));
piRouter.patch('/matters/:matterId/damages/:damageId', edit, reply(200, (req) =>
  PITreatmentService.updateDamage(req.params.matterId, req.params.damageId, req.body, userOf(req))));

piRouter.get('/matters/:matterId/treatment-bills', requireAnyPermission(['matters:view', 'billing:overview_view']), reply(200, (req) =>
  PITreatmentService.listBills(req.params.matterId, userOf(req))));
piRouter.post('/matters/:matterId/treatment-bills', edit, reply(201, (req) =>
  PITreatmentService.createBill(req.params.matterId, req.body, userOf(req))));
piRouter.patch('/matters/:matterId/treatment-bills/:billId', edit, reply(200, (req) =>
  PITreatmentService.updateBill(req.params.matterId, req.params.billId, req.body, userOf(req))));
piRouter.post('/matters/:matterId/treatment-bills/:billId/payments', edit, reply(201, (req) =>
  PITreatmentService.addPayment(req.params.matterId, req.params.billId, req.body, userOf(req))));
piRouter.post('/matters/:matterId/treatment-bills/:billId/payments/:paymentId/reverse', edit, reply(201, (req) =>
  PITreatmentService.reversePayment(req.params.matterId, req.params.billId, req.params.paymentId, req.body, userOf(req))));

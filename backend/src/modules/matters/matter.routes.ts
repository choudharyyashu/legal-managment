import { Router } from 'express';
import { MatterController } from './matter.controller.js';
import { PersonalInjuryController } from '../personal-injury/pi.controller.js';
import { relatedPartyRouter } from '../related-parties/related-party.routes.js';
import { requireAuth, requirePermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import {
  createMatterSchema,
  updateMatterSchema,
  updateMatterStatusSchema,
  assignStaffSchema,
  matterQuerySchema,
} from './matter.validation.js';
import { signAuthorizationSchema } from '../personal-injury/pi.validation.js';

export const matterRouter = Router();

// Apply requireAuth and demo firm-data isolation globally across all matter endpoints
matterRouter.use(requireAuth, blockDemoFirmDataAccess);

matterRouter.get(
  '/',
  requirePermission('matters:view'),
  validateRequest({ query: matterQuerySchema }),
  MatterController.getMatters
);

matterRouter.get(
  '/:id',
  requirePermission('matters:view'),
  MatterController.getMatterById
);

matterRouter.get(
  '/:id/overview-panels',
  requirePermission('matters:view'),
  MatterController.getOverviewPanels
);

matterRouter.use('/:matterId/related-parties', relatedPartyRouter);

matterRouter.put(
  '/:id/overview-panels',
  requirePermission('matters:edit'),
  MatterController.saveOverviewPanels
);

matterRouter.post(
  '/',
  requirePermission('matters:create'),
  validateRequest({ body: createMatterSchema }),
  MatterController.createMatter
);

matterRouter.put(
  '/:id',
  requirePermission('matters:edit'),
  validateRequest({ body: updateMatterSchema }),
  MatterController.updateMatter
);

matterRouter.patch(
  '/:id/status',
  requirePermission('matters:edit'),
  validateRequest({ body: updateMatterStatusSchema }),
  MatterController.updateStatus
);

matterRouter.post(
  '/:id/staff',
  requirePermission('matters:edit'),
  validateRequest({ body: assignStaffSchema }),
  MatterController.assignStaff
);

matterRouter.delete(
  '/:id/staff/:userId',
  requirePermission('matters:edit'),
  MatterController.removeStaff
);

// Personal Injury Insurance & Demand Management Sub-Endpoints
matterRouter.get(
  '/:matterId/insurance',
  requirePermission('matters:view'),
  PersonalInjuryController.getInsurance
);

matterRouter.post(
  '/:matterId/insurance',
  requirePermission('matters:edit'),
  PersonalInjuryController.createInsurance
);

matterRouter.get(
  '/:matterId/demands',
  requirePermission('matters:view'),
  PersonalInjuryController.getDemands
);

matterRouter.post(
  '/:matterId/demands',
  requirePermission('matters:edit'),
  PersonalInjuryController.createDemand
);

// Medical Authorization Signature Evidence Endpoint
matterRouter.post(
  '/:matterId/records-requests/:requestId/sign-authorization',
  requirePermission('matters:edit'),
  validateRequest({ body: signAuthorizationSchema }),
  PersonalInjuryController.signAuthorization
);

// Records Request Status Update (Enforces Authorization Readiness Gate)
matterRouter.patch(
  '/:matterId/records-requests/:requestId/status',
  requirePermission('matters:edit'),
  PersonalInjuryController.updateRecordRequestStatus
);

// Matter PI Workflow Tasks & Reminders Inspector
matterRouter.get(
  '/:matterId/workflow/tasks',
  requirePermission('matters:view'),
  PersonalInjuryController.getMatterWorkflowTasks
);

matterRouter.get(
  '/:matterId/pi-tasks',
  requirePermission('matters:view'),
  PersonalInjuryController.getMatterWorkflowTasks
);


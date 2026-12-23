import { Router } from 'express';
import { AutomationController } from './automation.controller.js';
import { z } from 'zod';
import { requireAuth, requirePermission, blockDemoFirmDataAccess } from '../../../middleware/auth.js';
import { validateRequest } from '../../../middleware/validate.js';

const wordingSchema = z.object({
  sections: z.record(z.string().max(100), z.string().max(20000)),
  notes: z.string().max(1000).optional(),
});
const decisionSchema = z.object({ confirm: z.boolean().optional(), notes: z.string().max(1000).optional() });

export const automationRouter = Router();

automationRouter.use(requireAuth, blockDemoFirmDataAccess);

automationRouter.get(
  '/summary',
  requirePermission('documents:view'),
  AutomationController.getSummary
);

automationRouter.get(
  '/',
  requirePermission('documents:view'),
  AutomationController.listAutomations
);

automationRouter.post(
  '/materialize',
  requirePermission('templates:manage'),
  AutomationController.materializeCatalog
);

automationRouter.post(
  '/publish-content',
  requirePermission('templates:manage'),
  AutomationController.publishContent
);

// What the attorney must supply and decide, with the real status of each document
automationRouter.get('/review-package', requirePermission('documents:view'), AutomationController.getReviewPackage);

// Firm wording of one document: read, save as a new version, decide (attorneys only, checked in the service)
automationRouter.get('/:catalogId/wording', requirePermission('documents:view'), AutomationController.getWording);
automationRouter.post(
  '/:catalogId/wording',
  requirePermission('documents:approve'),
  validateRequest({ body: wordingSchema }),
  AutomationController.saveWording
);
automationRouter.post(
  '/:catalogId/wording/:versionId/approve',
  requirePermission('documents:approve'),
  validateRequest({ body: decisionSchema }),
  AutomationController.reviewWording('APPROVE')
);
automationRouter.post(
  '/:catalogId/wording/:versionId/reject',
  requirePermission('documents:approve'),
  validateRequest({ body: decisionSchema }),
  AutomationController.reviewWording('REJECT')
);

automationRouter.get(
  '/:catalogId',
  requirePermission('documents:view'),
  AutomationController.getAutomationById
);

automationRouter.post(
  '/:catalogId/trigger',
  requirePermission('documents:upload'),
  AutomationController.triggerAutomation
);

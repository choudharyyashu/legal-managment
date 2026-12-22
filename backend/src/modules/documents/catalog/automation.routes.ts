import { Router } from 'express';
import { AutomationController } from './automation.controller.js';
import { requireAuth, requirePermission, blockDemoFirmDataAccess } from '../../../middleware/auth.js';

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

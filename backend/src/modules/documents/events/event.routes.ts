/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Event-Driven Auto Draft Routes (Phase 4)
 */

import { Router } from 'express';
import { DocumentEventController } from './event.controller.js';
import { z } from 'zod';
import { requireAuth, requirePermission, blockDemoFirmDataAccess } from '../../../middleware/auth.js';
import { validateRequest } from '../../../middleware/validate.js';

export const documentEventRouter = Router();

documentEventRouter.use(requireAuth, blockDemoFirmDataAccess);

documentEventRouter.get(
  '/catalog',
  requirePermission('documents:view'),
  DocumentEventController.getEventCatalog
);

documentEventRouter.post(
  '/trigger',
  requirePermission('documents:upload'),
  DocumentEventController.triggerEvent
);

// What starts each document on one matter, and recording a step that no saved record proves
documentEventRouter.get('/steps/:matterId', requirePermission('documents:view'), DocumentEventController.listSteps);
documentEventRouter.post(
  '/steps/:matterId',
  requirePermission('documents:upload'),
  validateRequest({ body: z.object({ catalogId: z.string().regex(/^CAT-\d{3}$/i), note: z.string().trim().max(1000).optional() }) }),
  DocumentEventController.recordStep
);

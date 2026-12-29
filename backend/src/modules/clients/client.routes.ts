import { Router } from 'express';
import { ClientController } from './client.controller.js';
import { relatedPartyRouter } from '../related-parties/related-party.routes.js';
import { requireAuth, requirePermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { guardClientParam } from '../../middleware/matterAccess.js';
import { validateRequest } from '../../middleware/validate.js';
import {
  createClientSchema,
  updateClientSchema,
  updateClientStatusSchema,
  clientQuerySchema,
} from './client.validation.js';

export const clientRouter = Router();

// Apply requireAuth and demo firm-data isolation globally across all client endpoints
clientRouter.use(requireAuth, blockDemoFirmDataAccess);
clientRouter.param('id', guardClientParam);
clientRouter.param('clientId', guardClientParam);

clientRouter.get(
  '/',
  requirePermission('clients:view'),
  validateRequest({ query: clientQuerySchema }),
  ClientController.getClients
);

clientRouter.get(
  '/:id',
  requirePermission('clients:view'),
  ClientController.getClientById
);

clientRouter.get(
  '/:id/360',
  requirePermission('clients:view'),
  ClientController.getClient360
);

clientRouter.get(
  '/:id/matters',
  requirePermission('clients:view'),
  ClientController.getClientMatters
);

clientRouter.use('/:clientId/related-parties', relatedPartyRouter);

clientRouter.post(
  '/',
  requirePermission('clients:create'),
  validateRequest({ body: createClientSchema }),
  ClientController.createClient
);

clientRouter.put(
  '/:id',
  requirePermission('clients:edit'),
  validateRequest({ body: updateClientSchema }),
  ClientController.updateClient
);

clientRouter.patch(
  '/:id/status',
  requirePermission('clients:edit'),
  validateRequest({ body: updateClientStatusSchema }),
  ClientController.updateStatus
);


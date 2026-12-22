/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Immigration Routes
 */

import { Router } from 'express';
import { ImmigrationController } from './immigration.controller.js';
import { requireAuth, requirePermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { guardMatterParam } from '../../middleware/matterAccess.js';
import { receipts, parties } from './immigration.service.js';
import { mountEntryRoutes } from '../practice-areas/practice-records.js';

export const immigrationRouter = Router();

// Enforce authentication
immigrationRouter.use(requireAuth, blockDemoFirmDataAccess);
immigrationRouter.param('matterId', guardMatterParam);

immigrationRouter.get('/matter/:matterId', requirePermission('matters:view'), ImmigrationController.getImmigrationCase);
immigrationRouter.post('/matter/:matterId', requirePermission('matters:edit'), ImmigrationController.saveImmigrationCase);

immigrationRouter.get('/matter/:matterId/receipts', requirePermission('matters:view'), ImmigrationController.getReceipts);
immigrationRouter.post('/matter/:matterId/receipts', requirePermission('matters:edit'), ImmigrationController.createReceipt);

immigrationRouter.get('/matter/:matterId/parties', requirePermission('matters:view'), ImmigrationController.getParties);
immigrationRouter.post('/matter/:matterId/parties', requirePermission('matters:edit'), ImmigrationController.createParty);

// Correct or remove a single entry
mountEntryRoutes(immigrationRouter, 'receipts', receipts);
mountEntryRoutes(immigrationRouter, 'parties', parties);

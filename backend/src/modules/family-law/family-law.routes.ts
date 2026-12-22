/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Family Law Routes
 */

import { Router } from 'express';
import { FamilyLawController } from './family-law.controller.js';
import { requireAuth, requirePermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { guardMatterParam } from '../../middleware/matterAccess.js';

export const familyLawRouter = Router();

// Enforce authentication
familyLawRouter.use(requireAuth, blockDemoFirmDataAccess);
familyLawRouter.param('matterId', guardMatterParam);

familyLawRouter.get('/matter/:matterId', requirePermission('matters:view'), FamilyLawController.getFamilyLawCase);
familyLawRouter.post('/matter/:matterId', requirePermission('matters:edit'), FamilyLawController.saveFamilyLawCase);

familyLawRouter.get('/matter/:matterId/orders', requirePermission('matters:view'), FamilyLawController.getOrders);
familyLawRouter.post('/matter/:matterId/orders', requirePermission('matters:edit'), FamilyLawController.createOrder);

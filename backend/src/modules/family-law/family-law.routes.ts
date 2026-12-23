/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Family Law Routes
 */

import { Router } from 'express';
import { FamilyLawController } from './family-law.controller.js';
import { requireAuth, requirePermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { guardMatterParam } from '../../middleware/matterAccess.js';
import { FamilyLawService, familyOrders, propertyItems } from './family-law.service.js';
import { mountEntryRoutes, mountRecordRoutes, mountSummary } from '../practice-areas/practice-records.js';

export const familyLawRouter = Router();

// Enforce authentication
familyLawRouter.use(requireAuth, blockDemoFirmDataAccess);
familyLawRouter.param('matterId', guardMatterParam);

familyLawRouter.get('/matter/:matterId', requirePermission('matters:view'), FamilyLawController.getFamilyLawCase);
familyLawRouter.post('/matter/:matterId', requirePermission('matters:edit'), FamilyLawController.saveFamilyLawCase);

familyLawRouter.get('/matter/:matterId/orders', requirePermission('matters:view'), FamilyLawController.getOrders);
familyLawRouter.post('/matter/:matterId/orders', requirePermission('matters:edit'), FamilyLawController.createOrder);

// Correct or remove a single entry
mountEntryRoutes(familyLawRouter, 'orders', familyOrders);

mountRecordRoutes(familyLawRouter, 'property', propertyItems);
mountSummary(familyLawRouter, 'property-division', (matterId) => FamilyLawService.propertyDivision(matterId));

/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Criminal Routes
 */

import { Router } from 'express';
import { CriminalController } from './criminal.controller.js';
import { requireAuth, requirePermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { guardMatterParam } from '../../middleware/matterAccess.js';
import { charges, discoveryItems, pleaOffers } from './criminal.service.js';
import { mountEntryRoutes, mountRecordRoutes } from '../practice-areas/practice-records.js';

export const criminalRouter = Router();

// Enforce authentication
criminalRouter.use(requireAuth, blockDemoFirmDataAccess);
criminalRouter.param('matterId', guardMatterParam);

criminalRouter.get('/matter/:matterId', requirePermission('matters:view'), CriminalController.getCriminalCase);
criminalRouter.post('/matter/:matterId', requirePermission('matters:edit'), CriminalController.saveCriminalCase);

criminalRouter.get('/matter/:matterId/charges', requirePermission('matters:view'), CriminalController.getCharges);
criminalRouter.post('/matter/:matterId/charges', requirePermission('matters:edit'), CriminalController.createCharge);

// Correct or remove a single entry
mountEntryRoutes(criminalRouter, 'charges', charges);

mountRecordRoutes(criminalRouter, 'plea-offers', pleaOffers);
mountRecordRoutes(criminalRouter, 'rule16-disclosures', discoveryItems);

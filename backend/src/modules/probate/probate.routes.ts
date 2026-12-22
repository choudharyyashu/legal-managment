/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Probate Routes
 */

import { Router } from 'express';
import { ProbateController } from './probate.controller.js';
import { requireAuth, requirePermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { guardMatterParam } from '../../middleware/matterAccess.js';

export const probateRouter = Router();

// Enforce authentication
probateRouter.use(requireAuth, blockDemoFirmDataAccess);
probateRouter.param('matterId', guardMatterParam);

probateRouter.get('/matter/:matterId', requirePermission('matters:view'), ProbateController.getProbateCase);
probateRouter.post('/matter/:matterId', requirePermission('matters:edit'), ProbateController.saveProbateCase);

probateRouter.get('/matter/:matterId/beneficiaries', requirePermission('matters:view'), ProbateController.getBeneficiaries);
probateRouter.post('/matter/:matterId/beneficiaries', requirePermission('matters:edit'), ProbateController.createBeneficiary);

probateRouter.get('/matter/:matterId/assets', requirePermission('matters:view'), ProbateController.getAssets);
probateRouter.post('/matter/:matterId/assets', requirePermission('matters:edit'), ProbateController.createAsset);

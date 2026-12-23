/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Appeals Routes
 */

import { Router } from 'express';
import { AppealsController } from './appeals.controller.js';
import { requireAuth, requirePermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { guardMatterParam } from '../../middleware/matterAccess.js';

export const appealsRouter = Router();

// Enforce authentication
appealsRouter.use(requireAuth, blockDemoFirmDataAccess);
appealsRouter.param('matterId', guardMatterParam);

appealsRouter.get('/matter/:matterId', requirePermission('matters:view'), AppealsController.getAppealsCase);
appealsRouter.post('/matter/:matterId', requirePermission('matters:edit'), AppealsController.saveAppealsCase);
appealsRouter.post('/matter/:matterId/calculate-deadlines', requirePermission('matters:view'), AppealsController.calculateDeadlines);

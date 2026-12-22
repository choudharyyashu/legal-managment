/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Evictions Routes
 */

import { Router } from 'express';
import { EvictionsController } from './evictions.controller.js';
import { requireAuth, requirePermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { guardMatterParam } from '../../middleware/matterAccess.js';

export const evictionsRouter = Router();

// Enforce authentication
evictionsRouter.use(requireAuth, blockDemoFirmDataAccess);
evictionsRouter.param('matterId', guardMatterParam);

evictionsRouter.get('/matter/:matterId', requirePermission('matters:view'), EvictionsController.getEvictionsCase);
evictionsRouter.post('/matter/:matterId', requirePermission('matters:edit'), EvictionsController.saveEvictionsCase);
evictionsRouter.post('/matter/:matterId/closure-review', requirePermission('matters:edit'), EvictionsController.reviewClosure);

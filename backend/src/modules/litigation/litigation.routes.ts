/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Litigation Routes
 */

import { Router } from 'express';
import { LitigationController } from './litigation.controller.js';
import { requireAuth, requirePermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { guardMatterParam } from '../../middleware/matterAccess.js';
import { hearings, discovery, pleadings, trialNotebook } from './litigation.service.js';
import { mountEntryRoutes } from '../practice-areas/practice-records.js';

export const litigationRouter = Router();

// Enforce authentication on all litigation endpoints
litigationRouter.use(requireAuth, blockDemoFirmDataAccess);
litigationRouter.param('matterId', guardMatterParam);

// Case Overview & Record
litigationRouter.get('/matter/:matterId', requirePermission('matters:view'), LitigationController.getLitigationCase);
litigationRouter.post('/matter/:matterId', requirePermission('matters:edit'), LitigationController.saveLitigationCase);

// Hearings
litigationRouter.get('/matter/:matterId/hearings', requirePermission('matters:view'), LitigationController.getHearings);
litigationRouter.post('/matter/:matterId/hearings', requirePermission('matters:edit'), LitigationController.createHearing);

// Discovery
litigationRouter.get('/matter/:matterId/discovery', requirePermission('matters:view'), LitigationController.getDiscovery);
litigationRouter.post('/matter/:matterId/discovery', requirePermission('matters:edit'), LitigationController.createDiscovery);

// Pleadings
litigationRouter.get('/matter/:matterId/pleadings', requirePermission('matters:view'), LitigationController.getPleadings);
litigationRouter.post('/matter/:matterId/pleadings', requirePermission('matters:edit'), LitigationController.createPleading);

// Trial Notebook
litigationRouter.get('/matter/:matterId/trial-notebook', requirePermission('matters:view'), LitigationController.getTrialNotebook);
litigationRouter.post('/matter/:matterId/trial-notebook', requirePermission('matters:edit'), LitigationController.createTrialNotebookItem);

// Correct or remove a single entry
mountEntryRoutes(litigationRouter, 'hearings', hearings);
mountEntryRoutes(litigationRouter, 'discovery', discovery);
mountEntryRoutes(litigationRouter, 'pleadings', pleadings);
mountEntryRoutes(litigationRouter, 'trial-notebook', trialNotebook);

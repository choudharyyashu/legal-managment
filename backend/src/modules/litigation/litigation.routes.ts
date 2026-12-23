/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Litigation Routes
 */

import { Router } from 'express';
import { LitigationController } from './litigation.controller.js';
import { requireAuth, requirePermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { guardMatterParam } from '../../middleware/matterAccess.js';
import { hearings, discovery, judgments, litigationHolds, pleadings, proofMatrix, serviceParties, trialNotebook } from './litigation.service.js';
import { BatesService } from './bates.service.js';
import { handle, mountEntryRoutes, mountRecordRoutes } from '../practice-areas/practice-records.js';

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

// Case assessment and service of process
mountRecordRoutes(litigationRouter, 'proof-matrix', proofMatrix);
mountRecordRoutes(litigationRouter, 'holds', litigationHolds);
mountRecordRoutes(litigationRouter, 'service-parties', serviceParties);
mountRecordRoutes(litigationRouter, 'judgments', judgments);

// Bates numbers of the matter's documents
litigationRouter.get('/matter/:matterId/bates', requirePermission('matters:view'), handle((req) =>
  BatesService.overview(req.params.matterId, (req as any).user)));
litigationRouter.post('/matter/:matterId/bates', requirePermission('matters:edit'), handle((req) =>
  BatesService.assign(req.params.matterId, req.body, (req as any).user), 201));

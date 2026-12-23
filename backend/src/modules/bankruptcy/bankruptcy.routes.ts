/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Bankruptcy Routes
 */

import { Router } from 'express';
import { BankruptcyController } from './bankruptcy.controller.js';
import { requireAuth, requirePermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { guardMatterParam } from '../../middleware/matterAccess.js';
import { BankruptcyService, creditors, schedules, section521Items } from './bankruptcy.service.js';
import { handle, mountEntryRoutes, mountRecordRoutes, mountSummary } from '../practice-areas/practice-records.js';

export const bankruptcyRouter = Router();

// Enforce authentication
bankruptcyRouter.use(requireAuth, blockDemoFirmDataAccess);
bankruptcyRouter.param('matterId', guardMatterParam);

bankruptcyRouter.get('/matter/:matterId', requirePermission('matters:view'), BankruptcyController.getBankruptcyCase);
bankruptcyRouter.post('/matter/:matterId', requirePermission('matters:edit'), BankruptcyController.saveBankruptcyCase);

bankruptcyRouter.get('/matter/:matterId/creditors', requirePermission('matters:view'), BankruptcyController.getCreditors);
bankruptcyRouter.post('/matter/:matterId/creditors', requirePermission('matters:edit'), BankruptcyController.createCreditor);

bankruptcyRouter.get('/matter/:matterId/schedules', requirePermission('matters:view'), BankruptcyController.getSchedules);
bankruptcyRouter.post('/matter/:matterId/schedules', requirePermission('matters:edit'), BankruptcyController.createScheduleItem);

// Correct or remove a single entry
mountEntryRoutes(bankruptcyRouter, 'creditors', creditors);
mountEntryRoutes(bankruptcyRouter, 'schedules', schedules);

mountRecordRoutes(bankruptcyRouter, 'section-521', section521Items);

// One Chapter 13 plan per case
mountSummary(bankruptcyRouter, 'chapter-13-plan', (matterId) => BankruptcyService.getChapter13Plan(matterId));
bankruptcyRouter.put('/matter/:matterId/chapter-13-plan', requirePermission('matters:edit'), handle((req) =>
  BankruptcyService.saveChapter13Plan(req.params.matterId, req.body, (req as any).user)));

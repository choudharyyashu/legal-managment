/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Bankruptcy Routes
 */

import { Router } from 'express';
import { z } from 'zod';
import { BankruptcyController } from './bankruptcy.controller.js';
import { requireAuth, requirePermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { guardMatterParam } from '../../middleware/matterAccess.js';
import { getFormData, saveFormData } from './bankruptcy-form-data.js';
import { BankruptcyService, creditors, schedules, section521Items } from './bankruptcy.service.js';
import { validateRequest } from '../../middleware/validate.js';
import { matrixOf } from '../documents/official-forms/official-forms-package.js';
import { handle, mountEntryRoutes, mountRecordRoutes, mountSummary } from '../practice-areas/practice-records.js';

export const bankruptcyRouter = Router();

const answers = (most: number) => z.record(z.string().max(60), z.string().max(most));
const formDataBody = z.object({ facts: answers(8000).optional(), details: z.record(z.string().max(36), answers(500)).optional() });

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

// Answers the official forms ask for, and the line of each entry
bankruptcyRouter.get('/matter/:matterId/form-data', requirePermission('matters:view'), handle((req) => getFormData(req.params.matterId)));
bankruptcyRouter.put('/matter/:matterId/form-data', requirePermission('matters:edit'), validateRequest({ body: formDataBody }), handle((req) =>
  saveFormData(req.params.matterId, req.body, (req as any).user)));

bankruptcyRouter.get('/matter/:matterId/mailing-matrix', requirePermission('matters:view'), handle((req) => matrixOf(req.params.matterId)));

// One Chapter 13 plan per case
mountSummary(bankruptcyRouter, 'chapter-13-plan', (matterId) => BankruptcyService.getChapter13Plan(matterId));
bankruptcyRouter.put('/matter/:matterId/chapter-13-plan', requirePermission('matters:edit'), handle((req) =>
  BankruptcyService.saveChapter13Plan(req.params.matterId, req.body, (req as any).user)));

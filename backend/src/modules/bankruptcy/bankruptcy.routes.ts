/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Bankruptcy Routes
 */

import { Router } from 'express';
import { BankruptcyController } from './bankruptcy.controller.js';
import { requireAuth, requirePermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { guardMatterParam } from '../../middleware/matterAccess.js';
import { creditors, schedules } from './bankruptcy.service.js';
import { mountEntryRoutes } from '../practice-areas/practice-records.js';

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

import { Router } from 'express';
import { IntakeController } from './intake.controller.js';
import { requireAuth, requirePermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { guardMatterReference, guardRecordParam } from '../../middleware/matterAccess.js';
import { prisma } from '../../config/database.js';
import {
  createIntakeSchema,
  updateIntakeSchema,
  clearConflictSchema,
  convertToIntakeClientSchema,
  convertToIntakeMatterSchema,
  linkConversionSchema,
  intakeQuerySchema,
} from './intake.validation.js';

export const intakeRouter = Router();

intakeRouter.use(requireAuth, blockDemoFirmDataAccess);
intakeRouter.use(guardMatterReference);
intakeRouter.param(
  'id',
  guardRecordParam(async (id) =>
    (await prisma.intake.findFirst({ where: { OR: [{ id }, { intakeNumber: id }] }, select: { convertedMatterId: true } }))
      ?.convertedMatterId
  )
);

intakeRouter.get(
  '/',
  requirePermission('intake:view'),
  validateRequest({ query: intakeQuerySchema }),
  IntakeController.getIntakes
);

intakeRouter.get(
  '/:id',
  requirePermission('intake:view'),
  IntakeController.getIntakeById
);

intakeRouter.post(
  '/',
  requirePermission('intake:create'),
  validateRequest({ body: createIntakeSchema }),
  IntakeController.createIntake
);

intakeRouter.put(
  '/:id',
  requirePermission('intake:create'),
  validateRequest({ body: updateIntakeSchema }),
  IntakeController.updateIntake
);

intakeRouter.post(
  '/:id/conflict-check',
  requirePermission('intake:conflict_review'),
  IntakeController.runConflictCheck
);

intakeRouter.get(
  '/:id/conflict-logs',
  requirePermission('intake:view'),
  IntakeController.getConflictLogs
);

intakeRouter.post(
  '/:id/clear-conflict',
  requirePermission('intake:conflict_review'),
  validateRequest({ body: clearConflictSchema }),
  IntakeController.clearConflict
);

intakeRouter.post(
  '/:id/convert-client',
  requirePermission('clients:create'),
  validateRequest({ body: convertToIntakeClientSchema }),
  IntakeController.convertToClient
);

intakeRouter.post(
  '/:id/convert-matter',
  requirePermission('matters:create'),
  validateRequest({ body: convertToIntakeMatterSchema }),
  IntakeController.convertToMatter
);

intakeRouter.post(
  '/:id/link-conversion',
  requirePermission('clients:create'),
  validateRequest({ body: linkConversionSchema }),
  IntakeController.linkConversion
);


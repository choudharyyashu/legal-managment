import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../../middleware/auth.js';
import { validateRequest } from '../../../middleware/validate.js';
import { AuthenticatedRequest } from '../../auth/auth.types.js';
import { OfficialFormsService } from './official-forms.service.js';

/** Mounted by documentRouter, which requires the sign-in. */
export const officialFormsRouter = Router();

const handle = (status: number, work: (req: Request) => Promise<unknown>) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(status).json({ success: true, data: await work(req) });
  } catch (err) {
    next(err);
  }
};
const userOf = (req: Request) => (req as AuthenticatedRequest).user!;

officialFormsRouter.get('/:matterId', requirePermission('documents:view'), handle(200, (req) => OfficialFormsService.list(req.params.matterId, userOf(req))));
officialFormsRouter.get(
  '/:matterId/:key',
  requirePermission('documents:view'),
  handle(200, (req) => OfficialFormsService.preview(req.params.matterId, req.params.key, userOf(req)))
);
officialFormsRouter.post(
  '/:matterId/:key',
  requirePermission('documents:upload'),
  validateRequest({ body: z.object({ answers: z.record(z.string().max(60), z.string().max(200)).optional() }) }),
  handle(201, (req) =>
    OfficialFormsService.fill({ matterId: req.params.matterId, key: req.params.key, answers: req.body.answers }, userOf(req), {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    })
  )
);

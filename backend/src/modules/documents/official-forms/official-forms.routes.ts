import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../../middleware/auth.js';
import { validateRequest } from '../../../middleware/validate.js';
import { AuthenticatedRequest } from '../../auth/auth.types.js';
import { MatterService } from '../../matters/matter.service.js';
import { makeImmigrationPackage, previewImmigrationPackage, readProfile, reviewImmigrationPackage, saveProfile } from './immigration-package.js';
import { makePackage, previewPackage } from './official-forms-package.js';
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

const areaOf = async (req: Request) => (await MatterService.getMatterByIdOrNumber(req.params.matterId, userOf(req))).practiceAreaId;

officialFormsRouter.get('/:matterId', requirePermission('documents:view'), handle(200, (req) => OfficialFormsService.list(req.params.matterId, userOf(req))));
const contextOf = (req: Request) => ({ ipAddress: req.ip, userAgent: req.headers['user-agent'] });
const list = (value: unknown) => (typeof value === 'string' ? value.split(',').filter(Boolean) : undefined);

// The fixed names are listed before '/:key', which would take them for a form.
// The questionnaire behind the immigration forms.
officialFormsRouter.get('/:matterId/profile', requirePermission('documents:view'), handle(200, (req) => readProfile(req.params.matterId, userOf(req))));
officialFormsRouter.put(
  '/:matterId/profile',
  requirePermission('matters:edit'),
  validateRequest({ body: z.object({ answers: z.record(z.string().max(120), z.string().max(8000)) }) }),
  handle(200, (req) => saveProfile(req.params.matterId, req.body.answers, userOf(req)))
);
// All forms of a case: the program knows which ones a bankruptcy needs; for USCIS the attorney chooses.
officialFormsRouter.get(
  '/:matterId/package',
  requirePermission('documents:view'),
  handle(200, async (req) => ((await areaOf(req)) === 'pa-imm' ? previewImmigrationPackage(req.params.matterId, userOf(req), list(req.query.forms)) : previewPackage(req.params.matterId, userOf(req))))
);
officialFormsRouter.post(
  '/:matterId/package',
  requirePermission('documents:upload'),
  validateRequest({ body: z.object({ forms: z.array(z.string().max(20)).max(20).optional(), exhibits: z.array(z.string().max(36)).max(200).optional() }).optional().default({}) }),
  async (req, res, next) => {
    try {
      const { fileName, zip } = (await areaOf(req)) === 'pa-imm' ? await makeImmigrationPackage(req.params.matterId, req.body || {}, userOf(req), contextOf(req)) : await makePackage(req.params.matterId, userOf(req), contextOf(req));
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName.replace(/[^\w.-]/g, '_')}"`);
      res.send(zip);
    } catch (err) {
      next(err);
    }
  }
);
officialFormsRouter.post('/:matterId/package/review', requirePermission('documents:upload'), handle(201, (req) => reviewImmigrationPackage(req.params.matterId, userOf(req), contextOf(req))));
officialFormsRouter.get(
  '/:matterId/:key',
  requirePermission('documents:view'),
  handle(200, (req) => OfficialFormsService.preview(req.params.matterId, req.params.key, userOf(req)))
);
officialFormsRouter.post(
  '/:matterId/:key',
  requirePermission('documents:upload'),
  validateRequest({ body: z.object({ answers: z.record(z.string().max(120), z.string().max(8000)).optional() }) }),
  handle(201, (req) =>
    OfficialFormsService.fill({ matterId: req.params.matterId, key: req.params.key, answers: req.body.answers }, userOf(req), {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    })
  )
);

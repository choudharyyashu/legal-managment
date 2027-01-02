import { NextFunction, Response, Router } from 'express';
import { requireAuth, requirePermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { AuthenticatedRequest } from '../auth/auth.types.js';
import { ActionContext, PayableService } from './payable.service.js';
import { BillQuery, billQuerySchema, createBillSchema, payBillSchema, voidSchema } from './payable.validation.js';

export const payableRouter = Router();

payableRouter.use(requireAuth, blockDemoFirmDataAccess);

const view = requirePermission('operating:view');
const record = requirePermission('payments:record');

const contextOf = (req: AuthenticatedRequest): ActionContext => ({
  userId: req.user!.id,
  userRole: req.user!.role,
  ipAddress: req.ip,
  userAgent: req.get('user-agent'),
});

const answer =
  (status: number, work: (req: AuthenticatedRequest) => Promise<unknown>) =>
  async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.status(status).json({ success: true, data: await work(req) });
    } catch (err) {
      next(err);
    }
  };

payableRouter.get('/bills', view, validateRequest({ query: billQuerySchema }), answer(200, (req) => PayableService.list(req.query as unknown as BillQuery)));
payableRouter.get('/aging', view, answer(200, () => PayableService.aging()));
payableRouter.post('/bills', record, validateRequest({ body: createBillSchema }), answer(201, (req) => PayableService.create(req.body, contextOf(req))));
payableRouter.post(
  '/bills/:id/payments',
  record,
  validateRequest({ body: payBillSchema }),
  answer(201, (req) => PayableService.recordPayment(req.params.id, req.body, contextOf(req)))
);
payableRouter.post(
  '/bills/:id/payments/:paymentId/void',
  record,
  validateRequest({ body: voidSchema }),
  answer(200, (req) => PayableService.voidPayment(req.params.id, req.params.paymentId, req.body.reason, contextOf(req)))
);
payableRouter.post(
  '/bills/:id/void',
  record,
  validateRequest({ body: voidSchema }),
  answer(200, (req) => PayableService.voidBill(req.params.id, req.body.reason, contextOf(req)))
);

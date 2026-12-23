import { NextFunction, Response, Router } from 'express';
import { AuthenticatedRequest } from '../auth/auth.types.js';
import { BillingController } from './billing.controller.js';
import { requireAuth, requirePermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { guardMatterReference, guardRecordParam, assertMatterAccess } from '../../middleware/matterAccess.js';
import { prisma } from '../../config/database.js';
import {
  createInvoiceSchema,
  updateInvoiceStatusSchema,
  recordPaymentSchema,
  allocatePaymentsSchema,
  invoiceQuerySchema,
} from './billing.validation.js';

export const billingRouter = Router();

billingRouter.use(requireAuth, blockDemoFirmDataAccess);
billingRouter.use(guardMatterReference);

const invoiceMatterId = async (id: string) =>
  (await prisma.invoice.findUnique({ where: { id }, select: { matterId: true } }))?.matterId;
billingRouter.param('id', guardRecordParam(invoiceMatterId));

billingRouter.get(
  '/invoices',
  requirePermission('invoices:view'),
  validateRequest({ query: invoiceQuerySchema }),
  BillingController.getInvoices
);

billingRouter.get(
  '/invoices/:id',
  requirePermission('invoices:view'),
  BillingController.getInvoiceById
);

billingRouter.post(
  '/invoices',
  requirePermission('invoices:create'),
  validateRequest({ body: createInvoiceSchema }),
  BillingController.createInvoice
);

billingRouter.patch(
  '/invoices/:id/status',
  requirePermission('invoices:manage'),
  validateRequest({ body: updateInvoiceStatusSchema }),
  BillingController.updateStatus
);

billingRouter.post(
  '/payments',
  requirePermission('payments:record'),
  validateRequest({ body: recordPaymentSchema }),
  async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    try {
      const matterId = await invoiceMatterId(req.body.invoiceId);
      if (matterId) await assertMatterAccess(matterId, req.user!);
      next();
    } catch (err) {
      next(err);
    }
  },
  BillingController.recordPayment
);

billingRouter.post(
  '/payments/allocate',
  requirePermission('payments:record'),
  validateRequest({ body: allocatePaymentsSchema }),
  async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    try {
      const invoiceIds = Array.from(new Set((req.body.allocations || []).map((a: any) => a.invoiceId))) as string[];
      if (invoiceIds.length > 0) {
        const invoices = await prisma.invoice.findMany({
          where: { id: { in: invoiceIds } },
          select: { id: true, matterId: true },
        });
        for (const inv of invoices) {
          if (inv.matterId) await assertMatterAccess(inv.matterId, req.user!);
        }
      }
      next();
    } catch (err) {
      next(err);
    }
  },
  BillingController.allocatePayments
);

billingRouter.get(
  '/payments',
  requirePermission('payments:view'),
  BillingController.getPayments
);


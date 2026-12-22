/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Communications Routes - Enhanced for Priority 3
 */

import { Router } from 'express';
import { requireAuth, requireAnyPermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { guardMatterReference, guardRecord } from '../../middleware/matterAccess.js';
import { prisma } from '../../config/database.js';
import { CommunicationController } from './communication.controller.js';
import { createCommunicationSchema, ingestCommunicationSchema } from './communication.validation.js';

export const communicationRouter = Router();

// Verified Provider Webhooks (Twilio HMAC-SHA1 X-Twilio-Signature verification; no staff JWT)
communicationRouter.post('/webhooks/twilio/sms', CommunicationController.twilioSmsWebhook);
communicationRouter.post('/webhooks/twilio/voice', CommunicationController.twilioVoiceWebhook);
communicationRouter.post('/webhooks/twilio/status', CommunicationController.twilioStatusWebhook);

communicationRouter.use(requireAuth, blockDemoFirmDataAccess);
communicationRouter.use(guardMatterReference);

// 1. Core communication retrieval & creation
communicationRouter.get(
  '/',
  requireAnyPermission(['communications:view', 'matters:view']),
  CommunicationController.getCommunications
);
communicationRouter.post(
  '/',
  requireAnyPermission(['communications:manage', 'matters:edit']),
  validateRequest({ body: createCommunicationSchema }),
  CommunicationController.createCommunication
);

// 2. Unmatched queues & manual matter matching
communicationRouter.get(
  '/unmatched',
  requireAnyPermission(['communications:view', 'matters:view']),
  CommunicationController.getUnmatchedQueue
);
communicationRouter.post(
  '/unmatched/:id/match',
  requireAnyPermission(['communications:manage', 'matters:edit']),
  CommunicationController.matchCommunication
);

// 3. Provider-independent communication ingestion (Calls, SMS, Outlook Emails)
communicationRouter.post(
  '/ingest',
  requireAnyPermission(['communications:manage', 'matters:edit']),
  validateRequest({ body: ingestCommunicationSchema }),
  CommunicationController.ingestCommunication
);

// 4. Attorney review & billing time tracking
communicationRouter.post(
  '/:id/review-billing',
  guardRecord(async (id) =>
    (await prisma.communication.findUnique({ where: { id }, select: { matterId: true } }))?.matterId
  ),
  requireAnyPermission(['communications:manage', 'invoices:create', 'matters:edit', 'time:log']),
  CommunicationController.reviewAndRecordBilling
);

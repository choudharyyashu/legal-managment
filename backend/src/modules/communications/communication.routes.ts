/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Communications Routes - Enhanced for Priority 3
 */

import { Router } from 'express';
import { requireAuth, requireAnyPermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { CommunicationController } from './communication.controller.js';
import { createCommunicationSchema, ingestCommunicationSchema } from './communication.validation.js';

export const communicationRouter = Router();

// Verified Provider Webhooks (Twilio HMAC-SHA1 X-Twilio-Signature verification; no staff JWT)
communicationRouter.post('/webhooks/twilio/sms', CommunicationController.twilioSmsWebhook);
communicationRouter.post('/webhooks/twilio/voice', CommunicationController.twilioVoiceWebhook);
communicationRouter.post('/webhooks/twilio/status', CommunicationController.twilioStatusWebhook);

communicationRouter.use(requireAuth, blockDemoFirmDataAccess);

// 1. Core communication retrieval & creation
communicationRouter.get('/', CommunicationController.getCommunications);
communicationRouter.post(
  '/',
  validateRequest({ body: createCommunicationSchema }),
  CommunicationController.createCommunication
);

// 2. Unmatched queues & manual matter matching
communicationRouter.get('/unmatched', CommunicationController.getUnmatchedQueue);
communicationRouter.post('/unmatched/:id/match', CommunicationController.matchCommunication);

// 3. Provider-independent communication ingestion (Calls, SMS, Outlook Emails)
communicationRouter.post(
  '/ingest',
  validateRequest({ body: ingestCommunicationSchema }),
  CommunicationController.ingestCommunication
);

// 4. Attorney review & billing time tracking
communicationRouter.post(
  '/:id/review-billing',
  requireAnyPermission(['billing:create', 'matters:edit', 'admin:manage']),
  CommunicationController.reviewAndRecordBilling
);

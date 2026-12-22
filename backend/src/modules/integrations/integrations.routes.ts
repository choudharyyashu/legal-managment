/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * External Integrations Routes (F05)
 */

import { Router } from 'express';
import multer from 'multer';
import { IntegrationsController } from './integrations.controller.js';
import { requireAuth, requireAnyPermission, blockDemoSensitiveMutation } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { guardMatterParam, guardMatterReference, guardRecordParam } from '../../middleware/matterAccess.js';
import { prisma } from '../../config/database.js';
import { providerParamSchema, integrationCredentialsBodySchema } from './integrations.validation.js';

export const integrationsRouter = Router();

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

// External Provider Callback / Webhook Endpoints (HMAC/Secret Verified; no staff JWT)
integrationsRouter.post('/webhooks/m365', IntegrationsController.handleM365Webhook);
integrationsRouter.post('/webhooks/docusign', IntegrationsController.handleDocuSignWebhook);
integrationsRouter.post('/webhooks/lawpay', IntegrationsController.handleLawPayWebhook);
integrationsRouter.get('/oauth/:provider/callback', IntegrationsController.handleOAuthCallback);

// Authenticated Staff Routes
integrationsRouter.use(requireAuth);
integrationsRouter.use(guardMatterReference);
integrationsRouter.param('matterId', guardMatterParam);
integrationsRouter.param('matterNumber', guardMatterParam);
integrationsRouter.param(
  'eventId',
  guardRecordParam(async (id) =>
    (await prisma.calendarEvent.findUnique({ where: { id }, select: { matterId: true } }))?.matterId
  )
);

integrationsRouter.get(
  '/status',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:view', 'settings:view']),
  IntegrationsController.getStatuses
);

integrationsRouter.get(
  '/sync-logs',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:view', 'settings:view']),
  IntegrationsController.getSyncLogs
);

integrationsRouter.get(
  '/oauth/:provider/authorize',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:manage', 'settings:manage']),
  IntegrationsController.startOAuth
);

// M365 / Outlook & SharePoint Sync
integrationsRouter.post(
  '/m365/sync-emails',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:manage', 'communications:manage']),
  IntegrationsController.syncM365Emails
);

integrationsRouter.post(
  '/m365/calendar/sync-upcoming',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:manage', 'calendar:view']),
  IntegrationsController.syncUpcomingCalendar
);

integrationsRouter.post(
  '/dropbox/sync-matter/:matterId',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:manage', 'documents:upload']),
  IntegrationsController.syncDropboxMatterDocuments
);

integrationsRouter.post(
  '/onedrive/sync-matter/:matterId',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:manage', 'documents:upload']),
  IntegrationsController.syncOneDriveMatterDocuments
);

integrationsRouter.post(
  '/m365/send-email',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:manage', 'communications:manage']),
  IntegrationsController.sendM365Email
);

integrationsRouter.post(
  '/m365/subscriptions/ensure',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:manage', 'settings:manage']),
  IntegrationsController.ensureM365WebhookSubscription
);

integrationsRouter.post(
  '/m365/calendar/:eventId/sync',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:manage', 'calendar:view']),
  IntegrationsController.syncM365CalendarEvent
);

integrationsRouter.post(
  '/onedrive/sync-document',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:manage', 'documents:upload']),
  upload.single('file'),
  guardMatterReference,
  IntegrationsController.syncSharePointDocument
);

integrationsRouter.post(
  '/onedrive/personal/upload',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:manage', 'documents:upload']),
  upload.single('file'),
  guardMatterReference,
  IntegrationsController.uploadOneDrivePersonalDocument
);

integrationsRouter.get(
  '/onedrive/personal/files/:matterNumber',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:view', 'documents:view']),
  IntegrationsController.listOneDrivePersonalFiles
);

integrationsRouter.get(
  '/onedrive/personal/download/:itemId',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:view', 'documents:view']),
  IntegrationsController.downloadOneDrivePersonalDocument
);

// Dropbox Business Sync
integrationsRouter.post(
  '/dropbox/sync-document',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:manage', 'documents:upload']),
  upload.single('file'),
  guardMatterReference,
  IntegrationsController.syncDropboxDocument
);

integrationsRouter.get(
  '/dropbox/files/:matterNumber',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:view', 'documents:view']),
  IntegrationsController.listDropboxMatterFiles
);

integrationsRouter.get(
  '/dropbox/download',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:view', 'documents:view']),
  IntegrationsController.downloadDropboxDocument
);

// Timing Activity Import
integrationsRouter.post(
  '/timing/import',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:manage', 'time:log']),
  IntegrationsController.importTimingActivities
);

// Twilio Outbound SMS & Voice Call Dispatch
integrationsRouter.post(
  '/twilio/send-sms',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:manage', 'communications:manage']),
  IntegrationsController.sendTwilioSms
);

integrationsRouter.post(
  '/twilio/call',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:manage', 'communications:manage']),
  IntegrationsController.initiateTwilioCall
);

// CosmoLex Accounting Bridge (Authoritative System of Record)
integrationsRouter.get(
  '/cosmolex/status',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:view', 'cosmolex:view', 'billing:overview_view']),
  IntegrationsController.getCosmolexStatus
);

integrationsRouter.post(
  '/cosmolex/export-batch',
  blockDemoSensitiveMutation,
  requireAnyPermission(['cosmolex:export', 'invoices:manage']),
  IntegrationsController.stageCosmolexBatch
);

integrationsRouter.post(
  '/cosmolex/transmit-batch',
  blockDemoSensitiveMutation,
  requireAnyPermission(['cosmolex:export', 'integrations:manage']),
  IntegrationsController.transmitCosmolexBatch
);

integrationsRouter.get(
  '/cosmolex/reconcile/:matterId',
  blockDemoSensitiveMutation,
  requireAnyPermission(['cosmolex:view', 'trust:view', 'billing:overview_view']),
  IntegrationsController.reconcileCosmolexMatter
);

integrationsRouter.post(
  '/cosmolex/matters/:matterId/sync',
  blockDemoSensitiveMutation,
  requireAnyPermission(['cosmolex:export', 'integrations:manage']),
  IntegrationsController.syncCosmolexMatter
);

// DocuSign, LawPay & JudiciaLink Sandbox Endpoints (Never Production)
integrationsRouter.post(
  '/docusign/sandbox/envelope',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:manage', 'documents:send']),
  upload.single('file'),
  guardMatterReference,
  IntegrationsController.createDocuSignSandboxEnvelope
);

integrationsRouter.get(
  '/docusign/sandbox/envelopes/:envelopeId/status',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:view', 'documents:view']),
  IntegrationsController.getDocuSignEnvelopeStatus
);

integrationsRouter.post(
  '/docusign/sandbox/envelopes/:envelopeId/download',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:manage', 'documents:upload']),
  IntegrationsController.downloadDocuSignSignedDocument
);

integrationsRouter.post(
  '/lawpay/sandbox/charge',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:manage', 'payments:record']),
  IntegrationsController.initiateLawPaySandboxCharge
);

integrationsRouter.post(
  '/lawpay/sandbox/payment-link',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:manage', 'payments:record']),
  IntegrationsController.createLawPaySandboxPaymentLink
);

integrationsRouter.get(
  '/lawpay/sandbox/transactions/:transactionId/status',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:view', 'payments:view']),
  IntegrationsController.getLawPaySandboxTransactionStatus
);

integrationsRouter.post(
  '/judicialink/sandbox/submit',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:manage', 'matters:edit']),
  IntegrationsController.submitJudiciaLinkSandbox
);

// Credential Configuration & Handshake Tests (Strictly Admin/Integrations Manager)
integrationsRouter.post(
  '/:id/test',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:manage', 'settings:manage']),
  validateRequest({ params: providerParamSchema, body: integrationCredentialsBodySchema }),
  IntegrationsController.testConnection
);

integrationsRouter.post(
  '/:id/config',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:manage', 'settings:manage']),
  validateRequest({ params: providerParamSchema, body: integrationCredentialsBodySchema }),
  IntegrationsController.saveConfig
);

integrationsRouter.post(
  '/:id/disconnect',
  blockDemoSensitiveMutation,
  requireAnyPermission(['integrations:manage', 'settings:manage']),
  validateRequest({ params: providerParamSchema }),
  IntegrationsController.disconnect
);

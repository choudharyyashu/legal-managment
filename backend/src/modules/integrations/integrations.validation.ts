import { z } from 'zod';

export const providerParamSchema = z.object({
  id: z.enum([
    'cosmolex',
    'm365',
    'onedrive',
    'dropbox',
    'docusign',
    'lawpay',
    'twilio',
    'judicialink',
    'timing',
  ]),
});

export const integrationCredentialsBodySchema = z
  .object({
    // Twilio
    accountSid: z.string().regex(/^AC[a-f0-9]{32}$/i, 'Invalid Twilio Account SID format').optional().or(z.literal('')),
    authToken: z.string().min(8).max(256).optional().or(z.literal('')),
    phoneNumber: z.string().regex(/^\+?[0-9\s()-]{7,25}$/, 'Invalid phone number format').optional().or(z.literal('')),
    phone: z.string().regex(/^\+?[0-9\s()-]{7,25}$/).optional().or(z.literal('')),

    // M365 / SharePoint
    tenantId: z.string().regex(/^[a-zA-Z0-9.-]{3,128}$/, 'Invalid Azure Tenant ID format').optional().or(z.literal('')),
    clientId: z.string().regex(/^[a-zA-Z0-9-]{6,128}$/, 'Invalid Client ID format').optional().or(z.literal('')),
    clientSecret: z.string().min(4).max(512).optional().or(z.literal('')),
    mailboxEmail: z.string().email().optional().or(z.literal('')),
    webhookSecret: z.string().min(8).max(512).optional().or(z.literal('')),
    siteUrl: z.string().url().optional().or(z.literal('')),
    documentLibrary: z.string().max(255).optional().or(z.literal('')),
    syncCalendar: z.boolean().optional(),
    archiveCourtEmails: z.boolean().optional(),
    enableVersionSync: z.boolean().optional(),

    // Dropbox
    appKey: z.string().max(128).optional().or(z.literal('')),
    appSecret: z.string().max(256).optional().or(z.literal('')),
    accessToken: z.string().max(2048).optional().or(z.literal('')),
    refreshToken: z.string().max(2048).optional().or(z.literal('')),
    rootFolder: z.string().max(512).optional().or(z.literal('')),
    maxUploadGb: z.coerce.string().max(16).optional().or(z.literal('')),

    // DocuSign
    integrationKey: z.string().max(128).optional().or(z.literal('')),
    accountId: z.string().max(128).optional().or(z.literal('')),
    secretKey: z.string().max(4096).optional().or(z.literal('')),
    connectHmacKey: z.string().max(512).optional().or(z.literal('')),
    userId: z.string().max(128).optional().or(z.literal('')),
    enforceSignerAuth: z.boolean().optional(),

    // LawPay
    merchantId: z.string().regex(/^[a-zA-Z0-9_-]{3,128}$/, 'Invalid LawPay Merchant ID format').optional().or(z.literal('')),
    publicKey: z.string().max(256).optional().or(z.literal('')),
    trustAccountId: z.string().max(128).optional().or(z.literal('')),
    operatingAccountId: z.string().max(128).optional().or(z.literal('')),
    trustAccountRouting: z.string().max(255).optional().or(z.literal('')),
    separateProcessingFees: z.boolean().optional(),

    // CosmoLex
    accountNumber: z.string().max(128).optional().or(z.literal('')),
    apiKey: z.string().max(512).optional().or(z.literal('')),
    apiBaseUrl: z.string().url().optional().or(z.literal('')),
    autoSyncLedger: z.boolean().optional(),
    autoSyncInterval: z.enum(['realtime', 'hourly', 'daily']).optional(),

    // JudiciaLink
    firmCode: z.string().max(128).optional().or(z.literal('')),
    stageUrl: z.string().url().optional().or(z.literal('')),
    courtDistrict: z.string().max(128).optional().or(z.literal('')),

    // Timing
    apiToken: z.string().max(512).optional().or(z.literal('')),
    teamId: z.string().max(128).optional().or(z.literal('')),

    // Shared
    environment: z.enum(['production', 'sandbox', 'demo', 'stage']).optional(),
  })
  .strict();

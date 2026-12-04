import { z } from 'zod';

const phoneOrEmailRegex = /^(\+?[0-9().\-\s]{7,25}|[^\s@]+@[^\s@]+\.[^\s@]+)$/;

export const createCommunicationSchema = z.object({
  subject: z.string().trim().min(1, 'Subject line is required').max(300),
  type: z
    .enum(['Email', 'Phone', 'SMS', 'Voicemail', 'In-Person', 'Letter', 'Portal'])
    .optional(),
  direction: z.enum(['INBOUND', 'OUTBOUND', 'Inbound', 'Outbound']).optional(),
  sender: z.string().trim().max(255).optional(),
  recipient: z.string().trim().max(255).optional(),
  summary: z.string().max(10000).optional(),
  clientId: z.string().trim().min(1).max(100).optional().nullable(),
  matterId: z.string().trim().min(1).max(100).optional().nullable(),
  date: z.union([z.string().min(1), z.date()]).optional(),
  durationMinutes: z.number().int().min(0).max(1440).optional().nullable(),
  status: z.string().trim().max(50).optional(),
  sourceIdentifier: z.string().trim().max(255).optional().nullable(),
});

export const ingestCommunicationSchema = z
  .object({
    // IPHONE_SYNC / Apple Messages sync is intentionally excluded and rejected.
    channel: z.enum(['PHONE_CALL', 'SMS', 'OUTLOOK_EMAIL', 'VOIP'], {
      errorMap: () => ({
        message: 'channel must be one of PHONE_CALL, SMS, OUTLOOK_EMAIL, or VOIP (IPHONE_SYNC is not supported).',
      }),
    }),
    direction: z.enum(['INBOUND', 'OUTBOUND']),
    senderIdentifier: z
      .string()
      .trim()
      .min(1, 'senderIdentifier is required')
      .max(255)
      .refine((val) => phoneOrEmailRegex.test(val), {
        message: 'senderIdentifier must be a valid phone number or email address.',
      }),
    senderName: z.string().trim().max(200).optional(),
    recipientIdentifier: z
      .string()
      .trim()
      .min(1, 'recipientIdentifier is required')
      .max(255)
      .refine((val) => phoneOrEmailRegex.test(val), {
        message: 'recipientIdentifier must be a valid phone number or email address.',
      }),
    recipientName: z.string().trim().max(200).optional(),
    subject: z.string().trim().max(300).optional(),
    content: z.string().trim().min(1, 'content is required').max(20000),
    timestamp: z.union([z.string().min(1), z.date()]).optional(),
    durationSeconds: z.number().int().min(0).max(86400).optional(),
    providerMessageId: z.string().trim().max(255).optional(),
    initialStatus: z.string().trim().max(50).optional(),
    rawMetadata: z.record(z.unknown()).optional(),
    suggestedMatterId: z.string().trim().min(1).max(100).optional(),
    suggestedClientId: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

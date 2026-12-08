import { z } from 'zod';

export const portalLoginSchema = z.object({
  email: z.string().email('Valid email address is required'),
  accessCode: z.string().min(6, 'Portal password/access code must be at least 6 characters'),
});

export const portalForgotPasswordSchema = z.object({
  email: z.string().email('Valid email address is required'),
});

export const portalResetPasswordSchema = z.object({
  token: z.string().min(10, 'Valid reset token is required'),
  newAccessCode: z.string().min(6, 'New portal password/access code must be at least 6 characters'),
});

export const portalSetCredentialSchema = z.object({
  accessCode: z.string().min(6, 'Portal password/access code must be at least 6 characters'),
});

export const portalMessageSchema = z.object({
  body: z.string().trim().min(1, 'Message body cannot be empty').max(5000, 'Message too long'),
});

export const portalSignDocumentSchema = z.object({
  documentId: z.string().uuid().optional(),
  signerName: z.string().trim().min(2, 'Signer legal name is required').max(200),
  signatureImageBase64: z.string().optional(),
});

export const portalUploadMetadataSchema = z.object({
  title: z.string().trim().min(1).max(255).optional(),
  category: z.string().trim().max(100).optional(),
  fileSizeBytes: z.coerce.number().int().nonnegative().optional(),
});

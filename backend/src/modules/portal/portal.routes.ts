import { Router, Response, NextFunction } from 'express';
import path from 'path';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { prisma } from '../../config/database.js';
import { ClientPortalController } from './portal.controller.js';
import { PortalCredentialService } from './portal-credential.service.js';
import { TokenService } from '../auth/token.service.js';
import { AuthenticatedRequest } from '../auth/auth.types.js';
import { AppError } from '../../errors/AppError.js';
import { requireAuth, requirePermission, blockDemoSensitiveMutation } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import {
  portalLoginSchema,
  portalForgotPasswordSchema,
  portalResetPasswordSchema,
  portalSetCredentialSchema,
  portalMessageSchema,
  portalSignDocumentSchema,
  portalUploadMetadataSchema,
} from './portal.validation.js';

const router = Router();

const ALLOWED_PORTAL_EXTENSIONS = new Set(['.pdf', '.doc', '.docx', '.png', '.jpg', '.jpeg', '.txt']);

const portalUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_PORTAL_EXTENSIONS.has(ext)) {
      cb(
        AppError.badRequest(
          'Unsupported file type. Allowed formats: PDF, DOC, DOCX, PNG, JPG, TXT.',
          'UNSUPPORTED_PORTAL_FILE_TYPE'
        ) as any
      );
      return;
    }
    cb(null, true);
  },
});

const portalLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_PORTAL_ATTEMPTS',
      message: 'Too many client portal login attempts. Please try again in 15 minutes.',
    },
  },
});

const portalResetLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_RESET_REQUESTS',
      message: 'Too many portal reset requests. Please try again later.',
    },
  },
});

/**
 * Client Portal Auth Middleware
 * Validates JWT token, enforces role: 'client', and checks live DB client status & portalAccessEnabled.
 */
export async function requireClientPortalAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    let token: string | undefined;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.split(' ')[1];
    } else if (req.cookies && req.cookies.portalAccessToken) {
      token = req.cookies.portalAccessToken;
    }

    if (!token) {
      throw AppError.unauthorized('Client portal session missing or expired. Please sign in.', 'PORTAL_TOKEN_MISSING');
    }

    const payload = await TokenService.verifyAccessToken(token);

    if (payload.role !== 'client') {
      throw AppError.forbidden(
        'Access denied. Staff credentials cannot be used on client portal routes.',
        'CLIENT_ROLE_REQUIRED'
      );
    }

    const liveClient = await prisma.client.findUnique({
      where: { id: payload.userId },
      select: { id: true, status: true, portalAccessEnabled: true, email: true, clientNumber: true },
    });

    if (!liveClient || liveClient.status !== 'Active') {
      throw AppError.unauthorized('Client portal account is inactive or no longer exists.', 'CLIENT_INACTIVE');
    }

    if (!liveClient.portalAccessEnabled) {
      throw AppError.forbidden('Client portal access has been disabled for your account.', 'PORTAL_ACCESS_DISABLED');
    }

    // Setting a new password ends every session opened with the old one.
    // Sessions from before this check carry no version (1), so their start time is compared instead.
    const version = await PortalCredentialService.credentialVersion(liveClient.id);
    const startedAt = Number((payload as any).iat || 0) * 1000;
    const isCurrent = (payload.tokenVersion ?? 1) > 1 ? payload.tokenVersion === version : startedAt + 1000 > version;
    if (!isCurrent) {
      throw AppError.unauthorized('Your portal password was changed. Please sign in again.', 'PORTAL_SESSION_ENDED');
    }

    req.user = {
      id: liveClient.id,
      userCode: liveClient.clientNumber,
      email: liveClient.email,
      role: 'client',
      permissions: payload.permissions || ['portal:read'],
    };

    next();
  } catch (err) {
    next(err);
  }
}

// Public Firm Branding Metadata (read from firm_settings DB table)
router.get('/branding', ClientPortalController.getBranding);

// Public Portal Auth Routes (Rate-limited & Zod-validated)
router.post('/auth/login', portalLoginLimiter, validateRequest({ body: portalLoginSchema }), ClientPortalController.login);
router.post(
  '/auth/forgot-password',
  portalResetLimiter,
  validateRequest({ body: portalForgotPasswordSchema }),
  ClientPortalController.forgotPassword
);
router.post(
  '/auth/reset-password',
  portalResetLimiter,
  validateRequest({ body: portalResetPasswordSchema }),
  ClientPortalController.resetPassword
);
router.post('/auth/logout', ClientPortalController.logout as any);

// Staff-Protected Client Portal Credential Provisioning
router.post(
  '/admin/clients/:clientId/credentials',
  requireAuth,
  blockDemoSensitiveMutation,
  requirePermission('clients:edit'),
  validateRequest({ body: portalSetCredentialSchema }),
  ClientPortalController.setClientCredential as any
);

// Protected Client Portal Routes
router.use(requireClientPortalAuth as any);

router.get('/auth/me', ClientPortalController.getMe as any);
router.get('/matters', ClientPortalController.getMatters as any);
router.get('/matters/:matterId', ClientPortalController.getMatterDetail as any);
router.get('/matters/:matterId/documents', ClientPortalController.getMatterDocuments as any);
router.get('/matters/:matterId/document-requests', ClientPortalController.getMatterDocumentRequests as any);
router.post(
  '/matters/:matterId/documents/upload',
  portalUpload.single('file'),
  validateRequest({ body: portalUploadMetadataSchema }),
  ClientPortalController.uploadDocument as any
);
router.get('/matters/:matterId/documents/:documentId/download', ClientPortalController.downloadDocument as any);
router.get('/matters/:matterId/messages', ClientPortalController.getMatterMessages as any);
router.post(
  '/matters/:matterId/messages',
  validateRequest({ body: portalMessageSchema }),
  ClientPortalController.sendMatterMessage as any
);
router.post(
  '/documents/:documentId/sign',
  validateRequest({ body: portalSignDocumentSchema }),
  ClientPortalController.signDocument as any
);
router.get('/invoices', ClientPortalController.getInvoices as any);
router.get('/payments', ClientPortalController.getPayments as any);

export default router;

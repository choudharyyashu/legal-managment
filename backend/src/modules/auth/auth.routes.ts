import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { AuthController } from './auth.controller.js';
import { validateRequest } from '../../middleware/validate.js';
import { requireAuth } from '../../middleware/auth.js';
import {
  loginSchema,
  refreshTokenSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  acceptInvitationSchema,
  mfaTokenSchema,
  mfaLoginSchema,
  mfaDisableSchema,
} from './auth.validation.js';

export const authRouter = Router();

// Strict login rate limiter: max 10 attempts per 15 minutes per IP
const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many authentication attempts from this IP address. Please try again after 15 minutes.',
    },
  },
});

// Authenticator step of the sign-in. Each account also has its own limit of five codes, see MfaService.
const mfaRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many authentication attempts from this IP address. Please try again after 15 minutes.',
    },
  },
});

// Password reset request limiter: max 5 requests per hour
const forgotPasswordLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many password reset requests from this IP. Please try again later.',
    },
  },
});

// Single-use invitation limiter: max 10 attempts per 15 minutes per IP
export const invitationRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many invitation attempts from this IP address. Please try again later.',
    },
  },
});

// Authentication Endpoints
authRouter.post('/login', loginRateLimiter, validateRequest({ body: loginSchema }), AuthController.login);
authRouter.post('/mfa/login', mfaRateLimiter, validateRequest({ body: mfaLoginSchema }), AuthController.mfaLogin);
authRouter.post('/mfa/enroll', mfaRateLimiter, validateRequest({ body: mfaTokenSchema }), AuthController.mfaEnroll);
authRouter.post('/mfa/enroll/confirm', mfaRateLimiter, validateRequest({ body: mfaLoginSchema }), AuthController.mfaEnrollConfirm);
authRouter.post('/refresh', validateRequest({ body: refreshTokenSchema }), AuthController.refresh);
authRouter.post('/logout', AuthController.logout);
authRouter.get('/me', requireAuth, AuthController.me);
authRouter.get('/mfa/status', requireAuth, AuthController.getMfaStatus);
authRouter.post('/mfa/setup', requireAuth, AuthController.setupMfa);
authRouter.post('/mfa/verify-enable', requireAuth, AuthController.verifyEnableMfa);
authRouter.post('/mfa/disable', requireAuth, validateRequest({ body: mfaDisableSchema }), AuthController.disableMfa);
authRouter.post(
  '/forgot-password',
  forgotPasswordLimiter,
  validateRequest({ body: forgotPasswordSchema }),
  AuthController.forgotPassword
);
authRouter.post(
  '/reset-password',
  forgotPasswordLimiter,
  validateRequest({ body: resetPasswordSchema }),
  AuthController.resetPassword
);
authRouter.get('/invitations/validate', invitationRateLimiter, AuthController.validateInvitation);
authRouter.post(
  '/invitations/accept',
  invitationRateLimiter,
  validateRequest({ body: acceptInvitationSchema }),
  AuthController.acceptInvitation
);


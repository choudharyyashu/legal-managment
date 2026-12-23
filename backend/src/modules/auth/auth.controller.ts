import { Request, Response, NextFunction } from 'express';
import { AuthService } from './auth.service.js';
import { TokenService } from './token.service.js';
import { InvitationService } from './invitation.service.js';
import { MfaService } from './mfa.service.js';
import { AuthenticatedRequest, LoginResult } from './auth.types.js';
import { config } from '../../config/env.js';

export class AuthController {
  private static setRefreshTokenCookie(res: Response, token: string): void {
    res.cookie('refreshToken', token, {
      httpOnly: true,
      secure: config.nodeEnv === 'production',
      sameSite: 'strict',
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
      path: '/',
    });
  }

  static async login(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await AuthService.login(req.body, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      if ('mfaToken' in result) {
        res.status(200).json({ success: true, data: result });
        return;
      }
      AuthController.sendSession(res, result);
    } catch (err) {
      next(err);
    }
  }

  private static sendSession(res: Response, result: LoginResult): void {
    AuthController.setRefreshTokenCookie(res, result.refreshToken);
    res.status(200).json({
      success: true,
      data: {
        user: result.user,
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        permissions: result.permissions,
      },
    });
  }

  /** POST /auth/mfa/login: second step of a sign-in */
  static async mfaLogin(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await AuthService.completeMfaLogin(req.body.mfaToken, req.body.code, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      AuthController.sendSession(res, result);
    } catch (err) {
      next(err);
    }
  }

  /** POST /auth/mfa/enroll: the key for an account that must set up its authenticator before the first session */
  static async mfaEnroll(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await AuthService.startMfaEnrollment(req.body.mfaToken);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  /** POST /auth/mfa/enroll/confirm */
  static async mfaEnrollConfirm(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await AuthService.completeMfaEnrollment(req.body.mfaToken, req.body.code, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      AuthController.sendSession(res, result);
    } catch (err) {
      next(err);
    }
  }

  static async refresh(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const token = req.cookies?.refreshToken || req.body?.refreshToken;

      const result = await AuthService.refresh(token, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      AuthController.setRefreshTokenCookie(res, result.refreshToken);

      res.status(200).json({
        success: true,
        data: {
          user: result.user,
          accessToken: result.accessToken,
          refreshToken: result.refreshToken,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  static async logout(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const token = req.cookies?.refreshToken || req.body?.refreshToken;
      const authHeader = req.headers.authorization;
      const accessToken =
        authHeader && authHeader.startsWith('Bearer ')
          ? authHeader.split(' ')[1]
          : req.cookies?.accessToken;

      let resolvedUserId = req.user?.id;
      if (accessToken) {
        try {
          const decoded = await TokenService.verifyAccessToken(accessToken);
          resolvedUserId = resolvedUserId || decoded.userId;
        } catch {
          // Even if expired/invalid, still attempt revocation
        }
        await TokenService.revoke(accessToken, 15 * 60 * 1000, {
          tokenType: 'access',
          userId: resolvedUserId || null,
        }).catch(() => {});
      }

      await AuthService.logout(token, {
        userId: resolvedUserId,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.clearCookie('refreshToken', {
        httpOnly: true,
        secure: config.nodeEnv === 'production',
        sameSite: 'strict',
        path: '/',
      });

      res.status(200).json({
        success: true,
        message: 'Successfully logged out.',
      });
    } catch (err) {
      next(err);
    }
  }

  static async me(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = await AuthService.getCurrentUser(req.user!.id);
      res.status(200).json({
        success: true,
        data: { user },
      });
    } catch (err) {
      next(err);
    }
  }

  static async forgotPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await AuthService.forgotPassword(req.body.email, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async resetPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await AuthService.resetPassword(req.body, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(200).json({
        success: true,
        message: result.message,
      });
    } catch (err) {
      next(err);
    }
  }

  static async validateInvitation(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const token = String(req.query.token || '');
      const result = await InvitationService.validateInvitation(token);
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async acceptInvitation(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await InvitationService.acceptInvitation(req.body.token, req.body.newPassword, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      res.status(200).json({
        success: true,
        message: result.message,
      });
    } catch (err) {
      next(err);
    }
  }

  static async getMfaStatus(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await MfaService.getStatus(req.user!.id);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async setupMfa(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await MfaService.initiateSetup(req.user!.id);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async verifyEnableMfa(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const code = String(req.body?.code || '');
      const data = await MfaService.verifyAndEnable(req.user!.id, code, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async disableMfa(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await MfaService.disable(req.user!.id, req.body.code, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}


import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { PasswordService } from './password.service.js';
import { TokenService, MfaPurpose } from './token.service.js';
import { MfaService } from './mfa.service.js';
import { BrandingService } from '../settings/branding.service.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { MailerService } from '../../utils/mailer.js';
import { LoginInput, ResetPasswordInput } from './auth.validation.js';
import { LoginResult, MfaChallenge, SafeUser } from './auth.types.js';
import { config } from '../../config/env.js';
import { invalidateAuthUserCache } from '../../utils/authCache.js';

const WITH_PERMISSIONS = {
  roleRel: { include: { permissions: { select: { permissionKey: true } } } },
} as const;

export class AuthService {
  /**
   * Strips sensitive properties from user object to create a SafeUser
   */
  public static toSafeUser(user: any, permissions: string[] = []): SafeUser {
    return {
      id: user.id,
      userCode: user.userCode,
      name: user.name,
      email: user.email,
      phone: user.phone || null,
      role: user.role,
      title: user.title || null,
      initials: user.initials,
      department: user.department || null,
      billingRate: typeof user.billingRate === 'object' && user.billingRate !== null
        ? Number(user.billingRate.toString())
        : Number(user.billingRate || 0),
      status: user.status,
      mfaEnabled: user.mfaEnabled,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      permissions,
    };
  }

  /**
   * Helper to retrieve all permission keys for a given role from the database
   */
  public static async getRolePermissions(roleId: string): Promise<string[]> {
    const roleRecord = await prisma.role.findUnique({
      where: { id: roleId },
      include: {
        permissions: {
          select: { permissionKey: true },
        },
      },
    });
    return roleRecord?.permissions.map((p) => p.permissionKey) || [];
  }

  /**
   * Checks email and password. Accounts with an authenticator get a challenge instead of a session.
   */
  static async login(
    input: LoginInput,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<LoginResult | MfaChallenge> {
    const normalizedEmail = input.email.trim().toLowerCase();

    // 1. Fetch user by email including role relations
    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: {
        roleRel: {
          include: {
            permissions: {
              select: { permissionKey: true },
            },
          },
        },
      },
    });

    if (!user) {
      // Constant-time mitigation against user enumeration timing side-channels
      await PasswordService.verify(input.password, '$2b$12$invalidhashplaceholder000000000000000000000000000000').catch(() => false);
      await createAuditLog({
        action: 'USER_LOGIN_FAILED',
        resourceType: 'AUTH',
        details: { email: normalizedEmail, reason: 'USER_NOT_FOUND' },
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      });
      throw AppError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    // 2. Verify password hash BEFORE exposing account deactivation state
    const isPasswordValid = await PasswordService.verify(input.password, user.passwordHash);
    if (!isPasswordValid) {
      await createAuditLog({
        userId: user.id,
        userName: user.name,
        userRole: user.role,
        action: 'USER_LOGIN_FAILED',
        resourceType: 'AUTH',
        resourceId: user.id,
        details: { email: normalizedEmail, reason: 'INVALID_PASSWORD' },
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      });
      throw AppError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    // 3. Check account status (only after password verified)
    if (user.status !== 'Active') {
      await createAuditLog({
        userId: user.id,
        userName: user.name,
        userRole: user.role,
        action: 'USER_LOGIN_BLOCKED',
        resourceType: 'AUTH',
        resourceId: user.id,
        details: { email: normalizedEmail, status: user.status },
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      });
      throw AppError.forbidden(
        'Account has been deactivated by the firm administrator. Workstation login is blocked.',
        'ACCOUNT_DEACTIVATED'
      );
    }

    // 4. The password alone opens no session when the account has an authenticator or the firm requires one
    if (MfaService.isEnrolled(user)) {
      return { mfaRequired: true, mfaToken: TokenService.generateMfaToken(user.id, user.tokenVersion ?? 1, 'MFA_LOGIN') };
    }
    if (await BrandingService.isMfaRequired()) {
      return { mfaSetupRequired: true, mfaToken: TokenService.generateMfaToken(user.id, user.tokenVersion ?? 1, 'MFA_ENROLL') };
    }

    return this.issueSession(user, context, { rememberMe: input.rememberMe });
  }

  /** Second step of a sign-in: the code from the authenticator app. */
  static async completeMfaLogin(
    mfaToken: string,
    code: string,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<LoginResult> {
    const user = await this.userForMfaToken(mfaToken, 'MFA_LOGIN');
    await MfaService.assertCode(user, code, context);
    await this.useMfaToken(mfaToken, user.id);
    return this.issueSession(user, context, { mfa: true });
  }

  /** First sign-in under a firm policy that requires an authenticator: gives the key to add to the app. */
  static async startMfaEnrollment(mfaToken: string) {
    const user = await this.userForMfaToken(mfaToken, 'MFA_ENROLL');
    return MfaService.initiateSetup(user.id);
  }

  static async completeMfaEnrollment(
    mfaToken: string,
    code: string,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<LoginResult> {
    const user = await this.userForMfaToken(mfaToken, 'MFA_ENROLL');
    if (MfaService.isEnrolled(user)) {
      throw AppError.unauthorized('This sign-in has expired. Please enter your password again.', 'MFA_SIGN_IN_EXPIRED');
    }
    await MfaService.verifyAndEnable(user.id, code, context);
    await this.useMfaToken(mfaToken, user.id);
    return this.issueSession({ ...user, mfaEnabled: true }, context, { mfa: true });
  }

  private static async useMfaToken(mfaToken: string, userId: string): Promise<void> {
    if (!(await TokenService.consumeOnce(mfaToken, userId))) {
      throw AppError.unauthorized('This sign-in was already completed. Please enter your password again.', 'MFA_SIGN_IN_EXPIRED');
    }
  }

  private static async userForMfaToken(mfaToken: string, purpose: MfaPurpose) {
    const { userId, tokenVersion } = await TokenService.verifyMfaToken(mfaToken, purpose);
    const user = await prisma.user.findUnique({ where: { id: userId }, include: WITH_PERMISSIONS });
    if (!user || user.status !== 'Active' || (user.tokenVersion ?? 1) !== tokenVersion) {
      throw AppError.unauthorized('This sign-in has expired. Please enter your password again.', 'MFA_SIGN_IN_EXPIRED');
    }
    return user;
  }

  /** Issues the session once every required step is done. */
  private static issueSession(
    user: any,
    context: { ipAddress?: string; userAgent?: string },
    how: { rememberMe?: boolean; mfa?: boolean }
  ): LoginResult {
    const permissions: string[] = user.roleRel?.permissions.map((p: any) => p.permissionKey) || [];

    // 5. Update lastLoginAt asynchronously in background for rapid response
    const now = new Date();
    prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: now },
    }).catch((err) => {
      // Non-fatal background update
    });

    // 6. Generate tokens
    const isDemoAccount = Boolean(
      config.demoMode ||
        user.email.toLowerCase().endsWith('.test') ||
        user.email.toLowerCase().startsWith('demo.')
    );

    const accessToken = TokenService.generateAccessToken({
      userId: user.id,
      userCode: user.userCode,
      email: user.email,
      role: user.role,
      permissions,
      tokenVersion: user.tokenVersion ?? 1,
      isDemoAccount,
    });

    const { token: refreshToken } = TokenService.generateRefreshToken(user.id, user.tokenVersion ?? 1);

    // 7. Audit Log dispatched asynchronously in background
    createAuditLog({
      userId: user.id,
      userName: user.name,
      userRole: user.role,
      action: 'USER_LOGIN_SUCCESS',
      resourceType: 'AUTH',
      resourceId: user.id,
      details: {
        email: user.email,
        role: user.role,
        ...how,
      },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    }).catch(() => {});

    const safeUser = this.toSafeUser(user, permissions);
    safeUser.lastLoginAt = now;

    return {
      user: safeUser,
      accessToken,
      refreshToken,
      permissions,
    };
  }

  /**
   * Refreshes access token with refresh token rotation
   */
  static async refresh(
    refreshTokenString: string,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<{ accessToken: string; refreshToken: string; user: SafeUser }> {
    if (!refreshTokenString) {
      throw AppError.unauthorized('Refresh token is required', 'REFRESH_TOKEN_MISSING');
    }

    const payload = await TokenService.verifyRefreshToken(refreshTokenString);

    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      include: {
        roleRel: {
          include: {
            permissions: { select: { permissionKey: true } },
          },
        },
      },
    });

    if (!user || user.status !== 'Active') {
      throw AppError.unauthorized('User session is no longer active or user was disabled', 'USER_INACTIVE');
    }

    if ((payload.tokenVersion ?? 1) !== (user.tokenVersion ?? 1)) {
      throw AppError.unauthorized(
        'Your session has expired because your password or security settings changed. Please log in again.',
        'SESSION_INVALIDATED'
      );
    }

    if (!MfaService.isEnrolled(user) && (await BrandingService.isMfaRequired())) {
      throw AppError.unauthorized('Your firm now requires an authenticator app. Please sign in again to set it up.', 'MFA_SETUP_REQUIRED');
    }

    // Invalidate old refresh token (Token Rotation Safeguard)
    await TokenService.revoke(payload.tokenId, 7 * 24 * 60 * 60 * 1000, {
      tokenType: 'refresh',
      userId: user.id,
    });

    const permissions = user.roleRel?.permissions.map((p) => p.permissionKey) || [];

    const isDemoAccount = Boolean(
      config.demoMode ||
        user.email.toLowerCase().endsWith('.test') ||
        user.email.toLowerCase().startsWith('demo.')
    );

    const newAccessToken = TokenService.generateAccessToken({
      userId: user.id,
      userCode: user.userCode,
      email: user.email,
      role: user.role,
      permissions,
      tokenVersion: user.tokenVersion ?? 1,
      isDemoAccount,
    });

    const { token: newRefreshToken } = TokenService.generateRefreshToken(user.id, user.tokenVersion ?? 1);

    await createAuditLog({
      userId: user.id,
      userName: user.name,
      userRole: user.role,
      action: 'TOKEN_REFRESH_SUCCESS',
      resourceType: 'AUTH',
      resourceId: user.id,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return {
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
      user: this.toSafeUser(user, permissions),
    };
  }

  /**
   * Logs out user and invalidates tokens
   */
  static async logout(
    refreshTokenString?: string,
    context?: { userId?: string; ipAddress?: string; userAgent?: string }
  ): Promise<void> {
    if (refreshTokenString) {
      try {
        const payload = await TokenService.verifyRefreshToken(refreshTokenString);
        await TokenService.revoke(payload.tokenId, 7 * 24 * 60 * 60 * 1000, {
          tokenType: 'refresh',
          userId: payload.userId,
        });
        await TokenService.revoke(refreshTokenString, 7 * 24 * 60 * 60 * 1000, {
          tokenType: 'refresh',
          userId: payload.userId,
        });
      } catch {
        // If expired or invalid, still register revocation
        await TokenService.revoke(refreshTokenString, 7 * 24 * 60 * 60 * 1000, {
          tokenType: 'refresh',
          userId: context?.userId || null,
        }).catch(() => {});
      }
    }

    if (context?.userId) {
      await createAuditLog({
        userId: context.userId,
        action: 'USER_LOGOUT',
        resourceType: 'AUTH',
        resourceId: context.userId,
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      });
    }
  }

  /**
   * Retrieves profile of currently authenticated user with full permissions
   */
  static async getCurrentUser(userId: string): Promise<SafeUser> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        roleRel: {
          include: {
            permissions: { select: { permissionKey: true } },
          },
        },
      },
    });

    if (!user) {
      throw AppError.notFound('User account', 'USER_NOT_FOUND');
    }

    const permissions = user.roleRel?.permissions.map((p) => p.permissionKey) || [];
    return this.toSafeUser(user, permissions);
  }

  /**
   * Initiates forgot-password workflow
   */
  static async forgotPassword(
    email: string,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<{ message: string; emailConfigured: boolean; emailSent: boolean; resetToken?: string }> {
    const emailConfigured = MailerService.isConfigured();
    const normalizedEmail = email.trim().toLowerCase();
    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    let resetToken: string | undefined = undefined;
    let emailSent = false;
    let emailProvider = 'none';

    if (user && user.status === 'Active') {
      resetToken = TokenService.generatePasswordResetToken(user.id, user.email);

      if (emailConfigured) {
        const frontendOrigin = (process.env.CLIENT_ORIGIN || 'http://localhost:3000')
          .split(',')[0]
          .trim()
          .replace(/\/+$/, '');
        const resetUrl = `${frontendOrigin}/reset-password?token=${encodeURIComponent(resetToken)}`;

        try {
          const delivery = await MailerService.sendPasswordResetEmail({
            to: user.email,
            userName: user.name,
            resetUrl,
          });
          emailSent = delivery.sent;
          emailProvider = delivery.provider;
        } catch {
          emailSent = false;
        }
      }

      await createAuditLog({
        userId: user.id,
        userName: user.name,
        userRole: user.role,
        action: 'PASSWORD_RESET_REQUESTED',
        resourceType: 'AUTH',
        resourceId: user.id,
        details: { email: normalizedEmail, emailConfigured, emailSent, emailProvider },
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      });
    }

    // Never claim an email was dispatched when no mail provider is configured or delivery fails
    const response: { message: string; emailConfigured: boolean; emailSent: boolean; resetToken?: string } = !emailConfigured
      ? {
          message:
            'Email delivery is not configured on this server (configure SMTP or Microsoft 365 Outlook first). Password reset email was not sent.',
          emailConfigured: false,
          emailSent: false,
        }
      : user && user.status === 'Active' && !emailSent
      ? {
          message:
            'Unable to send password reset email via the configured mail provider. Please check SMTP or Microsoft 365 settings or contact your administrator.',
          emailConfigured: true,
          emailSent: false,
        }
      : {
          message: 'If an active account exists with that email, a password reset link has been dispatched.',
          emailConfigured: true,
          emailSent: true,
        };

    // Never expose password reset tokens in production or over default HTTP responses unless explicitly opted in for local automated tests
    if (
      !config.isProduction &&
      config.nodeEnv === 'development' &&
      process.env.EXPOSE_RESET_TOKEN_FOR_TEST === 'true' &&
      resetToken
    ) {
      response.resetToken = resetToken;
    }

    return response;
  }

  /**
   * Resets password using valid reset token
   */
  static async resetPassword(
    input: ResetPasswordInput,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<{ message: string }> {
    const payload = await TokenService.verifyPasswordResetToken(input.token);

    const strengthCheck = PasswordService.validateStrength(input.newPassword);
    if (!strengthCheck.valid) {
      throw AppError.badRequest(strengthCheck.reason || 'Password does not meet complexity requirements');
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
    });

    if (!user || user.status !== 'Active') {
      throw AppError.badRequest('Unable to reset password for this account', 'USER_INACTIVE');
    }

    const passwordHash = await PasswordService.hash(input.newPassword);

    // Single atomic UPDATE (no interactive transaction round trips)
    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        tokenVersion: { increment: 1 },
      },
    });
    invalidateAuthUserCache(user.id);

    // Invalidate reset token persistently
    await TokenService.revoke(input.token, 60 * 60 * 1000, {
      tokenType: 'password_reset',
      userId: user.id,
    });

    await createAuditLog({
      userId: user.id,
      userName: user.name,
      userRole: user.role,
      action: 'PASSWORD_RESET_COMPLETED',
      resourceType: 'AUTH',
      resourceId: user.id,
      details: { email: user.email },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return { message: 'Password has been updated successfully. Please log in with your new credentials.' };
  }
}


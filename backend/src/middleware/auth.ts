import { Response, NextFunction } from 'express';
import { prisma } from '../config/database.js';
import { config } from '../config/env.js';
import { TokenService } from '../modules/auth/token.service.js';
import { AuthenticatedRequest } from '../modules/auth/auth.types.js';
import { AppError } from '../errors/AppError.js';
import { getCachedAuthUser, cacheAuthUser } from '../utils/authCache.js';

/**
 * Authentication Middleware: Validates Bearer Access Token with Immediate Status & Permission Refresh
 */
export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    let token: string | undefined;

    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.split(' ')[1];
    } else if (req.cookies && req.cookies.accessToken) {
      token = req.cookies.accessToken;
    }

    if (!token) {
      throw AppError.unauthorized('Authentication token missing. Please sign in.', 'TOKEN_MISSING');
    }

    const payload = await TokenService.verifyAccessToken(token);

    if (payload.role === 'client') {
      throw AppError.forbidden('Client portal tokens cannot access firm staff routes.', 'STAFF_ROLE_REQUIRED');
    }

    // Immediate Revocation, Account Status, and Live Role Permission Check
    // Includes auto-recovery on cloud proxy socket timeout.
    // A short-lived in-process snapshot avoids 3-4 sequential remote MySQL round trips per request
    // while every check below (status, tokenVersion, authoritative role permissions) is still enforced.
    let liveUser = getCachedAuthUser(payload.userId);

    if (!liveUser) {
      const userQuery = {
        where: { id: payload.userId },
        select: {
          id: true,
          email: true,
          status: true,
          role: true,
          tokenVersion: true,
          roleRel: {
            select: {
              permissions: {
                select: { permissionKey: true },
              },
            },
          },
        },
      };
      let userRecord;
      try {
        userRecord = await prisma.user.findUnique(userQuery);
      } catch (dbErr: any) {
        if (dbErr?.message?.includes('closed the connection') || dbErr?.code === 'P2024') {
          try {
            await prisma.$disconnect();
            await prisma.$connect();
          } catch {}
          userRecord = await prisma.user.findUnique(userQuery);
        } else {
          throw dbErr;
        }
      }

      if (!userRecord) {
        throw AppError.unauthorized('User account associated with this token no longer exists.', 'USER_NOT_FOUND');
      }

      liveUser = {
        email: userRecord.email,
        status: userRecord.status,
        role: userRecord.role,
        tokenVersion: userRecord.tokenVersion,
        permissions: userRecord.roleRel?.permissions
          ? userRecord.roleRel.permissions.map((p) => p.permissionKey)
          : null,
      };
      // Only positive (existing-user) snapshots are cached; missing users are always re-checked.
      cacheAuthUser(payload.userId, liveUser);
    }

    if (liveUser.status !== 'Active') {
      throw AppError.forbidden(
        'Account deactivated. Immediate session revocation enforced.',
        'ACCOUNT_DEACTIVATED'
      );
    }

    if ((payload.tokenVersion ?? 1) !== (liveUser.tokenVersion ?? 1)) {
      throw AppError.unauthorized(
        'Your session has expired because your password or security settings changed. Please log in again.',
        'SESSION_INVALIDATED'
      );
    }

    // Always prefer authoritative DB role permissions when roleRel exists, eliminating stale JWT permission claims
    const freshPermissions = liveUser.permissions ?? payload.permissions ?? [];

    req.user = {
      id: payload.userId,
      userCode: payload.userCode,
      email: liveUser.email || payload.email,
      role: liveUser.role,
      permissions: freshPermissions,
      isDemoAccount: Boolean(
        payload.isDemoAccount ||
          (liveUser.email || '').toLowerCase().endsWith('.test') ||
          (liveUser.email || '').toLowerCase().startsWith('demo.')
      ),
    };

    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Blocks demo accounts or DEMO_MODE sessions from mutating production settings, integrations, or external syncs.
 */
export function blockDemoSensitiveMutation(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    return next(AppError.unauthorized('Authentication required'));
  }

  const email = (req.user.email || '').toLowerCase();
  const isDemoUser = Boolean(req.user.isDemoAccount || email.endsWith('.test') || email.startsWith('demo.'));

  if (config.demoMode || isDemoUser) {
    return next(
      AppError.forbidden(
        'Demo accounts cannot read, modify, disconnect, or trigger production integration configurations.',
        'DEMO_INTEGRATION_ACCESS_DENIED'
      )
    );
  }

  next();
}

/**
 * Blocks demo accounts from accessing live firm client, matter, or user records outside DEMO_MODE.
 */
export function blockDemoFirmDataAccess(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    return next(AppError.unauthorized('Authentication required'));
  }

  const email = (req.user.email || '').toLowerCase();
  const isDemoUser = Boolean(req.user.isDemoAccount || email.endsWith('.test') || email.startsWith('demo.'));

  if (isDemoUser && !config.demoMode) {
    return next(
      AppError.forbidden(
        'Demo accounts cannot access live firm client, matter, or user records.',
        'DEMO_PRODUCTION_ACCESS_DENIED'
      )
    );
  }

  next();
}

/**
 * Role-Based Access Control Middleware
 * Restricts endpoint to specific system roles (e.g. ['super_admin', 'attorney'])
 */
export function requireRole(allowedRoles: string[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(AppError.unauthorized('Authentication required'));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        AppError.forbidden(
          `Access denied. Role '${req.user.role}' is not authorized for this resource.`,
          'INSUFFICIENT_ROLE'
        )
      );
    }

    next();
  };
}

/**
 * Permission-Based Access Control Middleware
 * Verifies that user has all of the specified permission keys
 * Super Admin accounts automatically pass all permission gates
 */
export function requirePermission(permission: string | string[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(AppError.unauthorized('Authentication required'));
    }

    // Super Admin has universal access across all modules
    if (req.user.role === 'super_admin') {
      return next();
    }

    const requiredKeys = Array.isArray(permission) ? permission : [permission];
    const userPermissions = new Set(req.user.permissions);

    const hasAll = requiredKeys.every((key) => userPermissions.has(key));

    if (!hasAll) {
      return next(
        AppError.forbidden(
          `Access denied: Missing required permission [${requiredKeys.join(', ')}]`,
          'INSUFFICIENT_PERMISSIONS'
        )
      );
    }

    next();
  };
}

/**
 * Flexible Permission-Based Access Control Middleware
 * Verifies that user has at least one of the specified permission keys
 * Super Admin accounts automatically pass all permission gates
 */
export function requireAnyPermission(permissions: string[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(AppError.unauthorized('Authentication required'));
    }

    // Super Admin has universal access across all modules
    if (req.user.role === 'super_admin') {
      return next();
    }

    const userPermissions = new Set(req.user.permissions);
    const hasAny = permissions.some((key) => userPermissions.has(key));

    if (!hasAny) {
      return next(
        AppError.forbidden(
          `Access denied: Missing at least one required permission from [${permissions.join(', ')}]`,
          'INSUFFICIENT_PERMISSIONS'
        )
      );
    }

    next();
  };
}


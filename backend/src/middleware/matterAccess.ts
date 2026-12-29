/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Shared matter-access (ethical wall) guards, Utah RPC 1.6 / 1.10.
 *
 * MatterService.isUserAuthorizedForMatter is the only place the rule itself is defined.
 * Everything here applies that rule to routes and lists of records that belong to a matter.
 */

import { NextFunction, Response } from 'express';
import { prisma } from '../config/database.js';
import { AppError } from '../errors/AppError.js';
import { AuthenticatedRequest, AuthenticatedUser } from '../modules/auth/auth.types.js';
import { MatterService } from '../modules/matters/matter.service.js';
import {
  getCachedScreenedMatterIds,
  setCachedScreenedMatterIds,
} from '../utils/screenedMatterCache.js';

/** Returns the matter id a record belongs to, or null/undefined when it has none or does not exist. */
export type MatterIdLoader = (recordId: string) => Promise<string | null | undefined>;

const ACCESS_SELECT = {
  id: true,
  description: true,
  responsibleAttorneyId: true,
  staffAssignments: { select: { userId: true } },
};

/**
 * Throws 403 when the user is screened from the matter (given by id or matter number).
 * An unknown matter is left to the route handler, which owns the "not found" response.
 */
export async function assertMatterAccess(idOrNumber: string, user: AuthenticatedUser): Promise<void> {
  if (user.role === 'super_admin') return;

  const matter = await prisma.matter.findFirst({
    where: { OR: [{ id: idOrNumber }, { matterNumber: idOrNumber }] },
    select: ACCESS_SELECT,
  });

  if (matter && !MatterService.isUserAuthorizedForMatter(matter, user)) {
    throw AppError.forbidden(
      'Access denied: You are screened from this matter under firm ethical boundaries (Utah RPC 1.10).',
      'ETHICAL_WALL_RESTRICTION'
    );
  }
}

/** Ids of every matter the user is screened from. Only walled matters are loaded. */
export async function getScreenedMatterIds(user: AuthenticatedUser): Promise<string[]> {
  if (user.role === 'super_admin') return [];

  const cacheKey = `${user.id}|${user.role}`;
  const cachedIds = getCachedScreenedMatterIds(cacheKey);
  if (cachedIds) return cachedIds;

  const walled = await prisma.matter.findMany({
    where: { description: { contains: '[ETHICAL_WALL:ENABLED' } },
    select: ACCESS_SELECT,
  });
  const ids = walled.filter((m) => !MatterService.isUserAuthorizedForMatter(m, user)).map((m) => m.id);
  setCachedScreenedMatterIds(cacheKey, ids);
  return ids;
}

/**
 * Prisma conditions (for `AND`) hiding records of screened matters.
 * Records with no matter stay visible: SQL `NOT IN` alone would drop rows whose matter id is NULL.
 */
export async function screenedMatterConditions(
  user: AuthenticatedUser,
  options: { field?: string; nullable?: boolean } = {}
): Promise<any[]> {
  const { field = 'matterId', nullable = false } = options;
  const screened = await getScreenedMatterIds(user);
  if (screened.length === 0) return [];

  const notScreened = { [field]: { notIn: screened } };
  return [nullable ? { OR: [{ [field]: null }, notScreened] } : notScreened];
}

/**
 * Prisma `where` hiding clients whose every matter is screened.
 * Clients with no matters, or with at least one accessible matter, stay visible.
 */
export function screenedClientWhere(screenedIds: string[]) {
  if (screenedIds.length === 0) return {};
  return {
    OR: [{ matters: { none: {} } }, { matters: { some: { id: { notIn: screenedIds } } } }],
  };
}

function requireUser(req: AuthenticatedRequest): AuthenticatedUser {
  if (!req.user) throw AppError.unauthorized('Authentication required');
  return req.user;
}

/** For `router.param('matterId', guardMatterParam)`: the parameter is a matter id or number. */
export async function guardMatterParam(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction,
  value: string
): Promise<void> {
  try {
    await assertMatterAccess(value, requireUser(req));
    next();
  } catch (err) {
    next(err);
  }
}

/** For `router.param` on client routes: the parameter is a client id or number. */
export async function guardClientParam(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction,
  value: string
): Promise<void> {
  try {
    const screenedIds = await getScreenedMatterIds(requireUser(req));
    if (screenedIds.length === 0) return next();

    const byKey = { OR: [{ id: value }, { clientNumber: value }] };
    const client = await prisma.client.findFirst({ where: byKey, select: { id: true } });
    // An unknown client is left to the route handler, which owns the "not found" response
    if (client) {
      const visible = await prisma.client.count({ where: { AND: [{ id: client.id }, screenedClientWhere(screenedIds)] } });
      if (visible === 0) {
        throw AppError.forbidden(
          'Access denied: You are screened from this client under firm ethical boundaries (Utah RPC 1.10).',
          'ETHICAL_WALL_RESTRICTION'
        );
      }
    }
    next();
  } catch (err) {
    next(err);
  }
}

/** For `router.param('id', guardRecordParam(loader))`: the parameter is a record that belongs to a matter. */
export function guardRecordParam(loadMatterId: MatterIdLoader) {
  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction, value: string): Promise<void> => {
    try {
      const user = requireUser(req);
      // Super Admin is never screened (RPC 5.1 supervisory authority) -> skip the lookup entirely
      if (user.role === 'super_admin') return next();
      const matterId = await loadMatterId(value);
      if (matterId) await assertMatterAccess(matterId, user);
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Route-level form of guardRecordParam, for routers where `:id` means different records. */
export function guardRecord(loadMatterId: MatterIdLoader, param = 'id') {
  const guard = guardRecordParam(loadMatterId);
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> =>
    guard(req, res, next, String(req.params[param]));
}

/**
 * Checks any matter named in the query string or body (matterId / matterNumber).
 * Must run after the body is parsed, so multipart routes need it after their upload middleware.
 */
export async function guardMatterReference(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = requireUser(req);
    for (const source of [req.query, req.body]) {
      if (!source || typeof source !== 'object') continue;
      for (const key of ['matterId', 'matterNumber']) {
        const value = (source as Record<string, unknown>)[key];
        if (value === undefined || value === null || value === '') continue;
        if (typeof value !== 'string') {
          throw AppError.badRequest(`${key} must be a single text value.`, 'INVALID_MATTER_REFERENCE');
        }
        await assertMatterAccess(value, user);
      }
    }
    next();
  } catch (err) {
    next(err);
  }
}

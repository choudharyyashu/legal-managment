import { prisma } from '../config/database.js';
import { Prisma } from '@prisma/client';
import { logger } from './logger.js';
import { Request } from 'express';

export interface AuditLogParams {
  userId?: string | null;
  userName?: string;
  userRole?: string;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  details?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  req?: Request;
  client?: any;
  throwOnError?: boolean;
}

const knownNames = new Map<string, { name: string; until: number }>();

/** The name of the user behind an action. Null when there is no such user or it cannot be read. */
export async function actorName(userId?: string | null, client: any = prisma): Promise<string | null> {
  if (!userId) return null;
  const known = knownNames.get(userId);
  if (known && known.until > Date.now()) return known.name;
  try {
    const user = await client.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
    const name = user?.name?.trim() || user?.email || null;
    if (name) knownNames.set(userId, { name, until: Date.now() + 60_000 });
    return name;
  } catch (err) {
    logger.warn('Could not read the name of the acting user', { userId, error: String(err) });
    return null;
  }
}

/**
 * Creates an immutable audit log record compliant with Utah RPC 1.6 & Utah State Bar guidelines.
 * By default audit log failures are logged to Winston without throwing; callers inside an interactive
 * Prisma transaction can pass `{ client: tx, throwOnError: true }` to enforce atomic commit/rollback.
 */
export async function createAuditLog(params: AuditLogParams): Promise<void> {
  try {
    const ip = params.ipAddress || (params.req ? params.req.ip || params.req.socket.remoteAddress : null);
    const ua = params.userAgent || (params.req ? params.req.get('user-agent') : null);
    const db = params.client || prisma;

    // "SYSTEM" is only for work no person started. A caller that gives just the id still gets the person's name.
    const userName = params.userName || (await actorName(params.userId, db)) || (params.userId ? `User ${params.userId}` : 'SYSTEM');

    await db.auditLog.create({
      data: {
        userId: params.userId || null,
        userName: userName.slice(0, 150),
        userRole: params.userRole || 'SYSTEM',
        action: params.action,
        resourceType: params.resourceType,
        resourceId: params.resourceId || null,
        details: (params.details as any) ?? Prisma.JsonNull,
        ipAddress: ip ? String(ip).slice(0, 50) : null,
        userAgent: ua ? String(ua).slice(0, 500) : null,
      },
    });

    logger.info(`Audit Log: [${params.action}] ${params.resourceType}${params.resourceId ? `:${params.resourceId}` : ''}`, {
      userId: params.userId,
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId,
    });
  } catch (err: unknown) {
    logger.error('Failed to create immutable audit log entry', {
      error: String(err),
      action: params.action,
      resourceType: params.resourceType,
    });
    if (params.throwOnError) {
      throw err;
    }
  }
}

import { prisma } from '../../config/database.js';
import { screenedMatterConditions } from '../../middleware/matterAccess.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { NotificationService } from './notification.service.js';
import { FeedAlert } from './notification.types.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const ALERT_DAYS = 14;
const SUBMITTED_DAYS = 90; // how far back a user's own intakes are looked up
const MAX_PER_KIND = 5;
const PENDING_CONFLICT_STATUSES = ['Not Started', 'In Review'];

function can(user: AuthenticatedUser, ...keys: string[]): boolean {
  return user.role === 'super_admin' || keys.some((key) => user.permissions.includes(key));
}

/** Bell alerts that are not tasks or time entries. Each kind follows the user's own preference. */
export class AlertFeedService {
  static async getAlerts(user: AuthenticatedUser): Promise<FeedAlert[]> {
    const { preferences } = await NotificationService.getPreferences(user.id);
    const since = new Date(Date.now() - ALERT_DAYS * DAY_MS);

    const [conflicts, messages, uploads] = await Promise.all([
      preferences.conflictCheckNotices && can(user, 'intake:view') ? this.conflictOutcomes(user, since) : [],
      preferences.clientMessageNotification && can(user, 'matters:view') ? this.portalMessages(user, since) : [],
      preferences.clientMessageNotification && can(user, 'matters:view') && can(user, 'documents:view')
        ? this.portalUploads(user, since)
        : [],
    ]);

    return [...conflicts, ...messages, ...uploads].sort((a, b) => b.date.localeCompare(a.date));
  }

  /** Outcomes of conflict checks on intakes this user submitted, unless they decided the outcome themselves. */
  private static async conflictOutcomes(user: AuthenticatedUser, since: Date): Promise<FeedAlert[]> {
    const submitted = await prisma.auditLog.findMany({
      where: {
        userId: user.id,
        action: 'INTAKE_CREATED',
        resourceType: 'INTAKE',
        timestamp: { gte: new Date(Date.now() - SUBMITTED_DAYS * DAY_MS) },
      },
      select: { resourceId: true },
    });
    const ids = submitted.map((log) => log.resourceId).filter((id): id is string => Boolean(id));
    if (ids.length === 0) return [];

    const intakes = await prisma.intake.findMany({
      where: {
        id: { in: ids },
        updatedAt: { gte: since },
        conflictStatus: { notIn: PENDING_CONFLICT_STATUSES },
        AND: [
          ...(await screenedMatterConditions(user, { field: 'convertedMatterId', nullable: true })),
          { OR: [{ reviewedByUserId: null }, { reviewedByUserId: { not: user.id } }] },
        ],
      },
      select: { id: true, intakeNumber: true, prospectiveClient: true, conflictStatus: true, reviewedAt: true, updatedAt: true },
      orderBy: { updatedAt: 'desc' },
      take: MAX_PER_KIND,
    });

    return intakes.map((intake) => ({
      // The status is part of the id, so a later change of outcome is a new unread alert
      id: `notif-conflict-${intake.id}-${intake.conflictStatus.toLowerCase().replace(/[^a-z]+/g, '-')}`,
      kind: 'conflict' as const,
      title: `Conflict check: ${intake.conflictStatus}`,
      description: `${intake.prospectiveClient} • ${intake.intakeNumber}`,
      date: (intake.reviewedAt || intake.updatedAt).toISOString(),
      urgent: intake.conflictStatus === 'Conflict Identified',
      matterId: null,
    }));
  }

  /** Matters whose client activity concerns this user: their own, or all of them for a super admin. */
  private static async ownMatterWhere(user: AuthenticatedUser) {
    const conditions: any[] = await screenedMatterConditions(user, { field: 'id' });
    if (user.role !== 'super_admin') {
      conditions.push({
        OR: [{ responsibleAttorneyId: user.id }, { staffAssignments: { some: { userId: user.id } } }],
      });
    }
    return { AND: conditions };
  }

  private static async portalMessages(user: AuthenticatedUser, since: Date): Promise<FeedAlert[]> {
    const messages = await prisma.communication.findMany({
      where: {
        type: 'Mobile Message',
        direction: 'INBOUND',
        date: { gte: since },
        matter: { is: await this.ownMatterWhere(user) },
      },
      select: { id: true, sender: true, date: true, matterId: true, matter: { select: { matterNumber: true, title: true } } },
      orderBy: { date: 'desc' },
      take: MAX_PER_KIND,
    });

    return messages.map((message) => ({
      id: `notif-message-${message.id}`,
      kind: 'message' as const,
      title: `New message from ${message.sender}`,
      description: `${message.matter?.matterNumber} • ${message.matter?.title}`,
      date: message.date.toISOString(),
      urgent: false,
      matterId: message.matterId,
    }));
  }

  private static async portalUploads(user: AuthenticatedUser, since: Date): Promise<FeedAlert[]> {
    const logs = await prisma.auditLog.findMany({
      where: { action: 'CLIENT_PORTAL_DOCUMENT_UPLOADED', resourceType: 'DOCUMENT', timestamp: { gte: since } },
      select: { resourceId: true },
    });
    const ids = logs.map((log) => log.resourceId).filter((id): id is string => Boolean(id));
    if (ids.length === 0) return [];

    const documents = await prisma.document.findMany({
      where: { id: { in: ids }, matter: { is: await this.ownMatterWhere(user) } },
      select: { id: true, title: true, createdAt: true, matterId: true, matter: { select: { matterNumber: true, title: true } } },
      orderBy: { createdAt: 'desc' },
      take: MAX_PER_KIND,
    });

    return documents.map((doc) => ({
      id: `notif-upload-${doc.id}`,
      kind: 'upload' as const,
      title: `Client uploaded: ${doc.title}`,
      description: `${doc.matter?.matterNumber} • ${doc.matter?.title}`,
      date: doc.createdAt.toISOString(),
      urgent: false,
      matterId: doc.matterId,
    }));
  }
}

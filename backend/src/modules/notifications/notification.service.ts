import { prisma } from '../../config/database.js';
import { MailerService } from '../../utils/mailer.js';
import {
  UserNotificationPreferences,
  GatewayStatus,
  NotificationPreferencesResponse,
} from './notification.types.js';
import { UpdateNotificationPreferencesInput } from './notification.validation.js';

export const DEFAULT_NOTIFICATION_PREFERENCES: UserNotificationPreferences = {
  courtDeadlineEmail: true,
  courtDeadlineSms: true,
  courtDeadlineLeadTime: '48',
  timeApprovalAlerts: true,
  conflictCheckNotices: true,
  dailyDigestEmail: false,
  clientMessageNotification: true,
};

export class NotificationService {
  /**
   * Authoritative check of external messaging gateways (Twilio, SMTP/Exchange).
   * Ensures the system NEVER simulates or fakes delivery when external services are unconfigured.
   */
  static getGatewayStatus(): GatewayStatus {
    // Also loads the saved Twilio settings
    const hasEmail = MailerService.isConfigured();
    const env = process.env;
    const hasSms = Boolean(env.TWILIO_AUTH_TOKEN && env.TWILIO_ACCOUNT_SID && env.TWILIO_PHONE_NUMBER);
    const deadlineChannels = (env.DEADLINE_ALERTS || '').toLowerCase().split(',').map((c) => c.trim());

    return {
      emailConfigured: hasEmail,
      smsConfigured: hasSms,
      emailProvider: hasEmail ? 'Exchange / SMTP' : 'Unconfigured (In-App Only)',
      smsProvider: hasSms ? 'Twilio Cloud SMS' : 'Unconfigured (In-App Only)',
      deadlineEmails: deadlineChannels.includes('email'),
      deadlineSms: deadlineChannels.includes('sms'),
    };
  }

  /**
   * Retrieves active notification preferences for the authenticated user.
   * Reads from user_notification_preferences table with fallback to Utah Law defaults.
   */
  static async getPreferences(userId: string): Promise<NotificationPreferencesResponse> {
    const gatewayStatus = this.getGatewayStatus();

    const pref = await prisma.userNotificationPreference.findUnique({
      where: { userId },
    });

    if (pref) {
      const preferences: UserNotificationPreferences = {
        courtDeadlineEmail: pref.courtDeadlineEmail,
        courtDeadlineSms: pref.courtDeadlineSms,
        courtDeadlineLeadTime: pref.courtDeadlineLeadTime,
        timeApprovalAlerts: pref.timeApprovalAlerts,
        conflictCheckNotices: pref.conflictCheckNotices,
        dailyDigestEmail: pref.dailyDigestEmail,
        clientMessageNotification: pref.clientMessageNotification,
      };

      return {
        preferences,
        gatewayStatus,
        userId,
        updatedAt: pref.updatedAt.toISOString(),
      };
    }

    return {
      preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES },
      gatewayStatus,
      userId,
      updatedAt: null,
    };
  }

  /**
   * Persists user notification preferences with strict user-level isolation in MySQL.
   */
  static async updatePreferences(
    userId: string,
    input: UpdateNotificationPreferencesInput,
    context: { userName?: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<NotificationPreferencesResponse> {
    const prefs: UserNotificationPreferences = {
      courtDeadlineEmail: Boolean(input.courtDeadlineEmail),
      courtDeadlineSms: Boolean(input.courtDeadlineSms),
      courtDeadlineLeadTime: input.courtDeadlineLeadTime,
      timeApprovalAlerts: Boolean(input.timeApprovalAlerts),
      conflictCheckNotices: Boolean(input.conflictCheckNotices),
      dailyDigestEmail: Boolean(input.dailyDigestEmail),
      clientMessageNotification: Boolean(input.clientMessageNotification),
    };

    const saved = await prisma.userNotificationPreference.upsert({
      where: { userId },
      create: {
        userId,
        courtDeadlineEmail: prefs.courtDeadlineEmail,
        courtDeadlineSms: prefs.courtDeadlineSms,
        courtDeadlineLeadTime: prefs.courtDeadlineLeadTime,
        timeApprovalAlerts: prefs.timeApprovalAlerts,
        conflictCheckNotices: prefs.conflictCheckNotices,
        dailyDigestEmail: prefs.dailyDigestEmail,
        clientMessageNotification: prefs.clientMessageNotification,
      },
      update: {
        courtDeadlineEmail: prefs.courtDeadlineEmail,
        courtDeadlineSms: prefs.courtDeadlineSms,
        courtDeadlineLeadTime: prefs.courtDeadlineLeadTime,
        timeApprovalAlerts: prefs.timeApprovalAlerts,
        conflictCheckNotices: prefs.conflictCheckNotices,
        dailyDigestEmail: prefs.dailyDigestEmail,
        clientMessageNotification: prefs.clientMessageNotification,
      },
    });

    const updatedAt = saved.updatedAt.toISOString();


    // Record audit trail entry
    try {
      const dbUser = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true },
      });

      await prisma.auditLog.create({
        data: {
          userId: dbUser ? dbUser.id : null,
          userName: dbUser?.name || context.userName || 'User',
          userRole: context.userRole,
          action: 'NOTIFICATION_PREFERENCES_UPDATED',
          resourceType: 'NOTIFICATION_PREFERENCES',
          resourceId: userId,
          details: {
            preferences: prefs,
            updatedAt,
          } as any,
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
        },
      });
    } catch (err) {
      console.warn('Failed to record notification preferences audit log:', err);
    }

    return {
      preferences: prefs,
      gatewayStatus: this.getGatewayStatus(),
      userId,
      updatedAt,
    };
  }

  /**
   * Resets notification preferences back to Utah Law defaults for the specific user in MySQL.
   */
  static async resetPreferences(
    userId: string,
    context: { userName?: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<NotificationPreferencesResponse> {
    const prefs = { ...DEFAULT_NOTIFICATION_PREFERENCES };

    const saved = await prisma.userNotificationPreference.upsert({
      where: { userId },
      create: {
        userId,
        courtDeadlineEmail: prefs.courtDeadlineEmail,
        courtDeadlineSms: prefs.courtDeadlineSms,
        courtDeadlineLeadTime: prefs.courtDeadlineLeadTime,
        timeApprovalAlerts: prefs.timeApprovalAlerts,
        conflictCheckNotices: prefs.conflictCheckNotices,
        dailyDigestEmail: prefs.dailyDigestEmail,
        clientMessageNotification: prefs.clientMessageNotification,
      },
      update: {
        courtDeadlineEmail: prefs.courtDeadlineEmail,
        courtDeadlineSms: prefs.courtDeadlineSms,
        courtDeadlineLeadTime: prefs.courtDeadlineLeadTime,
        timeApprovalAlerts: prefs.timeApprovalAlerts,
        conflictCheckNotices: prefs.conflictCheckNotices,
        dailyDigestEmail: prefs.dailyDigestEmail,
        clientMessageNotification: prefs.clientMessageNotification,
      },
    });

    const updatedAt = saved.updatedAt.toISOString();

    try {
      const dbUser = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true },
      });

      await prisma.auditLog.create({
        data: {
          userId: dbUser ? dbUser.id : null,
          userName: dbUser?.name || context.userName || 'User',
          userRole: context.userRole,
          action: 'NOTIFICATION_PREFERENCES_RESET',
          resourceType: 'NOTIFICATION_PREFERENCES',
          resourceId: userId,
          details: {
            preferences: prefs,
            resetAt: updatedAt,
          } as any,
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
        },
      });
    } catch (err) {
      console.warn('Failed to record notification preferences reset audit log:', err);
    }

    return {
      preferences: prefs,
      gatewayStatus: this.getGatewayStatus(),
      userId,
      updatedAt,
    };
  }

  static async getReadNotificationIds(userId: string): Promise<string[]> {
    const logs = await prisma.auditLog.findMany({
      where: {
        userId,
        action: 'NOTIFICATION_READ',
        resourceType: 'NOTIFICATION_FEED',
      },
      orderBy: { timestamp: 'desc' },
      take: 200,
      select: { resourceId: true },
    });
    return Array.from(new Set(logs.map((l) => l.resourceId).filter((v): v is string => Boolean(v))));
  }

  static async markNotificationsRead(
    userId: string,
    ids: string[],
    context: { userName?: string; userRole?: string; ipAddress?: string; userAgent?: string }
  ): Promise<string[]> {
    const cleanIds = Array.from(new Set((ids || []).map((id) => String(id).trim()).filter(Boolean))).slice(0, 50);
    if (cleanIds.length === 0) return [];

    const existing = await this.getReadNotificationIds(userId);
    const existingSet = new Set(existing);
    const toInsert = cleanIds.filter((id) => !existingSet.has(id));

    if (toInsert.length > 0) {
      await prisma.auditLog.createMany({
        data: toInsert.map((notifId) => ({
          userId,
          userName: context.userName || 'User',
          userRole: context.userRole || 'staff',
          action: 'NOTIFICATION_READ',
          resourceType: 'NOTIFICATION_FEED',
          resourceId: notifId,
          details: { notifId, readAt: new Date().toISOString() } as any,
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
        })),
      });
    }

    return Array.from(new Set([...existing, ...toInsert]));
  }
}

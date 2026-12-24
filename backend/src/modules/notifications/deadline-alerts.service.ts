/**
 * Sends court deadline reminders by e-mail and SMS, as each person chose in Settings > Notifications.
 *
 * Nothing is sent unless the server setting DEADLINE_ALERTS names the channel ("email" or "email,sms"),
 * because SMS costs money and a developer's machine must never write to real staff.
 */
import { prisma } from '../../config/database.js';
import { logger } from '../../utils/logger.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { MailerService } from '../../utils/mailer.js';
import { IntegrationsService } from '../integrations/integrations.service.js';
import { TokenService } from '../auth/token.service.js';
import { TimeService } from '../time/time.service.js';
import { DEFAULT_NOTIFICATION_PREFERENCES, NotificationService } from './notification.service.js';

type Channel = 'email' | 'sms';

interface Alert {
  resourceType: 'CALENDAR_EVENT' | 'TASK';
  id: string;
  type: string;
  title: string;
  when: Date;
  /** Filing deadlines and tasks are dates. Their stored time of day means nothing. */
  dateOnly: boolean;
  location: string | null;
  matterNumber: string | null;
  userIds: string[];
}

const HOUR = 60 * 60 * 1000;
const LONGEST_LEAD_HOURS = 168;
const COURT_EVENT_TYPES = ['Hearing', 'Trial', 'Deposition', 'Filing Deadline'];
const FIRM_TIME_ZONE = 'America/Denver';
/** The daily time reviews the firm set: hour at the firm for each review slot of TimeService. */
const TIME_REVIEW_HOURS: Record<string, number> = { 'slot-noon': 12, 'slot-4pm': 16, 'slot-6pm': 18, 'slot-9pm': 21 };
/** People who approve time */
const TIME_REVIEWER_ROLES = ['super_admin', 'supervisor', 'billing'];

const matterPeople = {
  select: {
    matterNumber: true,
    responsibleAttorneyId: true,
    staffAssignments: { select: { userId: true } },
  },
} as const;

/** The calendar day at the firm, as the UTC midnight that MySQL DATE columns are read as. */
function firmDay(date: Date): Date {
  return new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: FIRM_TIME_ZONE }).format(date)}T00:00:00Z`);
}

function toE164(phone: string | null): string | null {
  const digits = (phone || '').replace(/\D/g, '');
  if ((phone || '').trim().startsWith('+') && digits.length >= 8) return `+${digits}`;
  if (digits.length === 10) return `+1${digits}`;
  return digits.length === 11 && digits.startsWith('1') ? `+${digits}` : null;
}

export class DeadlineAlertService {
  static async run(now: Date = new Date()): Promise<{ sent: number; failed: number }> {
    const gateway = NotificationService.getGatewayStatus();
    const channels: Channel[] = [];
    if (gateway.deadlineEmails && gateway.emailConfigured) channels.push('email');
    if (gateway.deadlineSms && gateway.smsConfigured) channels.push('sms');
    const result = { sent: 0, failed: 0 };
    if (channels.length === 0) return result;

    const alerts = await this.upcoming(now);
    const users = await prisma.user.findMany({
      where: { id: { in: [...new Set(alerts.flatMap((a) => a.userIds))] }, status: 'Active' },
      select: { id: true, name: true, role: true, email: true, phone: true, notificationPreference: true },
    });
    const byId = new Map(users.map((u) => [u.id, u]));

    for (const alert of alerts) {
      for (const userId of alert.userIds) {
        const user = byId.get(userId);
        if (!user) continue;
        const prefs = user.notificationPreference ?? DEFAULT_NOTIFICATION_PREFERENCES;
        const start = alert.dateOnly ? firmDay(now).getTime() : now.getTime();
        if (alert.when.getTime() - start > Number(prefs.courtDeadlineLeadTime) * HOUR) continue;

        for (const channel of channels) {
          if (!(channel === 'email' ? prefs.courtDeadlineEmail : prefs.courtDeadlineSms)) continue;
          const outcome = await this.deliver(alert, user, channel, now);
          if (outcome) result[outcome] += 1;
        }
      }
    }

    if (channels.includes('email')) {
      const digest = await this.sendDailyDigests(now);
      result.sent += digest.sent;
      result.failed += digest.failed;
    }

    return result;
  }

  /** Sends at most one daily morning summary email per firm calendar day to active users with dailyDigestEmail enabled. */
  static async sendDailyDigests(now: Date = new Date()): Promise<{ sent: number; failed: number }> {
    const gateway = NotificationService.getGatewayStatus();
    const result = { sent: 0, failed: 0 };
    if (!gateway.deadlineEmails || !gateway.emailConfigured) return result;

    const firmHour = Number(
      new Intl.DateTimeFormat('en-US', { timeZone: FIRM_TIME_ZONE, hour: 'numeric', hour12: false }).format(now)
    );
    if (firmHour < 8) return result;

    const subscribers = await prisma.user.findMany({
      where: { status: 'Active', notificationPreference: { dailyDigestEmail: true } },
      select: { id: true, name: true, role: true, email: true },
    });
    if (subscribers.length === 0) return result;

    const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: FIRM_TIME_ZONE }).format(now);
    const horizon = new Date(now.getTime() + 48 * HOUR);
    const dayHorizon = new Date(firmDay(now).getTime() + 48 * HOUR);

    for (const user of subscribers) {
      const digestKey = `daily-digest:${dayKey}:${user.id}`;
      if (!(await TokenService.consumeOnce(digestKey, user.id, 10 * 60 * 1000, 'alert'))) continue;

      const [dueTasks, upcomingEvents] = await Promise.all([
        prisma.task.findMany({
          where: {
            assignedToUserId: user.id,
            status: { not: 'Completed' },
            dueDate: { lte: dayHorizon },
          },
          include: { matter: { select: { matterNumber: true } } },
          orderBy: { dueDate: 'asc' },
          take: 25,
        }),
        prisma.calendarEvent.findMany({
          where: {
            startTime: { gte: now, lte: horizon },
            matter: {
              OR: [
                { responsibleAttorneyId: user.id },
                { staffAssignments: { some: { userId: user.id } } },
              ],
            },
          },
          include: { matter: { select: { matterNumber: true } } },
          orderBy: { startTime: 'asc' },
          take: 25,
        }),
      ]);

      if (dueTasks.length === 0 && upcomingEvents.length === 0) {
        await TokenService.revoke(digestKey, 24 * HOUR, { tokenType: 'alert', userId: user.id });
        continue;
      }

      const lines: string[] = [
        `Hello ${user.name},`,
        '',
        `Daily LegalPro Practice Digest (${dayKey}):`,
        '',
        `Upcoming Court & Calendar Events (${upcomingEvents.length}):`,
        ...(upcomingEvents.length > 0
          ? upcomingEvents.map((e) => `- ${e.title} (${e.matter?.matterNumber || 'Firm'}) at ${e.startTime.toISOString()}`)
          : ['- None in the next 48 hours']),
        '',
        `Tasks Due or Overdue (${dueTasks.length}):`,
        ...(dueTasks.length > 0
          ? dueTasks.map((t) => `- [${t.status}] ${t.title} (${t.matter?.matterNumber || 'No matter'}) due ${t.dueDate.toISOString().split('T')[0]}`)
          : ['- None due within 48 hours']),
        '',
        'Manage these alerts in Settings > Notifications.',
      ];

      const mail = await MailerService.sendEmail({
        to: user.email,
        subject: `LegalPro Daily Practice Digest - ${dayKey}`,
        text: lines.join('\n'),
      });

      if (!mail.sent) {
        logger.warn('Daily digest email failed', { userId: user.id, error: mail.error });
        result.failed += 1;
        continue;
      }

      await TokenService.revoke(digestKey, 24 * HOUR, { tokenType: 'alert', userId: user.id });
      await createAuditLog({
        userId: user.id,
        userName: user.name,
        userRole: user.role,
        action: 'DAILY_DIGEST_SENT',
        resourceType: 'NOTIFICATION',
        resourceId: user.id,
        details: { dayKey, taskCount: dueTasks.length, eventCount: upcomingEvents.length },
      });
      result.sent += 1;
    }

    return result;
  }

  /**
   * Reminds the people who approve time at noon, 4, 6 and 9 PM Mountain Time.
   * A review already marked as done is not announced, and an hour after its time a missed reminder is dropped.
   */
  static async sendTimeReviewReminders(now: Date = new Date()): Promise<{ sent: number; failed: number }> {
    const gateway = NotificationService.getGatewayStatus();
    const result = { sent: 0, failed: 0 };
    if (!gateway.deadlineEmails || !gateway.emailConfigured) return result;

    const hour = Number(
      new Intl.DateTimeFormat('en-US', { timeZone: FIRM_TIME_ZONE, hour: 'numeric', hourCycle: 'h23' }).format(now)
    );
    const slotId = Object.keys(TIME_REVIEW_HOURS).find((id) => TIME_REVIEW_HOURS[id] === hour);
    if (!slotId) return result;

    const day = TimeService.getMountainTimeDate(now);
    const slot = (await TimeService.getReviewSlots({ date: day })).find((s) => s.id === slotId);
    if (!slot || slot.reviewStatus === 'Completed') return result;

    const [reviewers, submitted, suggestions] = await Promise.all([
      prisma.user.findMany({
        where: { status: 'Active', role: { in: TIME_REVIEWER_ROLES } },
        select: { id: true, name: true, role: true, email: true, notificationPreference: true },
      }),
      prisma.timeEntry.count({ where: { status: 'Submitted' } }),
      prisma.suggestedBillingCapture.count({ where: { isConverted: false, isDismissed: false } }),
    ]);

    for (const user of reviewers) {
      if (!(user.notificationPreference ?? DEFAULT_NOTIFICATION_PREFERENCES).timeApprovalAlerts) continue;
      const key = `time-review:${day}:${slotId}:${user.id}`;
      if (!(await TokenService.consumeOnce(key, user.id, 10 * 60 * 1000, 'alert'))) continue;

      const mail = await MailerService.sendEmail({
        to: user.email,
        subject: `Time review: ${slot.scheduledTime}`,
        text: [
          `Hello ${user.name},`,
          '',
          `It is time for the ${slot.scheduledTime} time review.`,
          `Time entries waiting for approval: ${submitted}`,
          `Suggested billing items not yet handled: ${suggestions}`,
          '',
          'Open LegalPro > Daily Time Review, and mark the review as done when you have finished.',
          'You can switch these reminders off in Settings > Notifications (time approval alerts).',
        ].join('\n'),
      });
      if (!mail.sent) {
        logger.warn('Time review reminder was not sent', { slotId, userId: user.id, error: mail.error });
        result.failed += 1;
        continue;
      }
      await TokenService.revoke(key, 24 * HOUR, { tokenType: 'alert', userId: user.id });
      await createAuditLog({
        userId: user.id,
        userName: user.name,
        userRole: user.role,
        action: 'TIME_REVIEW_REMINDER_SENT',
        resourceType: 'NOTIFICATION',
        resourceId: slotId,
        details: { day, submitted, suggestions },
      });
      result.sent += 1;
    }
    return result;
  }

  private static async upcoming(now: Date): Promise<Alert[]> {
    const today = firmDay(now);
    const until = (from: Date) => new Date(from.getTime() + LONGEST_LEAD_HOURS * HOUR);
    const [events, tasks] = await Promise.all([
      prisma.calendarEvent.findMany({
        where: {
          startTime: { gt: now, lte: until(now) },
          OR: [{ isCourtAppearance: true }, { eventType: { in: COURT_EVENT_TYPES } }],
        },
        include: { matter: matterPeople },
      }),
      prisma.task.findMany({
        where: {
          urcpRuleReference: { not: null },
          status: { notIn: ['Completed', 'Cancelled'] },
          dueDate: { gte: today, lte: until(today) },
        },
        include: { matter: matterPeople },
      }),
    ]);

    return [
      ...events.map((event): Alert => {
        const dateOnly = event.eventType === 'Filing Deadline';
        const team = event.matter
          ? [event.matter.responsibleAttorneyId, ...event.matter.staffAssignments.map((s) => s.userId)]
          : [event.createdByUserId];
        return {
          resourceType: 'CALENDAR_EVENT',
          id: event.id,
          type: event.eventType,
          title: event.title,
          when: dateOnly ? firmDay(event.startTime) : event.startTime,
          dateOnly,
          location: event.location,
          matterNumber: event.matter?.matterNumber ?? null,
          userIds: [...new Set(team)],
        };
      }),
      ...tasks.map((task): Alert => ({
        resourceType: 'TASK',
        id: task.id,
        type: 'Court deadline',
        title: task.title,
        when: task.dueDate,
        dateOnly: true,
        location: null,
        matterNumber: task.matter.matterNumber,
        userIds: [task.assignedToUserId],
      })),
    ];
  }

  private static async deliver(
    alert: Alert,
    user: { id: string; name: string; role: string; email: string; phone: string | null },
    channel: Channel,
    now: Date
  ): Promise<'sent' | 'failed' | null> {
    const phone = channel === 'sms' ? toE164(user.phone) : null;
    if (channel === 'sms' && !phone) return null;

    // One reminder per person, channel and date. A moved hearing has a new date, so it is announced again.
    // The claim is short until the message is out: if sending fails, it lapses and the next run tries again.
    const key = `deadline-alert:${alert.id}:${alert.when.toISOString()}:${user.id}:${channel}`;
    if (!(await TokenService.consumeOnce(key, user.id, 10 * 60 * 1000, 'alert'))) return null;

    const when = new Intl.DateTimeFormat('en-US', {
      timeZone: alert.dateOnly ? 'UTC' : FIRM_TIME_ZONE,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      ...(alert.dateOnly ? {} : { hour: 'numeric', minute: '2-digit' }),
    }).format(alert.when) + (alert.dateOnly ? '' : ' (Mountain Time)');
    const matter = alert.matterNumber ? `matter ${alert.matterNumber}` : 'no matter';

    let error: string | undefined;
    if (channel === 'email') {
      const mail = await MailerService.sendEmail({
        to: user.email,
        subject: `${alert.type}: ${when}, ${matter}`,
        text: [
          `Hello ${user.name},`,
          '',
          `${alert.type}: ${alert.title}`,
          `When: ${when}`,
          ...(alert.location ? [`Where: ${alert.location}`] : []),
          `Matter: ${alert.matterNumber || 'none'}`,
          '',
          'This is the date saved in LegalPro. Check it against the court record.',
          'You can change these reminders in Settings > Notifications.',
        ].join('\n'),
      });
      if (!mail.sent) error = mail.error || 'Not sent';
    } else {
      // Text messages are not confidential: no title, client name or place
      const sms = await IntegrationsService.sendTwilioSms(phone!, `LegalPro reminder: ${alert.type}, ${when}, ${matter}.`);
      if (!sms.success) error = sms.error || 'Not sent';
    }

    if (error) {
      logger.warn('Deadline reminder was not sent', { channel, resourceId: alert.id, userId: user.id, error });
      return 'failed';
    }
    await TokenService.revoke(key, Math.max(0, alert.when.getTime() - now.getTime()) + 48 * HOUR, {
      tokenType: 'alert',
      userId: user.id,
    });
    await createAuditLog({
      userId: user.id,
      userName: user.name,
      userRole: user.role,
      action: 'DEADLINE_REMINDER_SENT',
      resourceType: alert.resourceType,
      resourceId: alert.id,
      details: { channel, when: alert.when.toISOString(), matterNumber: alert.matterNumber },
    });
    return 'sent';
  }
}

/** Looks for deadlines every 15 minutes. It does not start unless DEADLINE_ALERTS is set. */
export class DeadlineAlertScheduler {
  private static timer: NodeJS.Timeout | null = null;
  private static running = false;

  static start(): void {
    const { deadlineEmails, deadlineSms } = NotificationService.getGatewayStatus();
    if (this.timer || !(deadlineEmails || deadlineSms)) return;
    this.timer = setInterval(() => void this.run(), 15 * 60 * 1000);
    this.timer.unref();
    setTimeout(() => void this.run(), 60_000).unref();
  }

  static stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private static async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const result = await DeadlineAlertService.run();
      if (result.sent || result.failed) logger.info('Deadline reminders', result);
      const reviews = await DeadlineAlertService.sendTimeReviewReminders();
      if (reviews.sent || reviews.failed) logger.info('Time review reminders', reviews);
    } catch (err) {
      logger.error('Deadline reminder check failed', { error: String(err) });
    } finally {
      this.running = false;
    }
  }
}

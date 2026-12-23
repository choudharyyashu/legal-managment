/**
 * Court deadline reminders on a real database. No message leaves the computer: e-mail goes to a list in memory
 * and the Twilio address is answered by this test.
 * Run with TEST_DATABASE_URL pointing at a local test database.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startIsolated } from './isolated-harness.js';

const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'deadline-alerts-test-'));
process.env.STORAGE_ROOT = storage;
delete process.env.DEADLINE_ALERTS;

const HOUR = 3600000;

async function main() {
  const { prisma, api, tokens, users, newClient, newMatter, test, finish, run } = await startIsolated();
  const { DeadlineAlertService, DeadlineAlertScheduler } = await import('../modules/notifications/deadline-alerts.service.js');
  const { MailerService } = await import('../utils/mailer.js');

  const mails: any[] = [];
  const texts: { To: string; Body: string }[] = [];
  let mailFails = false;
  MailerService.setTransporterForTesting({
    sendMail: async (m: any) => {
      if (mailFails) throw new Error('mail server is down');
      mails.push(m);
      return { messageId: `m${mails.length}` };
    },
  } as any);
  Object.assign(process.env, { TWILIO_ACCOUNT_SID: 'ACtest', TWILIO_AUTH_TOKEN: 'test', TWILIO_PHONE_NUMBER: '+15005550006' });
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => {
    if (!String(url).startsWith('https://api.twilio.com/')) return realFetch(url, init);
    texts.push(Object.fromEntries(new URLSearchParams(String(init.body))) as any);
    return new Response(JSON.stringify({ sid: `SM${texts.length}`, status: 'queued' }), { status: 201 });
  }) as any;

  const send = async (now?: Date) => {
    mails.length = 0;
    texts.length = 0;
    return DeadlineAlertService.run(now);
  };
  const clear = async () => {
    await prisma.calendarEvent.deleteMany({});
    await prisma.task.deleteMany({});
  };
  const prefs = (userId: string, data: object) =>
    prisma.userNotificationPreference.upsert({ where: { userId }, create: { userId, ...data }, update: data });

  await clear();
  const client = await newClient('Reminder Secretname');
  const matter = await newMatter(client.id, 'pa-civ', 'Secretname v. Other');
  await prisma.matterStaffAssignment.upsert({
    where: { uq_matter_staff: { matterId: matter.id, userId: users.paralegal } },
    create: { matterId: matter.id, userId: users.paralegal, assignmentRole: 'Paralegal' },
    update: {},
  });
  await prisma.user.update({ where: { id: users.attorney }, data: { phone: '(801) 555-0111' } });
  const emailOf = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).email;
  const [attorneyMail, paralegalMail] = [await emailOf(users.attorney), await emailOf(users.paralegal)];
  const to = () => mails.map((m) => m.to).sort();

  const event = (hours: number, extra: object = {}) =>
    prisma.calendarEvent.create({
      data: {
        matterId: matter.id,
        title: 'Motion hearing Secretname',
        eventType: 'Hearing',
        startTime: new Date(Date.now() + hours * HOUR),
        endTime: new Date(Date.now() + (hours + 1) * HOUR),
        location: 'Third District Court',
        isCourtAppearance: true,
        createdByUserId: users.super_admin,
        ...extra,
      },
    });

  await test('Nothing is sent and nothing starts unless the server switches it on', async () => {
    await event(20);
    assert.deepEqual(await send(), { sent: 0, failed: 0 });
    DeadlineAlertScheduler.start();
    assert.equal((DeadlineAlertScheduler as any).timer, null);
    const status = (await api('GET', '/notifications/preferences', tokens.attorney)).data;
    assert.equal(status.gatewayStatus.deadlineEmails, false, 'the settings screen is told');
    assert.equal(await prisma.auditLog.count({ where: { action: 'DEADLINE_REMINDER_SENT' } }), 0);
  });

  await test('"email" sends e-mail only, to the attorney and staff of the matter, once', async () => {
    process.env.DEADLINE_ALERTS = 'email';
    assert.deepEqual(await send(), { sent: 2, failed: 0 });
    assert.deepEqual(to(), [attorneyMail, paralegalMail].sort());
    assert.equal(texts.length, 0);
    assert.match(mails[0].text, /Motion hearing Secretname/);
    assert.match(mails[0].text, /Third District Court/);
    assert.match(mails[0].subject, /Mountain Time/);
    assert.ok(!mails[0].subject.includes('Secretname'), 'no client name in the subject');
    assert.deepEqual(await send(), { sent: 0, failed: 0 }, 'a second look sends nothing');
    assert.equal(await prisma.auditLog.count({ where: { action: 'DEADLINE_REMINDER_SENT' } }), 2);
  });

  await test('SMS goes to people with a phone number and tells nothing confidential', async () => {
    process.env.DEADLINE_ALERTS = 'email, SMS';
    await send();
    assert.equal(mails.length, 0, 'those e-mails were already sent');
    assert.deepEqual(texts.map((t) => t.To), ['+18015550111']);
    assert.ok(!/Secretname|Third District|Motion/.test(texts[0].Body), texts[0].Body);
    assert.ok(texts[0].Body.includes(matter.matterNumber));
  });

  await test('A hearing that moves is announced again', async () => {
    process.env.DEADLINE_ALERTS = 'email';
    const moved = await prisma.calendarEvent.findFirstOrThrow();
    await prisma.calendarEvent.update({ where: { id: moved.id }, data: { startTime: new Date(Date.now() + 30 * HOUR) } });
    assert.equal((await send()).sent, 2);
    assert.equal((await send()).sent, 0);
  });

  await test("Each person's own choices count", async () => {
    await clear();
    await event(60);
    assert.equal((await send()).sent, 0, 'the default is 48 hours ahead');
    await prefs(users.attorney, { courtDeadlineLeadTime: '72' });
    await prefs(users.paralegal, { courtDeadlineLeadTime: '168', courtDeadlineEmail: false });
    await send();
    assert.deepEqual(to(), [attorneyMail]);
    await prefs(users.paralegal, { courtDeadlineEmail: true });
    await prisma.user.update({ where: { id: users.paralegal }, data: { status: 'Inactive' } });
    assert.equal((await send()).sent, 0, 'nobody who left the firm');
    await prisma.user.update({ where: { id: users.paralegal }, data: { status: 'Active' } });
    await send();
    assert.deepEqual(to(), [paralegalMail]);
  });

  await test('Filing deadlines and court tasks show the saved date, in winter and in summer', async () => {
    await clear();
    await prefs(users.attorney, { courtDeadlineLeadTime: '48' });
    await prefs(users.paralegal, { courtDeadlineLeadTime: '48' });
    // 9:00 in Utah on 5 January is 16:00 UTC, on 6 July 15:00 UTC. 23:30 the evening before is already the next UTC day.
    for (const [now, start, day] of [
      ['2027-01-05T06:30:00Z', '2027-01-06T16:00:00Z', 'Wed, Jan 6, 2027'],
      ['2027-07-05T05:30:00Z', '2027-07-06T15:00:00Z', 'Tue, Jul 6, 2027'],
    ]) {
      await clear();
      await event(0, { eventType: 'Filing Deadline', isCourtAppearance: false, startTime: new Date(start), endTime: new Date(start) });
      await prisma.task.create({
        data: {
          taskCode: `T-${day.replace(/\W/g, '')}-${run}`.slice(0, 50),
          matterId: matter.id,
          title: 'Answer due',
          assignedToUserId: users.paralegal,
          createdByUserId: users.attorney,
          dueDate: new Date(`${start.slice(0, 10)}T00:00:00Z`),
          urcpRuleReference: 'Entered by the attorney',
        },
      });
      await send(new Date(now));
      assert.deepEqual(to(), [attorneyMail, paralegalMail, paralegalMail].sort(), day);
      for (const m of mails) assert.ok(m.subject.includes(`${day}, `) && !/Mountain|AM|PM/.test(m.subject), m.subject);
    }
  });

  await test('Other events, finished tasks, ordinary tasks and past dates are left out', async () => {
    await clear();
    await event(5, { eventType: 'Client Appointment', isCourtAppearance: false });
    await event(-2);
    const task = (title: string, extra: object) =>
      prisma.task.create({
        data: {
          taskCode: `T-${title}-${run}`,
          matterId: matter.id,
          title,
          assignedToUserId: users.paralegal,
          createdByUserId: users.attorney,
          dueDate: new Date(Date.now() + 24 * HOUR),
          ...extra,
        },
      });
    await task('ordinary', {});
    await task('finished', { urcpRuleReference: 'Rule', status: 'Completed' });
    assert.deepEqual(await send(), { sent: 0, failed: 0 });
  });

  await test('Two checks at the same time send one message; a failed one is tried again', async () => {
    await clear();
    await event(10);
    mails.length = 0;
    await Promise.all([DeadlineAlertService.run(), DeadlineAlertService.run(), DeadlineAlertService.run()]);
    assert.deepEqual(to(), [attorneyMail, paralegalMail].sort());

    await clear();
    await event(11);
    mailFails = true;
    assert.deepEqual(await send(), { sent: 0, failed: 2 });
    mailFails = false;
    const { TokenService } = await import('../modules/auth/token.service.js');
    await prisma.revokedToken.updateMany({ where: { tokenType: 'alert', expiresAt: { lt: new Date(Date.now() + 11 * 60000) } }, data: { expiresAt: new Date(0) } });
    await TokenService.cleanupExpiredRevocations();
    assert.equal((await send()).sent, 2);
    await TokenService.cleanupExpiredRevocations();
    assert.equal((await send()).sent, 0, 'sent messages stay remembered');
  });

  MailerService.setTransporterForTesting(null);
  globalThis.fetch = realFetch;
  fs.rmSync(storage, { recursive: true, force: true });
  await finish();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

/** MOCKED: attachments of text messages and time review reminders. No database, no Twilio, no mail server. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'legalpro-text-test-'));
process.env.STORAGE_ROOT = storage;
Object.assign(process.env, { TWILIO_ACCOUNT_SID: 'ACtest', TWILIO_AUTH_TOKEN: 'test', TWILIO_PHONE_NUMBER: '+15005550006' });
delete process.env.DEADLINE_ALERTS;

async function main() {
  const { prisma } = await import('../config/database.js');
  const { CommunicationService } = await import('../modules/communications/communication.service.js');
  const { TextAttachments } = await import('../modules/communications/text-attachments.service.js');
  const { DeadlineAlertService } = await import('../modules/notifications/deadline-alerts.service.js');
  const { MailerService } = await import('../utils/mailer.js');
  const db = prisma as any;
  let passed = 0;
  const test = async (name: string, run: () => Promise<void>) => {
    await run();
    console.log(`PASS ${++passed}: ${name}`);
  };

  const matter = { id: 'm1', clientId: 'c1', matterNumber: '26-PI-0001', responsibleAttorneyId: 'u1' };
  const comms: any[] = [];
  const queue: any[] = [];
  const documents: any[] = [];
  const audits: string[] = [];
  const claims = new Set<string>();
  const byId = (list: any[]) => async ({ where }: any) => list.find((x) => x.id === where.id) || null;
  const change = (list: any[]) => async ({ where, data }: any) => Object.assign(list.find((x) => x.id === where.id), data);

  db.matter.findMany = async () => [{ id: 'm1', matterNumber: matter.matterNumber, client: { id: 'c1', name: 'Test Client', phone: '801-555-0100', email: null } }];
  db.matter.findUnique = async () => matter;
  db.client.findUnique = async () => ({ id: 'c1' });
  db.communication.findFirst = async ({ where }: any) => comms.find((c) => c.sourceIdentifier === where.sourceIdentifier) || null;
  db.communication.findUnique = async (q: any) => {
    const found = await byId(comms)(q);
    return found && { ...found, matter };
  };
  db.communication.create = async ({ data }: any) => (comms.push({ id: `comm-${comms.length + 1}`, createdAt: new Date(), ...data }), comms.at(-1));
  db.communication.update = change(comms);
  db.communication.findMany = async ({ where }: any) => comms.filter((c) => c.summary.includes(where.summary.contains));
  db.unmatchedCommunication.findFirst = async () => null;
  db.unmatchedCommunication.create = async ({ data }: any) => (queue.push({ id: `q-${queue.length + 1}`, ...data }), queue.at(-1));
  db.unmatchedCommunication.findUnique = byId(queue);
  db.unmatchedCommunication.update = change(queue);
  db.document.findUnique = async ({ where }: any) => documents.find((d) => d.documentCode === where.documentCode) || null;
  db.document.create = async ({ data }: any) => (documents.push({ id: `d-${documents.length + 1}`, ...data }), documents.at(-1));
  db.document.updateMany = async () => ({ count: 1 });
  const hidden: any[] = [];
  db.$executeRaw = async (_: any, ...values: any[]) => (hidden.push(values), 1);
  db.auditLog.create = async ({ data }: any) => (audits.push(data.action), data);
  db.revokedToken.create = async ({ data }: any) => {
    if (claims.has(data.tokenHash)) throw Object.assign(new Error('exists'), { code: 'P2002' });
    claims.add(data.tokenHash);
    return data;
  };
  db.revokedToken.upsert = async () => ({});

  let twilioDown = false;
  const requests: { url: string; auth: string | null }[] = [];
  const media = [
    { sid: `ME${'a'.repeat(32)}`, content_type: 'video/mp4' },
    { sid: `ME${'b'.repeat(32)}`, content_type: 'application/x-unknown' },
  ];
  globalThis.fetch = (async (url: any, init: any) => {
    requests.push({ url: String(url), auth: new Headers(init?.headers).get('authorization') });
    if (twilioDown) return new Response('', { status: 404 });
    if (String(url).endsWith('/Media.json')) return Response.json({ media_list: media });
    return new Response(Buffer.from(`file ${String(url).slice(-4)}`));
  }) as any;

  const sms = (sid: string, from: string, extra: object = {}) =>
    CommunicationService.handleTwilioWebhookEvent('SMS', {
      MessageSid: sid, From: from, To: '+15005550006', Body: 'Photos of the car', NumMedia: '2',
      MediaUrl0: 'https://attacker.example/x', ...extra,
    });
  const settled = async (id: string) => {
    await TextAttachments.save(id);
  };
  const sid1 = `MM${'1'.repeat(32)}`;
  const sid2 = `MM${'2'.repeat(32)}`;

  await test('files of a matched text become hidden documents of the matter', async () => {
    const result: any = await sms(sid1, '+18015550100');
    assert.equal(result.status, 'FILED');
    await settled(result.communication.id);
    assert.equal(documents.length, 2);
    assert.equal(documents[0].matterId, 'm1');
    const version = documents[0].versions.create;
    assert.match(version.fileName, /-1\.mp4$/);
    assert.equal(fs.readFileSync(path.join(storage, version.s3StorageKey), 'utf8'), 'file aaaa');
    assert.match(documents[1].versions.create.fileName, /-2\.bin$/);
    assert.equal(hidden.length, 2);
    assert.equal(comms[0].summary, '[2 attachments, saved in the documents of 26-PI-0001] Photos of the car');
    assert.ok(requests.every((r) => r.url.startsWith('https://api.twilio.com/')), 'the address in the message is not used');
    assert.ok(audits.includes('TEXT_ATTACHMENTS_SAVED'));
  });

  await test('the same message again saves nothing twice', async () => {
    const result: any = await sms(sid1, '+18015550100');
    assert.equal(result.isDuplicate, true);
    await settled(result.communication.id);
    assert.equal(documents.length, 2);
    assert.equal(comms.length, 1);
  });

  await test('files of an unknown sender are saved when staff choose the matter, also after a failure', async () => {
    media.forEach((m, i) => (m.sid = `ME${String(i + 5).repeat(32)}`));
    const result: any = await sms(sid2, '+13855550199');
    assert.equal(result.status, 'QUEUED_UNMATCHED');
    assert.match(queue[0].preview, /^\[2 attachments, not saved yet\] Photos/);
    assert.equal(documents.length, 2);

    twilioDown = true;
    const staff: any = { id: 'u1', role: 'paralegal', permissions: [] };
    const filed: any = await CommunicationService.matchCommunication('q-1', { matterId: 'm1', clientId: 'c1', reviewNotes: 'Son of the client' }, staff);
    await settled(filed.id);
    assert.match(queue[0].reviewNotes, /^Son of the client \[EXT_MSG_ID:MM2+\]$/);
    assert.match(comms[1].summary, /not saved yet/, 'the message says that the files are missing');
    assert.equal(documents.length, 2);

    twilioDown = false;
    await TextAttachments.retry();
    assert.equal(documents.length, 4);
    assert.match(comms[1].summary, /^\[2 attachments, saved in the documents/);
  });

  await test('a text without files is saved as before', async () => {
    const before = requests.length;
    const result: any = await sms(`SM${'3'.repeat(32)}`, '+18015550100', { NumMedia: '0', Body: '' });
    await settled(result.communication.id);
    assert.equal(result.communication.summary, '(Empty SMS)');
    assert.equal(requests.length, before);
  });

  // Time reviews
  const mails: any[] = [];
  MailerService.setTransporterForTesting({ sendMail: async (m: any) => (mails.push(m), { messageId: 'x' }) } as any);
  const done: any[] = [];
  db.auditLog.findMany = async () => done;
  db.timeEntry.count = async () => 3;
  db.suggestedBillingCapture.count = async () => 5;
  let asked: any;
  db.user.findMany = async ({ where }: any) => {
    asked = where;
    return [
      { id: 'a', name: 'A', role: 'super_admin', email: 'a@example.test', notificationPreference: null },
      { id: 'b', name: 'B', role: 'billing', email: 'b@example.test', notificationPreference: { timeApprovalAlerts: false } },
    ];
  };
  const at = (iso: string) => DeadlineAlertService.sendTimeReviewReminders(new Date(iso));

  await test('no time review reminder unless the server switches e-mail on', async () => {
    assert.deepEqual(await at('2026-12-24T19:05:00Z'), { sent: 0, failed: 0 });
  });

  await test('reminders go at noon, 4, 6 and 9 PM Mountain Time, in winter and summer, once each', async () => {
    process.env.DEADLINE_ALERTS = 'email';
    for (const [iso, time] of [
      ['2026-12-24T19:05:00Z', '12:00 PM'], ['2026-12-24T23:05:00Z', '4:00 PM'],
      ['2026-12-25T01:05:00Z', '6:00 PM'], ['2026-12-25T04:05:00Z', '9:00 PM'],
      ['2026-07-01T18:05:00Z', '12:00 PM'], ['2026-07-02T03:05:00Z', '9:00 PM'],
    ]) {
      mails.length = 0;
      assert.deepEqual(await at(iso), { sent: 1, failed: 0 }, iso);
      assert.equal(mails[0].to, 'a@example.test', 'not to someone who switched it off');
      assert.ok(mails[0].subject.includes(time), mails[0].subject);
      assert.match(mails[0].text, /approval: 3/);
      assert.deepEqual(await at(iso), { sent: 0, failed: 0 }, 'only once');
    }
    assert.deepEqual(asked.role.in, ['super_admin', 'supervisor', 'billing']);
    for (const iso of ['2026-12-24T18:59:00Z', '2026-12-24T20:01:00Z', '2026-12-24T07:00:00Z']) {
      assert.deepEqual(await at(iso), { sent: 0, failed: 0 }, iso);
    }
  });

  await test('a review already marked as done is not announced', async () => {
    done.push({ resourceId: 'slot-noon', userName: 'A', timestamp: new Date('2026-12-26T19:01:00Z'), details: {} });
    assert.deepEqual(await at('2026-12-26T19:05:00Z'), { sent: 0, failed: 0 });
  });
}

main()
  .then(() => 0, (err) => (console.error(err), 1))
  .then((code) => {
    fs.rmSync(storage, { recursive: true, force: true });
    process.exit(code);
  });

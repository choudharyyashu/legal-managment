import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempStorageRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'legalpro-phase1-4-'));
process.env.STORAGE_ROOT = tempStorageRoot;
process.env.INTEGRATIONS_ENCRYPTION_KEY = 'test-phase1-4-vault-key-32-chars!!';

import { CommunicationService } from '../modules/communications/communication.service.js';
import { TimeService } from '../modules/time/time.service.js';
import { PortalCredentialService } from '../modules/portal/portal-credential.service.js';
import { ClientPortalService } from '../modules/portal/portal.service.js';
import { MailerService } from '../utils/mailer.js';
import { IntegrationsService } from '../modules/integrations/integrations.service.js';
import { OAuthTokenVaultService } from '../modules/integrations/oauth-token-vault.service.js';
import { IntegrationsController } from '../modules/integrations/integrations.controller.js';
import { IntegrationSchedulerService } from '../modules/integrations/integration-sync.service.js';
import { prisma } from '../config/database.js';

let passed = 0;

async function runCase(name: string, fn: () => Promise<void>) {
  await fn();
  console.log(`PASS: ${name}`);
  passed++;
}

async function main() {
  const actor = { id: 'u-att-1', userCode: 'ATT-1', email: 'attorney@firm.com', role: 'attorney', permissions: [] };

  // Shared mock stores
  const comms: any[] = [];
  const unmatched: any[] = [];
  const timeEntries: any[] = [];
  const suggested: any[] = [];
  const matters: any[] = [
    {
      id: 'm-1',
      matterNumber: '26-FAM-0101',
      title: 'Divorce',
      status: 'Active',
      clientId: 'c-1',
      hourlyRate: 350,
      client: { id: 'c-1', name: 'Johnathan Smith', phone: '8015550144', email: 'j.smith@example.com' },
    },
    {
      id: 'm-2',
      matterNumber: '26-PI-0101',
      title: 'PI Claim',
      status: 'Active',
      clientId: 'c-2',
      hourlyRate: 350,
      client: { id: 'c-2', name: 'Client Two', phone: '8015550299', email: 'client2@example.com' },
    },
  ];

  const orig = {
    commFindFirst: (prisma.communication as any).findFirst,
    commFindUnique: (prisma.communication as any).findUnique,
    commCreate: (prisma.communication as any).create,
    commUpdate: (prisma.communication as any).update,
    unmatchedFindFirst: (prisma.unmatchedCommunication as any).findFirst,
    unmatchedCreate: (prisma.unmatchedCommunication as any).create,
    unmatchedUpdate: (prisma.unmatchedCommunication as any).update,
    matterFindMany: (prisma.matter as any).findMany,
    matterFindUnique: (prisma.matter as any).findUnique,
    timeFindFirst: (prisma.timeEntry as any).findFirst,
    timeCreate: (prisma.timeEntry as any).create,
    userFindUnique: (prisma.user as any).findUnique,
    sbFindUnique: (prisma.suggestedBillingCapture as any).findUnique,
    sbUpdateMany: (prisma.suggestedBillingCapture as any).updateMany,
    sbUpdate: (prisma.suggestedBillingCapture as any).update,
    clientFindFirst: (prisma.client as any).findFirst,
    auditCreate: (prisma.auditLog as any).create,
    tx: (prisma as any).$transaction,
    fetch: globalThis.fetch,
  };

  (prisma.matter as any).findMany = async () => matters;
  (prisma.matter as any).findUnique = async ({ where }: any) => matters.find((m) => m.id === where.id) || null;
  (prisma.user as any).findUnique = async ({ where }: any) =>
    where.id === 'u-att-1' ? { id: 'u-att-1', name: 'Attorney', billingRate: 350 } : null;
  (prisma.auditLog as any).create = async () => ({});

  (prisma.communication as any).findFirst = async ({ where }: any) =>
    comms.find((c) => (where.sourceIdentifier ? c.sourceIdentifier === where.sourceIdentifier : false)) || null;
  (prisma.communication as any).findUnique = async ({ where }: any) => {
    const found = comms.find((c) => c.id === where.id);
    return found ? { ...found, matter: matters.find((m) => m.id === found.matterId) || null, client: null } : null;
  };
  (prisma.communication as any).create = async ({ data }: any) => {
    const row = { id: `comm-${comms.length + 1}`, ...data };
    comms.push(row);
    return row;
  };
  (prisma.communication as any).update = async ({ where, data }: any) => {
    const row = comms.find((c) => c.id === where.id);
    Object.assign(row, data);
    return row;
  };

  (prisma.unmatchedCommunication as any).findFirst = async ({ where }: any) => {
    const needle = where?.reviewNotes?.contains;
    return unmatched.find((u) => needle && String(u.reviewNotes || '').includes(needle)) || null;
  };
  (prisma.unmatchedCommunication as any).create = async ({ data }: any) => {
    const row = { id: `unm-${unmatched.length + 1}`, ...data };
    unmatched.push(row);
    return row;
  };
  (prisma.unmatchedCommunication as any).update = async ({ where, data }: any) => {
    const row = unmatched.find((u) => u.id === where.id);
    Object.assign(row, data);
    return row;
  };

  (prisma.timeEntry as any).findFirst = async ({ where }: any) => {
    if (where?.entryCode) {
      return timeEntries.find((t) => t.entryCode === where.entryCode) || null;
    }
    if (where?.OR) {
      for (const cond of where.OR) {
        if (cond.entryCode) {
          const hit = timeEntries.find((t) => t.entryCode === cond.entryCode);
          if (hit) return hit;
        }
        if (cond.description?.contains) {
          const hit = timeEntries.find((t) => String(t.description || '').includes(cond.description.contains));
          if (hit) return hit;
        }
      }
    }
    return null;
  };
  (prisma.timeEntry as any).create = async ({ data }: any) => {
    if (timeEntries.some((t) => t.entryCode === data.entryCode)) {
      const err: any = new Error('Unique constraint failed');
      err.code = 'P2002';
      throw err;
    }
    const row = {
      id: `te-${timeEntries.length + 1}`,
      ...data,
      matter: matters.find((m) => m.id === data.matterId),
      user: { id: 'u-att-1', name: 'Attorney' },
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    timeEntries.push(row);
    return row;
  };

  (prisma.suggestedBillingCapture as any).findUnique = async ({ where }: any) =>
    suggested.find((s) => s.id === where.id) || null;
  (prisma.suggestedBillingCapture as any).updateMany = async ({ where, data }: any) => {
    let count = 0;
    for (const s of suggested) {
      if (
        s.id === where.id &&
        (where.isConverted === undefined || s.isConverted === where.isConverted) &&
        (where.isDismissed === undefined || s.isDismissed === where.isDismissed) &&
        (!where.matterId?.not || s.matterId !== null)
      ) {
        Object.assign(s, data);
        count++;
      }
    }
    return { count };
  };
  (prisma.suggestedBillingCapture as any).update = async ({ where, data }: any) => {
    const s = suggested.find((x) => x.id === where.id);
    Object.assign(s, data);
    return s;
  };

  (prisma as any).$transaction = async (fn: any) => fn(prisma);

  try {
    await runCase('1. Failed incoming call cannot be billed', async () => {
      const res: any = await CommunicationService.handleTwilioWebhookEvent('VOICE', {
        CallSid: 'CA_FAIL_IN_1',
        Direction: 'inbound',
        From: '+18015550144',
        To: '+18015550100',
        CallStatus: 'no-answer',
        CallDuration: '0',
      });
      assert.equal(res.communication.status, 'Delivery Failed');
      assert.equal(res.communication.durationMinutes, null);
      await assert.rejects(
        () => CommunicationService.reviewAndRecordBilling(res.communication.id, { status: 'APPROVED', isBillable: true }, actor),
        (e: any) => e.code === 'NON_BILLABLE_COMMUNICATION_STATUS'
      );
    });

    await runCase('2. Failed outgoing call via StatusCallback cannot be billed', async () => {
      const comm = await (prisma.communication as any).create({
        data: {
          clientId: 'c-1',
          matterId: 'm-1',
          type: 'Voice Call',
          subject: 'Outbound Call',
          sender: 'Counsel',
          recipient: '+18015550144',
          summary: 'Dialing',
          direction: 'OUTBOUND',
          date: new Date(),
          durationMinutes: null,
          status: 'Queued',
          sourceIdentifier: 'CA_FAIL_OUT_1',
        },
      });
      await CommunicationService.handleTwilioStatusWebhook({ CallSid: 'CA_FAIL_OUT_1', CallStatus: 'failed', CallDuration: '0' });
      await assert.rejects(
        () => CommunicationService.reviewAndRecordBilling(comm.id, { status: 'APPROVED', isBillable: true }, actor),
        (e: any) => e.code === 'NON_BILLABLE_COMMUNICATION_STATUS'
      );
    });

    await runCase('3. Zero-duration completed call cannot receive artificial 6-minute billing', async () => {
      const res: any = await CommunicationService.handleTwilioWebhookEvent('VOICE', {
        CallSid: 'CA_ZERO_1',
        Direction: 'inbound',
        From: '+18015550144',
        To: '+18015550100',
        CallStatus: 'completed',
        CallDuration: '0',
      });
      assert.equal(res.communication.durationMinutes, null);
      await assert.rejects(
        () => CommunicationService.reviewAndRecordBilling(res.communication.id, { status: 'APPROVED', isBillable: true }, actor),
        (e: any) => e.code === 'ZERO_DURATION_CALL_NOT_BILLABLE'
      );
    });

    await runCase('4. Successful billable call uses actual duration & concurrent billing is exactly-once', async () => {
      const res: any = await CommunicationService.handleTwilioWebhookEvent('VOICE', {
        CallSid: 'CA_OK_1',
        Direction: 'inbound',
        From: '+18015550144',
        To: '+18015550100',
        CallStatus: 'completed',
        CallDuration: '720',
      });
      assert.equal(res.communication.durationMinutes, 12);

      // Duplicate webhook check
      const dup: any = await CommunicationService.handleTwilioWebhookEvent('VOICE', {
        CallSid: 'CA_OK_1',
        Direction: 'inbound',
        From: '+18015550144',
        To: '+18015550100',
        CallStatus: 'completed',
        CallDuration: '720',
      });
      assert.equal(dup.isDuplicate, true);

      const beforeCount = timeEntries.length;
      const [b1, b2] = await Promise.all([
        CommunicationService.reviewAndRecordBilling(res.communication.id, { status: 'APPROVED', isBillable: true }, actor),
        CommunicationService.reviewAndRecordBilling(res.communication.id, { status: 'APPROVED', isBillable: true }, actor),
      ]);
      assert.equal(timeEntries.length, beforeCount + 1, 'Concurrent billing must create exactly 1 TimeEntry');
      const statuses = [b1.billingStatus, b2.billingStatus].sort();
      assert.deepStrictEqual(statuses, ['ALREADY_BILLED', 'BILLED']);
      assert.equal(timeEntries[timeEntries.length - 1].hours, 0.2);
    });

    await runCase('5. Non-billable SMS creates zero TimeEntry & Apple IPHONE_SYNC is rejected', async () => {
      const sms: any = await CommunicationService.handleTwilioWebhookEvent('SMS', {
        MessageSid: 'SM_NONBILL_1',
        Direction: 'inbound',
        From: '+18015550144',
        To: '+18015550100',
        Body: 'Thanks!',
      });
      const before = timeEntries.length;
      const rev = await CommunicationService.reviewAndRecordBilling(sms.communication.id, { status: 'APPROVED', isBillable: false }, actor);
      assert.equal(rev.billingStatus, 'NOT_BILLED');
      assert.equal(timeEntries.length, before);

      await assert.rejects(
        () =>
          CommunicationService.ingestCommunication(
            {
              channel: 'IPHONE_SYNC' as any,
              direction: 'INBOUND',
              senderIdentifier: '+18015550144',
              recipientIdentifier: '+18015550100',
              content: 'iMessage sync attempt',
            },
            actor
          ),
        (e: any) => e.code === 'APPLE_SYNC_EXCLUDED'
      );
    });

    await runCase('6. Incorrect matter assignment & dismissed/concurrent SuggestedBillingCapture guards', async () => {
      const sms: any = await CommunicationService.handleTwilioWebhookEvent('SMS', {
        MessageSid: 'SM_MISMATCH_1',
        Direction: 'inbound',
        From: '+18015550144',
        To: '+18015550100',
        Body: 'Hello',
      });
      await assert.rejects(
        () =>
          CommunicationService.reviewAndRecordBilling(
            sms.communication.id,
            { status: 'APPROVED', isBillable: true, assignedMatterId: 'm-2', assignedClientId: 'c-1' },
            actor
          ),
        (e: any) => e.code === 'CLIENT_MATTER_MISMATCH'
      );

      suggested.push({
        id: 'sb-dismissed',
        sourceType: 'Timing',
        sourceIdentifier: 'timing:d-1',
        matterId: 'm-1',
        date: new Date(),
        actualDurationSeconds: 600,
        suggestedHours: 0.2,
        matchConfidence: 92,
        activityDescription: 'Dismissed work',
        detectedRate: 400,
        isConverted: false,
        isDismissed: true,
      });
      await assert.rejects(
        () => TimeService.convertSuggestedBilling('sb-dismissed', { userId: 'u-att-1', userRole: 'attorney' }),
        (e: any) => e.code === 'SUGGESTED_BILLING_DISMISSED'
      );

      suggested.push({
        id: 'sb-ok',
        sourceType: 'Timing',
        sourceIdentifier: 'timing:ok-1',
        matterId: 'm-1',
        date: new Date(),
        actualDurationSeconds: 1800,
        suggestedHours: 0.5,
        matchConfidence: 92,
        activityDescription: 'Drafting motion',
        detectedRate: 425,
        isConverted: false,
        isDismissed: false,
      });
      const before = timeEntries.length;
      const results = await Promise.allSettled([
        TimeService.convertSuggestedBilling('sb-ok', { userId: 'u-att-1', userRole: 'attorney' }),
        TimeService.convertSuggestedBilling('sb-ok', { userId: 'u-att-1', userRole: 'attorney' }),
      ]);
      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
      assert.equal(results.filter((r) => r.status === 'rejected').length, 1);
      assert.equal(timeEntries.length, before + 1);
      assert.equal(timeEntries[timeEntries.length - 1].rate, 425, 'Should preserve detectedRate');
    });

    await runCase('7. Portal STORAGE_ROOT persistence & forgotPortalPassword real MailerService dispatch', async () => {
      // Before the database update there is no table for portal passwords: they are kept in the encrypted file.
      (prisma as any).portalCredential = undefined;
      PortalCredentialService.clearCache();
      await PortalCredentialService.setClientCredential('c-1', 'ClientPass#2026');
      const vaultFile = path.join(tempStorageRoot, 'portal_credentials.enc.json');
      assert.ok(fs.existsSync(vaultFile), 'Portal credentials must persist inside STORAGE_ROOT');
      PortalCredentialService.clearCache();
      await PortalCredentialService.verifyClientCredential('c-1', 'ClientPass#2026');
      await assert.rejects(() => PortalCredentialService.verifyClientCredential('c-1', 'WrongPass'));

      const sentEmails: any[] = [];
      MailerService.setTransporterForTesting({
        sendMail: async (msg: any) => {
          sentEmails.push(msg);
          return { messageId: '<portal-reset-test>' };
        },
      });
      (prisma.client as any).findFirst = async () => ({
        id: 'c-1',
        clientNumber: 'CLI-1001',
        name: 'Johnathan Smith',
        email: 'j.smith@example.com',
        status: 'Active',
        portalAccessEnabled: true,
      });

      const forgotRes = await ClientPortalService.forgotPortalPassword('j.smith@example.com');
      assert.equal((forgotRes as any).resetToken, undefined, 'Reset token must not leak in default response');
      assert.equal(sentEmails.length, 1);
      assert.ok(sentEmails[0].text.includes('/portal/login?resetToken='));
      MailerService.setTransporterForTesting(null);
    });

    await runCase('8. Integration fixes: OneDrive personal test/disconnect, M365 batch dedup & uiStatus', async () => {
      OAuthTokenVaultService.saveToken({
        providerId: 'm365',
        accessToken: 'od-tok-1',
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        updatedAt: new Date().toISOString(),
      });
      globalThis.fetch = (async (url: any) => {
        if (String(url).includes('/me/drive')) {
          return new Response(JSON.stringify({ name: 'OneDrive Personal' }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }) as any;

      const probe = await IntegrationsService.testConnection('onedrive');
      assert.equal(probe.success, true);
      assert.equal((probe.details as any)?.mode, 'personal_onedrive');

      await IntegrationsService.disconnect('onedrive');
      assert.equal(OAuthTokenVaultService.getToken('m365'), null, 'Disconnecting onedrive clears shared token when m365 has no separate key');

      // M365 batch webhook dedup handles items independently
      process.env.M365_WEBHOOK_SECRET = 'sec-batch-123';
      const origSync = IntegrationSchedulerService.triggerOutlookSync;
      let syncTriggers = 0;
      IntegrationSchedulerService.triggerOutlookSync = (() => { syncTriggers++; }) as any;

      const makeRes = () => {
        const state: any = { code: 200, body: null };
        return { state, status(c: number) { state.code = c; return this; }, json(b: any) { state.body = b; return this; } };
      };
      const req1: any = {
        query: {},
        body: {
          value: [
            { subscriptionId: 'sub-1', clientState: 'sec-batch-123', resourceData: { id: 'msg-A' }, changeType: 'created' },
            { subscriptionId: 'sub-1', clientState: 'sec-batch-123', resourceData: { id: 'msg-B' }, changeType: 'created' },
          ],
        },
      };
      const res1 = makeRes();
      await IntegrationsController.handleM365Webhook(req1, res1 as any);
      assert.equal(syncTriggers, 1);

      // Re-send msg-A (dup) + msg-C (new) -> must NOT short-circuit on notifications[0]!
      const req2: any = {
        query: {},
        body: {
          value: [
            { subscriptionId: 'sub-1', clientState: 'sec-batch-123', resourceData: { id: 'msg-A' }, changeType: 'created' },
            { subscriptionId: 'sub-1', clientState: 'sec-batch-123', resourceData: { id: 'msg-C' }, changeType: 'created' },
          ],
        },
      };
      const res2 = makeRes();
      await IntegrationsController.handleM365Webhook(req2, res2 as any);
      assert.equal(res2.state.body?.duplicate, undefined, 'New item msg-C in batch must still trigger sync');
      assert.equal(syncTriggers, 2);

      // uiStatus check for timing/twilio/lawpay/judicialink
      process.env.TIMING_API_TOKEN = 'tok_timing_test';
      const statuses = IntegrationsService.getStatuses();
      assert.equal(statuses.find((s) => s.id === 'timing')?.uiStatus, 'Configured');
      assert.equal(statuses.find((s) => s.id === 'twilio')?.uiStatus, 'Not Configured');

      IntegrationSchedulerService.triggerOutlookSync = origSync;
      delete process.env.M365_WEBHOOK_SECRET;
      delete process.env.TIMING_API_TOKEN;
    });
  } finally {
    (prisma.communication as any).findFirst = orig.commFindFirst;
    (prisma.communication as any).findUnique = orig.commFindUnique;
    (prisma.communication as any).create = orig.commCreate;
    (prisma.communication as any).update = orig.commUpdate;
    (prisma.unmatchedCommunication as any).findFirst = orig.unmatchedFindFirst;
    (prisma.unmatchedCommunication as any).create = orig.unmatchedCreate;
    (prisma.unmatchedCommunication as any).update = orig.unmatchedUpdate;
    (prisma.matter as any).findMany = orig.matterFindMany;
    (prisma.matter as any).findUnique = orig.matterFindUnique;
    (prisma.timeEntry as any).findFirst = orig.timeFindFirst;
    (prisma.timeEntry as any).create = orig.timeCreate;
    (prisma.user as any).findUnique = orig.userFindUnique;
    (prisma.suggestedBillingCapture as any).findUnique = orig.sbFindUnique;
    (prisma.suggestedBillingCapture as any).updateMany = orig.sbUpdateMany;
    (prisma.suggestedBillingCapture as any).update = orig.sbUpdate;
    (prisma.client as any).findFirst = orig.clientFindFirst;
    (prisma.auditLog as any).create = orig.auditCreate;
    (prisma as any).$transaction = orig.tx;
    globalThis.fetch = orig.fetch;
    fs.rmSync(tempStorageRoot, { recursive: true, force: true });
  }

  console.log(`\nPhase 1-4 Remediation Summary: ${passed} passed, 0 failed`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

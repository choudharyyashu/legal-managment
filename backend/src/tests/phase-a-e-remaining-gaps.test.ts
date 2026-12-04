/**
 * Phase A-E Remaining Gaps Verification Suite
 * Covers:
 * - Phase A: Integration vault fail-closed decryption, key rotation failure, file preservation & recovery
 * - Phase B: Communication Zod validation (rejecting IPHONE_SYNC) & Twilio single-attempt call safety
 * - Phase C: SuggestedBilling review status & note persistence in MySQL
 * - Phase D: Non-secret config hydration, Dropbox refresh/rotation, LawPay live-key guard, Timing daysBack/team_id, disconnect cleanup
 * - Phase E: Portal upload executable/MIME magic-byte blocking & signature PNG/JPEG validation
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prisma } from '../config/database.js';
import { IntegrationsService } from '../modules/integrations/integrations.service.js';
import { DropboxService } from '../modules/integrations/dropbox.service.js';
import { TimingService } from '../modules/integrations/timing.service.js';
import { OAuthTokenVaultService } from '../modules/integrations/oauth-token-vault.service.js';
import { createCommunicationSchema, ingestCommunicationSchema } from '../modules/communications/communication.validation.js';
import { TimeService } from '../modules/time/time.service.js';
import { ClientPortalService } from '../modules/portal/portal.service.js';

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err: any) {
    console.error(`  FAIL: ${name} -> ${err?.message || err}`);
    throw err;
  }
}

async function run() {
  console.log('\n=== PHASE A-E REMAINING GAPS VERIFICATION ===');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'legalpro-phase-ae-'));
  const origStorageRoot = process.env.STORAGE_ROOT;
  const origEncKey = process.env.INTEGRATIONS_ENCRYPTION_KEY;
  const origNodeEnv = process.env.NODE_ENV;
  const origFetch = globalThis.fetch;

  try {
    process.env.STORAGE_ROOT = tmpRoot;
    process.env.INTEGRATIONS_ENCRYPTION_KEY = 'test-vault-key-32-chars-minimum-01';
    (IntegrationsService as any).configCache = null;
    (IntegrationsService as any).configCachePath = null;
    (OAuthTokenVaultService as any).cache = null;
    (OAuthTokenVaultService as any).cachePath = null;

    // -----------------------------------------------------------------------
    // PHASE A: Vault fail-closed decryption & file preservation
    // -----------------------------------------------------------------------
    await test('Phase A1: Vault writes and decrypts valid configuration', async () => {
      await IntegrationsService.saveConfig('timing', {
        apiToken: 'timing-secret-token-123',
        teamId: 'team-utah-01',
      });
      (IntegrationsService as any).configCache = null;
      const loaded = IntegrationsService.loadSavedConfigurations();
      assert.equal(loaded.timing?.apiToken, 'timing-secret-token-123');
      assert.equal(loaded.timing?.teamId, 'team-utah-01');
    });

    await test('Phase A2: Wrong encryption key throws INTEGRATION_VAULT_DECRYPTION_FAILED and preserves file', () => {
      const encPath = path.join(tmpRoot, 'integrations_config.enc.json');
      const beforeBytes = fs.readFileSync(encPath, 'utf8');

      process.env.INTEGRATIONS_ENCRYPTION_KEY = 'wrong-key-must-fail-decryption-02';
      (IntegrationsService as any).configCache = null;

      let caught: any = null;
      try {
        IntegrationsService.loadSavedConfigurations();
      } catch (err) {
        caught = err;
      }
      assert.ok(caught, 'Expected decryption error');
      assert.equal(caught.code, 'INTEGRATION_VAULT_DECRYPTION_FAILED');
      assert.equal(fs.readFileSync(encPath, 'utf8'), beforeBytes, 'Vault file must not be overwritten');
    });

    await test('Phase A3: Missing encryption key in production fails closed', () => {
      process.env.NODE_ENV = 'production';
      delete process.env.INTEGRATIONS_ENCRYPTION_KEY;
      (IntegrationsService as any).configCache = null;

      let caught: any = null;
      try {
        IntegrationsService.loadSavedConfigurations();
      } catch (err) {
        caught = err;
      }
      assert.ok(caught);
      assert.equal(caught.code, 'INTEGRATION_VAULT_DECRYPTION_FAILED');
      process.env.NODE_ENV = origNodeEnv || 'development';
    });

    await test('Phase A4: Recovery with original key restores saved config', () => {
      process.env.INTEGRATIONS_ENCRYPTION_KEY = 'test-vault-key-32-chars-minimum-01';
      (IntegrationsService as any).configCache = null;
      const loaded = IntegrationsService.loadSavedConfigurations();
      assert.equal(loaded.timing?.apiToken, 'timing-secret-token-123');
    });

    await test('Phase A5: Corrupted vault file throws INTEGRATION_VAULT_DECRYPTION_FAILED without overwriting', () => {
      const encPath = path.join(tmpRoot, 'integrations_config.enc.json');
      const backup = fs.readFileSync(encPath, 'utf8');
      fs.writeFileSync(encPath, '{"corrupted": true', 'utf8');
      (IntegrationsService as any).configCache = null;

      let caught: any = null;
      try {
        IntegrationsService.loadSavedConfigurations();
      } catch (err) {
        caught = err;
      }
      assert.ok(caught);
      assert.equal(caught.code, 'INTEGRATION_VAULT_DECRYPTION_FAILED');
      assert.equal(fs.readFileSync(encPath, 'utf8'), '{"corrupted": true');

      // Restore valid file for subsequent tests
      fs.writeFileSync(encPath, backup, 'utf8');
      (IntegrationsService as any).configCache = null;
    });

    // -----------------------------------------------------------------------
    // PHASE B: Communication Zod validation & Twilio single-attempt call safety
    // -----------------------------------------------------------------------
    await test('Phase B1: ingestCommunicationSchema rejects IPHONE_SYNC & invalid sender', () => {
      const badChannel = ingestCommunicationSchema.safeParse({
        channel: 'IPHONE_SYNC',
        direction: 'INBOUND',
        senderIdentifier: '+18015550100',
        recipientIdentifier: '+18015550199',
        content: 'Test message',
      });
      assert.equal(badChannel.success, false);

      const badSender = ingestCommunicationSchema.safeParse({
        channel: 'SMS',
        direction: 'INBOUND',
        senderIdentifier: 'not-a-phone-or-email',
        recipientIdentifier: '+18015550199',
        content: 'Test message',
      });
      assert.equal(badSender.success, false);

      const validSms = ingestCommunicationSchema.safeParse({
        channel: 'SMS',
        direction: 'INBOUND',
        senderIdentifier: '+18015550100',
        recipientIdentifier: '+18015550199',
        content: 'Client confirmed hearing date',
      });
      assert.equal(validSms.success, true);

      const badComm = createCommunicationSchema.safeParse({ subject: '' });
      assert.equal(badComm.success, false);
    });

    await test('Phase B2: initiateTwilioCall makes exactly 1 HTTP POST attempt on 503/timeout (no duplicate call retry)', async () => {
      process.env.TWILIO_ACCOUNT_SID = 'AC00000000000000000000000000000001';
      process.env.TWILIO_AUTH_TOKEN = 'twilio-test-token';
      process.env.TWILIO_PHONE_NUMBER = '+18015550199';

      let callCount = 0;
      globalThis.fetch = (async () => {
        callCount++;
        return new Response(JSON.stringify({ message: 'Service Unavailable' }), { status: 503 });
      }) as typeof fetch;

      const res = await IntegrationsService.initiateTwilioCall('+18015550100');
      assert.equal(res.success, false);
      assert.equal(callCount, 1, 'POST /Calls.json must never be retried blindly');
    });

    // -----------------------------------------------------------------------
    // PHASE C: SuggestedBilling review status persistence in MySQL
    // -----------------------------------------------------------------------
    await test('Phase C: markSuggestedBillingReviewed persists reviewStatus and reviewNote in MySQL', async () => {
      const testCode = `test:phase-c-${Date.now()}`;
      const created = await prisma.suggestedBillingCapture.create({
        data: {
          sourceType: 'Timing',
          sourceIdentifier: testCode,
          date: new Date('2026-12-01'),
          actualDurationSeconds: 900,
          suggestedHours: 0.3,
          matchConfidence: 0,
          activityDescription: 'Unmatched legal research capture',
        },
      });

      const activeUser = await prisma.user.findFirst({ where: { status: 'Active' }, select: { id: true, role: true } });
      assert.ok(activeUser, 'Expected at least one active user in DB');

      try {
        await TimeService.markSuggestedBillingReviewed(
          created.id,
          { reviewStatus: 'Reviewed', reviewNote: 'Verified client call log before matter assignment' },
          { userId: activeUser.id, userRole: activeUser.role }
        );

        const list = await TimeService.getSuggestedBilling();
        const found = list.find((item) => item.id === created.id);
        assert.ok(found, 'Created suggested billing item should be returned');
        assert.equal(found.reviewStatus, 'Reviewed');
        assert.equal(found.reviewNote, 'Verified client call log before matter assignment');
      } finally {
        await prisma.auditLog.deleteMany({
          where: { resourceType: 'SUGGESTED_BILLING', resourceId: created.id },
        });
        await prisma.suggestedBillingCapture.delete({ where: { id: created.id } });
      }
    });

    // -----------------------------------------------------------------------
    // PHASE D: Non-secret hydration, Dropbox refresh, LawPay guard, Timing, Disconnect
    // -----------------------------------------------------------------------
    await test('Phase D1: getStatuses returns non-secret savedConfig and never leaks secrets', () => {
      const statuses = IntegrationsService.getStatuses();
      const timing = statuses.find((s) => s.id === 'timing');
      assert.ok(timing);
      assert.equal(timing.savedConfig?.teamId, 'team-utah-01');
      assert.ok(timing.configuredSecrets?.includes('apiToken'));
      assert.equal((timing.savedConfig as any)?.apiToken, undefined);
      assert.equal(JSON.stringify(timing).includes('timing-secret-token-123'), false);
    });

    await test('Phase D2: Dropbox getValidAccessToken preserves refreshToken on rotation and testConnection uses it', async () => {
      process.env.DROPBOX_APP_KEY = 'dbx-app-key';
      process.env.DROPBOX_APP_SECRET = 'dbx-app-secret';
      OAuthTokenVaultService.saveToken({
        providerId: 'dropbox',
        accessToken: 'expired-access-token',
        refreshToken: 'original-refresh-token',
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
        updatedAt: new Date().toISOString(),
      });

      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/oauth2/token')) {
          return new Response(
            JSON.stringify({ access_token: 'fresh-access-token', expires_in: 14400 }),
            { status: 200 }
          );
        }
        if (url.includes('/2/users/get_current_account')) {
          return new Response(
            JSON.stringify({ name: { display_name: 'Dusten Heugly' } }),
            { status: 200 }
          );
        }
        return new Response('{}', { status: 404 });
      }) as typeof fetch;

      const testRes = await IntegrationsService.testConnection('dropbox');
      assert.equal(testRes.success, true);
      assert.equal(testRes.status, 'CONNECTED');
      const updatedToken = OAuthTokenVaultService.getToken('dropbox');
      assert.equal(updatedToken?.accessToken, 'fresh-access-token');
      assert.equal(updatedToken?.refreshToken, 'original-refresh-token');
    });

    await test('Phase D3: LawPay testConnection rejects sk_live_ in sandbox mode', async () => {
      const res = await IntegrationsService.testConnection('lawpay', {
        secretKey: 'sk_live_forbidden_key_123',
        merchantId: 'merch_123',
        env: 'sandbox',
      });
      assert.equal(res.success, false);
      assert.equal(res.status, 'BLOCKED');
      assert.equal(res.details?.errorCode, 'LIVE_PAYMENT_PROHIBITED');
    });

    await test('Phase D4: Timing importActivities applies daysBack and TIMING_TEAM_ID', async () => {
      process.env.TIMING_API_TOKEN = 'timing-secret-token-123';
      process.env.TIMING_TEAM_ID = 'team-utah-01';

      let requestedUrl = '';
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        requestedUrl = String(input);
        return new Response(JSON.stringify({ data: [] }), { status: 200 });
      }) as typeof fetch;

      await TimingService.importActivities({ daysBack: 7 });
      assert.ok(requestedUrl.includes('start_date_min='), 'Expected start_date_min computed from daysBack');
      assert.ok(requestedUrl.includes('team_id=team-utah-01'), 'Expected team_id from TIMING_TEAM_ID');
    });

    await test('Phase D5: disconnect revokes Dropbox token and clears provider mappings', async () => {
      OAuthTokenVaultService.setDocumentMapping('doc-1', {
        provider: 'dropbox',
        externalId: 'id:abc',
        folderPath: '/Utah',
      });
      let revokeCalled = false;
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        if (String(input).includes('/2/auth/token/revoke')) {
          revokeCalled = true;
          return new Response('', { status: 200 });
        }
        return new Response('{}', { status: 200 });
      }) as typeof fetch;

      const disc = await IntegrationsService.disconnect('dropbox');
      assert.equal(disc.success, true);
      assert.equal(disc.upstreamRevoked, true);
      assert.equal(revokeCalled, true);
      assert.equal(OAuthTokenVaultService.getDocumentMapping('doc-1'), null);
    });

    // -----------------------------------------------------------------------
    // PHASE E: Portal upload MIME magic-byte & signature image validation
    // -----------------------------------------------------------------------
    await test('Phase E1: Portal upload rejects executable MZ disguised as .pdf and MIME mismatches', () => {
      assert.throws(
        () => (ClientPortalService as any).validatePortalUploadBuffer(Buffer.from('MZ\x90\x00evil'), 'brief.pdf'),
        (err: any) => err.code === 'DISALLOWED_EXECUTABLE_UPLOAD'
      );
      assert.throws(
        () => (ClientPortalService as any).validatePortalUploadBuffer(Buffer.from('Plain text not pdf'), 'brief.pdf'),
        (err: any) => err.code === 'PORTAL_FILE_MIME_MISMATCH'
      );
      const validPdf = (ClientPortalService as any).validatePortalUploadBuffer(Buffer.from('%PDF-1.7\n...'), '../evil/brief.pdf');
      assert.equal(validPdf, 'brief.pdf');
    });

    await test('Phase E2: Signature image validator rejects fake base64 and accepts valid PNG', () => {
      assert.throws(
        () => (ClientPortalService as any).validateAndDecodeSignatureImage(Buffer.from('not-an-image').toString('base64')),
        (err: any) => err.code === 'INVALID_SIGNATURE_IMAGE'
      );
      const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
      const decoded = (ClientPortalService as any).validateAndDecodeSignatureImage(
        `data:image/png;base64,${pngHeader.toString('base64')}`
      );
      assert.equal(decoded.ext, 'png');
      assert.equal(decoded.sha256.length, 64);
    });

    console.log(`\nALL PHASE A-E TESTS PASSED (${passed}/${passed})`);
  } finally {
    globalThis.fetch = origFetch;
    if (origStorageRoot !== undefined) process.env.STORAGE_ROOT = origStorageRoot;
    else delete process.env.STORAGE_ROOT;
    if (origEncKey !== undefined) process.env.INTEGRATIONS_ENCRYPTION_KEY = origEncKey;
    else delete process.env.INTEGRATIONS_ENCRYPTION_KEY;
    if (origNodeEnv !== undefined) process.env.NODE_ENV = origNodeEnv;
    else delete process.env.NODE_ENV;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    await prisma.$disconnect();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

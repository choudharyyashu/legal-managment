import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempStorageRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'legalpro-mail-test-'));
process.env.STORAGE_ROOT = tempStorageRoot;
process.env.INTEGRATIONS_ENCRYPTION_KEY = 'test-integration-vault-key-32-chars!!';

import { MailerService } from '../utils/mailer.js';
import { AuthService } from '../modules/auth/auth.service.js';
import { OAuthTokenVaultService } from '../modules/integrations/oauth-token-vault.service.js';
import { prisma } from '../config/database.js';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    console.log(`PASS: ${name}`);
    passed++;
  } catch (err: any) {
    console.error(`FAIL: ${name} -> ${err?.stack || err?.message || err}`);
    failed++;
  }
}

async function main() {
  const originalFetch = globalThis.fetch;

  await runTest('1. MailerService dispatches password reset via injected SMTP transporter', async () => {
    let sentPayload: any = null;
    MailerService.setTransporterForTesting({
      sendMail: async (mail: any) => {
        sentPayload = mail;
        return { messageId: 'smtp-msg-1' };
      },
    } as any);

    const res = await MailerService.sendPasswordResetEmail({
      to: 'attorney@utahslawyers.com',
      userName: 'Jane Attorney',
      resetUrl: 'http://localhost:3000/reset-password?token=tok_abc123',
    });

    assert.equal(res.sent, true);
    assert.equal(res.provider, 'smtp');
    assert.equal(res.messageId, 'smtp-msg-1');
    assert.equal(sentPayload.to, 'attorney@utahslawyers.com');
    assert.ok(sentPayload.text.includes('/reset-password?token=tok_abc123'));
    assert.ok(sentPayload.html.includes('/reset-password?token=tok_abc123'));

    MailerService.setTransporterForTesting(null);
  });

  await runTest('2. MailerService falls back to connected M365 Outlook when SMTP_HOST is unset', async () => {
    delete process.env.SMTP_HOST;
    process.env.AZURE_TENANT_ID = 'tenant-1';
    process.env.AZURE_CLIENT_ID = 'client-1';
    process.env.AZURE_CLIENT_SECRET = 'secret-1';

    OAuthTokenVaultService.saveToken({
      providerId: 'm365',
      accessToken: 'm365-valid-tok',
      refreshToken: 'm365-ref-tok',
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      updatedAt: new Date().toISOString(),
    });

    let mailBody: any = null;
    globalThis.fetch = (async (url: string, init?: any) => {
      if (url.includes('/sendMail')) {
        mailBody = JSON.parse(init.body);
        return new Response('', { status: 202 });
      }
      return new Response('{}', { status: 404 });
    }) as any;

    const res = await MailerService.sendPasswordResetEmail({
      to: 'staff@utahslawyers.com',
      userName: 'Staff User',
      resetUrl: 'http://localhost:3000/reset-password?token=tok_m365',
    });

    assert.equal(res.sent, true);
    assert.equal(res.provider, 'm365');
    assert.equal(mailBody?.message?.toRecipients?.[0]?.emailAddress?.address, 'staff@utahslawyers.com');
    assert.ok(mailBody?.message?.body?.content?.includes('tok_m365'));

    OAuthTokenVaultService.clearToken('m365');
    globalThis.fetch = originalFetch;
  });

  await runTest('3. AuthService.forgotPassword sends reset email & hides resetToken in default response', async () => {
    let sentPayload: any = null;
    MailerService.setTransporterForTesting({
      sendMail: async (mail: any) => {
        sentPayload = mail;
        return { messageId: 'smtp-msg-2' };
      },
    } as any);

    const origFindUnique = prisma.user.findUnique;
    const origAuditCreate = prisma.auditLog.create;
    let loggedDetails: any = null;

    (prisma.user as any).findUnique = async () => ({
      id: 'u-reset-1',
      name: 'Dusten Counsel',
      email: 'dusten@utahslawyers.com',
      role: 'super_admin',
      status: 'Active',
    });
    (prisma.auditLog as any).create = async ({ data }: any) => {
      loggedDetails = data?.details;
      return { id: 'audit-1' };
    };

    delete process.env.EXPOSE_RESET_TOKEN_FOR_TEST;
    process.env.CLIENT_ORIGIN = 'http://localhost:3000';

    const result = await AuthService.forgotPassword('dusten@utahslawyers.com', { ipAddress: '127.0.0.1' });

    assert.equal(result.resetToken, undefined, 'Reset token must never be exposed in default response');
    assert.ok(result.message.includes('password reset link'));
    assert.equal(sentPayload?.to, 'dusten@utahslawyers.com');
    assert.ok(sentPayload?.html?.includes('http://localhost:3000/reset-password?token='));
    assert.equal(loggedDetails?.emailSent, true);
    assert.equal(loggedDetails?.emailProvider, 'smtp');
    assert.equal(loggedDetails?.resetToken, undefined);

    (prisma.user as any).findUnique = origFindUnique;
    (prisma.auditLog as any).create = origAuditCreate;
    MailerService.setTransporterForTesting(null);
  });

  await runTest('4. AuthService.forgotPassword reports unconfigured error honestly when SMTP and M365 are not configured', async () => {
    MailerService.setTransporterForTesting(null);
    delete process.env.SMTP_HOST;
    OAuthTokenVaultService.clearToken('m365');

    const origFindUnique = prisma.user.findUnique;
    const origAuditCreate = prisma.auditLog.create;

    (prisma.user as any).findUnique = async () => ({
      id: 'u-reset-2',
      name: 'Unconfigured Test',
      email: 'user@utahslawyers.com',
      role: 'attorney',
      status: 'Active',
    });
    (prisma.auditLog as any).create = async () => ({ id: 'audit-2' });

    const result = await AuthService.forgotPassword('user@utahslawyers.com', { ipAddress: '127.0.0.1' });

    assert.equal(result.emailConfigured, false);
    assert.equal(result.emailSent, false);
    assert.equal(result.resetToken, undefined);
    assert.ok(result.message.includes('not configured'));
    assert.ok(!result.message.includes('has been dispatched'));

    (prisma.user as any).findUnique = origFindUnique;
    (prisma.auditLog as any).create = origAuditCreate;
  });

  fs.rmSync(tempStorageRoot, { recursive: true, force: true });
  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

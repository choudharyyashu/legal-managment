import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Isolated temp storage root before importing vault services
const tempStorageRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'legalpro-int-test-'));
process.env.STORAGE_ROOT = tempStorageRoot;
process.env.INTEGRATIONS_ENCRYPTION_KEY = 'test-integration-vault-key-32-chars!!';

import { OAuthTokenVaultService } from '../modules/integrations/oauth-token-vault.service.js';
import { fetchWithRetry, generatePkcePair } from '../modules/integrations/http-retry.js';
import { M365GraphService } from '../modules/integrations/m365-graph.service.js';
import { DropboxService } from '../modules/integrations/dropbox.service.js';
import { IntegrationsService } from '../modules/integrations/integrations.service.js';
import { IntegrationsController } from '../modules/integrations/integrations.controller.js';
import { IntegrationSyncService, IntegrationSchedulerService } from '../modules/integrations/integration-sync.service.js';
import { StorageService } from '../modules/documents/storage/storage.service.js';
import { DraftService } from '../modules/documents/drafts/draft.service.js';
import { DocumentService } from '../modules/documents/document.service.js';
import { MatterService } from '../modules/matters/matter.service.js';
import { SandboxProvidersService } from '../modules/integrations/sandbox-providers.service.js';
import { CosmolexBridgeService } from '../modules/integrations/cosmolex-bridge.service.js';
import { CommunicationService } from '../modules/communications/communication.service.js';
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

function jsonResponse(body: any, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

async function main() {
  const originalFetch = globalThis.fetch;

  await runTest('1. OAuthTokenVaultService honors STORAGE_ROOT & persists PKCE state + webhook dedup', async () => {
    const pkce = generatePkcePair();
    assert.ok(pkce.codeVerifier.length >= 32);
    assert.ok(pkce.codeChallenge.length >= 32);

    OAuthTokenVaultService.savePendingOAuthState('state-123', {
      provider: 'm365',
      redirectUri: 'http://localhost:5000/api/v1/integrations/oauth/m365/callback',
      codeVerifier: pkce.codeVerifier,
      expiresAt: Date.now() + 60_000,
    });

    const vaultFile = path.resolve(tempStorageRoot, 'oauth_tokens.enc.json');
    assert.ok(fs.existsSync(vaultFile), 'Vault file should be created under STORAGE_ROOT');

    const consumed = OAuthTokenVaultService.consumePendingOAuthState('state-123');
    assert.equal(consumed?.provider, 'm365');
    assert.equal(consumed?.codeVerifier, pkce.codeVerifier);
    assert.equal(OAuthTokenVaultService.consumePendingOAuthState('state-123'), null);

    assert.equal(OAuthTokenVaultService.hasProcessedWebhookEvent('evt-1'), false);
    OAuthTokenVaultService.markWebhookEventProcessed('evt-1');
    assert.equal(OAuthTokenVaultService.hasProcessedWebhookEvent('evt-1'), true);
  });

  await runTest('2. fetchWithRetry retries transient 503 and succeeds on retry', async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      if (calls === 1) return jsonResponse({ error: 'busy' }, 503);
      return jsonResponse({ ok: true }, 200);
    }) as any;

    const res = await fetchWithRetry('https://example.test/api', {}, { maxRetries: 2, baseDelayMs: 10 });
    assert.equal(res.status, 200);
    assert.equal(calls, 2);
    globalThis.fetch = originalFetch;
  });

  await runTest('3. M365 Graph PKCE OAuth, sendOutlookEmail, webhook subscription, and personal OneDrive CRUD', async () => {
    process.env.AZURE_TENANT_ID = 'tenant-test-id';
    process.env.AZURE_CLIENT_ID = 'client-test-id';
    process.env.AZURE_CLIENT_SECRET = 'client-test-secret';
    process.env.M365_WEBHOOK_SECRET = 'm365-webhook-secret-123';

    const auth = M365GraphService.getAuthorizationUrl('http://localhost:5000/cb', 'st-m365');
    assert.ok(auth.authUrl.includes('code_challenge='));
    assert.ok(auth.authUrl.includes('code_challenge_method=S256'));
    assert.ok(auth.codeVerifier);

    const fetchCalls: string[] = [];
    globalThis.fetch = (async (url: string, init?: any) => {
      fetchCalls.push(`${init?.method || 'GET'} ${url}`);
      if (url.includes('/oauth2/v2.0/token')) {
        return jsonResponse({ access_token: 'm365-tok', refresh_token: 'm365-ref', expires_in: 3600 });
      }
      if (url.includes('/sendMail')) {
        return new Response('', { status: 202 });
      }
      if (url.includes('/subscriptions')) {
        return jsonResponse({ id: 'sub-999', expirationDateTime: new Date(Date.now() + 86400_000).toISOString() }, 201);
      }
      if (url.includes('/me/drive/root:/LegalPro/26-PI-0101:/children')) {
        return jsonResponse({ value: [{ id: 'od-1', name: 'Demand.pdf', size: 120 }] });
      }
      if (url.includes('/me/drive/root:/LegalPro/26-PI-0101/Demand.pdf:/content')) {
        return jsonResponse({ id: 'od-1', webUrl: 'https://onedrive.live.com/od-1' }, 201);
      }
      if (url.includes('/me/drive/root:/LegalPro/26-PI-0101')) {
        return jsonResponse({ id: 'folder-1', name: '26-PI-0101' });
      }
      if (url.includes('/me/drive/root:/LegalPro')) {
        return jsonResponse({ id: 'root-1', name: 'LegalPro' });
      }
      if (url.includes('/me/drive/items/od-1/content')) {
        return new Response('PDF-BYTES', { status: 200, headers: { 'content-type': 'application/pdf' } });
      }
      return jsonResponse({}, 404);
    }) as any;

    const tok = await M365GraphService.exchangeAuthorizationCode('code-1', 'http://localhost:5000/cb', auth.codeVerifier);
    assert.equal(tok.connected, true);

    const mail = await M365GraphService.sendOutlookEmail({ to: ['client@example.com'], subject: 'Case Update', bodyText: 'Hello' });
    assert.equal(mail.sent, true);

    const sub = await M365GraphService.ensureWebhookSubscription({ notificationUrl: 'https://app.test/webhooks/m365' });
    assert.equal(sub.subscriptionId, 'sub-999');

    const uploaded = await M365GraphService.uploadDocumentToOneDrive({
      matterNumber: '26-PI-0101',
      fileName: 'Demand.pdf',
      buffer: Buffer.from('PDF-BYTES'),
    });
    assert.equal(uploaded.itemId, 'od-1');

    const listed = await M365GraphService.listOneDriveMatterFiles('26-PI-0101');
    assert.equal(listed.length, 1);

    const downloaded = await M365GraphService.downloadOneDriveDocument('od-1');
    assert.equal(downloaded.buffer.toString('utf8'), 'PDF-BYTES');

    assert.ok(fetchCalls.some((c) => c.includes('/sendMail')));
    globalThis.fetch = originalFetch;
  });

  await runTest('4. Dropbox PKCE OAuth, downloadDocument, and IntegrationsService status check', async () => {
    process.env.DROPBOX_APP_KEY = 'dbx-key';
    process.env.DROPBOX_APP_SECRET = 'dbx-secret';

    const auth = DropboxService.getAuthorizationUrl('http://localhost:5000/cb', 'st-dbx');
    assert.ok(auth.authUrl.includes('code_challenge='));

    globalThis.fetch = (async (url: string) => {
      if (url.includes('oauth2/token')) {
        return jsonResponse({ access_token: 'dbx-tok', refresh_token: 'dbx-ref', expires_in: 14400 });
      }
      if (url.includes('/2/files/download')) {
        return new Response('DROPBOX-FILE', {
          status: 200,
          headers: { 'dropbox-api-result': JSON.stringify({ id: 'id:1', name: 'ExhibitA.pdf' }) },
        });
      }
      return jsonResponse({});
    }) as any;

    const exchanged = await DropboxService.exchangeAuthorizationCode('dbx-code', 'http://localhost:5000/cb', auth.codeVerifier);
    assert.equal(exchanged.connected, true);

    const dl = await DropboxService.downloadDocument('/Utah-Litigation-Discovery/26-PI-0101/ExhibitA.pdf');
    assert.equal(dl.buffer.toString('utf8'), 'DROPBOX-FILE');
    assert.equal(dl.metadata?.name, 'ExhibitA.pdf');

    const statuses = IntegrationsService.getStatuses();
    const dbxStatus = statuses.find((s) => s.id === 'dropbox');
    assert.equal(dbxStatus?.status, 'CONNECTED');
    assert.equal(dbxStatus?.uiStatus, 'Connected');
    assert.equal(dbxStatus?.oauthConnected, true);

    globalThis.fetch = originalFetch;
  });

  await runTest('5. CosmoLex real API handshake in testConnection & syncMatterWithCosmoLex', async () => {
    process.env.COSMOLEX_API_KEY = 'clx_test_api_key_12345';
    process.env.COSMOLEX_FIRM_ID = 'FIRM-UT-01';
    process.env.COSMOLEX_API_BASE_URL = 'https://sandbox-api.cosmolex.com/v1';

    globalThis.fetch = (async (url: string) => {
      if (url.includes('/matters?limit=1')) {
        return jsonResponse({ data: [] }, 200);
      }
      if (url.includes('/matters/sync')) {
        return jsonResponse({ id: 'clx-matter-88' }, 200);
      }
      return jsonResponse({ message: 'Unauthorized' }, 401);
    }) as any;

    const okProbe = await IntegrationsService.testConnection('cosmolex');
    assert.equal(okProbe.success, true);
    assert.equal(okProbe.status, 'CONNECTED');
    assert.equal(okProbe.details?.verified, true);

    const origFindUnique = prisma.matter.findUnique;
    (prisma.matter as any).findUnique = async () => ({
      id: 'm-1',
      matterNumber: '26-PI-0101',
      title: 'Test PI Matter',
      status: 'Active',
      practiceArea: 'Personal Injury',
      client: { clientNumber: 'CL-001', name: 'Jane Doe' },
    });

    const synced = await CosmolexBridgeService.syncMatterWithCosmoLex('m-1');
    assert.equal(synced.systemOfRecord, 'COSMOLEX');
    assert.equal(synced.synced, true);
    assert.equal(synced.externalMatterId, 'clx-matter-88');

    (prisma.matter as any).findUnique = origFindUnique;
    globalThis.fetch = originalFetch;
  });

  await runTest('6. Twilio outbound call & status webhook update', async () => {
    process.env.TWILIO_ACCOUNT_SID = 'AC' + '0'.repeat(32);
    process.env.TWILIO_AUTH_TOKEN = 'twilio-auth-token-123';
    process.env.TWILIO_PHONE_NUMBER = '+18015550199';

    globalThis.fetch = (async () => jsonResponse({ sid: 'CA999', status: 'queued' }, 201)) as any;

    const callRes = await IntegrationsService.initiateTwilioCall('+18015550100');
    assert.equal(callRes.success, true);
    assert.equal(callRes.callSid, 'CA999');

    const origFindFirst = prisma.communication.findFirst;
    const origUpdate = prisma.communication.update;
    (prisma.communication as any).findFirst = async () => ({ id: 'comm-1', status: 'Pending Review', durationMinutes: 1 });
    (prisma.communication as any).update = async ({ data }: any) => ({ id: 'comm-1', ...data });

    const webhookRes = await CommunicationService.handleTwilioStatusWebhook({
      CallSid: 'CA999',
      CallStatus: 'completed',
      CallDuration: '125',
    });
    assert.equal(webhookRes.updated, true);
    assert.equal(webhookRes.status, 'Filed');
    assert.equal(webhookRes.durationMinutes, 3);

    (prisma.communication as any).findFirst = origFindFirst;
    (prisma.communication as any).update = origUpdate;
    globalThis.fetch = originalFetch;
  });

  await runTest('7. DocuSign & LawPay sandbox extensions + live-key guards', async () => {
    process.env.DOCUSIGN_ENV = 'demo';
    process.env.DOCUSIGN_INTEGRATION_KEY = 'ds-key';
    process.env.DOCUSIGN_SECRET_KEY = 'ds-secret';
    process.env.DOCUSIGN_ACCOUNT_ID = 'ds-acct';
    OAuthTokenVaultService.saveToken({
      providerId: 'docusign',
      accessToken: 'ds-tok',
      updatedAt: new Date().toISOString(),
    });

    process.env.LAWPAY_ENV = 'sandbox';
    process.env.LAWPAY_SECRET_KEY = 'sk_test_lawpay_123';
    process.env.LAWPAY_PUBLIC_KEY = 'm_public';
    process.env.LAWPAY_TRUST_ACCOUNT_ID = 'acct_trust_1';
    process.env.LAWPAY_OPERATING_ACCOUNT_ID = 'acct_oper_1';
    const lawPay: Array<{ url: string; method: string; auth: string; body: any }> = [];
    const merchant = { id: 'merch_1', name: 'Test Firm', public_key: 'm_public', merchant_accounts: [{ id: 'acct_trust_1', status: 'ACTIVE', trust_account: true }, { id: 'acct_oper_1', status: 'ACTIVE', trust_account: false }] };
    let chargeAnswer: () => Response = () => jsonResponse({ id: 'ch-1', type: 'CHARGE', status: 'AUTHORIZED', account_id: 'acct_trust_1' });

    const origFindUnique = prisma.matter.findUnique;
    const origDocCreate = prisma.document.create;
    (prisma.matter as any).findUnique = async () => ({ id: 'm-1', matterNumber: '26-PI-0101' });
    const origFindFirst = prisma.matter.findFirst;
    (prisma.matter as any).findFirst = async () => ({ id: 'm-1', matterNumber: '26-PI-0101' });
    (prisma.document as any).create = async ({ data }: any) => ({ id: 'doc-1', ...data });

    globalThis.fetch = (async (url: string, init: any = {}) => {
      if (url.startsWith('https://api.8am.com/')) {
        lawPay.push({ url, method: init.method || 'GET', auth: Buffer.from(String(init.headers.Authorization).replace('Basic ', ''), 'base64').toString(), body: init.body ? JSON.parse(init.body) : null });
        if (url.endsWith('/v1/merchant')) return jsonResponse(merchant);
        if (url.endsWith('/v1/tokens')) return jsonResponse({ id: 'tok-1' });
        if (url.endsWith('/v1/charges')) return chargeAnswer();
        if (url.endsWith('/v1/transactions/ch-1')) return jsonResponse({ id: 'ch-1', status: 'COMPLETED', amount: 50000 });
        return jsonResponse({ messages: [{ code: 'not_found', message: 'No such thing' }] }, 404);
      }
      if (url.includes('/documents/combined')) {
        return new Response('SIGNED-PDF', { status: 200, headers: { 'content-type': 'application/pdf' } });
      }
      if (url.includes('/envelopes/env-1')) {
        return jsonResponse({ envelopeId: 'env-1', status: 'completed' });
      }
      return jsonResponse({});
    }) as any;

    const envStatus = await SandboxProvidersService.getDocuSignEnvelopeStatus('env-1');
    assert.equal(envStatus.status, 'completed');

    const signedDoc = await SandboxProvidersService.downloadSignedEnvelopeDocument({
      envelopeId: 'env-1',
      matterId: 'm-1',
    });
    assert.equal(signedDoc.documentId, 'doc-1');

    // Each account is charged on its own, with the published test card, by Basic sign-in with an empty password.
    const pay = (accountCategory: 'TRUST' | 'OPERATING', extra: any = {}) => SandboxProvidersService.initiateSandboxPayment({ matterId: 'm-1', amountCents: 50000, accountCategory, ...extra });
    assert.equal((await pay('TRUST')).transactionId, 'ch-1');
    await pay('OPERATING');
    const tokens = lawPay.filter((c) => c.url.endsWith('/v1/tokens'));
    const charges = lawPay.filter((c) => c.url.endsWith('/v1/charges'));
    assert.deepEqual(charges.map((c) => c.body.account_id), ['acct_trust_1', 'acct_oper_1']);
    assert.ok(charges.every((c) => c.auth === 'sk_test_lawpay_123:' && c.body.method === 'tok-1' && c.body.amount === 50000 && c.body.reference === 'TEST-26-PI-0101'));
    assert.ok(tokens.every((c) => c.auth === 'm_public:' && c.body.number === '4242424242424242'));
    assert.notEqual(charges[0].body.source_id, charges[1].body.source_id);

    // A token of a person, a swapped account and an unknown account charge nothing.
    await assert.rejects(() => pay('TRUST', { methodToken: 'tok-client' }), (e: any) => e.code === 'LAWPAY_TEST_CARD_ONLY');
    await assert.rejects(() => pay('TRUST', { amountCents: 10.5 }), (e: any) => e.code === 'INVALID_AMOUNT');
    process.env.LAWPAY_TRUST_ACCOUNT_ID = 'acct_oper_1';
    await assert.rejects(() => pay('TRUST'), (e: any) => e.code === 'LAWPAY_ACCOUNT_MISMATCH' && /not a trust/.test(e.message));
    process.env.LAWPAY_TRUST_ACCOUNT_ID = 'acct_unknown';
    await assert.rejects(() => pay('TRUST'), (e: any) => e.code === 'LAWPAY_ACCOUNT_MISMATCH');
    process.env.LAWPAY_TRUST_ACCOUNT_ID = 'acct_trust_1';
    assert.equal(lawPay.filter((c) => c.url.endsWith('/v1/charges')).length, 2);

    // The gateway's reason is passed on, and a charge without an answer is not sent again.
    chargeAnswer = () => jsonResponse({ messages: [{ code: 'card_declined', message: 'Card was declined' }] }, 422);
    await assert.rejects(() => pay('TRUST'), /Card was declined/);
    chargeAnswer = () => { throw new Error('timeout'); };
    await assert.rejects(() => pay('TRUST'), (e: any) => e.code === 'LAWPAY_RESULT_UNKNOWN');
    assert.equal(lawPay.filter((c) => c.url.endsWith('/v1/charges')).length, 4);

    const txStatus = await SandboxProvidersService.getLawPaySandboxTransactionStatus('ch-1');
    assert.equal(txStatus.status, 'COMPLETED');
    assert.equal(txStatus.amountCents, 50000);

    const good = { secretKey: 'sk_test_lawpay_123', merchantId: 'merch_1', trustAccountId: 'acct_trust_1', operatingAccountId: 'acct_oper_1' };
    assert.equal((await IntegrationsService.testConnection('lawpay', good)).success, true);
    assert.match((await IntegrationsService.testConnection('lawpay', { ...good, merchantId: 'merch_2' })).message, /belongs to merchant merch_1/);
    assert.match((await IntegrationsService.testConnection('lawpay', { ...good, trustAccountId: 'acct_oper_1' })).message, /not a trust/);

    await assert.rejects(
      () => SandboxProvidersService.createLawPaySandboxPaymentLink({ matterId: 'm-1', amountCents: 50000, accountCategory: 'TRUST' }),
      (e: any) => e.code === 'LAWPAY_PAYMENT_LINK_NOT_AVAILABLE'
    );

    // Verify live key guard
    process.env.LAWPAY_SECRET_KEY = 'sk_live_forbidden';
    await assert.rejects(
      () => SandboxProvidersService.createLawPaySandboxPaymentLink({ matterId: 'm-1', amountCents: 1000, accountCategory: 'TRUST' }),
      (e: any) => e.code === 'LIVE_PAYMENT_PROHIBITED'
    );
    (prisma.matter as any).findFirst = origFindFirst;

    (prisma.matter as any).findUnique = origFindUnique;
    (prisma.document as any).create = origDocCreate;
    globalThis.fetch = originalFetch;
  });

  await runTest('8. IntegrationsService.getStorageDir honors STORAGE_ROOT & encrypts configs', async () => {
    const dir = IntegrationsService.getStorageDir();
    assert.equal(path.resolve(dir), path.resolve(tempStorageRoot));
    await IntegrationsService.saveConfiguration('timing', { apiToken: 'tok_test_timing_123456' });
    const encConfig = path.resolve(tempStorageRoot, 'integrations_config.enc.json');
    assert.ok(fs.existsSync(encConfig), 'Encrypted integration config should be written under STORAGE_ROOT');
    const raw = fs.readFileSync(encConfig, 'utf8');
    assert.ok(!raw.includes('tok_test_timing_123456'), 'Secret must be encrypted at rest');
    assert.ok(raw.includes('__encrypted'), 'Encrypted envelope expected');
  });

  await runTest('9. Unified OAuth statuses across m365, onedrive, dropbox & docusign (Connected/Auth Required/Expired)', async () => {
    // Clear tokens and verify Authorization Required when client creds exist
    OAuthTokenVaultService.clearToken('m365');
    OAuthTokenVaultService.clearToken('onedrive');
    OAuthTokenVaultService.clearToken('dropbox');
    OAuthTokenVaultService.clearToken('docusign');
    delete process.env.DROPBOX_ACCESS_TOKEN;
    delete process.env.DOCUSIGN_ACCESS_TOKEN;

    process.env.AZURE_TENANT_ID = 'tenant-1';
    process.env.AZURE_CLIENT_ID = 'client-1';
    process.env.SHAREPOINT_SITE_URL = 'https://contoso.sharepoint.com/sites/legal';
    process.env.DROPBOX_APP_KEY = 'dbx-key';
    process.env.DROPBOX_APP_SECRET = 'dbx-secret';
    process.env.DOCUSIGN_INTEGRATION_KEY = 'ds-key';
    process.env.DOCUSIGN_ACCOUNT_ID = 'ds-acct';

    let statuses = IntegrationsService.getStatuses();
    for (const id of ['m365', 'onedrive', 'dropbox', 'docusign']) {
      const s = statuses.find((i) => i.id === id);
      assert.equal(s?.uiStatus, 'Authorization Required', `${id} should be Authorization Required without token`);
      assert.equal(s?.oauthConnected, false);
    }

    // Expired token without refreshToken -> Expired
    OAuthTokenVaultService.saveToken({
      providerId: 'docusign',
      accessToken: 'expired-tok',
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
      updatedAt: new Date().toISOString(),
    });
    statuses = IntegrationsService.getStatuses();
    const dsExpired = statuses.find((i) => i.id === 'docusign');
    assert.equal(dsExpired?.uiStatus, 'Expired');
    assert.equal(dsExpired?.status, 'TOKEN_EXPIRED');
    assert.equal(dsExpired?.oauthConnected, false);

    // Valid token -> Connected
    OAuthTokenVaultService.saveToken({
      providerId: 'm365',
      accessToken: 'valid-m365-tok',
      refreshToken: 'valid-m365-ref',
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      updatedAt: new Date().toISOString(),
    });
    statuses = IntegrationsService.getStatuses();
    assert.equal(statuses.find((i) => i.id === 'm365')?.uiStatus, 'Connected');
    assert.equal(statuses.find((i) => i.id === 'onedrive')?.uiStatus, 'Connected');
  });

  await runTest('10. DocuSign token refresh & signed webhook DocumentDraft + Document lifecycle', async () => {
    process.env.DOCUSIGN_ENV = 'demo';
    process.env.DOCUSIGN_INTEGRATION_KEY = 'ds-key';
    process.env.DOCUSIGN_SECRET_KEY = 'ds-secret';
    process.env.DOCUSIGN_ACCOUNT_ID = 'ds-acct';
    process.env.DOCUSIGN_CONNECT_HMAC_KEY = 'ds-hmac-secret';

    OAuthTokenVaultService.saveToken({
      providerId: 'docusign',
      accessToken: 'old-expired-tok',
      refreshToken: 'ds-refresh-tok',
      expiresAt: new Date(Date.now() - 10_000).toISOString(),
      updatedAt: new Date().toISOString(),
    });

    OAuthTokenVaultService.setDocumentMapping('docusign:env-webhook-1', {
      provider: 'docusign',
      externalId: 'env-webhook-1',
      folderPath: 'm-1',
      lastRev: 'draft-1',
    });

    let refreshedCalled = false;
    let draftUpdatedData: any = null;
    const origMatterFind = prisma.matter.findUnique;
    const origDocCreate = prisma.document.create;
    const origDraftUpdate = prisma.documentDraft.update;
    const origAuditCreate = prisma.auditLog.create;

    (prisma.matter as any).findUnique = async () => ({ id: 'm-1', clientId: 'c-1', matterNumber: '26-PI-0101' });
    (prisma.document as any).create = async ({ data }: any) => ({ id: 'doc-signed-1', ...data });
    (prisma.documentDraft as any).update = async ({ data }: any) => {
      draftUpdatedData = data;
      return { id: 'draft-1', ...data };
    };
    (prisma.auditLog as any).create = async () => ({ id: 'audit-1' });

    globalThis.fetch = (async (url: string) => {
      if (url.includes('/oauth/token')) {
        refreshedCalled = true;
        return jsonResponse({ access_token: 'new-ds-tok', refresh_token: 'new-ds-ref', expires_in: 28800 });
      }
      if (url.includes('/documents/combined')) {
        return new Response('SIGNED-DOC-BYTES', { status: 200, headers: { 'content-type': 'application/pdf' } });
      }
      return jsonResponse({});
    }) as any;

    const payload = { event: 'envelope-completed', data: { envelopeId: 'env-webhook-1' } };
    const raw = JSON.stringify(payload);
    const sig = crypto.createHmac('sha256', 'ds-hmac-secret').update(raw, 'utf8').digest('base64');

    let statusCode = 200;
    let jsonBody: any = null;
    const req: any = {
      body: payload,
      rawBody: Buffer.from(raw, 'utf8'),
      get: (h: string) => (h.toLowerCase() === 'x-docusign-signature-1' ? sig : undefined),
    };
    const res: any = {
      status: (c: number) => {
        statusCode = c;
        return res;
      },
      json: (b: any) => {
        jsonBody = b;
        return res;
      },
    };

    await IntegrationsController.handleDocuSignWebhook(req, res);
    assert.equal(statusCode, 200);
    assert.equal(jsonBody?.success, true);
    assert.equal(refreshedCalled, true);
    assert.equal(draftUpdatedData?.status, 'Signed');
    assert.equal(draftUpdatedData?.finalDocumentId, 'doc-signed-1');

    // Duplicate webhook should short-circuit
    await IntegrationsController.handleDocuSignWebhook(req, res);
    assert.equal(jsonBody?.duplicate, true);

    (prisma.matter as any).findUnique = origMatterFind;
    (prisma.document as any).create = origDocCreate;
    (prisma.documentDraft as any).update = origDraftUpdate;
    (prisma.auditLog as any).create = origAuditCreate;
    globalThis.fetch = originalFetch;
  });

  await runTest('11. LawPay transactional webhook: partial/full invoice update, duplicate dedup, failed & unconfirmed events', async () => {
    process.env.LAWPAY_ENV = 'sandbox';
    process.env.LAWPAY_SECRET_KEY = 'sk_test_lawpay_123';
    process.env.LAWPAY_TRUST_ACCOUNT_ID = 'acct_trust_1';
    // What LawPay itself says about each event.
    const known = new Map<string, any>();
    globalThis.fetch = (async (url: string) => {
      const found = known.get(url.split('/v1/events/')[1]);
      return found ? jsonResponse(found) : jsonResponse({ messages: [{ message: 'Not found' }] }, 404);
    }) as any;
    let databaseDown = false;

    const invoiceState = {
      id: 'inv-1',
      clientId: 'c-1',
      totalAmount: 1000,
      paidAmount: 0,
      balanceDue: 1000,
      status: 'Sent',
    };
    const createdPayments: any[] = [];
    const origTx = prisma.$transaction;

    (prisma as any).$transaction = async (fn: any) => {
      if (databaseDown) throw new Error('database down');
      const tx = {
        paymentRecord: {
          findFirst: async ({ where }: any) =>
            createdPayments.find((p) => p.transactionReference === where.transactionReference) || null,
          create: async ({ data }: any) => {
            createdPayments.push(data);
            return { id: `pay-${createdPayments.length}`, ...data };
          },
        },
        invoice: {
          findFirst: async ({ where }: any) => (where.OR[0].id === invoiceState.id ? { ...invoiceState } : null),
          update: async ({ data }: any) => {
            Object.assign(invoiceState, data);
            return invoiceState;
          },
        },
        user: {
          findFirst: async () => ({ id: 'u-1' }),
        },
        auditLog: {
          create: async () => ({ id: 'audit-lp' }),
        },
      };
      return fn(tx);
    };

    const callWebhook = async (body: any) => {
      let statusCode = 200;
      let jsonBody: any = null;
      const res: any = {
        status: (c: number) => {
          statusCode = c;
          return res;
        },
        json: (b: any) => {
          jsonBody = b;
          return res;
        },
      };
      await IntegrationsController.handleLawPayWebhook({ body, get: () => undefined } as any, res);
      return { statusCode, jsonBody };
    };
    const event = (id: string, type: string, data: any) => {
      const e = { id, type, data: { type: 'CHARGE', reference: 'inv-1', account_id: 'acct_oper_1', ...data } };
      known.set(id, e);
      return e;
    };

    // An event that LawPay does not know, or a request without an event id, changes nothing.
    const forged = await callWebhook({ id: 'event-forged', type: 'transaction.completed', data: { id: 'tx-0', type: 'CHARGE', reference: 'inv-1', amount: 10000 } });
    assert.equal(forged.statusCode, 404);
    assert.equal((await callWebhook({ status: 'succeeded' })).statusCode, 400);
    assert.equal(invoiceState.paidAmount, 0);

    // The amount counts as LawPay states it, not as the request does. $400 -> Partially Paid, $600 due.
    const first = event('event-1', 'transaction.completed', { id: 'tx-1', amount: 40000 });
    databaseDown = true;
    assert.equal((await callWebhook(first)).statusCode, 500);
    databaseDown = false;
    const partial = await callWebhook({ ...first, data: { ...first.data, amount: 99999 } });
    assert.equal(partial.statusCode, 200);
    assert.equal(invoiceState.paidAmount, 400);
    assert.equal(invoiceState.balanceDue, 600);
    assert.equal(invoiceState.status, 'Partially Paid');

    // The same event again, and a second event about the same payment, are not counted twice.
    assert.equal((await callWebhook(first)).jsonBody?.duplicate, true);
    await callWebhook(event('event-1b', 'transaction.completed', { id: 'tx-1', amount: 40000 }));
    assert.equal(invoiceState.paidAmount, 400);

    // A failed payment, a refund and an authorization are no payment.
    const origAuditCreate = prisma.auditLog.create;
    (prisma.auditLog as any).create = async () => ({ id: 'audit-fail' });
    const failedPay = await callWebhook(event('event-fail', 'transaction.failed', { id: 'tx-fail', amount: 60000 }));
    assert.equal(failedPay.jsonBody?.recorded, false);
    await callWebhook(event('event-refund', 'transaction.completed', { id: 'tx-refund', type: 'REFUND', amount: 60000 }));
    await callWebhook(event('event-auth', 'transaction.authorized', { id: 'tx-auth', amount: 60000 }));
    assert.equal(invoiceState.paidAmount, 400);
    (prisma.auditLog as any).create = origAuditCreate;

    // Remaining $600 -> Paid, nothing due
    await callWebhook(event('event-2', 'transaction.completed', { id: 'tx-2', amount: 60000, account_id: 'acct_trust_1' }));
    assert.equal(invoiceState.paidAmount, 1000);
    assert.equal(invoiceState.balanceDue, 0);
    assert.equal(invoiceState.status, 'Paid');
    assert.deepEqual(createdPayments.map((p) => p.destinationAccount), ['OPERATING', 'TRUST']);

    globalThis.fetch = originalFetch;
    (prisma as any).$transaction = origTx;
  });

  await runTest('12. CosmoLex & JudiciaLink report BLOCKED_PENDING_PROVIDER_DOCUMENTATION_OR_CREDENTIALS when official spec/URL missing', async () => {
    delete process.env.COSMOLEX_API_BASE_URL;
    process.env.COSMOLEX_API_KEY = 'clx_key_123456';
    process.env.COSMOLEX_FIRM_ID = 'FIRM-1';
    const clx = await IntegrationsService.testConnection('cosmolex');
    assert.equal(clx.success, false);
    assert.equal(clx.status, 'BLOCKED');
    assert.equal(clx.details?.errorCode, 'BLOCKED_PENDING_PROVIDER_DOCUMENTATION_OR_CREDENTIALS');

    delete process.env.JUDICIALINK_STAGE_URL;
    process.env.JUDICIALINK_API_KEY = 'jl_key_123456';
    const jl = await IntegrationsService.testConnection('judicialink');
    assert.equal(jl.success, false);
    assert.equal(jl.status, 'BLOCKED');
    assert.equal(jl.details?.errorCode, 'BLOCKED_PENDING_PROVIDER_DOCUMENTATION_OR_CREDENTIALS');
  });

  await runTest('13. Matter document sync to Dropbox is checksum-idempotent (no duplicate uploads)', async () => {
    process.env.DROPBOX_APP_KEY = 'dbx-key';
    process.env.DROPBOX_APP_SECRET = 'dbx-secret';
    OAuthTokenVaultService.saveToken({
      providerId: 'dropbox',
      accessToken: 'dbx-tok',
      refreshToken: 'dbx-ref',
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const origMatter = prisma.matter.findUnique;
    const origDocs = prisma.document.findMany;
    const origRead = StorageService.readFile;
    (prisma.matter as any).findUnique = async () => ({ id: 'm-9', matterNumber: '26-TEST-0009' });
    (prisma.document as any).findMany = async () => [
      {
        id: 'doc-a',
        documentCode: 'DOC-A',
        versions: [{ fileName: 'Demand.pdf', s3StorageKey: 'vault/x/demand.pdf', sha256Checksum: 'sum-1' }],
      },
    ];
    (StorageService as any).readFile = async () => Buffer.from('PDF');

    let uploads = 0;
    globalThis.fetch = (async (url: string) => {
      if (url.includes('create_folder_v2')) return jsonResponse({ metadata: {} });
      if (url.includes('get_metadata')) return jsonResponse({}, 409);
      if (url.includes('/2/files/upload')) {
        uploads++;
        return jsonResponse({ id: 'id:99', rev: 'rev1', path_display: '/Root/26-TEST-0009/Demand.pdf' });
      }
      if (url.includes('list_revisions')) return jsonResponse({ entries: [{}] });
      return jsonResponse({});
    }) as any;

    const first = await IntegrationSyncService.syncMatterDocuments('dropbox', 'm-9');
    assert.equal(first.uploaded, 1);
    const second = await IntegrationSyncService.syncMatterDocuments('dropbox', 'm-9');
    assert.equal(second.uploaded, 0);
    assert.equal(second.unchanged, 1);
    assert.equal(uploads, 1);

    (prisma.matter as any).findUnique = origMatter;
    (prisma.document as any).findMany = origDocs;
    (StorageService as any).readFile = origRead;
    globalThis.fetch = originalFetch;
  });

  await runTest('14. CosmoLex has no guessed fallback URL: transmit/reconcile/sync fail closed without official Base URL', async () => {
    process.env.COSMOLEX_API_KEY = 'clx_key_123456';
    process.env.COSMOLEX_FIRM_ID = 'FIRM-1';
    delete process.env.COSMOLEX_API_BASE_URL;

    let fetchCalled = false;
    globalThis.fetch = (async () => {
      fetchCalled = true;
      return jsonResponse({});
    }) as any;

    const tx = await CosmolexBridgeService.transmitApprovedEntries(['e1'], {
      userId: 'u1',
      userName: 'T',
      userRole: 'billing',
    });
    assert.equal(tx.transmitted, false);
    assert.equal(tx.status, 'BLOCKED_CREDENTIALS_REQUIRED');
    assert.equal(fetchCalled, false, 'No request may be sent to a guessed CosmoLex URL');
    globalThis.fetch = originalFetch;
  });

  await runTest('15. Scheduler stays idle without stored OAuth tokens / credentials (no provider calls)', async () => {
    OAuthTokenVaultService.clearToken('m365');
    delete process.env.TIMING_API_TOKEN;
    let fetchCalled = false;
    globalThis.fetch = (async () => {
      fetchCalled = true;
      return jsonResponse({});
    }) as any;

    await IntegrationSchedulerService.runCycle();
    assert.equal(fetchCalled, false);
    globalThis.fetch = originalFetch;
  });

  await runTest('16. Twilio sendTwilioSms & initiateTwilioCall auto-attach HTTPS StatusCallback only', async () => {
    const prevSid = process.env.TWILIO_ACCOUNT_SID;
    const prevToken = process.env.TWILIO_AUTH_TOKEN;
    const prevFrom = process.env.TWILIO_PHONE_NUMBER;
    const prevPub = process.env.PUBLIC_BACKEND_URL;

    process.env.TWILIO_ACCOUNT_SID = 'AC_test_123';
    process.env.TWILIO_AUTH_TOKEN = 'auth_test_123';
    process.env.TWILIO_PHONE_NUMBER = '+18015550100';

    const capturedBodies: string[] = [];
    globalThis.fetch = (async (_url: any, init: any) => {
      capturedBodies.push(String(init?.body || ''));
      return jsonResponse({ sid: 'SM_test_1', status: 'queued' });
    }) as any;

    // HTTP localhost should NOT attach StatusCallback
    process.env.PUBLIC_BACKEND_URL = 'http://localhost:5000';
    const smsLocal = await IntegrationsService.sendTwilioSms('+18015550144', 'Test local');
    assert.equal(smsLocal.success, true);
    assert.equal(capturedBodies[0].includes('StatusCallback='), false);

    // HTTPS PUBLIC_BACKEND_URL should auto-attach StatusCallback for both SMS & Call
    process.env.PUBLIC_BACKEND_URL = 'https://api.heuglylaw-test.com/';
    const smsHttps = await IntegrationsService.sendTwilioSms('+18015550144', 'Test https');
    assert.equal(smsHttps.success, true);
    assert.ok(
      capturedBodies[1].includes(encodeURIComponent('https://api.heuglylaw-test.com/api/v1/communications/webhooks/twilio/status')),
      'HTTPS PUBLIC_BACKEND_URL should auto-attach Twilio SMS StatusCallback'
    );

    const callHttps = await IntegrationsService.initiateTwilioCall('+18015550144');
    assert.equal(callHttps.success, true);
    assert.ok(
      capturedBodies[2].includes(encodeURIComponent('https://api.heuglylaw-test.com/api/v1/communications/webhooks/twilio/status')),
      'HTTPS PUBLIC_BACKEND_URL should auto-attach Twilio Call StatusCallback'
    );
    assert.ok(capturedBodies[2].includes('StatusCallbackEvent=completed'));

    globalThis.fetch = originalFetch;
    if (prevSid === undefined) delete process.env.TWILIO_ACCOUNT_SID; else process.env.TWILIO_ACCOUNT_SID = prevSid;
    if (prevToken === undefined) delete process.env.TWILIO_AUTH_TOKEN; else process.env.TWILIO_AUTH_TOKEN = prevToken;
    if (prevFrom === undefined) delete process.env.TWILIO_PHONE_NUMBER; else process.env.TWILIO_PHONE_NUMBER = prevFrom;
    if (prevPub === undefined) delete process.env.PUBLIC_BACKEND_URL; else process.env.PUBLIC_BACKEND_URL = prevPub;
  });

  await runTest('17. IntegrationsController persists & deduplicates outbound Twilio SMS and Voice Call logs', async () => {
    const prevSid = process.env.TWILIO_ACCOUNT_SID;
    const prevToken = process.env.TWILIO_AUTH_TOKEN;
    const prevFrom = process.env.TWILIO_PHONE_NUMBER;
    process.env.TWILIO_ACCOUNT_SID = 'AC_test_123';
    process.env.TWILIO_AUTH_TOKEN = 'auth_test_123';
    process.env.TWILIO_PHONE_NUMBER = '+18015550100';

    const commRows: any[] = [];
    const origCommFindFirst = (prisma.communication as any).findFirst;
    const origCommCreate = (prisma.communication as any).create;
    const origMatterFindUnique = (prisma.matter as any).findUnique;
    const origClientFindUnique = (prisma.client as any).findUnique;
    const origAuditCreate = (prisma.auditLog as any).create;

    (prisma.matter as any).findUnique = async ({ where }: any) =>
      where.id === 'm-26-fam' ? { id: 'm-26-fam', clientId: 'c-1001' } : null;
    (prisma.client as any).findUnique = async ({ where }: any) =>
      where.id === 'c-1001' ? { id: 'c-1001', name: 'Jane Doe' } : null;
    (prisma.communication as any).findFirst = async ({ where }: any) =>
      commRows.find((r) => r.sourceIdentifier === where?.sourceIdentifier) || null;
    (prisma.communication as any).create = async ({ data }: any) => {
      const rec = { id: `comm-${commRows.length + 1}`, ...data };
      commRows.push(rec);
      return rec;
    };
    (prisma.auditLog as any).create = async () => ({});

    let callCounter = 0;
    globalThis.fetch = (async (url: any) => {
      callCounter++;
      if (String(url).includes('/Calls.json')) {
        return jsonResponse({ sid: 'CA_DUP_CHECK_1', status: 'queued' });
      }
      return jsonResponse({ sid: `SM_TEST_${callCounter}`, status: 'queued' });
    }) as any;

    const mockRes = () => {
      const state: any = { statusCode: 200, body: null };
      return {
        state,
        status(code: number) { state.statusCode = code; return this; },
        json(payload: any) { state.body = payload; return this; },
      };
    };

    try {
      const reqCall: any = {
        body: { to: '+18015550144', matterId: 'm-26-fam', notes: 'Initial call note', logCommunication: true },
        user: { id: 'u-1', email: 'counsel@firm.com', role: 'attorney', userCode: 'ATT-1', permissions: [] },
      };
      const resCall1 = mockRes();
      await IntegrationsController.initiateTwilioCall(reqCall, resCall1 as any, (e) => { throw e; });
      assert.equal(resCall1.state.body?.success, true);
      assert.equal(resCall1.state.body?.data?.communication?.type, 'Voice Call');
      assert.equal(resCall1.state.body?.data?.communication?.sourceIdentifier, 'CA_DUP_CHECK_1');
      assert.equal(resCall1.state.body?.data?.communication?.clientId, 'c-1001');
      assert.equal(commRows.length, 1);

      // Re-invoking with same CallSid must deduplicate rather than duplicate row
      const resCall2 = mockRes();
      await IntegrationsController.initiateTwilioCall(reqCall, resCall2 as any, (e) => { throw e; });
      assert.equal(commRows.length, 1, 'Same CallSid must deduplicate');

      // Outbound SMS persistence
      const reqSms: any = {
        body: { to: '+18015550144', message: 'Status update', matterId: 'm-26-fam', logCommunication: true },
        user: { id: 'u-1', email: 'counsel@firm.com', role: 'attorney', userCode: 'ATT-1', permissions: [] },
      };
      const resSms = mockRes();
      await IntegrationsController.sendTwilioSms(reqSms, resSms as any, (e) => { throw e; });
      assert.equal(resSms.state.body?.success, true);
      assert.equal(resSms.state.body?.data?.communication?.type, 'Mobile Message');
      assert.equal(resSms.state.body?.data?.communication?.direction, 'OUTBOUND');
      assert.equal(commRows.length, 2);
    } finally {
      (prisma.communication as any).findFirst = origCommFindFirst;
      (prisma.communication as any).create = origCommCreate;
      (prisma.matter as any).findUnique = origMatterFindUnique;
      (prisma.client as any).findUnique = origClientFindUnique;
      (prisma.auditLog as any).create = origAuditCreate;
      globalThis.fetch = originalFetch;
      if (prevSid === undefined) delete process.env.TWILIO_ACCOUNT_SID; else process.env.TWILIO_ACCOUNT_SID = prevSid;
      if (prevToken === undefined) delete process.env.TWILIO_AUTH_TOKEN; else process.env.TWILIO_AUTH_TOKEN = prevToken;
      if (prevFrom === undefined) delete process.env.TWILIO_PHONE_NUMBER; else process.env.TWILIO_PHONE_NUMBER = prevFrom;
    }
  });

  await runTest('18. CosmolexBridgeService.stageExportBatch refuses to mark entries exported without credentials/Base URL and succeeds when configured', async () => {
    const prevKey = process.env.COSMOLEX_API_KEY;
    const prevFirm = process.env.COSMOLEX_FIRM_ID;
    const prevBase = process.env.COSMOLEX_API_BASE_URL;

    const origFindMany = (prisma.timeEntry as any).findMany;
    const origFindFirst = (prisma.timeEntry as any).findFirst;
    const origUpdate = (prisma.timeEntry as any).update;
    const origTx = (prisma as any).$transaction;
    const origAuditCreate = (prisma.auditLog as any).create;

    let updatedCount = 0;
    const entryRow = {
      id: 'te-stage-1',
      entryCode: 'TE-101',
      matterId: 'm-1',
      userId: 'u-1',
      date: new Date('2026-12-23T00:00:00Z'),
      hours: 1.5,
      rate: 300,
      amount: 450,
      activityCode: 'A101',
      description: 'Draft motion',
      status: 'Approved',
      exportedToCosmolex: false,
      exportBatchId: null,
      matter: { matterNumber: '26-PI-001', clientId: 'c-1', client: { clientNumber: 'CLI-1' } },
      user: { id: 'u-1', name: 'Attorney', userCode: 'ATT-1' },
    };

    (prisma.timeEntry as any).findMany = async ({ where }: any) => {
      if (where?.id?.in) return [entryRow];
      return [];
    };
    (prisma.timeEntry as any).findFirst = async () => null;
    (prisma.timeEntry as any).update = async ({ data }: any) => {
      updatedCount++;
      return { ...entryRow, ...data };
    };
    (prisma as any).$transaction = async (fn: any) => fn({ timeEntry: prisma.timeEntry });
    (prisma.auditLog as any).create = async () => ({});

    try {
      delete process.env.COSMOLEX_API_KEY;
      delete process.env.COSMOLEX_FIRM_ID;
      delete process.env.COSMOLEX_API_BASE_URL;

      let blockedCode = '';
      try {
        await CosmolexBridgeService.stageExportBatch(['te-stage-1'], {
          userId: 'u-1',
          userName: 'Test Attorney',
          userRole: 'attorney',
        });
      } catch (err: any) {
        blockedCode = err?.errorCode || err?.code || err?.message || '';
      }
      assert.equal(blockedCode, 'COSMOLEX_CREDENTIALS_REQUIRED');
      assert.equal(updatedCount, 0, 'Entries must not be marked exported when credentials are missing');

      process.env.COSMOLEX_API_KEY = 'clx_key_valid_123';
      process.env.COSMOLEX_FIRM_ID = 'FIRM-UT-1';
      process.env.COSMOLEX_API_BASE_URL = 'https://sandbox-api.cosmolex.com/v1';

      const manifest = await CosmolexBridgeService.stageExportBatch(['te-stage-1'], {
        userId: 'u-1',
        userName: 'Test Attorney',
        userRole: 'attorney',
      });
      assert.equal(manifest.status, 'CONFIGURED_READY');
      assert.equal(updatedCount, 1, 'Configured credentials should allow staging export');
    } finally {
      (prisma.timeEntry as any).findMany = origFindMany;
      (prisma.timeEntry as any).findFirst = origFindFirst;
      (prisma.timeEntry as any).update = origUpdate;
      (prisma as any).$transaction = origTx;
      (prisma.auditLog as any).create = origAuditCreate;
      if (prevKey === undefined) delete process.env.COSMOLEX_API_KEY; else process.env.COSMOLEX_API_KEY = prevKey;
      if (prevFirm === undefined) delete process.env.COSMOLEX_FIRM_ID; else process.env.COSMOLEX_FIRM_ID = prevFirm;
      if (prevBase === undefined) delete process.env.COSMOLEX_API_BASE_URL; else process.env.COSMOLEX_API_BASE_URL = prevBase;
    }
  });

  await runTest('19. DocuSign sandbox envelope enforces mandatory fields, PDF resolution, approval gate, and fail-closed dispatch', async () => {
    process.env.DOCUSIGN_ENV = 'demo';
    process.env.DOCUSIGN_ACCOUNT_ID = 'ds-acct';
    OAuthTokenVaultService.saveToken({
      providerId: 'docusign',
      accessToken: 'ds-valid-tok',
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const origMatterFirst = (prisma.matter as any).findFirst;
    const origDraftFirst = (prisma.documentDraft as any).findFirst;
    const origDraftUpdate = (prisma.documentDraft as any).update;
    const origDocFirst = (prisma.document as any).findFirst;
    const origAuditCreate = (prisma.auditLog as any).create;

    let draftRecord: any = {
      id: 'draft-sig-1',
      draftCode: 'DFT-SIG-001',
      matterId: 'm-sig-1',
      clientId: 'c-sig-1',
      status: 'Draft',
      isStale: false,
      pdfStorageKey: null,
      finalDocumentId: null,
      missingFieldsFlags: [],
      title: 'Engagement Agreement',
      createdAt: new Date('2026-12-23T00:00:00Z'),
      updatedAt: new Date('2026-12-23T00:00:00Z'),
    };

    let fetchCount = 0;
    let capturedEnvelopeBody: any = null;

    (prisma.matter as any).findFirst = async ({ where }: any) => {
      const target = where?.OR?.[0]?.id || where?.OR?.[1]?.matterNumber;
      return target === 'm-sig-1' ? { id: 'm-sig-1', matterNumber: '26-PI-9001', clientId: 'c-sig-1' } : null;
    };
    (prisma.documentDraft as any).findFirst = async ({ where }: any) => {
      const target = where?.OR?.[0]?.id || where?.OR?.[1]?.draftCode;
      return target === 'draft-sig-1' ? draftRecord : null;
    };
    (prisma.documentDraft as any).update = async ({ data }: any) => {
      draftRecord = { ...draftRecord, ...data, updatedAt: new Date() };
      return draftRecord;
    };
    (prisma.document as any).findFirst = async () => null;
    (prisma.auditLog as any).create = async () => ({ id: 'audit-ds-1' });

    const expectErrCode = async (p: Promise<any>, expectedCode: string) => {
      try {
        await p;
        assert.fail(`Expected error ${expectedCode}`);
      } catch (err: any) {
        assert.equal(err?.code || err?.errorCode, expectedCode, `Expected ${expectedCode}, got ${err?.code || err?.message}`);
      }
    };

    try {
      // Missing mandatory fields fail before any upstream fetch
      await expectErrCode(
        SandboxProvidersService.createSandboxEnvelope({
          matterId: '',
          signerName: 'Jane Client',
          signerEmail: 'jane@example.com',
          documentTitle: 'Engagement Agreement',
          pdfBuffer: Buffer.from('%PDF-1.4 sample'),
        }),
        'MISSING_MATTER_ID'
      );
      await expectErrCode(
        SandboxProvidersService.createSandboxEnvelope({
          matterId: 'm-sig-1',
          signerName: '  ',
          signerEmail: 'jane@example.com',
          documentTitle: 'Engagement Agreement',
          pdfBuffer: Buffer.from('%PDF-1.4 sample'),
        }),
        'MISSING_SIGNER_NAME'
      );
      await expectErrCode(
        SandboxProvidersService.createSandboxEnvelope({
          matterId: 'm-sig-1',
          signerName: 'Jane Client',
          signerEmail: 'not-an-email',
          documentTitle: 'Engagement Agreement',
          pdfBuffer: Buffer.from('%PDF-1.4 sample'),
        }),
        'MISSING_SIGNER_EMAIL'
      );

      // Unapproved draft blocked
      await expectErrCode(
        SandboxProvidersService.createSandboxEnvelope({
          matterId: 'm-sig-1',
          signerName: 'Jane Client',
          signerEmail: 'jane@example.com',
          documentTitle: 'Engagement Agreement',
          draftId: 'draft-sig-1',
          pdfBuffer: Buffer.from('%PDF-1.4 sample'),
        }),
        'DRAFT_NOT_APPROVED'
      );

      // Approved draft without PDF fails closed
      draftRecord.status = 'Approved';
      await expectErrCode(
        SandboxProvidersService.createSandboxEnvelope({
          matterId: 'm-sig-1',
          signerName: 'Jane Client',
          signerEmail: 'jane@example.com',
          documentTitle: 'Engagement Agreement',
          draftId: 'draft-sig-1',
          pdfBuffer: Buffer.alloc(0),
        }),
        'PDF_DOCUMENT_REQUIRED'
      );
      assert.equal(fetchCount, 0, 'No DocuSign call allowed before PDF & validation pass');

      // Store real PDF in temp storage vault for auto-resolution from draft.pdfStorageKey
      const pdfBytes = Buffer.from('%PDF-1.4 Signed Ready Engagement');
      const storedPdf = await StorageService.writeFile('drafts/m-sig-1/DFT-SIG-001.pdf', pdfBytes);
      draftRecord.pdfStorageKey = storedPdf.storageKey;

      // Upstream HTTP failure must NOT mark draft as Sent
      globalThis.fetch = (async () => {
        fetchCount++;
        return new Response(JSON.stringify({ message: 'DocuSign outage' }), { status: 500 });
      }) as any;

      await expectErrCode(
        SandboxProvidersService.createSandboxEnvelope({
          matterId: 'm-sig-1',
          signerName: 'Jane Client',
          signerEmail: 'jane@example.com',
          documentTitle: 'Engagement Agreement',
          draftId: 'draft-sig-1',
          pdfBuffer: Buffer.alloc(0),
        }),
        'DOCUSIGN_ENVELOPE_FAILED'
      );
      assert.equal(draftRecord.status, 'Approved', 'Failed dispatch must never mark draft as Sent');

      // Missing DocuSign token fails closed
      OAuthTokenVaultService.clearToken('docusign');
      delete process.env.DOCUSIGN_ACCESS_TOKEN;
      await expectErrCode(
        SandboxProvidersService.createSandboxEnvelope({
          matterId: 'm-sig-1',
          signerName: 'Jane Client',
          signerEmail: 'jane@example.com',
          documentTitle: 'Engagement Agreement',
          draftId: 'draft-sig-1',
          pdfBuffer: Buffer.alloc(0),
        }),
        'DOCUSIGN_SANDBOX_TOKEN_MISSING'
      );
      assert.equal(draftRecord.status, 'Approved');

      // Re-authorize and dispatch via controller forwarding draftId + exact signerName/signerEmail contract
      OAuthTokenVaultService.saveToken({
        providerId: 'docusign',
        accessToken: 'ds-valid-tok',
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        updatedAt: new Date().toISOString(),
      });
      globalThis.fetch = (async (_url: string, init: any) => {
        fetchCount++;
        capturedEnvelopeBody = JSON.parse(String(init?.body || '{}'));
        return jsonResponse({ envelopeId: 'env-ctrl-001', status: 'sent' });
      }) as any;

      const reqCtrl: any = {
        body: {
          matterId: 'm-sig-1',
          signerName: 'Jane Client',
          signerEmail: 'jane@example.com',
          documentTitle: 'Engagement Agreement',
          draftId: 'draft-sig-1',
        },
        user: { id: 'u-att-1', email: 'attorney@firm.com', role: 'attorney' },
      };
      const resCtrl: any = { payload: null, json(b: any) { this.payload = b; return this; } };
      await IntegrationsController.createDocuSignSandboxEnvelope(reqCtrl, resCtrl, (e) => { throw e; });

      assert.equal(resCtrl.payload?.success, true);
      assert.equal(resCtrl.payload?.data?.envelopeId, 'env-ctrl-001');
      assert.equal(capturedEnvelopeBody?.documents?.[0]?.documentBase64, pdfBytes.toString('base64'));
      assert.equal(capturedEnvelopeBody?.recipients?.signers?.[0]?.name, 'Jane Client');
      assert.equal(capturedEnvelopeBody?.recipients?.signers?.[0]?.email, 'jane@example.com');
      assert.equal(draftRecord.status, 'Sent', 'Successful DocuSign dispatch updates draft status to Sent');
      assert.ok(
        Array.isArray(draftRecord.missingFieldsFlags) &&
          draftRecord.missingFieldsFlags.some((f: any) => f.type === 'TRANSMISSION_EVIDENCE' && f.envelopeId === 'env-ctrl-001'),
        'Persisted TRANSMISSION_EVIDENCE must include envelopeId'
      );
    } finally {
      (prisma.matter as any).findFirst = origMatterFirst;
      (prisma.documentDraft as any).findFirst = origDraftFirst;
      (prisma.documentDraft as any).update = origDraftUpdate;
      (prisma.document as any).findFirst = origDocFirst;
      (prisma.auditLog as any).create = origAuditCreate;
      globalThis.fetch = originalFetch;
    }
  });

  await runTest('20. Wet-ink execution persists Signed status, DocumentVersion & AuditLog and survives reload via getDraftById', async () => {
    const origGetMatter = MatterService.getMatterByIdOrNumber;
    const origGetDoc = DocumentService.getDocumentByIdOrCode;
    const origDraftFirst = (prisma.documentDraft as any).findFirst;
    const origDraftUpdateMany = (prisma.documentDraft as any).updateMany;
    const origDocFirst = (prisma.document as any).findFirst;
    const origDocUpdate = (prisma.document as any).update;
    const origVersionCount = (prisma.documentVersion as any).count;
    const origVersionCreate = (prisma.documentVersion as any).create;
    const origUserUnique = (prisma.user as any).findUnique;
    const origAuditCreate = (prisma.auditLog as any).create;
    const origTx = (prisma as any).$transaction;

    const now = new Date('2026-12-23T08:00:00Z');
    let storedDraft: any = {
      id: 'draft-wet-1',
      draftCode: 'DFT-WET-001',
      matterId: 'm-wet-1',
      clientId: 'c-wet-1',
      templateId: 'tpl-1',
      templateVersionId: 'tv-1',
      title: 'Client Engagement Letter',
      status: 'Draft',
      docxStorageKey: 'drafts/m-wet-1/DFT-WET-001.docx',
      pdfStorageKey: 'drafts/m-wet-1/DFT-WET-001.pdf',
      missingFieldsFlags: [],
      generatedByUserId: 'u-att-1',
      reviewedByUserId: 'u-att-1',
      reviewedAt: now,
      hasManualEdits: false,
      isStale: false,
      finalDocumentId: 'doc-wet-1',
      createdAt: now,
      updatedAt: now,
      matter: { id: 'm-wet-1', matterNumber: '26-PI-8801', title: 'Doe PI' },
      client: { id: 'c-wet-1', clientNumber: 'CLI-8801', name: 'Jane Doe' },
      template: { id: 'tpl-1', templateCode: 'CAT-001', templateName: 'Engagement' },
      templateVersion: { id: 'tv-1', versionNumber: 'v1.0' },
      generatedByUser: { id: 'u-att-1', name: 'Thomas Bludworth' },
      reviewedByUser: { id: 'u-att-1', name: 'Thomas Bludworth' },
    };
    let storedDoc: any = {
      id: 'doc-wet-1',
      documentCode: 'DOC-26-0099',
      matterId: 'm-wet-1',
      clientId: 'c-wet-1',
      title: 'Client Engagement Letter',
      category: 'Engagement',
      currentVersion: 'v1.0',
      isPrivileged: false,
      versions: [],
      createdAt: now,
      updatedAt: now,
    };
    const audits: any[] = [];
    const userCtx: any = { id: 'u-att-1', role: 'attorney', name: 'Thomas Bludworth', permissions: ['documents:upload', 'documents:view'] };

    MatterService.getMatterByIdOrNumber = async (id: string) =>
      ({ id: id === 'm-wet-1' ? 'm-wet-1' : id, matterNumber: '26-PI-8801', clientId: 'c-wet-1' }) as any;
    DocumentService.getDocumentByIdOrCode = async () => ({ ...storedDoc, versions: [...storedDoc.versions] }) as any;
    (prisma.matter as any).findFirst = async () => ({ id: 'm-wet-1', matterNumber: '26-PI-8801', clientId: 'c-wet-1' });
    (prisma.documentDraft as any).findFirst = async ({ where }: any) => {
      const target = where?.OR?.[0]?.id || where?.OR?.[1]?.draftCode;
      return target === 'draft-wet-1' ? storedDraft : null;
    };
    (prisma.documentDraft as any).updateMany = async ({ where, data }: any) => {
      if (where.id !== storedDraft.id || where.status !== storedDraft.status) return { count: 0 };
      storedDraft = { ...storedDraft, ...data, updatedAt: new Date() };
      return { count: 1 };
    };
    (prisma.document as any).findFirst = async () => storedDoc;
    (prisma.document as any).update = async ({ data }: any) => {
      storedDoc = { ...storedDoc, ...data, updatedAt: new Date() };
      return storedDoc;
    };
    (prisma.documentVersion as any).count = async () => storedDoc.versions.length + 1;
    (prisma.documentVersion as any).create = async ({ data }: any) => {
      const v = { id: `ver-${storedDoc.versions.length + 2}`, uploadedAt: new Date(), ...data };
      storedDoc.versions.push(v);
      return v;
    };
    (prisma.user as any).findUnique = async () => ({ name: 'Thomas Bludworth' });
    (prisma.auditLog as any).create = async ({ data }: any) => {
      audits.push(data);
      return { id: `aud-${audits.length}` };
    };
    (prisma as any).$transaction = async (fn: any) =>
      fn({
        document: prisma.document,
        documentVersion: prisma.documentVersion,
        documentDraft: prisma.documentDraft,
        auditLog: prisma.auditLog,
      });

    const expectErrCode = async (p: Promise<any>, code: string) => {
      try {
        await p;
        assert.fail(`Expected ${code}`);
      } catch (err: any) {
        assert.equal(err?.code || err?.errorCode, code, `Expected ${code}, got ${err?.code || err?.message}`);
      }
    };

    try {
      // Unapproved draft cannot be marked wet-ink Signed (must not fabricate attorney approval)
      await expectErrCode(
        DraftService.recordWetInkExecution(
          { matterId: 'm-wet-1', draftId: 'draft-wet-1', signerName: 'Jane Doe' },
          userCtx
        ),
        'DRAFT_NOT_APPROVED'
      );

      // Missing anchor without file blocked
      await expectErrCode(
        DraftService.recordWetInkExecution(
          { matterId: 'm-wet-1', signerName: 'Jane Doe' },
          userCtx
        ),
        'SIGNATURE_TARGET_REQUIRED'
      );

      // Promote to Approved and record wet-ink execution with signed PDF scan
      storedDraft.status = 'Approved';
      const result = await DraftService.recordWetInkExecution(
        {
          matterId: 'm-wet-1',
          draftId: 'draft-wet-1',
          signerName: 'Jane Doe',
          signerEmail: 'jane@example.com',
          signedAt: '2026-12-23T12:00:00.000Z',
          notes: 'Signed in Salt Lake office',
          fileName: 'signed-engagement.pdf',
          fileType: 'application/pdf',
          fileBuffer: Buffer.from('%PDF-1.4 Wet-Ink Signed Copy'),
        },
        userCtx
      );

      assert.equal(result.status, 'Signed');
      assert.equal(result.executionMethod, 'WET_INK');
      assert.equal(storedDraft.status, 'Signed');
      assert.equal(storedDoc.currentVersion, 'v2.0');
      assert.equal(audits.some((a) => a.action === 'DOCUMENT_WET_INK_EXECUTED'), true);

      // Simulated page reload via getDraftById preserves Signed status & signatureEvidence
      const reloaded = await DraftService.getDraftById('draft-wet-1', userCtx);
      assert.equal(reloaded.status, 'Signed');
      assert.equal(reloaded.signatureEvidence?.executionMethod, 'WET_INK');
      assert.equal(reloaded.signatureEvidence?.signerName, 'Jane Doe');
      assert.equal(reloaded.signatureEvidence?.signedAt, '2026-12-23T12:00:00.000Z');
      assert.equal(reloaded.reviewState, 'ATTORNEY_APPROVED');

      // Re-signing already Signed draft rejects cleanly
      await expectErrCode(
        DraftService.recordWetInkExecution(
          { matterId: 'm-wet-1', draftId: 'draft-wet-1', signerName: 'Jane Doe' },
          userCtx
        ),
        'DRAFT_ALREADY_SIGNED'
      );
    } finally {
      MatterService.getMatterByIdOrNumber = origGetMatter;
      DocumentService.getDocumentByIdOrCode = origGetDoc;
      (prisma.documentDraft as any).findFirst = origDraftFirst;
      (prisma.documentDraft as any).updateMany = origDraftUpdateMany;
      (prisma.document as any).findFirst = origDocFirst;
      (prisma.document as any).update = origDocUpdate;
      (prisma.documentVersion as any).count = origVersionCount;
      (prisma.documentVersion as any).create = origVersionCreate;
      (prisma.user as any).findUnique = origUserUnique;
      (prisma.auditLog as any).create = origAuditCreate;
      (prisma as any).$transaction = origTx;
    }
  });

  fs.rmSync(tempStorageRoot, { recursive: true, force: true });
  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

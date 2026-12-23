/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Comprehensive Security, Client Portal, Integrations & Workflow Remediation Verification Suite
 *
 * Strictly non-mutating against Railway/MySQL database: mocks Prisma delegates, external `fetch`,
 * and cleans up temporary vault files in `storage/` on exit.
 */

import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

// Ensure safe deterministic test secret environment before importing auth/env-dependent modules
process.env.NODE_ENV = process.env.NODE_ENV || 'test';
process.env.JWT_ACCESS_SECRET = 'test_verified_jwt_access_secret_minimum_32_characters_len';
process.env.JWT_REFRESH_SECRET = 'test_verified_jwt_refresh_secret_minimum_32_characters_len';
process.env.INTEGRATIONS_ENCRYPTION_KEY = 'test_integrations_vault_key_at_least_16_chars';

async function main() {
  const { prisma } = await import('../config/database.js');
  const { logger } = await import('../utils/logger.js');
  const { TokenService } = await import('../modules/auth/token.service.js');
  const { AuthService } = await import('../modules/auth/auth.service.js');
  const {
    requireAuth,
    requirePermission,
    requireAnyPermission,
    blockDemoSensitiveMutation,
  } = await import('../middleware/auth.js');
  const { CredentialVaultService } = await import('../modules/integrations/credential-vault.service.js');
  const { IntegrationsService } = await import('../modules/integrations/integrations.service.js');
  const { OAuthTokenVaultService } = await import('../modules/integrations/oauth-token-vault.service.js');
  const { M365GraphService } = await import('../modules/integrations/m365-graph.service.js');
  const { DropboxService } = await import('../modules/integrations/dropbox.service.js');
  const { TimingService } = await import('../modules/integrations/timing.service.js');
  const { CosmolexBridgeService } = await import('../modules/integrations/cosmolex-bridge.service.js');
  const { SandboxProvidersService } = await import('../modules/integrations/sandbox-providers.service.js');
  const { PortalCredentialService } = await import('../modules/portal/portal-credential.service.js');
  const { ClientPortalService } = await import('../modules/portal/portal.service.js');
  const { CommunicationService } = await import('../modules/communications/communication.service.js');
  const { EfilingCompilerService } = await import('../modules/litigation/efiling/efiling-compiler.service.js');

  const storageDir = fs.existsSync(path.resolve(process.cwd(), 'storage'))
    ? path.resolve(process.cwd(), 'storage')
    : path.resolve(process.cwd(), 'backend', 'storage');

  const portalVaultPath = path.resolve(storageDir, 'portal_credentials.enc.json');
  const oauthVaultPath = path.resolve(storageDir, 'oauth_tokens.enc.json');
  const portalBackup = fs.existsSync(portalVaultPath) ? fs.readFileSync(portalVaultPath, 'utf8') : null;
  const oauthBackup = fs.existsSync(oauthVaultPath) ? fs.readFileSync(oauthVaultPath, 'utf8') : null;

  const originalFetch = globalThis.fetch;
  const envBackup = { ...process.env };

  try {
    console.log('================================================================');
    console.log('LEGALPRO REMEDIATION VERIFICATION SUITE (ISOLATED / MOCKED DB)');
    console.log('================================================================\n');

    // =========================================================================
    // 1. SECURITY, VAULT ENCRYPTION & LOGGER REDACTION
    // =========================================================================
    console.log('1. Testing AES-256-GCM Credential Vault & Logger Redaction...');
    const sensitive = { clientSecret: 'super-secret-value-1234', tenantId: '12345678-90ab-cdef' };
    const encrypted = CredentialVaultService.encryptJson(sensitive);
    assert.strictEqual(encrypted.__encrypted, true);
    assert.strictEqual(encrypted.alg, 'aes-256-gcm');
    assert.ok(!JSON.stringify(encrypted).includes('super-secret-value-1234'), 'Plaintext secret must not appear in envelope');

    const decrypted = CredentialVaultService.decryptJson<typeof sensitive>(JSON.stringify(encrypted), {} as any);
    assert.strictEqual(decrypted.clientSecret, sensitive.clientSecret);
    assert.strictEqual(CredentialVaultService.maskIdentifier('1234567890abcdef', 4), '***cdef');

    let loggedOutput = '';
    const origLog = console.log;
    console.log = (msg: any) => {
      loggedOutput = String(msg);
    };
    try {
      logger.info('Checking redaction Bearer secret_tok_999 mysql://admin:MyDbPass!@host:3306/db', {
        password: 'PlainPassword123',
        apiKey: 'secret-key-xyz',
        safeField: 'visible-value',
      });
    } finally {
      console.log = origLog;
    }
    assert.ok(!loggedOutput.includes('secret_tok_999'), 'Bearer token must be redacted from logs');
    assert.ok(!loggedOutput.includes('MyDbPass!'), 'MySQL URL password must be redacted from logs');
    assert.ok(!loggedOutput.includes('PlainPassword123'), 'Meta password must be redacted');
    assert.ok(!loggedOutput.includes('secret-key-xyz'), 'Meta apiKey must be redacted');
    assert.ok(loggedOutput.includes('visible-value'), 'Non-sensitive field should remain readable');
    console.log('   ✓ AES-256-GCM Vault & Log Redaction PASSED.\n');

    // =========================================================================
    // 2. RBAC, DEMO GUARD & FORGOT-PASSWORD TOKEN SAFETY
    // =========================================================================
    console.log('2. Testing RBAC Permissions, Demo Guard & Password Reset Safety...');

    // Mock prisma.user.findUnique + auditLog.create + revokedToken
    (prisma as any).revokedToken = {
      findUnique: async () => null,
      upsert: async () => ({}),
      deleteMany: async () => ({ count: 0 }),
    };
    (prisma.auditLog as any).create = async () => ({ id: 'audit-1' });
    (prisma.user as any).findUnique = async ({ where }: any) => {
      if (where?.id === 'user-paralegal') {
        return {
          id: 'user-paralegal',
          userCode: 'USR-002',
          email: 'paralegal@heuglylaw.com',
          status: 'Active',
          tokenVersion: 1,
          roleRel: {
            roleKey: 'paralegal',
            permissions: [{ permissionKey: 'matters:view' }, { permissionKey: 'billing:overview_view' }],
          },
        };
      }
      if (where?.id === 'user-admin' || where?.email === 'admin@heuglylaw.com') {
        return {
          id: 'user-admin',
          userCode: 'USR-001',
          email: 'admin@heuglylaw.com',
          status: 'Active',
          tokenVersion: 1,
          roleRel: {
            roleKey: 'super_admin',
            permissions: [
              { permissionKey: 'audit_logs:view' },
              { permissionKey: 'integrations:manage' },
              { permissionKey: 'settings:manage' },
            ],
          },
        };
      }
      return null;
    };

    // Stale token carrying forged audit_logs:view must be overridden by fresh DB lookup
    const paralegalToken = TokenService.generateAccessToken({
      userId: 'user-paralegal',
      userCode: 'USR-002',
      email: 'paralegal@heuglylaw.com',
      role: 'paralegal',
      permissions: ['audit_logs:view', 'integrations:manage'],
    });

    const invokeMiddleware = (mw: any, req: any): Promise<any> =>
      new Promise((resolve) => {
        const res: any = {
          statusCode: 200,
          status(code: number) {
            this.statusCode = code;
            return this;
          },
          json(body: any) {
            resolve({ error: { statusCode: this.statusCode, ...body } });
          },
        };
        mw(req, res, (err?: any) => resolve({ err, req }));
      });

    const authPara = await invokeMiddleware(requireAuth, {
      headers: { authorization: `Bearer ${paralegalToken}` },
      cookies: {},
    });
    assert.ok(!authPara.err, 'Paralegal auth should succeed');
    assert.ok(
      !authPara.req.user.permissions.includes('audit_logs:view'),
      'Stale JWT claims must be overwritten by fresh DB role permissions'
    );

    const auditDeny = await invokeMiddleware(requirePermission('audit_logs:view'), authPara.req);
    assert.strictEqual(auditDeny.err?.statusCode, 403, 'Paralegal must get 403 on audit_logs:view');

    const testIntDeny = await invokeMiddleware(
      requireAnyPermission(['integrations:manage', 'settings:manage']),
      authPara.req
    );
    assert.strictEqual(testIntDeny.err?.statusCode, 403, 'Non-admin without integrations:manage must get 403');

    // Client portal JWT must be rejected by staff requireAuth
    const clientJwt = TokenService.generateAccessToken({
      userId: 'client-1',
      userCode: 'CLI-100',
      email: 'client@example.com',
      role: 'client',
      permissions: ['portal:read'],
    });
    const clientBlockedOnStaff = await invokeMiddleware(requireAuth, {
      headers: { authorization: `Bearer ${clientJwt}` },
      cookies: {},
    });
    assert.strictEqual(clientBlockedOnStaff.err?.statusCode, 403, 'Client JWT must be blocked from staff routes');

    // Demo account blocked from sensitive mutations
    const demoToken = TokenService.generateAccessToken({
      userId: 'user-paralegal',
      userCode: 'USR-002',
      email: 'paralegal@heuglylaw.com',
      role: 'paralegal',
      permissions: ['integrations:manage'],
      isDemoAccount: true,
    });
    const authDemo = await invokeMiddleware(requireAuth, {
      headers: { authorization: `Bearer ${demoToken}` },
      cookies: {},
    });
    const demoBlocked = await invokeMiddleware(blockDemoSensitiveMutation, authDemo.req);
    assert.strictEqual(demoBlocked.err?.code, 'DEMO_INTEGRATION_ACCESS_DENIED');

    // forgotPassword never leaks resetToken unless dev + explicit opt-in flag
    delete process.env.EXPOSE_RESET_TOKEN_FOR_TEST;
    const forgotRes = await AuthService.forgotPassword('admin@heuglylaw.com', {});
    assert.strictEqual(forgotRes.resetToken, undefined, 'resetToken must never be exposed in API response by default');

    // Password-reset JWT must NEVER be accepted by verifyAccessToken (token purpose confusion guard)
    const resetJwt = TokenService.generatePasswordResetToken('user-admin', 'admin@heuglylaw.com');
    await assert.rejects(
      async () => TokenService.verifyAccessToken(resetJwt),
      (err: any) => err.code === 'TOKEN_INVALID_PURPOSE'
    );

    // M365 webhook clientState must NEVER fall back to AZURE_CLIENT_SECRET when M365_WEBHOOK_SECRET is unset
    delete process.env.M365_WEBHOOK_SECRET;
    process.env.AZURE_CLIENT_SECRET = 'azure-secret-must-not-be-clientState';
    assert.strictEqual(
      M365GraphService.verifyWebhookClientState('azure-secret-must-not-be-clientState'),
      false,
      'M365 webhook must reject AZURE_CLIENT_SECRET fallback'
    );

    // Integration Zod schema must accept UI fields (maxUploadGb for Dropbox, courtDistrict for JudiciaLink)
    const { integrationCredentialsBodySchema } = await import('../modules/integrations/integrations.validation.js');
    assert.strictEqual(
      integrationCredentialsBodySchema.safeParse({ appKey: 'k', appSecret: 's', maxUploadGb: '50' }).success,
      true
    );
    assert.strictEqual(
      integrationCredentialsBodySchema.safeParse({ firmCode: 'UT-1', apiKey: 'jlink_1234', courtDistrict: 'Third Judicial District' }).success,
      true
    );
    console.log('   ✓ RBAC, Fresh Permissions, Client/Demo Guards, Token Purpose & Schema Checks PASSED.\n');

    // =========================================================================
    // 3. CLIENT PORTAL AUTH, BCRYPT LOCKOUT & STRICT DATA ISOLATION
    // =========================================================================
    console.log('3. Testing Real Client Portal Bcrypt Auth, Lockout & Privacy Filters...');
    const clientA = {
      id: 'cli-A',
      clientNumber: 'CLI-A01',
      name: 'Alice Client',
      email: 'alice@example.com',
      status: 'Active',
      portalAccessEnabled: true,
    };
    const matterA = {
      id: 'mat-A',
      matterNumber: '26-FAM-9001',
      title: 'Alice Matter',
      clientId: 'cli-A',
      status: 'Active',
      openDate: new Date('2026-01-10'),
      practiceArea: { name: 'Family Law' },
      currentStage: { stageName: 'Discovery' },
      responsibleAttorney: { id: 'att-1', name: 'Eleanor Heugly', email: 'eleanor@heuglylaw.com' },
    };
    const matterB = {
      id: 'mat-B',
      matterNumber: '26-PI-9002',
      title: 'Bob Private Matter',
      clientId: 'cli-B',
      status: 'Active',
      openDate: new Date('2026-02-01'),
    };

    (prisma.client as any).findUnique = async ({ where }: any) => (where.id === 'cli-A' ? clientA : null);
    (prisma.client as any).findFirst = async ({ where }: any) =>
      where.email === 'alice@example.com' ? clientA : null;
    (prisma.client as any).findMany = async ({ where }: any) => (where.email === 'alice@example.com' ? [clientA] : []);
    (prisma.matter as any).findUnique = async ({ where }: any) =>
      where.id === 'mat-A' ? matterA : where.id === 'mat-B' ? matterB : null;

    // This client exists only in this test, so its password goes to the encrypted file, not to the table.
    (prisma as any).portalCredential = undefined;
    await ClientPortalService.setClientCredential('cli-A', 'AlicePin#2026', { id: 'user-admin' });

    // Empty PIN rejected
    await assert.rejects(
      () => ClientPortalService.authenticateClient('alice@example.com', ''),
      (err: any) => err.code === 'ACCESS_CODE_REQUIRED'
    );

    // 5 failed attempts -> 6th attempt returns 429 PORTAL_ACCOUNT_LOCKED
    for (let i = 0; i < 5; i++) {
      await assert.rejects(
        () => ClientPortalService.authenticateClient('alice@example.com', 'WrongPin999'),
        (err: any) => err.statusCode === 401
      );
    }
    await assert.rejects(
      () => ClientPortalService.authenticateClient('alice@example.com', 'AlicePin#2026'),
      (err: any) => err.statusCode === 429 && err.code === 'PORTAL_ACCOUNT_LOCKED'
    );

    // Reset credential unlocks and authenticates
    await ClientPortalService.setClientCredential('cli-A', 'AliceNewPin#99', { id: 'user-admin' });
    const portalAuth = await ClientPortalService.authenticateClient('alice@example.com', 'AliceNewPin#99');
    assert.strictEqual(portalAuth.expiresIn, '1h');
    assert.strictEqual(portalAuth.client.role, 'client');

    // Forgot portal password does not return resetToken
    const portalForgot = await ClientPortalService.forgotPortalPassword('alice@example.com');
    assert.strictEqual(portalForgot.resetToken, undefined);

    // Cross-client matter denied
    await assert.rejects(
      () => ClientPortalService.verifyMatterOwnership('cli-A', 'mat-B'),
      (err: any) => err.statusCode === 403 && err.code === 'CROSS_CLIENT_ACCESS_DENIED'
    );

    // Verify Prisma queries enforce isPrivileged: false, exclude Internal Notes, and exclude Draft/Void invoices
    let capturedDocWhere: any = null;
    let capturedCommWhere: any = null;
    let capturedInvoiceWhere: any = null;
    (prisma.document as any).findMany = async (args: any) => {
      capturedDocWhere = args.where;
      return [];
    };
    (prisma.communication as any).findMany = async (args: any) => {
      capturedCommWhere = args.where;
      return [];
    };
    (prisma.invoice as any).findMany = async (args: any) => {
      capturedInvoiceWhere = args.where;
      return [];
    };
    (prisma.paymentRecord as any).findMany = async () => [];

    await ClientPortalService.getMatterDocuments('cli-A', 'mat-A');
    assert.strictEqual(capturedDocWhere?.isPrivileged, false, 'Portal documents must filter isPrivileged: false');

    await ClientPortalService.getMatterMessages('cli-A', 'mat-A');
    assert.deepStrictEqual(capturedCommWhere?.type, { not: 'Internal Note' });
    assert.deepStrictEqual(capturedCommWhere?.direction, { not: 'INTERNAL' });

    await ClientPortalService.getClientInvoices('cli-A');
    assert.deepStrictEqual(capturedInvoiceWhere?.status, { notIn: ['Draft', 'Void', 'Cancelled'] });
    console.log('   ✓ Real Client Portal Bcrypt Auth, Lockout & Strict Filtering PASSED.\n');

    // =========================================================================
    // 4. FIVE PRIORITY INTEGRATIONS (MOCKED UPSTREAM FETCH & PRISMA)
    // =========================================================================
    console.log('4. Testing 5 Priority Integrations (M365, SharePoint, Dropbox, Timing, CosmoLex)...');

    process.env.AZURE_TENANT_ID = 'tenant-utah-123';
    process.env.AZURE_CLIENT_ID = 'client-app-456';
    process.env.AZURE_CLIENT_SECRET = 'secret-m365-789';
    process.env.AZURE_MAILBOX_EMAIL = 'attorney@heuglylaw.com';
    process.env.SHAREPOINT_SITE_URL = 'https://heuglylaw.sharepoint.com/sites/LegalVault';
    process.env.DROPBOX_APP_KEY = 'dbx-key-1';
    process.env.DROPBOX_APP_SECRET = 'dbx-sec-1';
    process.env.TIMING_API_TOKEN = 'timing-tok-12345';

    OAuthTokenVaultService.saveToken({
      providerId: 'm365',
      accessToken: 'mock-m365-access-token',
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      updatedAt: new Date().toISOString(),
    });
    OAuthTokenVaultService.saveToken({
      providerId: 'dropbox',
      accessToken: 'mock-dropbox-access-token',
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const m365AuthUrl = M365GraphService.getAuthorizationUrl('http://localhost:5000/cb', 'state-1');
    assert.ok(m365AuthUrl.authUrl.includes('login.microsoftonline.com/tenant-utah-123'));
    assert.ok(m365AuthUrl.scopes.includes('Calendars.ReadWrite'));

    (prisma.calendarEvent as any).findUnique = async ({ where }: any) => ({
      id: where.id,
      matterId: 'mat-A',
      title: 'Rule 16 Pretrial Conference',
      eventType: 'Court Hearing',
      startTime: new Date('2026-12-15T16:00:00Z'),
      endTime: new Date('2026-12-15T17:00:00Z'),
      location: 'Third District Court Room S33',
      judge: 'Hon. P. Holm',
      matter: { matterNumber: '26-FAM-9001', title: 'Alice Matter' },
    });

    const fetchCalls: Array<{ url: string; method: string; body?: string }> = [];
    globalThis.fetch = (async (url: any, init: any = {}) => {
      const u = String(url);
      const method = String(init.method || 'GET').toUpperCase();
      fetchCalls.push({ url: u, method, body: typeof init.body === 'string' ? init.body : undefined });

      if (u.includes('/events/') && method === 'PATCH') {
        return new Response(JSON.stringify({ id: 'outlook-evt-999' }), { status: 200 });
      }
      if (u.endsWith('/events') && method === 'POST') {
        return new Response(JSON.stringify({ id: 'outlook-evt-999' }), { status: 201 });
      }
      if (u.includes('graph.microsoft.com/v1.0/sites/')) {
        if (u.endsWith('/drives')) {
          return new Response(JSON.stringify({ value: [{ id: 'drive-legal-1', name: 'Matters-Legal-Vault' }] }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ id: 'site-utah-1' }), { status: 200 });
      }
      if (u.includes('/content?@microsoft.graph.conflictBehavior=replace')) {
        return new Response(JSON.stringify({ id: 'sp-item-555', webUrl: 'https://sharepoint/item/555' }), { status: 200 });
      }
      if (u.includes('/versions')) {
        return new Response(JSON.stringify({ value: [{ id: '1.0' }, { id: '2.0' }] }), { status: 200 });
      }
      if (u.includes('/create_folder_v2')) {
        return new Response(JSON.stringify({ metadata: { id: 'folder-1' } }), { status: 200 });
      }
      if (u.includes('/get_metadata')) {
        return new Response(JSON.stringify({ rev: 'rev001abc' }), { status: 200 });
      }
      if (u.includes('content.dropboxapi.com/2/files/upload')) {
        return new Response(
          JSON.stringify({ id: 'id:dbx-file-1', rev: 'rev002def', path_display: '/Utah/26-FAM-9001/Motion.pdf' }),
          { status: 200 }
        );
      }
      if (u.includes('/list_revisions')) {
        return new Response(JSON.stringify({ entries: [{ rev: 'rev001abc' }, { rev: 'rev002def' }] }), { status: 200 });
      }
      if (u.includes('web.timingapp.com/api/v1/time-entries')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                self: '/api/v1/time-entries/9876',
                duration: 1800,
                start_date: '2026-12-01T09:00:00Z',
                project: { title: 'Alice Matter' },
                title: 'Drafted Motion on 26-FAM-9001',
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    }) as any;

    // M365 Calendar Create then Reschedule (zero duplicates)
    const calCreate = await M365GraphService.syncCalendarEventToOutlook('cal-evt-1');
    assert.strictEqual(calCreate.action, 'CREATED');
    const calUpdate = await M365GraphService.syncCalendarEventToOutlook('cal-evt-1');
    assert.strictEqual(calUpdate.action, 'UPDATED');
    assert.strictEqual(calUpdate.outlookEventId, calCreate.outlookEventId);
    assert.ok(
      fetchCalls.some((c) => c.method === 'PATCH' && c.url.includes('outlook-evt-999')),
      'Reschedule must PATCH existing Outlook event ID instead of creating duplicate'
    );

    // SharePoint replace + version check
    const spRes = await M365GraphService.syncDocumentToSharePoint({
      matterNumber: '26-FAM-9001',
      matterId: 'mat-A',
      fileName: 'Motion_to_Compel.pdf',
      buffer: Buffer.from('%PDF-1.4 test'),
    });
    assert.strictEqual(spRes.itemId, 'sp-item-555');
    assert.strictEqual(spRes.versionCount, 2);

    // Dropbox revision without autorename
    const dbxRes = await DropboxService.uploadOrReviseDocument({
      matterNumber: '26-FAM-9001',
      matterId: 'mat-A',
      fileName: 'Motion_to_Compel.pdf',
      buffer: Buffer.from('%PDF-1.4 v2'),
    });
    assert.strictEqual(dbxRes.rev, 'rev002def');
    assert.strictEqual(dbxRes.revisionCount, 2);

    // Timing deduplication on second import
    const timingIds = new Set<string>();
    (prisma.matter as any).findMany = async () => [
      { id: 'mat-A', matterNumber: '26-FAM-9001', title: 'Alice Matter', hourlyRate: 350 },
    ];
    (prisma.suggestedBillingCapture as any).findUnique = async ({ where }: any) =>
      timingIds.has(where.sourceIdentifier) ? { id: 'cap-1' } : null;
    (prisma.suggestedBillingCapture as any).create = async ({ data }: any) => {
      timingIds.add(data.sourceIdentifier);
      return { id: 'cap-1', ...data };
    };

    const timingFirst = await TimingService.importActivities({});
    assert.strictEqual(timingFirst.imported, 1);
    assert.strictEqual(timingFirst.matchedToMatter, 1);
    const timingSecond = await TimingService.importActivities({});
    assert.strictEqual(timingSecond.imported, 0);
    assert.strictEqual(timingSecond.duplicatesSkipped, 1);

    // CosmoLex refuses to mark transmitted without credentials
    delete process.env.COSMOLEX_API_KEY;
    delete process.env.COSMOLEX_FIRM_ID;
    const cosmolexBlocked = await CosmolexBridgeService.transmitApprovedEntries(['te-1'], {
      userId: 'user-admin',
      userName: 'Admin',
      userRole: 'super_admin',
    });
    assert.strictEqual(cosmolexBlocked.transmitted, false);
    assert.strictEqual(cosmolexBlocked.status, 'BLOCKED_CREDENTIALS_REQUIRED');
    console.log('   ✓ M365 Calendar 1:1 Dedup, SharePoint, Dropbox, Timing Dedup & CosmoLex Guard PASSED.\n');

    // =========================================================================
    // 5. TWILIO HMAC SIGNATURE & SANDBOX SAFETY GUARDS + E-FILING COMPILER
    // =========================================================================
    console.log('5. Testing Twilio HMAC-SHA1, DocuSign/LawPay/JudiciaLink Production Guards & Compiler...');

    process.env.TWILIO_AUTH_TOKEN = 'twilio_test_auth_token_999';
    const webhookUrl = 'https://api.example.com/api/v1/communications/webhooks/twilio/sms';
    const smsParams = { From: '+18015550101', To: '+18015550199', Body: 'Hearing question', MessageSid: 'SM123' };
    const sorted = Object.keys(smsParams)
      .sort()
      .reduce((acc, k) => `${acc}${k}${(smsParams as any)[k]}`, webhookUrl);
    const validTwilioSig = crypto.createHmac('sha1', 'twilio_test_auth_token_999').update(sorted, 'utf8').digest('base64');

    assert.strictEqual(CommunicationService.verifyTwilioSignature(webhookUrl, smsParams, validTwilioSig), true);
    assert.strictEqual(CommunicationService.verifyTwilioSignature(webhookUrl, { ...smsParams, Body: 'Tampered' }, validTwilioSig), false);

    // Production safety guards for DocuSign, LawPay & JudiciaLink
    process.env.DOCUSIGN_ENV = 'production';
    await assert.rejects(
      () =>
        SandboxProvidersService.createSandboxEnvelope({
          matterId: 'mat-A',
          signerName: 'Alice',
          signerEmail: 'alice@example.com',
          documentTitle: 'Retainer',
          pdfBuffer: Buffer.from('%PDF-1.4'),
        }),
      (err: any) => err.statusCode === 403 && err.code === 'DOCUSIGN_SANDBOX_REQUIRED'
    );

    process.env.LAWPAY_ENV = 'sandbox';
    process.env.LAWPAY_SECRET_KEY = 'sk_live_forbidden_key';
    process.env.LAWPAY_TRUST_ACCOUNT_ID = 'acct_trust_1';
    await assert.rejects(
      () =>
        SandboxProvidersService.initiateSandboxPayment({
          matterId: 'mat-A',
          amountCents: 5000,
          methodToken: 'tok_test',
          accountCategory: 'TRUST',
        }),
      (err: any) => err.statusCode === 403 && err.code === 'LIVE_PAYMENT_PROHIBITED'
    );

    process.env.JUDICIALINK_ENV = 'production';
    await assert.rejects(
      () =>
        SandboxProvidersService.submitSandboxCourtFiling({
          matterId: 'mat-A',
          envelopeNumber: 'ENV-123',
          manifestJson: {},
        }),
      (err: any) => err.statusCode === 403 && err.code === 'LIVE_FILING_PROHIBITED'
    );

    // Offline E-Filing compiler must never return TRANSMITTED_TO_COURT even with keys present
    process.env.JUDICIALINK_API_KEY = 'stage-api-key';
    process.env.JUDICIALINK_FIRM_CODE = 'UT-FIRM-01';
    const efileResult = EfilingCompilerService.compileFilingPackage({
      matterId: 'mat-A',
      courtName: 'Third Judicial District Court, Salt Lake County',
      jurisdiction: 'UTAH_DISTRICT_COURT',
      division: 'Salt Lake Department',
      caseCategory: 'Civil',
      filingParty: { partyType: 'PLAINTIFF', fullName: 'Alice Client', isLeadParty: true },
      leadAttorney: {
        name: 'Eleanor Heugly',
        utahBarNumber: 'UT-12345',
        email: 'eleanor@heuglylaw.com',
        firmName: 'Heugly & Bludworth',
      },
      attachments: [
        {
          attachmentType: 'LEAD_DOCUMENT',
          title: 'Complaint',
          fileName: 'Complaint.pdf',
          fileBuffer: Buffer.from('%PDF-1.4 complaint'),
        },
      ],
      statutoryFilingFee: 375,
    });
    assert.strictEqual(efileResult.courtTransmissionStatus, 'PACKAGE_COMPILED_READY_FOR_STAGE');
    console.log('   ✓ Twilio HMAC-SHA1, DocuSign/LawPay/JudiciaLink Guards & E-Filing Guard PASSED.\n');

    console.log('================================================================');
    console.log('ALL REMEDIATION & INTEGRATION VERIFICATION CHECKS PASSED (100%)');
    console.log('================================================================');
  } finally {
    globalThis.fetch = originalFetch;
    process.env = envBackup;
    if (portalBackup !== null) {
      fs.writeFileSync(portalVaultPath, portalBackup, 'utf8');
    } else if (fs.existsSync(portalVaultPath)) {
      fs.unlinkSync(portalVaultPath);
    }
    if (oauthBackup !== null) {
      fs.writeFileSync(oauthVaultPath, oauthBackup, 'utf8');
    } else if (fs.existsSync(oauthVaultPath)) {
      fs.unlinkSync(oauthVaultPath);
    }
  }
}

main().catch((err) => {
  console.error('VERIFICATION SUITE FAILED:', err);
  process.exit(1);
});

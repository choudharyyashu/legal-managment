/**
 * LEGALPRO — REMAINING SECURITY, PI, COMMUNICATIONS & BILLING FIXES TEST SUITE (ISOLATED)
 *
 * Uses mocked Prisma and in-memory/temp stubs. Zero writes to Railway MySQL or persistent storage.
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { prisma } from '../config/database.js';
import { DocumentService } from '../modules/documents/document.service.js';
import { MatterService } from '../modules/matters/matter.service.js';
import { DraftService } from '../modules/documents/drafts/draft.service.js';
import { RegenerationService } from '../modules/documents/regeneration/regeneration.service.js';
import { StorageService } from '../modules/documents/storage/storage.service.js';
import { CommunicationService } from '../modules/communications/communication.service.js';
import { TimeService } from '../modules/time/time.service.js';
import { blockDemoFirmDataAccess, blockDemoSensitiveMutation } from '../middleware/auth.js';
import { integrationsRouter } from '../modules/integrations/integrations.routes.js';
import portalRouter from '../modules/portal/portal.routes.js';

function runMiddleware(mw: any, req: any): Promise<{ ok: boolean; err?: any }> {
  return new Promise((resolve) => {
    mw(req, {} as any, (err?: any) => resolve({ ok: !err, err }));
  });
}

async function runTests() {
  console.log('================================================================');
  console.log('REMAINING SECURITY, PI, COMMUNICATIONS & BILLING TESTS (ISOLATED)');
  console.log('================================================================\n');

  const originals: Array<() => void> = [];
  const restoreAll = () => {
    while (originals.length > 0) {
      originals.pop()!();
    }
  };

  try {
    // ------------------------------------------------------------------
    // 1. SECURITY A: Finalized Document Download Ethical Wall
    // ------------------------------------------------------------------
    {
      const origDocFindFirst = prisma.document.findFirst;
      const origVerFindFirst = prisma.documentVersion.findFirst;
      const origGetMatter = MatterService.getMatterByIdOrNumber;
      const origReadFile = StorageService.readFile;

      originals.push(() => {
        (prisma.document as any).findFirst = origDocFindFirst;
        (prisma.documentVersion as any).findFirst = origVerFindFirst;
        MatterService.getMatterByIdOrNumber = origGetMatter;
        StorageService.readFile = origReadFile;
      });

      const docRow = {
        id: 'doc-1',
        documentCode: 'DOC-26-0001',
        matterId: 'mat-secret',
        clientId: 'cli-1',
        title: 'Protected Filing',
        category: 'Pleading',
        isPrivileged: true,
        privilegeType: 'Attorney-Client',
        batesNumberStart: null,
        batesNumberEnd: null,
        ocrContent: null,
        currentVersion: 'v1.0',
        createdAt: new Date(),
        updatedAt: new Date(),
        matter: { id: 'mat-secret', matterNumber: '26-PI-0101', title: 'Secret Matter' },
        client: { id: 'cli-1', clientNumber: 'CLI-1001', name: 'Johnathan Smith' },
        versions: [],
      };

      (prisma.document as any).findFirst = async ({ where }: any) => {
        const key = where?.OR?.[0]?.id || where?.OR?.[1]?.documentCode;
        return key === 'doc-1' || key === 'DOC-26-0001' ? docRow : null;
      };
      (prisma.documentVersion as any).findFirst = async () => ({
        id: 'ver-1',
        documentId: 'doc-1',
        versionLabel: 'v1.0',
        fileName: 'filing.pdf',
        fileType: 'application/pdf',
        fileSizeBytes: 12,
        sha256Checksum: 'abc',
        s3StorageKey: 'vault/doc-1.pdf',
        uploadedByUserId: 'usr-1',
        uploadedByUser: { id: 'usr-1', name: 'Thomas' },
        uploadedAt: new Date(),
        revisionNotes: null,
      });
      StorageService.readFile = async () => Buffer.from('%PDF-1.4 test');

      MatterService.getMatterByIdOrNumber = async (_id, user) => {
        if (user.id === 'usr-blocked') {
          const err: any = new Error('Ethical Wall: Access denied');
          err.statusCode = 403;
          err.errorCode = 'ETHICAL_WALL_VIOLATION';
          throw err;
        }
        return { id: 'mat-secret' } as any;
      };

      const allowedUser: any = { id: 'usr-allowed', role: 'attorney', email: 't@firm.com', permissions: ['documents:view'] };
      const blockedUser: any = { id: 'usr-blocked', role: 'attorney', email: 'b@firm.com', permissions: ['documents:view'] };

      const okRes = await DocumentService.downloadDocument('doc-1', undefined, allowedUser);
      assert.strictEqual(okRes.content.toString(), '%PDF-1.4 test');

      let deniedErr: any = null;
      try {
        await DocumentService.downloadDocument('DOC-26-0001', undefined, blockedUser);
      } catch (e) {
        deniedErr = e;
      }
      assert.strictEqual(deniedErr?.errorCode, 'ETHICAL_WALL_VIOLATION', 'Ethical wall must block unauthorized download even by documentCode');
      console.log('1. Document download Matter-Level Ethical Wall PASSED.');
    }

    // ------------------------------------------------------------------
    // 2. SECURITY B: Public Demo Account Isolation & Seed Check
    // ------------------------------------------------------------------
    {
      const demoReq: any = { user: { id: 'demo-1', email: 'demo.attorney@hb-legal.test', role: 'attorney', isDemoAccount: true } };
      const staffReq: any = { user: { id: 'staff-1', email: 't.bludworth@utahslawyers.com', role: 'attorney', isDemoAccount: false } };
      const adminReq: any = { user: { id: 'admin-1', email: 'superadmin@gmail.com', role: 'super_admin', isDemoAccount: false } };

      const demoInt = await runMiddleware(blockDemoSensitiveMutation, demoReq);
      assert.strictEqual(demoInt.ok, false);
      assert.strictEqual(demoInt.err?.code, 'DEMO_INTEGRATION_ACCESS_DENIED');

      const demoFirm = await runMiddleware(blockDemoFirmDataAccess, demoReq);
      assert.strictEqual(demoFirm.ok, false);
      assert.strictEqual(demoFirm.err?.code, 'DEMO_PRODUCTION_ACCESS_DENIED');

      assert.strictEqual((await runMiddleware(blockDemoFirmDataAccess, staffReq)).ok, true);
      assert.strictEqual((await runMiddleware(blockDemoFirmDataAccess, adminReq)).ok, true);

      // Verify all 4 integration GET routes include blockDemoSensitiveMutation
      const getRoutesToCheck = ['/status', '/sync-logs', '/cosmolex/status', '/cosmolex/reconcile/:matterId'];
      for (const routePath of getRoutesToCheck) {
        const layer = (integrationsRouter as any).stack.find((l: any) => l.route?.path === routePath && l.route?.methods?.get);
        assert.ok(layer, `Integration GET route ${routePath} must exist`);
        const hasGuard = layer.route.stack.some((s: any) => s.handle === blockDemoSensitiveMutation);
        assert.strictEqual(hasGuard, true, `Integration GET ${routePath} must enforce blockDemoSensitiveMutation`);
      }

      // Verify portal credential provisioning includes blockDemoSensitiveMutation
      const portalCredLayer = (portalRouter as any).stack.find(
        (l: any) => l.route?.path === '/admin/clients/:clientId/credentials' && l.route?.methods?.post
      );
      assert.ok(portalCredLayer, 'Portal credential provisioning route must exist');
      assert.strictEqual(
        portalCredLayer.route.stack.some((s: any) => s.handle === blockDemoSensitiveMutation),
        true,
        'Portal credential provisioning must enforce blockDemoSensitiveMutation'
      );

      // Verify seed.ts no longer contains demo.admin@hb-legal.test
      const seedContent = fs.readFileSync(path.resolve(process.cwd(), 'prisma/seed.ts'), 'utf8');
      assert.strictEqual(seedContent.includes('demo.admin@hb-legal.test'), false, 'seed.ts must not contain demo.admin@hb-legal.test');
      console.log('2. Public Demo Account Isolation & Seed Check PASSED.');
    }

    // ------------------------------------------------------------------
    // 3. PI: Historical Version Preservation & Duplicate Draft Prevention
    // ------------------------------------------------------------------
    {
      const origLoadMatter = (DraftService as any).loadMatterForDraftResolution;
      const origTplFindFirst = prisma.documentTemplate.findFirst;
      const origDraftFindFirst = prisma.documentDraft.findFirst;
      const origDraftFindUnique = prisma.documentDraft.findUnique;
      const origDraftCreate = prisma.documentDraft.create;
      const origDraftUpdate = prisma.documentDraft.update;
      const origDraftCount = prisma.documentDraft.count;
      const origAuditCreate = prisma.auditLog.create;
      const origStorageRead = StorageService.readFile;
      const origStorageWrite = StorageService.writeFile;

      originals.push(() => {
        (DraftService as any).loadMatterForDraftResolution = origLoadMatter;
        (prisma.documentTemplate as any).findFirst = origTplFindFirst;
        (prisma.documentDraft as any).findFirst = origDraftFindFirst;
        (prisma.documentDraft as any).findUnique = origDraftFindUnique;
        (prisma.documentDraft as any).create = origDraftCreate;
        (prisma.documentDraft as any).update = origDraftUpdate;
        (prisma.documentDraft as any).count = origDraftCount;
        (prisma.auditLog as any).create = origAuditCreate;
        StorageService.readFile = origStorageRead;
        StorageService.writeFile = origStorageWrite;
      });

      const tplPath = path.resolve(process.cwd(), 'storage/templates/CAT-143/template_CAT-143_v1.0.docx');
      const tplBuf = fs.readFileSync(tplPath);

      const storedDrafts: any[] = [];
      let seq = 1;

      const mockMatter = {
        id: 'mat-pi-test',
        matterNumber: '26-PI-TEST',
        title: 'Smith v. Freight',
        clientId: 'cli-1',
        client: { id: 'cli-1', clientNumber: 'CLI-1001', name: 'Johnathan Smith' },
        responsibleAttorney: { id: 'att-1', name: 'Thomas Bludworth, Esq.' },
        practiceArea: { id: 'pa-pi', name: 'Personal Injury', code: 'PI' },
        expenses: [{ id: 'exp-1', status: 'Posted', description: 'Records', amount: 3000 }],
        liens: [{ id: 'lien-1', status: 'Approved', lienholderName: 'IHC', assertedAmount: 7000, negotiatedAmount: 6500, finalPayoffAmount: 6500 }],
        settlementDisbursements: [
          {
            id: 'sd-1',
            versions: [
              { id: 'sv-24', versionNumber: 24, status: 'Proposed', title: 'v24', grossRecovery: 100000, attorneyFeePercentage: 30, attorneyFeeAmount: 30000, totalExpenses: 3000, totalLiens: 6500, totalAdvances: 0, otherDeductions: 0, netClientRecovery: 60500 },
              { id: 'sv-23', versionNumber: 23, status: 'Historical', title: 'v23', grossRecovery: 100000, attorneyFeePercentage: 30, attorneyFeeAmount: 30000, totalExpenses: 3000, totalLiens: 7000, totalAdvances: 0, otherDeductions: 0, netClientRecovery: 60000 },
            ],
          },
        ],
      };

      (DraftService as any).loadMatterForDraftResolution = async () => mockMatter;
      (prisma.documentTemplate as any).findFirst = async () => ({
        id: 'tpl-143',
        templateCode: 'CAT-143',
        templateName: 'Settlement Disbursement Statement',
        isActive: true,
        versions: [{ id: 'tv-1', versionNumber: 'v1.0', status: 'Published', docxStorageKey: 'templates/CAT-143/template_CAT-143_v1.0.docx', fieldMappings: [] }],
      });
      StorageService.readFile = async () => tplBuf;
      StorageService.writeFile = async (key: string, buf: Buffer) => ({ storageKey: key, absolutePath: key, fileSizeBytes: buf.length, sha256Checksum: 'sum' });
      (prisma.auditLog as any).create = async () => ({});
      (prisma as any).$transaction = async (work: any) => (typeof work === 'function' ? work(prisma) : Promise.all(work));
      (prisma as any).$queryRaw = async () => [];
      (prisma.documentDraft as any).findMany = async () => storedDrafts;
      (prisma.documentDraft as any).count = async () => storedDrafts.length;
      (prisma.documentDraft as any).findUnique = async ({ where }: any) => storedDrafts.find((d) => d.id === where.id || d.draftCode === where.draftCode) || null;
      (prisma.documentDraft as any).findFirst = async ({ where }: any) => {
        return storedDrafts.find(
          (d) =>
            d.matterId === where.matterId &&
            d.templateId === where.templateId &&
            d.settlementVersionNumber === where.settlementVersionNumber &&
            d.isStale === where.isStale &&
            where.status?.in?.includes(d.status)
        ) || null;
      };
      (prisma.documentDraft as any).create = async ({ data }: any) => {
        const row = {
          ...data,
          id: `draft-${seq++}`,
          matter: { id: mockMatter.id, matterNumber: mockMatter.matterNumber, title: mockMatter.title },
          client: mockMatter.client,
          template: { id: 'tpl-143', templateCode: 'CAT-143', templateName: 'Settlement Disbursement Statement' },
          templateVersion: { id: 'tv-1', versionNumber: 'v1.0' },
          generatedByUser: { id: 'att-1', name: 'Thomas Bludworth, Esq.' },
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        storedDrafts.push(row);
        return row;
      };
      (prisma.documentDraft as any).update = async ({ where, data }: any) => {
        const idx = storedDrafts.findIndex((d) => d.id === where.id);
        storedDrafts[idx] = { ...storedDrafts[idx], ...data, updatedAt: new Date() };
        return storedDrafts[idx];
      };

      const origDraftUpdateMany = prisma.documentDraft.updateMany;
      originals.push(() => { (prisma.documentDraft as any).updateMany = origDraftUpdateMany; });
      (prisma.documentDraft as any).updateMany = async ({ where, data }: any) => {
        const row = storedDrafts.find((d) => d.id === where.id && d.status === where.status && d.updatedAt.getTime() === where.updatedAt.getTime());
        if (row) Object.assign(row, data, { updatedAt: new Date() });
        return { count: row ? 1 : 0 };
      };

      const staffUser: any = { id: 'att-1', role: 'attorney', email: 't@firm.com', permissions: ['documents:generate', 'documents:view'] };

      // Generate for v23 ($60,000)
      const d23 = await DraftService.generateDraft({ matterId: 'mat-pi-test', templateId: 'CAT-143', customOverrides: { settlementVersionNumber: 23 } }, staffUser, {});
      assert.strictEqual(d23.settlementVersionNumber, 23);
      assert.strictEqual(d23.settlementVersionId, 'sv-23');

      // Generate for v24 ($60,500) -> separate draft created
      const d24First = await DraftService.generateDraft({ matterId: 'mat-pi-test', templateId: 'CAT-143', customOverrides: { settlementVersionNumber: 24 } }, staffUser, {});
      assert.strictEqual(d24First.settlementVersionNumber, 24);
      assert.strictEqual(storedDrafts.length, 2, 'Different settlement versions must create separate drafts');

      // Repeated Regenerate for v24 -> must NOT create duplicate active draft
      const d24Second = await DraftService.generateDraft({ matterId: 'mat-pi-test', templateId: 'CAT-143', customOverrides: { settlementVersionNumber: 24 } }, staffUser, {});
      assert.strictEqual(d24Second.id, d24First.id, 'Repeated regeneration for same version must update existing draft');
      assert.strictEqual(storedDrafts.length, 2, 'No duplicate active draft created on repeated regeneration');

      // CompareVersions preserves historical v23 vs candidate v24
      const origMatterFindFirst = MatterService.getMatterByIdOrNumber;
      originals.push(() => { MatterService.getMatterByIdOrNumber = origMatterFindFirst; });
      MatterService.getMatterByIdOrNumber = async () => mockMatter as any;
      (prisma.documentDraft as any).findUnique = async ({ where }: any) => {
        const found = storedDrafts.find((d) => d.id === where.id);
        return found ? { ...found, matter: mockMatter, templateVersion: { fieldMappings: [{ placeholderTag: '{{Settlement.NetClientRecoveryFormatted}}', sourceEntity: 'Settlement', sourceField: 'netClientRecoveryFormatted' }] }, template: { templateCode: 'CAT-143', versions: [{ fieldMappings: [{ placeholderTag: '{{Settlement.NetClientRecoveryFormatted}}', sourceEntity: 'Settlement', sourceField: 'netClientRecoveryFormatted' }] }] } } : null;
      };
      const cmp = await RegenerationService.compareVersions(d23.id, d24First.id, staffUser);
      assert.strictEqual(cmp.changedFields[0].previousValue, '$60,000.00');
      assert.strictEqual(cmp.changedFields[0].currentValue, '$60,500.00');
      console.log('3. PI Historical Version Preservation & Duplicate Draft Prevention PASSED.');
    }

    // ------------------------------------------------------------------
    // 4. COMMUNICATIONS & BILLING: Matching, Ingestion, Duplicate Billing & Audit Logs
    // ------------------------------------------------------------------
    {
      const origUnmatchedFind = prisma.unmatchedCommunication.findUnique;
      const origUnmatchedUpdate = prisma.unmatchedCommunication.update;
      const origUnmatchedCreate = prisma.unmatchedCommunication.create;
      const origUnmatchedFindFirst = prisma.unmatchedCommunication.findFirst;
      const origCommFindFirst = prisma.communication.findFirst;
      const origCommFindUnique = prisma.communication.findUnique;
      const origCommCreate = prisma.communication.create;
      const origCommUpdate = prisma.communication.update;
      const origMatterFindMany = prisma.matter.findMany;
      const origMatterFindUnique = prisma.matter.findUnique;
      const origClientFindUnique = prisma.client.findUnique;
      const origTimeEntryFindFirst = prisma.timeEntry.findFirst;
      const origTimeEntryCreate = prisma.timeEntry.create;
      const origSuggestedUpdate = prisma.suggestedBillingCapture.update;
      const origAuditCreate = prisma.auditLog.create;
      const origUserFindUnique = prisma.user.findUnique;
      const origTransaction = prisma.$transaction;

      originals.push(() => {
        (prisma.unmatchedCommunication as any).findUnique = origUnmatchedFind;
        (prisma.unmatchedCommunication as any).update = origUnmatchedUpdate;
        (prisma.unmatchedCommunication as any).create = origUnmatchedCreate;
        (prisma.unmatchedCommunication as any).findFirst = origUnmatchedFindFirst;
        (prisma.communication as any).findFirst = origCommFindFirst;
        (prisma.communication as any).findUnique = origCommFindUnique;
        (prisma.communication as any).create = origCommCreate;
        (prisma.communication as any).update = origCommUpdate;
        (prisma.matter as any).findMany = origMatterFindMany;
        (prisma.matter as any).findUnique = origMatterFindUnique;
        (prisma.client as any).findUnique = origClientFindUnique;
        (prisma.timeEntry as any).findFirst = origTimeEntryFindFirst;
        (prisma.timeEntry as any).create = origTimeEntryCreate;
        (prisma.suggestedBillingCapture as any).update = origSuggestedUpdate;
        (prisma.auditLog as any).create = origAuditCreate;
        (prisma.user as any).findUnique = origUserFindUnique;
        (prisma as any).$transaction = origTransaction;
      });

      const auditActions: string[] = [];
      let commCreatedCount = 0;

      (prisma.auditLog as any).create = async ({ data }: any) => {
        auditActions.push(data.action);
        return data;
      };
      (prisma.unmatchedCommunication as any).findUnique = async () => ({
        id: 'unm-1',
        type: 'call',
        senderName: 'John',
        senderEmail: null,
        subject: 'Inbound Call',
        preview: 'Call summary',
        receivedAt: new Date(),
        suggestedClientId: null,
        suggestedMatterId: null,
        reviewNotes: null,
        matchingStatus: 'Unmatched',
      });
      (prisma.unmatchedCommunication as any).update = async ({ data }: any) => ({ id: 'unm-1', ...data });
      (prisma.client as any).findUnique = async ({ where }: any) => (where.id === 'cli-1' ? { id: 'cli-1' } : null);
      (prisma as any).$transaction = async (cb: any) => cb(prisma);
      (prisma.user as any).findUnique = async ({ where }: any) =>
        where.id === 'usr-1' ? { id: 'usr-1', billingRate: 350 } : null;
      (prisma.matter as any).findUnique = async ({ where }: any) => {
        if (where.id === 'mat-1') return { id: 'mat-1', clientId: 'cli-1', matterNumber: '26-FAM-0101' };
        if (where.id === 'mat-other') return { id: 'mat-other', clientId: 'cli-1', matterNumber: '26-FAM-0102' };
        return null;
      };
      (prisma.communication as any).findFirst = async () => null;
      (prisma.communication as any).create = async ({ data }: any) => {
        commCreatedCount++;
        return { id: `comm-${commCreatedCount}`, ...data };
      };

      const user: any = { id: 'usr-1', role: 'attorney', email: 't@firm.com' };

      // 4a. Reviewing without approval must NOT file a Communication record
      await CommunicationService.matchCommunication('unm-1', { clientId: 'cli-1', matchingStatus: 'Reviewed' }, user);
      assert.strictEqual(commCreatedCount, 0, 'Reviewed match without matter approval must not create Communication');
      assert.ok(auditActions.includes('UNMATCHED_COMMUNICATION_REVIEWED'));

      // 4b. Client/matter mismatch rejected
      let mismatchErr: any = null;
      try {
        await CommunicationService.matchCommunication('unm-1', { clientId: 'cli-wrong', matterId: 'mat-1', matchingStatus: 'Matched' }, user);
      } catch (e) {
        mismatchErr = e;
      }
      assert.ok(mismatchErr, 'Mismatched clientId and matterId must throw');

      // 4c. Approved match files Communication once
      await CommunicationService.matchCommunication('unm-1', { clientId: 'cli-1', matterId: 'mat-1', matchingStatus: 'Matched', createFiledEntry: true }, user);
      assert.strictEqual(commCreatedCount, 1);
      assert.ok(auditActions.includes('UNMATCHED_COMMUNICATION_MATCHED'));

      // 4d. Ingestion with suggestedMatterId resolves clientId and logs COMMUNICATION_INGESTED
      (prisma.matter as any).findMany = async () => [{ id: 'mat-1', matterNumber: '26-FAM-0101', client: { id: 'cli-1', name: 'John', phone: '5551234', email: 'j@e.com' } }];
      const ingRes = await CommunicationService.ingestCommunication(
        { channel: 'SMS', direction: 'INBOUND', senderIdentifier: '5550000', recipientIdentifier: '5559999', content: 'Hello', suggestedMatterId: 'mat-1' },
        user
      );
      assert.strictEqual(ingRes.status, 'FILED');
      assert.strictEqual(ingRes.communication.clientId, 'cli-1');
      assert.ok(auditActions.includes('COMMUNICATION_INGESTED'));

      // 4e. Duplicate billing prevented & non-billable skipped
      (prisma.communication as any).findUnique = async () => ({ id: 'comm-1', matterId: 'mat-1', clientId: 'cli-1', type: 'Phone Call', subject: 'Call', durationMinutes: 12 });
      (prisma.communication as any).update = async ({ data }: any) => ({ id: 'comm-1', ...data });
      (prisma.timeEntry as any).findFirst = async () => ({ id: 'te-existing', hours: 0.2 });
      const dupBill = await CommunicationService.reviewAndRecordBilling('comm-1', { status: 'APPROVED', isBillable: true, assignedMatterId: 'mat-other', billableDurationMinutes: 12 }, user);
      assert.strictEqual(dupBill.billingStatus, 'ALREADY_BILLED');
      assert.ok(auditActions.includes('COMMUNICATION_BILLING_DUPLICATE_PREVENTED'));

      const nonBill = await CommunicationService.reviewAndRecordBilling('comm-1', { status: 'APPROVED', isBillable: false }, user);
      assert.strictEqual(nonBill.billingStatus, 'NOT_BILLED');
      assert.strictEqual(nonBill.timeEntry, null);

      // 4f. Suggested billing assign & dismiss create audit logs
      (prisma.suggestedBillingCapture as any).update = async ({ data }: any) => ({
        id: 'sb-1',
        sourceType: 'Timing',
        sourceIdentifier: 't-1',
        matterId: data.matterId || null,
        matter: { id: 'mat-1', matterNumber: '26-FAM-0101' },
        date: new Date(),
        actualDurationSeconds: 600,
        suggestedHours: 0.2,
        matchConfidence: 100,
        activityDescription: 'Work',
        detectedRate: 350,
        isConverted: false,
        convertedTimeEntryId: null,
        isDismissed: Boolean(data.isDismissed),
        createdAt: new Date(),
      });
      await TimeService.assignMatterToSuggestedBilling('sb-1', 'mat-1', { userId: 'usr-1', userRole: 'attorney' });
      await TimeService.dismissSuggestedBilling('sb-1', { userId: 'usr-1', userRole: 'attorney' });
      assert.ok(auditActions.includes('SUGGESTED_BILLING_MATTER_ASSIGNED'));
      assert.ok(auditActions.includes('SUGGESTED_BILLING_DISMISSED'));

      console.log('4. Communications Matching, Ingestion, Duplicate Billing & Audit Logs PASSED.');
    }

    console.log('\n✓ ALL REMAINING FIXES VERIFICATION TESTS PASSED!');
  } finally {
    restoreAll();
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});

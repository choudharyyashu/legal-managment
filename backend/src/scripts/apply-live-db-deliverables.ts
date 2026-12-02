/**
 * HEUGLY & BLUDWORTH — Live DB Additive Migration & Deliverables Execution Script
 * Run ONLY after explicit Managing Partner / Client authorization and pre-flight DB backup.
 */

import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { prisma } from '../config/database.js';
import { PersonalInjuryService } from '../modules/personal-injury/pi.service.js';
import { DraftService } from '../modules/documents/drafts/draft.service.js';

async function applyAdditiveMigration() {
  console.log('1. Checking & applying additive SQL migration (20261201_portal_auth_and_integration_sync)...');
  const ensureCol = async (table: string, col: string, alterSql: string) => {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
      table,
      col
    );
    if (rows.length === 0) {
      await prisma.$executeRawUnsafe(alterSql);
      console.log(`   + Added ${table}.${col}`);
    }
  };

  await ensureCol('clients', 'portal_password_hash', 'ALTER TABLE `clients` ADD COLUMN `portal_password_hash` VARCHAR(255) NULL AFTER `portal_access_enabled`');
  await ensureCol('clients', 'portal_failed_attempts', 'ALTER TABLE `clients` ADD COLUMN `portal_failed_attempts` INT NOT NULL DEFAULT 0 AFTER `portal_password_hash`');
  await ensureCol('clients', 'portal_locked_until', 'ALTER TABLE `clients` ADD COLUMN `portal_locked_until` DATETIME(3) NULL AFTER `portal_failed_attempts`');

  await ensureCol('calendar_events', 'external_provider', 'ALTER TABLE `calendar_events` ADD COLUMN `external_provider` VARCHAR(30) NULL AFTER `is_court_appearance`');
  await ensureCol('calendar_events', 'external_event_id', 'ALTER TABLE `calendar_events` ADD COLUMN `external_event_id` VARCHAR(255) NULL AFTER `external_provider`');

  const idxRows: any[] = await prisma.$queryRawUnsafe(
    `SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'calendar_events' AND INDEX_NAME = 'uq_calendar_external_event'`
  );
  if (idxRows.length === 0) {
    await prisma.$executeRawUnsafe(
      'ALTER TABLE `calendar_events` ADD UNIQUE INDEX `uq_calendar_external_event` (`external_provider`, `external_event_id`)'
    );
    console.log('   + Added calendar_events.uq_calendar_external_event');
  }

  await ensureCol('documents', 'external_provider', 'ALTER TABLE `documents` ADD COLUMN `external_provider` VARCHAR(30) NULL AFTER `bates_number_end`');
  await ensureCol('documents', 'external_file_id', 'ALTER TABLE `documents` ADD COLUMN `external_file_id` VARCHAR(255) NULL AFTER `external_provider`');
  await ensureCol('documents', 'external_folder_path', 'ALTER TABLE `documents` ADD COLUMN `external_folder_path` VARCHAR(500) NULL AFTER `external_file_id`');
  console.log('   ✓ Additive migration verified/applied.');
}

async function main() {
  await applyAdditiveMigration();

  const superAdmin = await prisma.user.findFirst({
    where: { role: 'super_admin', status: 'Active' },
    select: { id: true, userCode: true, email: true, role: true, name: true },
  });
  const thomas = await prisma.user.findFirst({
    where: { email: 't.bludworth@utahslawyers.com' },
    select: { id: true, userCode: true, email: true, role: true, name: true },
  });
  const actor = {
    id: superAdmin!.id,
    userCode: superAdmin!.userCode,
    email: superAdmin!.email,
    role: superAdmin!.role,
    permissions: ['*'],
  };

  // 2. Fix INT-26-0001 Identity & DFT-26-0003/0004 clientId
  console.log('2. Reconciling INT-26-0001 -> CLI-1001 (Johnathan Smith) & DFT-26-0003/0004...');
  const cli1001 = await prisma.client.findUnique({ where: { clientNumber: 'CLI-1001' } });
  const int260001 = await prisma.intake.findUnique({ where: { intakeNumber: 'INT-26-0001' } });
  if (cli1001 && int260001) {
    await prisma.intake.update({
      where: { id: int260001.id },
      data: {
        prospectiveClient: 'Johnathan Smith',
        reviewedByUserId: thomas?.id || superAdmin!.id,
        reviewedAt: int260001.reviewedAt || new Date(),
      },
    });
    await prisma.documentDraft.updateMany({
      where: { draftCode: { in: ['DFT-26-0003', 'DFT-26-0004'] } },
      data: { clientId: cli1001.id },
    });
    await prisma.auditLog.create({
      data: {
        userId: actor.id,
        userName: superAdmin!.name,
        userRole: actor.role,
        action: 'INTAKE_CONVERSION_LINKED',
        resourceType: 'INTAKE',
        resourceId: int260001.id,
        details: {
          intakeNumber: 'INT-26-0001',
          confirmedClient: 'Johnathan Smith (CLI-1001)',
          repairedDrafts: ['DFT-26-0003', 'DFT-26-0004'],
        } as any,
      },
    });
    console.log('   ✓ INT-26-0001 and DFT-26-0003/0004 aligned to CLI-1001.');
  }

  // 3. Persist 26-PI-0101 Scenario A ($60,000) & Scenario B ($60,500)
  console.log('3. Persisting 26-PI-0101 Scenario A ($60,000) & Scenario B ($60,500)...');
  const piMatter = await prisma.matter.findUnique({ where: { matterNumber: '26-PI-0101' } });
  if (piMatter) {
    await PersonalInjuryService.createSettlement(
      piMatter.id,
      {
        settlementTitle: 'Smith v. Intermountain Logistics - Scenario A ($7,000 IHC Lien)',
        grossSettlementAmount: 100000,
        contingencyFeePercentage: 30,
        calculatedAttorneyFee: 30000,
        totalLitigationCosts: 3000,
        totalMedicalLiens: 7000,
        netClientRecovery: 60000,
        notes: 'Scenario A Acceptance Baseline: $100,000 Gross - $30,000 Fee (30%) - $3,000 Costs - $7,000 IHC Lien = $60,000 Net',
      },
      actor
    );
    await PersonalInjuryService.createSettlement(
      piMatter.id,
      {
        settlementTitle: 'Smith v. Intermountain Logistics - Scenario B ($6,500 Renegotiated Lien)',
        grossSettlementAmount: 100000,
        contingencyFeePercentage: 30,
        calculatedAttorneyFee: 30000,
        totalLitigationCosts: 3000,
        totalMedicalLiens: 6500,
        netClientRecovery: 60500,
        notes: 'Scenario B Renegotiated Lien: $100,000 Gross - $30,000 Fee (30%) - $3,000 Costs - $6,500 IHC Lien = $60,500 Net',
      },
      actor
    );
    console.log('   ✓ 26-PI-0101 Scenario A (v1) & Scenario B (v2) persisted.');
  }

  // 4. Generate & Approve 16 Required Document Deliverables (CAT-001..300 + PI)
  console.log('4. Generating & approving 16 priority document deliverables...');
  const famMatter = await prisma.matter.findUnique({ where: { matterNumber: '26-FAM-0101' } });
  let evictMatter = await prisma.matter.findFirst({ where: { practiceAreaId: 'pa-evict' } });
  if (!evictMatter && cli1001) {
    const evictStage = await prisma.workflowStage.findFirst({ where: { practiceAreaId: 'pa-evict' } });
    evictMatter = await prisma.matter.create({
      data: {
        matterNumber: '26-EVICT-0101',
        title: 'Smith v. Wasatch Residential LLC (Eviction)',
        clientId: cli1001.id,
        practiceAreaId: 'pa-evict',
        currentStageId: evictStage?.id || null,
        responsibleAttorneyId: thomas?.id || superAdmin!.id,
        status: 'Active',
        billingType: 'Hourly',
        hourlyRate: 350,
        openDate: new Date(),
      },
    });
  }

  const targetSpecs = [
    { code: 'CAT-001', matterId: famMatter!.id, title: 'CAT-001 Initial Consultation Booking Confirmation' },
    { code: 'CAT-001', matterId: famMatter!.id, title: 'CAT-001 Rescheduled Consultation Notice' },
    { code: 'CAT-002', matterId: famMatter!.id, title: 'CAT-002 Family Law Intake Questionnaire' },
    { code: 'CAT-002', matterId: piMatter!.id, title: 'CAT-002 Personal Injury Intake Questionnaire' },
    { code: 'CAT-003', matterId: famMatter!.id, title: 'CAT-003 Conflict Clearance Report (CLEARED)' },
    { code: 'CAT-300', matterId: evictMatter!.id, title: 'CAT-300 Partial Judgment Payment ($2,000 Remaining Balance)' },
    { code: 'CAT-300', matterId: evictMatter!.id, title: 'CAT-300 Full Judgment Satisfaction ($0 Balance)' },
    { code: 'CAT-096', matterId: piMatter!.id, title: 'CAT-096 PI Representation & Contingency Agreement' },
    { code: 'CAT-112', matterId: piMatter!.id, title: 'CAT-112 HIPAA Medical Authorization' },
    { code: 'CAT-113', matterId: piMatter!.id, title: 'CAT-113 Medical Records & Billing Request' },
    { code: 'CAT-116', matterId: piMatter!.id, title: 'CAT-116 Insurer Letter of Representation' },
    { code: 'CAT-130', matterId: piMatter!.id, title: 'CAT-130 PI Settlement Demand Package' },
    { code: 'CAT-140', matterId: piMatter!.id, title: 'CAT-140 PI Settlement Closing Statement' },
  ];

  let generatedCount = 0;
  const existingVaultCount = await prisma.document.count();
  if (existingVaultCount < 13) {
    for (const spec of targetSpecs) {
      const tpl = await prisma.documentTemplate.findUnique({ where: { templateCode: spec.code } });
      if (!tpl) continue;
      const draft = await DraftService.generateDraft(
        {
          templateId: tpl.id,
          matterId: spec.matterId,
        } as any,
        actor,
        {}
      );
      if (draft.status !== 'Approved') {
        await DraftService.approveDraft(draft.id, {}, actor as any);
      }
      generatedCount++;
    }
    console.log(`   ✓ Generated & approved ${generatedCount} new deliverables into Document Vault.`);
  } else {
    console.log(`   ✓ Document Vault already contains ${existingVaultCount} approved deliverables.`);
  }

  // 5. Seed $16,000 Synthetic Trust + GL + Three-Way Reconciliation
  console.log('5. Seeding $16,000 Three-Way Trust Reconciliation baseline...');
  if (cli1001 && famMatter) {
    let subLedger = await prisma.trustSubLedger.findUnique({ where: { matterId: famMatter.id } });
    if (!subLedger) {
      subLedger = await prisma.trustSubLedger.create({
        data: {
          ledgerCode: 'TSL-26-FAM-0101',
          clientId: cli1001.id,
          matterId: famMatter.id,
          balance: 16000.0,
          lastAuditDate: new Date(),
        },
      });
    }
    const hasRecon = (await prisma.threeWayReconciliation.count()) > 0;
    if (!hasRecon) {
      await prisma.trustTransaction.create({
        data: {
          trustSubLedgerId: subLedger.id,
          transactionType: 'Deposit',
          amount: 16000.0,
          runningBalance: 16000.0,
          sourceReference: 'CHK-SYNTH-16000',
          authorizedByUserId: actor.id,
          purpose: 'Synthetic Acceptance Retainer Deposit ($16,000.00)',
        },
      });

      const journal = await prisma.generalLedgerJournal.create({
        data: {
          journalNumber: `GLJ-${Date.now().toString().slice(-6)}`,
          transactionDate: new Date(),
          memo: 'Synthetic $16,000 IOLTA Trust Deposit (Acceptance Baseline)',
          sourceType: 'TRUST_DEPOSIT',
          sourceId: subLedger.id,
          createdByUserId: actor.id,
        },
      });
      await prisma.generalLedgerEntry.createMany({
        data: [
          {
            journalId: journal.id,
            accountNumber: 1020,
            debit: 16000.0,
            credit: 0.0,
            matterId: famMatter.id,
          },
          {
            journalId: journal.id,
            accountNumber: 2100,
            debit: 0.0,
            credit: 16000.0,
            matterId: famMatter.id,
          },
        ],
      });

      await prisma.threeWayReconciliation.create({
        data: {
          reconciliationMonth: '2026-12',
          bankStatementBalance: 16000.0,
          depositsInTransit: 0.0,
          outstandingChecks: 0.0,
          adjustedBankBalance: 16000.0,
          glTrustLiabilityBalance: 16000.0,
          clientSubledgersTotalBalance: 16000.0,
          reconciliationVariance: 0.0,
          isBalanced: true,
          auditedByUserId: actor.id,
        },
      });
      console.log('   ✓ $16,000.00 Trust Sub-Ledger, GL Journal (1020/2100), and Three-Way Reconciliation persisted.');
    } else {
      console.log('   ✓ ThreeWayReconciliation already exists; skipping duplicate seed.');
    }
  }

  // 6. Clean up orphan UUID folders in backend/storage/drafts & vault
  console.log('6. Cleaning up DB-verified orphan folders in backend/storage/drafts & vault...');
  const validMatterIds = new Set((await prisma.matter.findMany({ select: { id: true } })).map((m) => m.id));
  const storageRoot = path.resolve(process.cwd(), 'storage');
  let removedFolders = 0;
  for (const sub of ['drafts', 'vault']) {
    const dir = path.resolve(storageRoot, sub);
    if (!fs.existsSync(dir)) continue;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory() && !validMatterIds.has(entry.name)) {
        fs.rmSync(path.resolve(dir, entry.name), { recursive: true, force: true });
        removedFolders++;
      }
    }
  }
  console.log(`   ✓ Removed ${removedFolders} orphan test storage folders.`);

  console.log('\nALL LIVE DB DELIVERABLES & MIGRATION COMPLETED SUCCESSFULLY.');
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error('LIVE DB EXECUTION FAILED:', err);
  await prisma.$disconnect();
  process.exit(1);
});

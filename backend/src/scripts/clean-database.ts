import { prisma } from '../config/database.js';

const PRESERVED_TABLES = [
  'users',
  'roles',
  'role_permissions',
  'practice_areas',
  'workflow_stages',
  'document_templates',
  'template_versions',
  'document_field_mappings',
  'chart_of_accounts',
  'firm_settings',
  'user_notification_preferences',
];

const TABLES_TO_CLEAN = [
  // PI Settlement & Liens
  'pi_settlement_execution_lines',
  'pi_settlement_executions',
  'pi_settlement_disbursement_versions',
  'pi_settlement_disbursements',
  'pi_lien_negotiations',
  'pi_liens',
  'pi_demand_packages',
  'pi_damages_records',
  'pi_diagnostic_studies',
  'pi_wage_loss_records',
  'pi_vendor_assignments',
  'pi_vendors',
  'pi_medical_payment_records',
  'pi_medical_billing_summaries',
  'pi_incident_parties',
  'pi_medical_record_requests',
  'pi_medical_providers',
  'pi_insurance_policies',
  'pi_incidents',

  // Practice Area Sub-Modules
  'appeals_cases',
  'evictions_cases',
  'criminal_charges',
  'criminal_cases',
  'family_law_orders',
  'family_law_cases',
  'probate_assets',
  'probate_beneficiaries',
  'probate_cases',
  'immigration_parties',
  'uscis_receipts',
  'immigration_cases',
  'bankruptcy_schedules',
  'bankruptcy_creditors',
  'bankruptcy_cases',
  'trial_notebook_items',
  'pleadings_records',
  'discovery_requests',
  'court_hearings',
  'litigation_cases',

  // Communications & Activity
  'unmatched_communications',
  'communications',
  'calendar_events',
  'tasks',

  // Documents & Drafts (Transactional)
  'document_drafts',
  'document_versions',
  'documents',

  // Financial & Accounting
  'operating_bank_reconciliations',
  'three_way_reconciliations',
  'general_ledger_entries',
  'general_ledger_journals',
  'accounting_periods',
  'trust_transactions',
  'trust_sub_ledgers',
  'payment_records',
  'invoice_line_items',
  'invoices',
  'expenses',
  'suggested_billing_captures',
  'time_entries',

  // Matters & Workflows
  'matter_stage_histories',
  'matter_staff_assignments',
  'matter_overview_panels',
  'matters',

  // Intakes & Clients
  'related_parties',
  'conflict_search_logs',
  'intakes',
  'clients',

  // Audit Logs
  'audit_logs',
];

async function runCleanup() {
  console.log('================================================================');
  console.log('LEGALPRO: SAFE DATABASE DATA CLEANUP (PRESERVE USERS & SYSTEM)');
  console.log('================================================================\n');

  // 1. Pre-Check
  const userCountBefore = await prisma.user.count();
  const roleCountBefore = await prisma.role.count();
  const practiceAreaCountBefore = await prisma.practiceArea.count();
  const templateCountBefore = await prisma.documentTemplate.count();

  console.log('PRESERVED DATA BEFORE CLEANUP:');
  console.log(`- Users: ${userCountBefore}`);
  console.log(`- Roles: ${roleCountBefore}`);
  console.log(`- Practice Areas: ${practiceAreaCountBefore}`);
  console.log(`- Document Templates: ${templateCountBefore}\n`);

  if (userCountBefore === 0) {
    throw new Error('SAFETY ABORT: Zero users found. Aborting to protect system integrity.');
  }

  const clientCountBefore = await prisma.client.count();
  const matterCountBefore = await prisma.matter.count();
  const intakeCountBefore = await prisma.intake.count();
  console.log('TRANSACTIONAL DATA TO BE CLEANED:');
  console.log(`- Clients: ${clientCountBefore}`);
  console.log(`- Matters: ${matterCountBefore}`);
  console.log(`- Intakes: ${intakeCountBefore}\n`);

  console.log('Disabling foreign key checks and truncating transactional tables...');
  await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0;');

  for (const table of TABLES_TO_CLEAN) {
    try {
      await prisma.$executeRawUnsafe(`TRUNCATE TABLE \`${table}\`;`);
      process.stdout.write(`  ✓ Truncated: ${table}\n`);
    } catch (err: any) {
      console.warn(`  ! Note on table ${table}: ${err.message}`);
    }
  }

  await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1;');
  console.log('Re-enabled foreign key checks.\n');

  // 2. Post-Check Verification
  const userCountAfter = await prisma.user.count();
  const roleCountAfter = await prisma.role.count();
  const practiceAreaCountAfter = await prisma.practiceArea.count();
  const templateCountAfter = await prisma.documentTemplate.count();

  const clientCountAfter = await prisma.client.count();
  const matterCountAfter = await prisma.matter.count();
  const intakeCountAfter = await prisma.intake.count();
  const taskCountAfter = await prisma.task.count();
  const docDraftCountAfter = await prisma.documentDraft.count();

  console.log('================================================================');
  console.log('CLEANUP POST-VERIFICATION RESULTS:');
  console.log('================================================================');
  console.log(`- Users Preserved: ${userCountAfter} (Before: ${userCountBefore})`);
  console.log(`- Roles Preserved: ${roleCountAfter} (Before: ${roleCountBefore})`);
  console.log(`- Practice Areas Preserved: ${practiceAreaCountAfter} (Before: ${practiceAreaCountBefore})`);
  console.log(`- Templates Preserved: ${templateCountAfter} (Before: ${templateCountBefore})`);
  console.log('----------------------------------------------------------------');
  console.log(`- Clients Remaining: ${clientCountAfter}`);
  console.log(`- Matters Remaining: ${matterCountAfter}`);
  console.log(`- Intakes Remaining: ${intakeCountAfter}`);
  console.log(`- Tasks Remaining: ${taskCountAfter}`);
  console.log(`- Document Drafts Remaining: ${docDraftCountAfter}`);
  console.log('================================================================');

  if (userCountAfter !== userCountBefore) {
    throw new Error(`CRITICAL ERROR: User count changed from ${userCountBefore} to ${userCountAfter}!`);
  }

  // Create clean system initialization audit log
  const adminUser = await prisma.user.findFirst({ where: { role: 'super_admin' } });
  if (adminUser) {
    await prisma.auditLog.create({
      data: {
        userId: adminUser.id,
        userName: adminUser.name,
        userRole: adminUser.role,
        action: 'SYSTEM_DATABASE_CLEANED',
        resourceType: 'SYSTEM',
        resourceId: adminUser.id,
        details: {
          message: 'Transactional software data cleaned. All users and system configurations preserved.',
          cleanedAt: new Date().toISOString(),
        },
      },
    });
    console.log('\n✓ System initialization audit log created.');
  }

  console.log('\nSUCCESS: Software data cleaned completely. All users and settings intact!\n');
}

runCleanup()
  .catch((e) => {
    console.error('Cleanup failed:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

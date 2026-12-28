/**
 * Starting records for the older suites, which were written against a database that already had them.
 * Records that exist are used as they are. Missing ones are made only in a local database whose name contains "test".
 */
import { randomBytes } from 'crypto';
import { execFileSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import { prisma } from '../config/database.js';
import { TrustService } from '../modules/trust/trust.service.js';
import { ReconciliationService } from '../modules/reconciliation/reconciliation.service.js';

const ADMIN_EMAIL = 'e.heugly@utahslawyers.com';
const FIXTURE_ADMIN_CODE = 'TST-ADMIN';
const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

async function testDatabaseProblem(): Promise<string | null> {
  const [{ db }] = await prisma.$queryRawUnsafe<{ db: string }[]>('SELECT DATABASE() AS db');
  const host = new URL(process.env.DATABASE_URL || 'mysql://unknown').hostname;
  if (!['127.0.0.1', 'localhost'].includes(host)) return `the database server is not on this computer`;
  return /test/i.test(db) ? null : `the name of the database '${db}' does not contain "test"`;
}

/** Stops the suite unless it is connected to a local test database. */
export async function assertTestDatabase(): Promise<void> {
  const problem = await testDatabaseProblem();
  if (problem) throw new Error(`This suite adds records, and ${problem}. Point DATABASE_URL at a local test database. Nothing was changed.`);
}

async function makeUser(data: { userCode: string; email: string; name: string; role: string; passwordHash?: string }) {
  await assertTestDatabase();
  return prisma.user.create({
    data: { initials: 'TT', title: data.role, department: 'Test', status: 'Active', billingRate: 100, passwordHash: 'no-sign-in', ...data },
  });
}

const userByEmail = async (userCode: string, email: string, name: string, role: string) =>
  (await prisma.user.findUnique({ where: { email } })) ?? makeUser({ userCode, email, name, role });

/** The super admin the older suites sign in with. Without TEST_ADMIN_PASSWORD it gets a random password for this run. */
export async function ensureTestAdmin() {
  const existing = await prisma.user.findUnique({ where: { email: ADMIN_EMAIL } });
  // An account made by someone else keeps its password: testAdminPassword() then asks for it.
  if (process.env.TEST_ADMIN_PASSWORD || (existing && existing.userCode !== FIXTURE_ADMIN_CODE)) {
    if (existing) return existing;
  }
  const password = process.env.TEST_ADMIN_PASSWORD || `${randomBytes(12).toString('base64url')}Aa1!`;
  const passwordHash = await bcrypt.hash(password, 4);
  process.env.TEST_ADMIN_PASSWORD = password;
  if (!existing) return makeUser({ userCode: FIXTURE_ADMIN_CODE, email: ADMIN_EMAIL, name: 'Eleanor Heugly, Esq.', role: 'super_admin', passwordHash });
  await assertTestDatabase();
  return prisma.user.update({ where: { id: existing.id }, data: { passwordHash } });
}

/** Intake INT-26-0001, client CLI-1001 and matter 26-FAM-0101, with an attorney and a paralegal. */
export async function ensureBaselineRecords() {
  const admin = (await prisma.user.findFirst({ where: { role: 'super_admin', status: 'Active' } })) ?? (await ensureTestAdmin());
  const attorney = await userByEmail('TST-ATTY', 't.bludworth@utahslawyers.com', 'Test Attorney', 'attorney');
  const paralegal = await userByEmail('TST-PARA', 'm.vance@utahslawyers.com', 'Test Paralegal', 'paralegal');
  const contact = { email: 'baseline@iso-firm.example', phone: '801-555-0100' };

  let client = await prisma.client.findUnique({ where: { clientNumber: 'CLI-1001' } });
  if (!client) {
    await assertTestDatabase();
    client = await prisma.client.create({
      data: { clientNumber: 'CLI-1001', name: 'Baseline Client', clientType: 'Individual', assignedAttorneyId: attorney.id, ...contact },
    });
  }
  let matter = await prisma.matter.findUnique({ where: { matterNumber: '26-FAM-0101' } });
  if (!matter) {
    await assertTestDatabase();
    matter = await prisma.matter.create({
      data: {
        matterNumber: '26-FAM-0101', title: 'Baseline matter', clientId: client.id, practiceAreaId: 'pa-fam',
        responsibleAttorneyId: attorney.id, billingType: 'Hourly', openDate: new Date(),
      },
    });
  }
  let intake = await prisma.intake.findUnique({ where: { intakeNumber: 'INT-26-0001' } });
  if (!intake) {
    await assertTestDatabase();
    intake = await prisma.intake.create({
      data: { intakeNumber: 'INT-26-0001', prospectiveClient: client.name, practiceAreaId: 'pa-fam', adverseParties: 'None', matterSummary: 'Baseline intake', ...contact },
    });
  }
  return { admin, attorney, paralegal, client, matter, intake };
}

/** Draft DFT-26-0001 on the baseline matter. */
export async function ensureBaselineDraft() {
  const { matter, client, attorney } = await ensureBaselineRecords();
  const existing = await prisma.documentDraft.findUnique({ where: { draftCode: 'DFT-26-0001' } });
  if (existing) return existing;
  await assertTestDatabase();
  const version = await prisma.templateVersion.findFirstOrThrow({ select: { id: true, templateId: true } });
  return prisma.documentDraft.create({
    data: {
      draftCode: 'DFT-26-0001', title: 'Baseline draft', status: 'Draft', missingFieldsFlags: [], matterId: matter.id, clientId: client.id,
      templateId: version.templateId, templateVersionId: version.id, generatedByUserId: attorney.id,
    },
  });
}

/** One cleared trust deposit, when the database has no trust transaction at all. */
export async function ensureTrustDeposit(amount: number, reconciliationMonth: string): Promise<void> {
  if (await prisma.trustTransaction.count()) return;
  const { matter, admin } = await ensureBaselineRecords();
  await assertTestDatabase();
  const context = { userId: admin.id, userRole: 'super_admin' };
  const { transaction } = await TrustService.depositToTrust(
    { matterId: matter.id, amount, sourceReference: 'BASELINE-1', purpose: 'Client retainer' } as any,
    context
  );
  await ReconciliationService.setClearanceState({ reconciliationMonth, transactionId: transaction.id, cleared: true }, context);
}

/** Runs the workflow stage seed when a test database has no stages. */
export async function ensureWorkflowStages(): Promise<void> {
  if (await prisma.workflowStage.count()) return;
  await assertTestDatabase();
  execFileSync(process.execPath, [...process.execArgv, path.join(backendRoot, 'src/scripts/seed-workflow-stages.ts')], { cwd: backendRoot, env: process.env });
}

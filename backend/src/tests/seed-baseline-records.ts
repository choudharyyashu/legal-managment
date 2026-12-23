/**
 * Fictional records that a few older suites expect to find: three staff, one client, one family matter, one intake,
 * one draft and a $16,000 trust deposit. Run it once on an empty, seeded test database before phase3a-verification,
 * priority1-4-issue-resolution, intake-conversion-desync, document-approval-p2000 or link-conversion-route-auth.
 *
 * Refuses any database that is not local or whose name does not contain "test".
 */
import { randomBytes } from 'crypto';

async function main() {
  const url = new URL(process.env.TEST_DATABASE_URL || 'mysql://none/none');
  if (!['127.0.0.1', 'localhost'].includes(url.hostname) || !/test/i.test(url.pathname)) {
    console.error('Set TEST_DATABASE_URL to a local test database (its name must contain "test"). Nothing was written.');
    process.exit(2);
  }
  process.env.DATABASE_URL = url.href;
  const { prisma } = await import('../config/database.js');
  const { TrustService } = await import('../modules/trust/trust.service.js');
  const bcrypt = (await import('bcryptjs')).default;

  const passwordHash = await bcrypt.hash(randomBytes(18).toString('hex'), 10); // nobody signs in as these users
  const staff = [
    { id: '66c97d44-096b-4d34-8bd1-5691ba855e23', userCode: 'USR-ADMIN', email: 'e.heugly@utahslawyers.com', role: 'super_admin' },
    { id: '8640f71a-0142-42f4-a4c0-732537dcd9b7', userCode: 'USR-ATTY-01', email: 't.bludworth@utahslawyers.com', role: 'attorney' },
    { id: 'a0b374d7-a8b4-4d42-b4c1-909094f4598b', userCode: 'USR-PARA-01', email: 'm.vance@utahslawyers.com', role: 'paralegal' },
  ];
  for (const s of staff) {
    await prisma.user.create({
      data: { ...s, name: `Test ${s.role}`, initials: 'T', title: 'Test', department: 'Test', billingRate: 100, status: 'Active', passwordHash } as any,
    });
  }
  const [admin, attorney] = staff;
  const contact = { email: 'baseline.client@example.com', phone: '801-555-0101' };
  const client = await prisma.client.create({ data: { clientNumber: 'CLI-1001', clientType: 'Individual', name: 'Baseline Client', ...contact } });
  const matter = await prisma.matter.create({
    data: {
      matterNumber: '26-FAM-0101', title: 'Baseline Family Matter', clientId: client.id, practiceAreaId: 'pa-fam',
      responsibleAttorneyId: attorney.id, openDate: new Date(), billingType: 'Hourly', status: 'Active',
    },
  });
  await prisma.intake.create({
    data: {
      intakeNumber: 'INT-26-0001', prospectiveClient: client.name, ...contact, practiceAreaId: 'pa-fam',
      adverseParties: 'Baseline Opponent', matterSummary: 'Baseline intake', conflictStatus: 'Cleared', conflictNotes: 'Baseline clearance',
    },
  });
  const template = await prisma.documentTemplate.findFirstOrThrow({ where: { versions: { some: {} } }, include: { versions: true } });
  await prisma.documentDraft.create({
    data: {
      draftCode: 'DFT-26-0001', title: 'Baseline draft', status: 'Draft', missingFieldsFlags: [], matterId: matter.id, clientId: client.id,
      templateId: template.id, templateVersionId: template.versions[0].id, generatedByUserId: attorney.id,
    } as any,
  });
  await TrustService.depositToTrust(
    { matterId: matter.id, amount: 16000, sourceReference: 'BASELINE-1', purpose: 'Baseline retainer' },
    { userId: admin.id, userRole: 'super_admin' }
  );
  console.log('Baseline records created.');
  await prisma.$disconnect();
  process.exit(0);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});

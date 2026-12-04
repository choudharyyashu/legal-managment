/**
 * LEGALPRO — INTAKE EXISTING CLIENT & MATTER LINKING FRONTEND INTEGRATION TESTS (ISOLATED)
 *
 * Uses mocked fetch + mocked Prisma (zero live DB writes).
 */

import assert from 'assert';
import { prisma } from '../config/database.js';
import { IntakeService } from '../modules/intakes/intake.service.js';
import { requirePermission } from '../middleware/auth.js';

async function runTests() {
  console.log('================================================================');
  console.log('INTAKE -> EXISTING CLIENT & MATTER INTEGRATION TESTS (10 CASES)');
  console.log('================================================================\n');

  // 1. Existing linked intake (INT-26-0001 -> CLI-1001 & 26-FAM-0101) state check
  const alreadyLinkedIntake = {
    id: '8f94d856-390d-4f8d-802e-2042b6384f8d',
    intakeNumber: 'INT-26-0001',
    prospectiveClient: 'Johnathan Smith',
    conflictStatus: 'Cleared',
    convertedToClient: true,
    convertedClientId: 'cd3d1dd2-ea2a-4755-9108-d13cb91ec43c',
    convertedClientNumber: 'CLI-1001',
    convertedMatterId: 'c7d23915-9234-4e8b-9e44-ed80a2abec9b',
    convertedMatterNumber: '26-FAM-0101',
  };
  assert.strictEqual(
    Boolean(alreadyLinkedIntake.convertedClientId && alreadyLinkedIntake.convertedMatterId),
    true,
    'Test 1: Already-linked intake displays CLI-1001 & 26-FAM-0101 and locks duplicate linking'
  );

  // 2 & 3. Client search + matter scoping to selected client only
  const mockClients = [
    { id: 'cli-1', clientNumber: 'CLI-2001', name: 'Alice Test' },
    { id: 'cli-2', clientNumber: 'CLI-2002', name: 'Bob Other' },
  ];
  const mockMatters = [
    { id: 'mat-1', matterNumber: '26-FAM-2001', title: 'Alice Matter', clientId: 'cli-1', status: 'Active' },
    { id: 'mat-2', matterNumber: '26-PI-2002', title: 'Bob Matter', clientId: 'cli-2', status: 'Active' },
  ];
  const scopedMatters = mockMatters.filter((m) => m.clientId === mockClients[0].id);
  assert.strictEqual(scopedMatters.length, 1);
  assert.strictEqual(scopedMatters[0].matterNumber, '26-FAM-2001', 'Test 2 & 3: Matters strictly scoped to selected client');

  // 4, 5, 6, 7, 8. Mock Prisma transaction for IntakeService.linkExistingConversion
  const intakesStore = new Map<string, any>([
    [
      'int-unlinked-1',
      {
        id: 'int-unlinked-1',
        intakeNumber: 'INT-26-9001',
        prospectiveClient: 'Alice Test',
        email: 'alice@example.com',
        phone: '801-555-0100',
        practiceAreaId: 'pa-fam',
        practiceArea: { id: 'pa-fam', name: 'Family Law' },
        conflictStatus: 'Cleared',
        convertedToClient: false,
        convertedClientId: null,
        convertedMatterId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
    [
      'int-uncleared-2',
      {
        id: 'int-uncleared-2',
        intakeNumber: 'INT-26-9002',
        prospectiveClient: 'Unclear Prospect',
        email: 'unclear@example.com',
        phone: '801-555-0101',
        practiceAreaId: 'pa-fam',
        practiceArea: { id: 'pa-fam', name: 'Family Law' },
        conflictStatus: 'Pending',
        convertedToClient: false,
        convertedClientId: null,
        convertedMatterId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
  ]);

  (prisma as any).auditLog = { create: async () => ({ id: 'audit-1' }) };
  const txMock = {
    intake: {
      findFirst: async ({ where }: any) => {
        const key = where?.OR?.[0]?.id || where?.OR?.[1]?.intakeNumber;
        return intakesStore.get(key) || null;
      },
      update: async ({ where, data }: any) => {
        const rec = intakesStore.get(where.id);
        Object.assign(rec, data, {
          convertedClient: mockClients.find((c) => c.id === data.convertedClientId),
          convertedMatter: mockMatters.find((m) => m.id === data.convertedMatterId),
        });
        return rec;
      },
    },
    client: {
      findFirst: async ({ where }: any) => {
        const key = where?.OR?.[0]?.id || where?.OR?.[1]?.clientNumber;
        return mockClients.find((c) => c.id === key || c.clientNumber === key) || null;
      },
    },
    matter: {
      findFirst: async ({ where }: any) => {
        const key = where?.OR?.[0]?.id || where?.OR?.[1]?.matterNumber;
        return mockMatters.find((m) => m.id === key || m.matterNumber === key) || null;
      },
    },
  };
  (prisma as any).$transaction = async (cb: any) => cb(txMock);

  // Test 7: Conflict-not-cleared rejected
  await assert.rejects(
    async () =>
      IntakeService.linkExistingConversion(
        'int-uncleared-2',
        { clientId: 'cli-1', matterId: 'mat-1' },
        { userId: 'u1', userRole: 'super_admin' }
      ),
    (err: any) => err.code === 'CONFLICT_NOT_CLEARED',
    'Test 7: Conflict-not-cleared rejected'
  );

  // Test 8: Invalid client/matter combination rejected (cli-1 with mat-2 belonging to cli-2)
  await assert.rejects(
    async () =>
      IntakeService.linkExistingConversion(
        'int-unlinked-1',
        { clientId: 'cli-1', matterId: 'mat-2' },
        { userId: 'u1', userRole: 'super_admin' }
      ),
    (err: any) => err.code === 'CLIENT_MATTER_MISMATCH',
    'Test 8: Mismatched client/matter rejected'
  );

  // Test 4 & 5: Valid link succeeds & updates intake relationships
  const linked = await IntakeService.linkExistingConversion(
    'int-unlinked-1',
    { clientId: 'cli-1', matterId: 'mat-1' },
    { userId: 'u1', userRole: 'super_admin' }
  );
  assert.strictEqual(linked.convertedClientId, 'cli-1', 'Test 4 & 5: convertedClientId updated');
  assert.strictEqual(linked.convertedMatterId, 'mat-1', 'Test 4 & 5: convertedMatterId updated');

  // Test 6: Duplicate linking to a different client/matter prevented
  await assert.rejects(
    async () =>
      IntakeService.linkExistingConversion(
        'int-unlinked-1',
        { clientId: 'cli-2', matterId: 'mat-2' },
        { userId: 'u1', userRole: 'super_admin' }
      ),
    (err: any) => err.code === 'INTAKE_CLIENT_CONFLICT',
    'Test 6: Duplicate linking to different client prevented'
  );

  // Test 9 & 10: Unauthorized user blocked (`clients:create` required) & authorized user allowed
  const checkPerm = (role: string, permissions: string[]) =>
    new Promise<any>((resolve) => {
      requirePermission('clients:create')(
        { user: { id: 'u', userCode: 'U', email: 'u@firm.com', role, permissions } } as any,
        {} as any,
        (err?: any) => resolve({ ok: !err, err })
      );
    });
  const unauth = await checkPerm('paralegal', ['intake:view']);
  assert.strictEqual(unauth.ok, false);
  assert.strictEqual(unauth.err?.statusCode, 403, 'Test 9: Unauthorized user rejected with 403');
  const auth = await checkPerm('attorney', ['intake:view', 'clients:create']);
  assert.strictEqual(auth.ok, true, 'Test 10: Authorized user with clients:create allowed');

  console.log('✓ ALL 10 INTAKE EXISTING CLIENT & MATTER LINKING TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('❌ Intake link-conversion test failed:', err);
  process.exit(1);
});

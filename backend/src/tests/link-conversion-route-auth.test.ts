import { TokenService } from '../modules/auth/token.service.js';
import { app } from '../app.js';
import { Server } from 'http';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
}

async function testLinkConversionRouteAuth() {
  console.log('================================================================');
  console.log('TEST: LINK-CONVERSION ROUTE AUTH & RBAC VERIFICATION');
  console.log('================================================================\n');

  const testPort = 5899;
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(testPort, () => resolve(s));
  });

  const baseUrl = `http://localhost:${testPort}/api/v1`;

  try {
    // 1. Unauthenticated request
    console.log('Test 1: Unauthenticated request to /intakes/:id/link-conversion...');
    const unauthRes = await fetch(`${baseUrl}/intakes/INT-26-0001/link-conversion`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: 'CLI-1001', matterId: '26-FAM-0101' }),
    });
    console.log(`   Status: ${unauthRes.status}`);
    assert(unauthRes.status === 401, `Expected 401 Unauthorized, got ${unauthRes.status}`);
    console.log('   ✓ Test 1 PASSED: Unauthenticated access rejected with 401.\n');

    // 2. Unauthorized user (Paralegal lacking 'clients:create' permission)
    console.log('Test 2: Unauthorized role (Paralegal Marcus Vance lacking clients:create permission)...');
    const paralegalToken = TokenService.generateAccessToken({
      userId: 'a0b374d7-a8b4-4d42-b4c1-909094f4598b', // Real Marcus Vance from DB
      userCode: 'USR-PARA-01',
      email: 'm.vance@utahslawyers.com',
      role: 'paralegal',
      permissions: ['intake:view', 'intake:create', 'clients:view'], // Missing 'clients:create'
    });

    const forbiddenRes = await fetch(`${baseUrl}/intakes/INT-26-0001/link-conversion`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${paralegalToken}`,
      },
      body: JSON.stringify({ clientId: 'CLI-1001', matterId: '26-FAM-0101' }),
    });
    console.log(`   Status: ${forbiddenRes.status}`);
    assert(forbiddenRes.status === 403, `Expected 403 Forbidden, got ${forbiddenRes.status}`);
    const forbiddenData = await forbiddenRes.json();
    assert(forbiddenData.error?.code === 'INSUFFICIENT_PERMISSIONS', 'Expected INSUFFICIENT_PERMISSIONS code');
    console.log('   ✓ Test 2 PASSED: Missing permission rejected with 403 Forbidden.\n');

    // 3. User attempting to spoof elevated user ID / role in request body
    console.log('Test 3: Caller-supplied spoofed identity rejection...');
    // Even if body includes userId: 'admin' or userRole: 'super_admin', controller ignores it and uses req.user
    const spoofToken = TokenService.generateAccessToken({
      userId: 'a0b374d7-a8b4-4d42-b4c1-909094f4598b',
      userCode: 'USR-PARA-01',
      email: 'm.vance@utahslawyers.com',
      role: 'paralegal',
      permissions: ['intake:view'],
    });

    const spoofRes = await fetch(`${baseUrl}/intakes/INT-26-0001/link-conversion`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${spoofToken}`,
      },
      body: JSON.stringify({
        clientId: 'CLI-1001',
        matterId: '26-FAM-0101',
        userId: '66c97d44-096b-4d34-8bd1-5691ba855e23',
        role: 'super_admin',
        userRole: 'super_admin',
      }),
    });
    console.log(`   Status: ${spoofRes.status}`);
    assert(spoofRes.status === 403, 'Spoofed body must not bypass authorization check');
    console.log('   ✓ Test 3 PASSED: Spoofed credentials in body rejected.\n');

    // 4. Input validation: missing clientId
    console.log('Test 4: Input validation (missing required clientId)...');
    const attorneyToken = TokenService.generateAccessToken({
      userId: '8640f71a-0142-42f4-a4c0-732537dcd9b7', // Real Thomas Bludworth from DB
      userCode: 'USR-ATTY-01',
      email: 't.bludworth@utahslawyers.com',
      role: 'attorney',
      permissions: ['clients:create'],
    });

    const invalidBodyRes = await fetch(`${baseUrl}/intakes/INT-26-0001/link-conversion`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${attorneyToken}`,
      },
      body: JSON.stringify({}), // Missing clientId
    });
    console.log(`   Status: ${invalidBodyRes.status}`);
    assert(invalidBodyRes.status === 422 || invalidBodyRes.status === 400, `Expected 422/400 Validation Error, got ${invalidBodyRes.status}`);
    console.log('   ✓ Test 4 PASSED: Missing clientId rejected with validation failure (422/400).\n');

    console.log('================================================================');
    console.log('ALL ROUTE AUTH & RBAC TESTS PASSED!');
    console.log('================================================================');
  } finally {
    server.close();
  }
}

testLinkConversionRouteAuth().catch((err) => {
  console.error(err);
  process.exit(1);
});

/**
 * Shared setup for tests that use a real MySQL database and the real HTTP API. Nothing is mocked.
 *
 * Refuses to run unless TEST_DATABASE_URL names a local database whose name contains "test". The application is
 * imported only after that check, and the live connection is then asked which database it is on, so a DATABASE_URL
 * in .env can never be used by mistake.
 */
import { randomBytes } from 'crypto';
import { AddressInfo } from 'net';
import { Server } from 'http';

export type Role = 'super_admin' | 'attorney' | 'paralegal' | 'billing';
export interface ApiResult {
  status: number;
  body: any;
  data: any;
  code: string;
  message: string;
}

/** backgroundDrafts: run the same event subscriptions server.ts starts, so automatic drafting really happens. */
export async function startIsolated(options: { backgroundDrafts?: boolean } = {}) {
  const url = process.env.TEST_DATABASE_URL || '';
  let parsed: URL | null = null;
  try {
    parsed = new URL(url);
  } catch {
    /* reported below */
  }
  const dbName = decodeURIComponent(parsed?.pathname.slice(1) || '');
  if (!parsed || !['127.0.0.1', 'localhost'].includes(parsed.hostname) || !/test/i.test(dbName)) {
    console.error('Set TEST_DATABASE_URL to a local test database (its name must contain "test"). Nothing was run.');
    process.exit(2);
  }
  process.env.DATABASE_URL = url;

  const { prisma } = await import('../config/database.js');
  const [{ db }] = await prisma.$queryRawUnsafe<{ db: string }[]>('SELECT DATABASE() AS db');
  if (db !== dbName) {
    console.error(`Connected to "${db}" instead of "${dbName}". Nothing was run.`);
    process.exit(2);
  }

  const { app } = await import('../app.js');
  if (options.backgroundDrafts) {
    const { AutoDraftService } = await import('../modules/documents/events/auto-draft.service.js');
    AutoDraftService.initSubscriptions();
  }
  const bcrypt = (await import('bcryptjs')).default;
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;

  const api = async (method: string, path: string, token: string | null, body?: unknown): Promise<ApiResult> => {
    const res = await fetch(base + path, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const isJson = (res.headers.get('content-type') || '').includes('json');
    const parsedBody: any = isJson ? await res.json() : Buffer.from(await res.arrayBuffer());
    return {
      status: res.status,
      body: parsedBody,
      data: parsedBody?.data ?? parsedBody,
      code: parsedBody?.error?.code || parsedBody?.code || '',
      message: parsedBody?.error?.message || parsedBody?.message || '',
    };
  };

  const run = randomBytes(3).toString('hex');
  const tokens = {} as Record<Role, string>;
  const users = {} as Record<Role, string>;
  const logins = {} as Record<Role, { email: string; password: string }>;
  for (const role of ['super_admin', 'attorney', 'paralegal', 'billing'] as Role[]) {
    const password = `${randomBytes(12).toString('base64url')}Aa1!`;
    const email = `iso.${role}.${run}@iso-firm.example`;
    const user = await prisma.user.create({
      data: {
        email,
        name: `Isolated ${role} ${run}`,
        initials: 'IT',
        role,
        passwordHash: await bcrypt.hash(password, 4),
        status: 'Active',
        title: role,
        department: 'Test',
        billingRate: 100,
        userCode: `IT-${role.slice(0, 5)}-${run}`,
      } as any,
    });
    users[role] = user.id;
    logins[role] = { email, password };
    const login = await api('POST', '/auth/login', null, { email, password });
    tokens[role] = login.data?.accessToken || login.data?.token || login.data?.tokens?.accessToken;
    if (!tokens[role]) throw new Error(`Login failed for ${role}: ${login.status} ${login.message}`);
  }

  /** Signs the user out and in again: what was saved has to be there in a new session. */
  const signInAgain = async (role: Role): Promise<string> => {
    // Two tokens made in the same second are the same text, and signing out ends that one.
    await new Promise((done) => setTimeout(done, 1100));
    await api('POST', '/auth/logout', tokens[role], {});
    const r = await api('POST', '/auth/login', null, logins[role]);
    const token = r.data?.accessToken || r.data?.token || r.data?.tokens?.accessToken;
    if (!token) throw new Error(`Signing in again failed: ${r.status} ${r.message}`);
    return (tokens[role] = token);
  };

  const newClient = async (name: string) => {
    const r = await api('POST', '/clients', tokens.super_admin, {
      name: `${name} ${run}`,
      type: 'Individual',
      email: `${name.toLowerCase().replace(/\W+/g, '.')}.${run}@iso-firm.example`,
      phone: '801-555-0100',
      primaryContact: name,
      assignedAttorneyId: users.attorney,
    });
    if (r.status >= 300) throw new Error(`Client setup failed: ${r.status} ${r.message}`);
    return r.data.client || r.data;
  };
  const newMatter = async (clientId: string, practiceAreaId: string, title: string, extra: object = {}) => {
    const r = await api('POST', '/matters', tokens.super_admin, {
      title: `${title} ${run}`,
      clientId,
      practiceAreaId,
      responsibleAttorneyId: users.attorney,
      billingType: 'Hourly',
      hourlyRate: 300,
      ...extra,
    });
    if (r.status >= 300) throw new Error(`Matter setup failed: ${r.status} ${r.message}`);
    return r.data.matter || r.data;
  };

  const results: { name: string; error?: string }[] = [];
  const test = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
      results.push({ name });
      console.log(`PASS  ${name}`);
    } catch (e: any) {
      results.push({ name, error: e?.message || String(e) });
      console.log(`FAIL  ${name}\n      ${String(e?.message || e).split('\n').slice(0, 6).join('\n      ')}`);
    }
  };
  const finish = async (): Promise<never> => {
    const failed = results.filter((r) => r.error).length;
    console.log(`\n${results.length - failed} passed, ${failed} failed (database ${dbName}, real HTTP, no mocks)`);
    server.close();
    await prisma.$disconnect();
    process.exit(failed ? 1 : 0);
  };

  return { prisma, api, tokens, users, newClient, newMatter, signInAgain, test, finish, run };
}

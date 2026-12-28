/**
 * New documents stay hidden from the client until the firm shows them, the portal takes the accident from the incident
 * record, and attorneys can approve documents after the migration. Real database, real HTTP API.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'crypto';
import { startIsolated } from './isolated-harness.js';

async function main() {
  const { prisma, api, tokens, newClient, newMatter, test, finish } = await startIsolated();
  const { super_admin: SA, attorney: AT, paralegal: PL } = tokens;
  const { ClientPortalService } = await import('../modules/portal/portal.service.js');
  const { describeIncident } = await import('../utils/incident-summary.js');

  const portal = async (name: string) => {
    const client = await newClient(name);
    await prisma.client.update({ where: { id: client.id }, data: { portalAccessEnabled: true } });
    const code = `Aa1!${randomBytes(9).toString('hex')}`;
    await ClientPortalService.setClientCredential(client.id, code);
    const { token } = await ClientPortalService.authenticateClient(client.email, code);
    const titles = async (matterId: string) => (await api('GET', `/portal/matters/${matterId}/documents`, token)).data.map((d: any) => d.title).sort();
    return { client, token, titles };
  };
  const upload = async (m: any, title: string) => {
    const r = await api('POST', '/documents/upload', PL, {
      matterId: m.id, clientId: m.clientId, title, category: 'Correspondence',
      fileName: `${title}.txt`, fileType: 'text/plain', fileContentBase64: Buffer.from(title).toString('base64'),
    });
    assert.equal(r.status, 201, r.message);
    return r.data.document || r.data;
  };

  await test('An uploaded document is hidden from the client until staff show it', async () => {
    const { client, token, titles } = await portal('Hidden');
    const m = await newMatter(client.id, 'pa-civ', 'Hidden');
    const doc = await upload(m, 'Internal file');
    assert.deepEqual(await titles(m.id), []);
    assert.equal((await api('GET', `/portal/matters/${m.id}/documents/${doc.id}/download`, token)).status, 404);
    assert.equal((await api('GET', `/documents/${doc.id}`, AT)).data.document.clientVisible, false);
    assert.equal((await api('PATCH', `/documents/${doc.id}/client-visibility`, AT, { visible: true })).status, 200);
    assert.deepEqual(await titles(m.id), ['Internal file']);
  });

  await test('The client keeps seeing the files they upload themselves', async () => {
    const { client, titles } = await portal('Uploader');
    const m = await newMatter(client.id, 'pa-civ', 'Uploader');
    await ClientPortalService.uploadDocument(client.id, m.id, { title: 'My photo list' } as any);
    assert.deepEqual(await titles(m.id), ['My photo list']);
  });

  await test('An approved letter is shown only when it is sent to the client through the portal', async () => {
    const { client, titles } = await portal('Letter');
    const m = await newMatter(client.id, 'pa-civ', 'Letter');
    const letter = async (title: string) => {
      const made = await api('POST', '/documents/drafts/generate', AT, { matterId: m.id, templateId: 'CAT-004', allowIncomplete: true });
      assert.ok(made.status < 300, made.message);
      const draft = made.data.draft || made.data;
      const doc = await upload(m, title);
      await prisma.documentDraft.update({ where: { id: draft.id }, data: { status: 'Approved', finalDocumentId: doc.id } });
      return draft.id;
    };
    await api('POST', '/documents/automations/publish-content', SA, { dryRun: false });
    const send = (id: string, name: string, email: string) => api('POST', `/documents/drafts/${id}/send`, AT, { recipient: { name, email }, channel: 'PORTAL' });
    const insurer = await send(await letter('To the insurer'), 'Adjuster', 'adjuster@iso-firm.example');
    assert.equal(insurer.status, 200, insurer.message);
    assert.deepEqual(await titles(m.id), []);
    const own = await send(await letter('To the client'), client.name, client.email);
    assert.equal(own.status, 200, own.message);
    assert.deepEqual(await titles(m.id), ['To the client']);
  });

  await test('The portal and the matter page take the accident from the incident record, also after a correction', async () => {
    const { client, token } = await portal('Accident');
    const m = await newMatter(client.id, 'pa-pi', 'Accident', {
      description: 'Client was hurt.\n\nIncident: Motor Vehicle Collision on Unknown Date at Unknown Location.\n\nDetails: Rear-ended.',
      isEthicalWallEnabled: true,
    });
    const shown = async () => {
      const one = (await api('GET', `/portal/matters/${m.id}`, token)).data;
      const list = (await api('GET', '/portal/matters', token)).data;
      const staff = (await api('GET', `/matters/${m.id}`, SA)).data.matter;
      const text = one.description;
      assert.equal((list.matters || list).find((x: any) => x.id === m.id).description, text);
      assert.equal(staff.description, text);
      assert.ok(!text.includes('ETHICAL_WALL'), text);
      return text.split('\n\n');
    };
    assert.deepEqual(await shown(), ['Client was hurt.', 'Incident: Motor Vehicle Collision.', 'Details: Rear-ended.']);
    const save = async (incidentDate: string) => {
      const r = await api('POST', `/pi/matters/${m.id}/incident`, AT, { incidentDate, accidentType: 'Truck collision', incidentLocation: 'I-15, Salt Lake City, UT' });
      assert.ok(r.status < 300, `${r.status} ${r.message}`);
    };
    await save('2026-12-15');
    assert.equal((await shown())[1], 'Incident: Truck collision on December 15, 2026 at I-15, Salt Lake City, UT.');
    await save('2026-12-14');
    assert.equal((await shown())[1], 'Incident: Truck collision on December 14, 2026 at I-15, Salt Lake City, UT.');
  });

  await test('Only the sentence written by the intake is changed', async () => {
    const facts = { incidentDate: new Date('2026-12-15T00:00:00Z'), incidentLocation: null, accidentType: null };
    assert.equal(describeIncident('Incident: Fall on 2026-10-15 at Main St.', facts), 'Incident: Fall on December 15, 2026.');
    assert.equal(describeIncident('Incident: Fall on October 15, 2026 at Main St.', facts), 'Incident: Fall on December 15, 2026.');
    for (const own of ['Incident: she fell on the stairs.', 'The Incident: Fall on 2026-10-15 at Main St.', 'Hurt on 2026-10-15.'])
      assert.equal(describeIncident(own, facts), own);
  });

  await test('After the migration an attorney holds the approval keys, a paralegal does not, and the Roles screen can save them', async () => {
    const keys = async (roleId: string) =>
      (await prisma.rolePermission.findMany({ where: { roleId, permissionKey: { in: ['documents:approve', 'documents:reject', 'documents:send'] } } })).length;
    assert.deepEqual([await keys('super_admin'), await keys('attorney'), await keys('paralegal')], [3, 3, 0]);
    const roles = (await api('GET', '/users/roles', SA)).data.roles;
    const current: string[] = Array.isArray(roles) ? roles.find((r: any) => (r.id || r.key) === 'attorney').permissions : roles.attorney;
    const save = (permissions: string[]) => api('PUT', '/users/roles/attorney/permissions', SA, { permissions });
    assert.equal((await save(current.filter((k) => k !== 'documents:approve'))).status, 200);
    const refused = await api('POST', '/documents/drafts/none/approve', AT, {});
    assert.equal(refused.status, 403, refused.message);
    assert.equal((await save(current)).status, 200);
    assert.notEqual((await api('POST', '/documents/drafts/none/approve', AT, {})).status, 403);
  });

  await finish();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

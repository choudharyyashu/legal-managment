/** The command that replaces the instruction to copy figures onto the official forms. Needs TEST_DATABASE_URL (local). */
import assert from 'assert/strict';
import { startIsolated } from './isolated-harness.js';

const OLD = 'DRAFT WORKSHEET — OFFICIAL FORM: Transfer all reviewed figures onto the official court-approved form.';

async function main() {
  const t = await startIsolated();
  const { test, api, tokens, users, prisma } = t;
  const emailOf = async (role: 'attorney' | 'paralegal') => (await prisma.user.findUnique({ where: { id: users[role] } }))!.email;
  const { replaceTransferWording, formWording } = await import('../scripts/replace-transfer-wording.js');
  const AT = tokens.attorney;
  const wording = async (id: string) => (await api('GET', `/documents/automations/${id}/wording`, AT)).data;
  const save = async (id: string, text: string) => {
    const w = await wording(id);
    const sections = Object.fromEntries(w.sections.filter((s: any) => !s.perMatter).map((s: any, i: number) => [s.key, i ? 'Obligations text of the firm.' : text]));
    const r = await api('POST', `/documents/automations/${id}/wording`, AT, { sections });
    assert.ok(r.status < 300, `${id}: ${r.status} ${r.message}`);
    return r.data;
  };

  await test('Setup: old text waiting, approved and absent', async () => {
    for (const id of ['CAT-159', 'CAT-170', 'CAT-178', 'CAT-197', 'CAT-201']) await save(id, OLD);
    const approved = await save('CAT-195', OLD);
    const r = await api('POST', `/documents/automations/CAT-195/wording/${approved.versions[0].id}/approve`, AT, { confirm: true });
    assert.ok(r.status < 300, r.message);
    await save('CAT-160', 'Text an attorney wrote.');
  });

  await test('Without --apply nothing is saved', async () => {
    const before = await prisma.templateVersion.count();
    const r = await replaceTransferWording(false);
    assert.deepEqual(r.changed, ['CAT-159', 'CAT-170', 'CAT-178', 'CAT-197', 'CAT-201']);
    assert.deepEqual(r.decided, ['CAT-195 (APPROVED)']);
    assert.equal(await prisma.templateVersion.count(), before);
  });

  await test('Only an attorney or super admin can be named', async () => {
    await assert.rejects(() => replaceTransferWording(true), /--user/);
    const clerk = await emailOf('paralegal');
    await assert.rejects(() => replaceTransferWording(true, clerk), /not an active attorney/);
  });

  await test('The new text waits for approval; earlier versions, other sections and decided text stay', async () => {
    const r = await replaceTransferWording(true, await emailOf('attorney'));
    assert.equal(r.changed.length, 5);
    for (const id of r.changed) {
      const w = await wording(id);
      assert.equal(w.review.status, 'AWAITING_REVIEW', id);
      assert.equal(w.sections[0].text, formWording(id), id);
      assert.deepEqual(w.versions.map((v: any) => v.status), ['Under Review', 'Superseded'], id);
    }
    assert.equal((await wording('CAT-201')).sections[1].text, 'Obligations text of the firm.');
    assert.equal((await wording('CAT-195')).sections[0].text, OLD);
    assert.equal((await wording('CAT-160')).sections[0].text, 'Text an attorney wrote.');
    assert.deepEqual((await replaceTransferWording(true, await emailOf('attorney'))).changed, [], 'a second run changes nothing');
  });

  await test('Every form of the program has a text, and none tells staff to copy', async () => {
    const { OFFICIAL_FORMS } = await import('../modules/documents/official-forms/form-library.js');
    for (const id of new Set(OFFICIAL_FORMS.map((f) => f.catalogId))) {
      assert.match(formWording(id)!, /^Review sheet for .* fills in /s, id);
      assert.doesNotMatch(formWording(id)!, /transfer|worksheet|\{\{/i, id);
    }
    assert.equal(formWording('CAT-250'), null);
  });

  await t.finish();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});

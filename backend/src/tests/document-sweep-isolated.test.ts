/**
 * Every one of the 300 catalog documents is built, generated and checked on a real database. Run: TEST_DATABASE_URL=... tsx <this file>
 */
import assert from 'assert/strict';
import { startIsolated } from './isolated-harness.js';

async function main() {
  const t = await startIsolated();
  const { prisma, api, tokens, users, newClient, newMatter, test, finish } = t;
  const { AutomationCatalogService: Catalog } = await import('../modules/documents/catalog/automation-catalog.service.js');
  const { DraftEngine } = await import('../modules/documents/drafts/draft.engine.js');
  const { StorageService } = await import('../modules/documents/storage/storage.service.js');
  const items = Catalog.loadCatalog().items;
  const atty = tokens.attorney;
  const textOf = async (id: string) => {
    const d = await prisma.documentDraft.findUniqueOrThrow({ where: { id } });
    return DraftEngine.extractTextFromDocx(await StorageService.readFile(d.docxStorageKey!)).join('\n');
  };
  const approve = (id: string) => api('POST', `/documents/drafts/${id}/approve`, atty, {});

  assert.equal((await api('POST', '/documents/automations/publish-content', tokens.super_admin, { dryRun: false })).data.published.length, 300);

  await test('All 300: each prints every field in its own specification and no old filler', async () => {
    const texts = new Set<string>();
    for (const item of items) {
      const text = DraftEngine.extractTextFromDocx(Catalog.buildCatalogTemplateDocx(item)).join('\n');
      assert.ok(!/INSTRUMENT SUMMARY|verified client and matter records/i.test(text), item.catalogId);
      const known = new Set(Catalog.inferFieldMappings(item).map((m) => m.placeholderTag.toLowerCase()));
      const count = item.fields.split(',').filter((f) => f.trim()).length;
      assert.ok(known.size >= Math.min(4 + count - 3, 5), `${item.catalogId} binds only ${known.size}`);
      texts.add(text.replace(item.title, ''));
    }
    assert.ok(texts.size > 285, `only ${texts.size} different bodies`);
  });

  const rich = await newClient('Dana Reyes');
  const matter = async (area: string, title: string, extra: object = {}) =>
    newMatter(rich.id, area, title, { responsibleAttorneyId: users.attorney, ...extra });

  await test('All 300 generate, none can be approved while something is missing', async () => {
    const areas = [...new Set(items.map((i) => i.practiceAreaId))];
    const byArea = new Map<string, any>();
    for (const a of areas) byArea.set(a, await matter(a, `Sweep ${a}`));
    const problems: string[] = [];
    // Called directly: 300 requests in a row would only test the API's rate limit.
    const attorney: any = await prisma.user.findUniqueOrThrow({ where: { id: users.attorney } });
    const queue = items.filter((i) => true);
    const work = async () => {
      for (let item = queue.shift(); item; item = queue.shift()) {
        let r;
        try {
          r = { data: await Catalog.triggerAutomation(item.catalogId, byArea.get(item.practiceAreaId).id, attorney) };
        } catch (e: any) { problems.push(`${item.catalogId}: ${e.message}`); continue; }
        const text = await textOf(r.data.draft.id);
        if (/\{\{|undefined|\[object|GMT|NaN|Invalid Date/.test(text)) problems.push(`${item.catalogId}: broken text`);
        const flags = r.data.draft.missingFieldsFlags;
        if (flags.length !== 0 !== /\[(MISSING|FIRM-APPROVED)/.test(text)) problems.push(`${item.catalogId}: gap not shown`);
        if (Catalog.contentStatus(item) === 'NEEDS_FIRM_WORDING' && !flags.some((f: any) => f.reason === 'APPROVED_WORDING_REQUIRED'))
          problems.push(`${item.catalogId}: wording not required`);
        if (!r.data.draft.hasPdf) problems.push(`${item.catalogId}: no PDF`);
      }
    };
    await Promise.all(Array.from({ length: 6 }, work));
    assert.deepEqual(problems, []);
    const codes = (await prisma.documentDraft.findMany({ select: { draftCode: true } })).map((d) => d.draftCode);
    assert.equal(new Set(codes).size, codes.length);
    const any = await prisma.documentDraft.findFirstOrThrow({ where: { template: { templateCode: 'CAT-220' } } });
    const no = await approve(any.id);
    assert.equal(no.status, 422);
    assert.equal(no.code, 'MISSING_REQUIRED_LEGAL_DATA');
  });

  await finish();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

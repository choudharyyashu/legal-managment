/**
 * Letters that leave the firm (CAT-010, 147, 150, 300) never print the matter's open tasks. Staff write that line.
 * No database: the address leads nowhere. Run: npx tsx src/tests/outgoing-letter-tasks.test.ts
 */
import assert from 'assert/strict';

process.env.DATABASE_URL = 'mysql://none:none@127.0.0.1:1/none';
process.env.NODE_ENV = 'test';

async function main() {
  const { AutomationCatalogService: Catalog } = await import('../modules/documents/catalog/automation-catalog.service.js');
  const { catalogFieldMappings, catalogRequirements, specOf } = await import('../modules/documents/catalog/catalog-content.js');
  const { DraftDataResolver } = await import('../modules/documents/drafts/draft.data-resolver.js');
  const { DraftEngine } = await import('../modules/documents/drafts/draft.engine.js');

  const task = 'Review PI Demand Package';
  const matter: any = {
    id: 'm1', matterNumber: '26-PI-9999', title: 'TEST Client v. TEST Driver', status: 'Active', clientId: 'c1', practiceAreaId: 'pa-pi',
    billingType: 'Contingency', contingencyPercentage: 30, staffAssignments: [], relatedParties: [], invoices: [], documentDrafts: [],
    tasks: [{ title: task, dueDate: new Date('2026-12-26'), status: 'Not Started' }],
    client: { id: 'c1', clientNumber: 'CLI-9999', name: 'TEST Client', email: 'client@example.com' },
    practiceArea: { id: 'pa-pi', name: 'Personal Injury', code: 'PI' },
    responsibleAttorneyId: 'a1', responsibleAttorney: { id: 'a1', name: 'TEST Attorney', email: 'attorney@example.com' },
  };
  const itemOf = (id: string) => Catalog.loadCatalog().items.find((i) => i.catalogId === id)!;
  const make = (id: string, inputs: any = {}) => {
    const item = itemOf(id);
    const version: any = { templateCode: id, versionNumber: 'v2.1', fieldMappings: catalogFieldMappings(item) };
    const resolved = DraftDataResolver.resolve(matter, version, inputs);
    const file = DraftEngine.generateDocx(Catalog.buildCatalogTemplateDocx(item), resolved.resolvedData);
    return { text: DraftEngine.extractTextFromDocx(file).join('\n'), missing: resolved.missingFields as any[] };
  };

  const letters: Array<[string, string, string]> = [
    ['CAT-010', 'first_tasks', 'First tasks'],
    ['CAT-147', 'outstanding_tasks', 'Outstanding tasks'],
    ['CAT-150', 'open_tasks', 'Open tasks'],
    ['CAT-300', 'open_tasks', 'Open tasks'],
  ];
  for (const [id, key, label] of letters) {
    // Nothing typed: the tasks stay out, and the gap is named and blocks the letter.
    const open = make(id);
    assert.ok(!open.text.includes(task), open.text);
    assert.ok(open.text.includes(`${label}: [MISSING: ${label.toLowerCase()}]`), open.text);
    const gap = open.missing.find((f) => f.sourceField === key);
    assert.deepEqual([gap?.sourceEntity, gap?.isRequired], ['CustomField', true], id);

    // Typed: exactly that text is printed.
    const done = make(id, { [key]: 'TEST: send us your insurance card' });
    assert.ok(done.text.includes(`${label}: TEST: send us your insurance card`), done.text);
    assert.ok(!done.text.includes(task) && !done.missing.some((f) => f.sourceField === key), id);

    // The screen offers a box for it.
    const asked = catalogRequirements(itemOf(id)).find((r) => r.key === key);
    assert.deepEqual([asked?.source, asked?.label, asked?.required], ['input', label, true], id);
  }

  // No other document that leaves the firm reads the matter's tasks.
  for (const item of Catalog.loadCatalog().items) {
    if (specOf(item).to === 'internal') continue;
    const leaks = catalogRequirements(item).filter((r) => /^Records\.openTasks/i.test(r.key));
    assert.deepEqual(leaks, [], item.catalogId);
  }

  // An internal document that lists tasks is unchanged.
  assert.ok(make('CAT-185').text.includes(task));
  console.log('PASS outgoing letters: internal tasks stay out of all four, staff text is printed, CAT-185 unchanged');
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });

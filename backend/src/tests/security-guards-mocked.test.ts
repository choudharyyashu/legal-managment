/**
 * Isolated mocked checks: updateLien IDOR, approveDraft missing-field block,
 * approveDraft Ethical Wall. Prisma/MatterService are stubbed in memory.
 * Zero DB access, zero file writes.
 */
import assert from 'assert';
import { prisma } from '../config/database.js';
import { PersonalInjuryService as PIService } from '../modules/personal-injury/pi.service.js';
import { DraftService } from '../modules/documents/drafts/draft.service.js';
import { MatterService } from '../modules/matters/matter.service.js';

const user: any = { id: 'u-att', role: 'attorney', permissions: [] };
let failed = 0;
async function t(name: string, fn: () => Promise<void>) {
  try { await fn(); console.log(`PASS: ${name}`); }
  catch (e: any) { failed++; console.log(`FAIL: ${name} -> ${e?.message}`); }
}
async function expectReject(p: Promise<any>, code: string) {
  try { await p; } catch (e: any) {
    const got = e?.code || e?.errorCode || e?.details?.code;
    assert.ok(String(got) === code || String(e?.message).includes(code), `expected ${code}, got code=${got} message=${e?.message}`);
    return;
  }
  assert.fail(`expected rejection ${code}`);
}

const origGetMatter = (MatterService as any).getMatterByIdOrNumber;
const origLienFind = (prisma.pILien as any).findFirst;
const origLienUpdate = (prisma.pILien as any).update;
const origDraftFind = (prisma.documentDraft as any).findFirst;

async function main() {
  // --- updateLien IDOR ---
  await t('updateLien: lien belonging to another matter is rejected (LIEN_NOT_FOUND) and never updated', async () => {
    let updateCalled = false; let seenWhere: any = null;
    (MatterService as any).getMatterByIdOrNumber = async () => ({ id: 'matter-B' });
    (prisma.pILien as any).findFirst = async ({ where }: any) => { seenWhere = where; return where.matterId === 'matter-A' ? { id: where.id, matterId: 'matter-A' } : null; };
    (prisma.pILien as any).update = async () => { updateCalled = true; return {}; };
    await expectReject(PIService.updateLien('matter-B', 'lien-of-A', { negotiatedAmount: 1 }, user), 'LIEN_NOT_FOUND');
    assert.equal(seenWhere.matterId, 'matter-B');
    assert.equal(updateCalled, false);
  });

  // --- updateLien Ethical Wall / matter authorization ---
  await t('updateLien: matter-level authorization failure blocks lien lookup', async () => {
    let lookedUp = false;
    (MatterService as any).getMatterByIdOrNumber = async () => { const e: any = new Error('Ethical wall'); e.code = 'ETHICAL_WALL'; throw e; };
    (prisma.pILien as any).findFirst = async () => { lookedUp = true; return null; };
    await expectReject(PIService.updateLien('matter-W', 'l1', {}, user), 'ETHICAL_WALL');
    assert.equal(lookedUp, false);
  });

  // --- approveDraft: missing required field ---
  const baseDraft = (flags: any) => ({
    id: 'd1', draftCode: 'DFT-TEST-1', matterId: 'm1', status: 'Draft', isStale: false,
    missingFieldsFlags: flags, matter: {}, client: {}, template: {}, templateVersion: {},
  });
  await t('approveDraft: unresolved missing-field flag blocks approval (MISSING_REQUIRED_LEGAL_DATA)', async () => {
    (MatterService as any).getMatterByIdOrNumber = async () => ({ id: 'm1' });
    (prisma.documentDraft as any).findFirst = async () => baseDraft([{ type: 'MISSING_REQUIRED_FIELD', fieldPath: 'Incident.dateOfLoss' }]);
    await expectReject(DraftService.approveDraft('d1', {} as any, user), 'MISSING_REQUIRED_LEGAL_DATA');
  });
  await t('approveDraft: Ethical Wall denial blocks approval before any state check', async () => {
    (MatterService as any).getMatterByIdOrNumber = async () => { const e: any = new Error('Ethical wall'); e.code = 'ETHICAL_WALL'; throw e; };
    (prisma.documentDraft as any).findFirst = async () => baseDraft([]);
    await expectReject(DraftService.approveDraft('d1', {} as any, user), 'ETHICAL_WALL');
  });
  await t('approveDraft: stale draft blocked (DRAFT_STALE)', async () => {
    (MatterService as any).getMatterByIdOrNumber = async () => ({ id: 'm1' });
    (prisma.documentDraft as any).findFirst = async () => ({ ...baseDraft([]), isStale: true });
    await expectReject(DraftService.approveDraft('d1', {} as any, user), 'DRAFT_STALE');
  });

  (MatterService as any).getMatterByIdOrNumber = origGetMatter;
  (prisma.pILien as any).findFirst = origLienFind;
  (prisma.pILien as any).update = origLienUpdate;
  (prisma.documentDraft as any).findFirst = origDraftFind;
  console.log(`\nSecurity/guard mocked summary: ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main();


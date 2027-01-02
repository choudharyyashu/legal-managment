/**
 * Replaces the proposed wording that told staff to copy figures onto the official bankruptcy and USCIS forms by hand.
 * The program fills in those forms itself. Each text is saved as a new version that waits for an attorney; nothing is
 * approved here, and wording that an attorney has approved or rejected is left alone and listed.
 *
 *   npm run wording:official-forms                                    shows what would change
 *   npm run wording:official-forms -- --apply --user=<attorney email>  saves it in the name of that user
 */
import { pathToFileURL } from 'url';
import { prisma } from '../config/database.js';
import { AutomationCatalogService } from '../modules/documents/catalog/automation-catalog.service.js';
import { sectionsOf } from '../modules/documents/catalog/catalog-content.js';
import { TemplateWordingService } from '../modules/documents/catalog/wording.service.js';
import { OFFICIAL_FORMS } from '../modules/documents/official-forms/form-library.js';

const BY_HAND = /DRAFT WORKSHEET[\s\S]*transfer/i;

// One catalog entry can stand for several court forms; these are the ones its sheet is about.
const NAMES: Record<string, string> = {
  'CAT-159': 'Form 101',
  'CAT-167': 'Form 106J, and Form 106J-2 when Debtor 2 keeps a separate household',
  'CAT-170': 'the Form 122 that applies to the chapter',
  'CAT-178': 'the amended schedule',
};
const INDIVIDUALS = ' It makes the forms for individuals. A company files the 200-series forms, which are prepared separately.';

/** The new text, or null for a document whose form the program does not fill in. */
export function formWording(catalogId: string): string | null {
  const form = OFFICIAL_FORMS.find((f) => f.catalogId === catalogId);
  if (!form && catalogId !== 'CAT-178') return null;
  const uscis = form?.practiceAreaId === 'pa-imm';
  const name = NAMES[catalogId] || `Form ${form!.number.replace(/^B /, '')}`;
  return uscis
    ? `Review sheet for ${name}. This sheet is not the official form and is not filed. The program fills in the official USCIS PDF from the saved answers; open it under Official forms in the Immigration workspace. Correct an answer in the questionnaire and fill in the form again, so that both agree. Before signing, the attorney checks every answer and compares the edition, the fee and the filing address with uscis.gov.`
    : `Review sheet for ${name}. This sheet is not the official form and is not filed. The program fills in the court's own PDF from the saved case; open it under ECF in the Bankruptcy workspace.${['CAT-159', 'CAT-168'].includes(catalogId) ? INDIVIDUALS : ''}${catalogId === 'CAT-170' ? ' Form 122B for Chapter 11 is supplied blank and is completed by hand.' : ''} Correct a figure in the case and fill in the form again, so that both agree. Before signing, the attorney checks every entry and compares the edition with uscourts.gov and the local rules of the District of Utah.`;
}

export async function replaceTransferWording(apply: boolean, email?: string) {
  const user = email ? await prisma.user.findUnique({ where: { email }, select: { id: true, email: true, role: true, status: true } }) : null;
  if (apply && !user) throw new Error('Give the e-mail of an attorney or super admin: --user=<email>');
  if (apply && (!['attorney', 'super_admin'].includes(user!.role) || !/^active$/i.test(String(user!.status)))) throw new Error(`${email} is not an active attorney or super admin.`);
  const result = { changed: [] as string[], decided: [] as string[], other: [] as string[] };
  for (const item of AutomationCatalogService.loadCatalog().items) {
    const { sections, review } = await TemplateWordingService.getWording(item.catalogId);
    const old = sections.find((s) => !s.perMatter && BY_HAND.test(s.text));
    if (!old) continue;
    const text = formWording(item.catalogId);
    if (!text) result.other.push(item.catalogId);
    else if (!['AWAITING_REVIEW', 'INCOMPLETE'].includes(review.status)) result.decided.push(`${item.catalogId} (${review.status})`);
    else {
      if (apply) {
        await TemplateWordingService.saveWording(
          item.catalogId,
          { sections: { [old.key]: text }, notes: 'The program now fills in the official form, so the instruction to copy the figures by hand was replaced.' },
          user as any
        );
      }
      result.changed.push(item.catalogId);
    }
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const apply = process.argv.includes('--apply');
  const email = process.argv.find((a) => a.startsWith('--user='))?.slice(7);
  replaceTransferWording(apply, email)
    .then((r) => {
      console.log(`${apply ? 'Saved, waiting for approval' : 'Would be replaced'} (${r.changed.length}): ${r.changed.join(', ') || 'none'}`);
      if (r.decided.length) console.log(`Left alone, an attorney has decided on it: ${r.decided.join(', ')}`);
      if (r.other.length) console.log(`Left alone, the program does not make this form: ${r.other.join(', ')}`);
      if (!apply && r.changed.length) console.log('Nothing was saved. Add --apply --user=<attorney email> to save.');
    })
    .catch((err) => {
      console.error(err?.message || err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}

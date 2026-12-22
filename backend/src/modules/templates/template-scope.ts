/**
 * Single definition of a "global" document template: one offered for, and usable on,
 * matters of every practice area. Everything else is limited to its own practice area.
 *
 * `isSystemDefault` alone does NOT make a template global. Catalog materialization sets
 * it from the catalog's `isGlobal` flag, so it is trusted only on CAT-* templates; legacy
 * templates (e.g. Personal Injury 096 / 113 / 115) carry it too and were wrongly shown,
 * and generated, on Family, Civil, Bankruptcy and other matters.
 */

export const GLOBAL_TEMPLATE_CODES = ['001', 'UT-ENG-RET-001'];
export const GLOBAL_TEMPLATE_CATEGORIES = ['Engagement', 'General', 'Firm intake and finance'];
const CATALOG_CODE_PREFIX = 'CAT-';

export function isGlobalTemplate(template: {
  templateCode?: string | null;
  category?: string | null;
  isSystemDefault?: boolean | null;
}): boolean {
  const code = template.templateCode || '';
  return (
    (code.startsWith(CATALOG_CODE_PREFIX) && template.isSystemDefault === true) ||
    GLOBAL_TEMPLATE_CODES.includes(code) ||
    GLOBAL_TEMPLATE_CATEGORIES.includes(template.category || '')
  );
}

/** Prisma `where` conditions matching exactly the templates `isGlobalTemplate` accepts. */
export function globalTemplateWhereConditions(): any[] {
  return [
    { AND: [{ templateCode: { startsWith: CATALOG_CODE_PREFIX } }, { isSystemDefault: true }] },
    { templateCode: { in: GLOBAL_TEMPLATE_CODES } },
    { category: { in: GLOBAL_TEMPLATE_CATEGORIES } },
  ];
}

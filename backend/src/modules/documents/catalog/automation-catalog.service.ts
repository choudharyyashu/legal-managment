import fs from 'fs';
import path from 'path';
import { prisma } from '../../../config/database.js';
import { AppError } from '../../../errors/AppError.js';
import { DraftEngine } from '../drafts/draft.engine.js';
import { DraftService } from '../drafts/draft.service.js';
import { StorageService } from '../storage/storage.service.js';
import { AuthenticatedUser } from '../../auth/auth.types.js';
import { AutoDraftService } from '../events/auto-draft.service.js';
import { MatterService } from '../../matters/matter.service.js';
import { createAuditLog } from '../../../utils/auditLogger.js';
import {
  CATALOG_CONTENT_VERSION,
  FirmText,
  catalogFieldMappings,
  catalogRequirements,
  catalogTemplateText,
  CATALOG_MADE,
  requiredWording,
  sectionsOf,
  specOf,
} from './catalog-content.js';
import { TemplateWordingService } from './wording.service.js';

export interface CatalogAutomationItem {
  catalogId: string;
  number: number;
  templateCode: string;
  title: string;
  trigger: string;
  fields: string;
  practiceArea: string;
  practiceAreaId: string;
  isGlobal: boolean;
  category: string;
  sharedEngineFeatures: string[];
  specificFeatureLinks: string[];
  recipe: {
    qualifying_event?: string;
    source_fields?: string;
    template?: string;
    output?: string;
    follow_on?: string;
    missing_data?: string;
    version_changes?: string;
  };
  proposedAcceptance?: Record<string, any>;
}

interface CatalogDataset {
  total: number;
  items: CatalogAutomationItem[];
}

const PRACTICE_AREA_DEFAULTS: Array<{ id: string; code: string; name: string; brandColor: string }> = [
  { id: 'pa-pi', code: 'PI', name: 'Personal Injury', brandColor: '#ea580c' },
  { id: 'pa-bk', code: 'BK', name: 'Bankruptcy', brandColor: '#0284c7' },
  { id: 'pa-imm', code: 'IMM', name: 'Immigration', brandColor: '#059669' },
  { id: 'pa-civ', code: 'CIV', name: 'Civil/Commercial Litigation', brandColor: '#2563eb' },
  { id: 'pa-prob', code: 'PROB', name: 'Probate', brandColor: '#8b5cf6' },
  { id: 'pa-fam', code: 'FAM', name: 'Family Law', brandColor: '#ec4899' },
  { id: 'pa-crim', code: 'CRIM', name: 'Criminal Defense', brandColor: '#ef4444' },
  { id: 'pa-app', code: 'APP', name: 'Appeals', brandColor: '#4f46e5' },
  { id: 'pa-evict', code: 'EVICT', name: 'Landlord-Tenant/Evictions', brandColor: '#d97706' },
];

export class AutomationCatalogService {
  private static cachedCatalog: CatalogDataset | null = null;

  static loadCatalog(): CatalogDataset {
    if (this.cachedCatalog) return this.cachedCatalog;

    const candidates = [
      path.resolve(process.cwd(), 'src', 'modules', 'documents', 'catalog', 'document-automation-catalog.json'),
      path.resolve(process.cwd(), 'dist', 'modules', 'documents', 'catalog', 'document-automation-catalog.json'),
      path.resolve(process.cwd(), 'backend', 'src', 'modules', 'documents', 'catalog', 'document-automation-catalog.json'),
      path.resolve(process.cwd(), 'backend', 'dist', 'modules', 'documents', 'catalog', 'document-automation-catalog.json'),
    ];

    for (const filePath of candidates) {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf8');
        this.cachedCatalog = JSON.parse(raw) as CatalogDataset;
        return this.cachedCatalog;
      }
    }

    throw AppError.internal('300-document automation catalog dataset not found.', 'CATALOG_DATA_MISSING');
  }

  static findItem(idOrCode: string): CatalogAutomationItem {
    const wanted = idOrCode.trim().toUpperCase();
    const item = this.loadCatalog().items.find(
      (i) => i.catalogId.toUpperCase() === wanted || i.templateCode.toUpperCase() === wanted || String(i.number) === wanted
    );
    if (!item) throw AppError.notFound(`Catalog automation '${idOrCode}'`, 'AUTOMATION_NOT_FOUND');
    return item;
  }

  /**
   * The fields a catalog document prints and which of them it cannot be released without.
   */
  static inferFieldMappings(item: CatalogAutomationItem): Array<{
    placeholderTag: string;
    sourceEntity: string;
    sourceField: string;
    isRequired: boolean;
    formattingRule: string;
  }> {
    return catalogFieldMappings(item);
  }

  /** firmText: approved text for the sections that are the same in every matter, by section key. */
  static buildCatalogTemplateDocx(item: CatalogAutomationItem, firmText: FirmText = {}): Buffer {
    if (item.catalogId === 'CAT-143') {
      const cat143Lines = [
        'HEUGLY & BLUDWORTH, ATTORNEYS AT LAW — PERSONAL INJURY',
        'SETTLEMENT DISBURSEMENT STATEMENT (CAT-143)',
        'Pursuant to Rule 1.5(c) of the Utah Rules of Professional Conduct',
        '',
        'MATTER & CLIENT CAPTION:',
        'Client: {{Client.Name}} | Matter: {{Matter.Title}} ({{Matter.MatterNumber}})',
        'Responsible Counsel: {{Attorney.Name}} | Statement Version: v{{Settlement.VersionNumber}} ({{Settlement.Status}})',
        'Settlement Title: {{Settlement.Title}}',
        '',
        'I. GROSS SETTLEMENT RECOVERY:',
        'Gross Recovery: {{Settlement.GrossRecoveryFormatted}}',
        '',
        'II. ATTORNEY FEE:',
        'Contingency Fee Rate: {{Settlement.FeePercentageDisplay}}',
        'Attorney Fee Amount: {{Settlement.AttorneyFeeFormatted}}',
        '',
        'III. POSTED LITIGATION EXPENSES:',
        'Total Posted Expenses: {{Settlement.TotalExpensesFormatted}}',
        '{{#hasSettlementExpenses}}{{#settlementExpenses}}- {{description}}: {{amountFormatted}}',
        '{{/settlementExpenses}}{{/hasSettlementExpenses}}',
        '',
        'IV. APPROVED MEDICAL LIENS & SUBROGATION PAYOFFS:',
        'Total Approved Liens: {{Settlement.TotalLiensFormatted}}',
        '{{#hasSettlementLiens}}{{#settlementLiens}}- {{lienholderName}} ({{status}}): Asserted {{assertedFormatted}} | Payoff {{payoffFormatted}}',
        '{{/settlementLiens}}{{/hasSettlementLiens}}',
        '',
        'V. CLIENT ADVANCES & OTHER DEDUCTIONS:',
        'Client Advances: {{Settlement.TotalAdvancesFormatted}} | Other Deductions: {{Settlement.OtherDeductionsFormatted}}',
        '',
        'VI. NET CLIENT PROCEEDS:',
        'Net Client Recovery: {{Settlement.NetClientRecoveryFormatted}}',
        '',
        'Notes: {{Settlement.Notes}}',
        '',
        'Client Signature: ___________________________    Date: _______________',
        'Prepared by: {{Attorney.Name}} | {{Firm.Name}} | Date: {{CurrentDate.Long}}',
      ];
      return DraftEngine.buildDocxFromText(item.title, cat143Lines.join('\n'));
    }

    if (item.catalogId === 'CAT-144') {
      const cat144Lines = [
        'HEUGLY & BLUDWORTH, ATTORNEYS AT LAW — PERSONAL INJURY',
        'SETTLEMENT DEPOSIT ALLOCATION SHEET (CAT-144)',
        'Utah Rules of Professional Conduct Rule 1.15 IOLTA Trust Accounting Allocation',
        '',
        'I. MATTER & TRUST SUB-LEDGER IDENTIFICATION:',
        'Client: {{Client.Name}} | Matter: {{Matter.Title}} ({{Matter.MatterNumber}})',
        'Responsible Counsel: {{Attorney.Name}} | Allocation Version: v{{Settlement.VersionNumber}} ({{Settlement.Status}})',
        'Trust Account: {{TrustLedger.AccountName}} | Client Sub-Ledger: {{TrustLedger.LedgerCode}}',
        '',
        'II. DEPOSIT RECEIPT, PAYOR & FUND AVAILABILITY:',
        'Payor / Remitting Source: {{TrustLedger.PayorName}}',
        'Deposit Reference: {{TrustLedger.SourceReference}} | Last Reconciled: {{TrustLedger.LastAuditDate}}',
        'Settlement Deposit Received: {{TrustLedger.DepositAmountFormatted}} | Current Sub-Ledger Balance: {{TrustLedger.BalanceFormatted}}',
        'Funds Availability Status: {{TrustLedger.AvailabilityStatus}}',
        '',
        'III. AUTHORIZED ALLOCATION OF DEPOSITED SETTLEMENT PROCEEDS:',
        '- Gross Settlement Deposit Allocation Base: {{Settlement.GrossRecoveryFormatted}}',
        '- Operating Transfer — Earned Contingency Fee ({{Settlement.FeePercentageDisplay}}): {{Settlement.AttorneyFeeFormatted}}',
        '- Operating Transfer — Reimbursed Litigation Expenses: {{Settlement.TotalExpensesFormatted}}',
        '- Trust Escrow Reserve — Approved Healthcare & Subrogation Liens: {{Settlement.TotalLiensFormatted}}',
        '- Client Advances & Other Authorized Deductions: {{Settlement.TotalAdvancesFormatted}} / {{Settlement.OtherDeductionsFormatted}}',
        '- Client Net Settlement Allocation (Trust Payable to Client): {{Settlement.NetClientRecoveryFormatted}}',
        '',
        'IV. ITEMIZED EXPENSE & LIEN PAYEE ALLOCATIONS:',
        '{{#hasSettlementExpenses}}Posted Case Expenses Allocated to Operating Reimbursement:',
        '{{#settlementExpenses}}- {{description}}: {{amountFormatted}}',
        '{{/settlementExpenses}}{{/hasSettlementExpenses}}',
        '{{#hasSettlementLiens}}Approved Third-Party Lien Payees Allocated from Escrow:',
        '{{#settlementLiens}}- {{lienholderName}} ({{status}}): Asserted {{assertedFormatted}} | Payoff Allocation {{payoffFormatted}}',
        '{{/settlementLiens}}{{/hasSettlementLiens}}',
        '',
        '{{#hasTrustTransactions}}V. RECENT IOLTA SUB-LEDGER TRANSACTIONS:',
        '{{#trustTransactions}}- [{{dateFormatted}}] {{transactionType}} | {{amountFormatted}} | Bal: {{runningBalanceFormatted}} | {{sourceReference}}',
        '{{/trustTransactions}}{{/hasTrustTransactions}}',
        '',
        'Trust Administrator Verification: ___________________________    Date: _______________',
        'Prepared by: {{Attorney.Name}} | {{Firm.Name}} | Date: {{CurrentDate.Long}}',
      ];
      return DraftEngine.buildDocxFromText(item.title, cat144Lines.join('\n'));
    }

    return DraftEngine.buildDocxFromText(item.title, catalogTemplateText(item, firmText), {
      letterhead: specOf(item).to !== 'court',
    });
  }

  /**
   * Generates all 300 catalog DOCX template files on disk under storage/templates/CAT-001..CAT-300.
   */
  static async generateAllTemplateFilesOnDisk(): Promise<{ totalFiles: number; totalBytes: number }> {
    const catalog = this.loadCatalog();
    let totalBytes = 0;
    for (const item of catalog.items) {
      const docxBuffer = this.buildCatalogTemplateDocx(item);
      const fileName = `template_${item.templateCode}_${CATALOG_CONTENT_VERSION}.docx`;
      const stored = await StorageService.writeFile(`templates/${item.templateCode}/${fileName}`, docxBuffer);
      totalBytes += stored.fileSizeBytes;
    }
    return { totalFiles: catalog.items.length, totalBytes };
  }

  static async listAutomations(query: {
    practiceAreaId?: string;
    practiceArea?: string;
    category?: string;
    kind?: string;
    contentStatus?: string;
    reviewStatus?: string;
    trigger?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) {
    const catalog = this.loadCatalog();
    let filtered = catalog.items;

    if (query.practiceAreaId) {
      filtered = filtered.filter(
        (i) => i.practiceAreaId === query.practiceAreaId || (i.isGlobal && query.practiceAreaId === 'ALL')
      );
    }
    if (query.practiceArea) {
      const paLower = query.practiceArea.toLowerCase();
      filtered = filtered.filter((i) => i.practiceArea.toLowerCase().includes(paLower));
    }
    if (query.category) filtered = filtered.filter((i) => i.category === query.category);
    if (query.kind) filtered = filtered.filter((i) => specOf(i).kind === query.kind);
    if (query.contentStatus) filtered = filtered.filter((i) => this.contentStatus(i) === query.contentStatus);
    if (query.trigger) {
      const tLower = query.trigger.toLowerCase();
      filtered = filtered.filter((i) => i.trigger.toLowerCase().includes(tLower));
    }
    if (query.search) {
      const s = query.search.toLowerCase().trim();
      filtered = filtered.filter(
        (i) =>
          i.catalogId.toLowerCase().includes(s) ||
          i.templateCode.toLowerCase().includes(s) ||
          i.title.toLowerCase().includes(s) ||
          i.trigger.toLowerCase().includes(s) ||
          i.fields.toLowerCase().includes(s) ||
          specOf(i).purpose.toLowerCase().includes(s) ||
          i.practiceArea.toLowerCase().includes(s)
      );
    }

    const reviews = await TemplateWordingService.reviewStates(filtered).catch(() => new Map());
    if (query.reviewStatus) filtered = filtered.filter((i) => reviews.get(i.templateCode)?.status === query.reviewStatus);

    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(300, Math.max(1, Number(query.limit) || 50));
    const offset = (page - 1) * limit;
    const paged = filtered.slice(offset, offset + limit);

    // Check which catalog codes already have materialized DocumentTemplate rows
    let materializedCodes = new Set<string>();
    try {
      const existing = await prisma.documentTemplate.findMany({
        select: { templateCode: true },
      });
      materializedCodes = new Set(existing.map((e) => e.templateCode));
    } catch {
      // Safe fallback if DB is offline during read-only inspection
    }

    return {
      totalCatalogCount: catalog.total,
      filteredCount: filtered.length,
      page,
      limit,
      totalPages: Math.ceil(filtered.length / limit) || 1,
      items: paged.map((item) => ({
        ...item,
        ...this.describe(item),
        attorneyReview: reviews.get(item.templateCode) || null,
        isMaterialized: materializedCodes.has(item.templateCode) || materializedCodes.has(item.catalogId),
      })),
    };
  }

  /** What the document is for and who it goes to, from its specification. */
  private static describe(item: CatalogAutomationItem) {
    const spec = specOf(item);
    return { contentStatus: this.contentStatus(item), kind: spec.kind, purpose: spec.purpose, recipient: spec.recipient || spec.to };
  }

  static getSummary() {
    const catalog = this.loadCatalog();
    const byPracticeArea: Record<string, { practiceArea: string; practiceAreaId: string; count: number }> = {};
    const triggerSet = new Set<string>();
    const categories: Record<string, number> = {};
    const kinds: Record<string, number> = {};
    const contentStatus: Record<string, number> = {};
    const count = (bag: Record<string, number>, key: string) => (bag[key] = (bag[key] || 0) + 1);

    for (const item of catalog.items) {
      count(categories, item.category);
      count(kinds, specOf(item).kind);
      count(contentStatus, this.contentStatus(item));
      if (!byPracticeArea[item.practiceArea]) {
        byPracticeArea[item.practiceArea] = {
          practiceArea: item.practiceArea,
          practiceAreaId: item.practiceAreaId,
          count: 0,
        };
      }
      byPracticeArea[item.practiceArea].count += 1;
      triggerSet.add(item.trigger);
    }

    return {
      totalAutomations: catalog.total,
      uniqueTriggersCount: triggerSet.size,
      practiceAreas: Object.values(byPracticeArea),
      triggers: Array.from(triggerSet).sort(),
      categories: Object.entries(categories).map(([category, n]) => ({ category, count: n })),
      kinds: Object.entries(kinds).map(([kind, n]) => ({ kind, count: n })),
      contentStatus,
    };
  }

  static async getAutomationById(idOrCode: string) {
    const item = this.findItem(idOrCode);

    let dbTemplate: any = null;
    try {
      dbTemplate = await prisma.documentTemplate.findFirst({
        where: { OR: [{ templateCode: item.templateCode }, { templateCode: item.catalogId }] },
        include: { versions: { where: { status: 'Published' }, orderBy: { createdAt: 'desc' }, take: 1 } },
      });
    } catch {
      // ignore if DB not connected
    }

    const inUse = dbTemplate?.versions?.[0] || null;
    return {
      ...item,
      ...this.describe(item),
      requiredWording: requiredWording(item),
      sections: sectionsOf(item).map(({ key, title, perMatter }) => ({ key, title, perMatter })),
      requirements: catalogRequirements(item),
      signatures: specOf(item).sign || [],
      attachments: specOf(item).attach || [],
      attorneyReview: (await TemplateWordingService.reviewStates([item]).catch(() => new Map())).get(item.templateCode) || null,
      activeVersion: inUse ? { versionNumber: inUse.versionNumber, isCurrentContent: inUse.versionNumber.startsWith(CATALOG_CONTENT_VERSION) } : null,
      inferredMappings: this.inferFieldMappings(item),
      isMaterialized: Boolean(dbTemplate),
      templateId: dbTemplate?.id || null,
    };
  }

  /**
   * Ensures a catalog item exists in DocumentTemplate + TemplateVersion + DocumentFieldMapping.
   * Idempotent: never duplicates existing templates or overwrites custom versions.
   */
  static async ensureTemplateMaterialized(
    item: CatalogAutomationItem,
    userId: string
  ): Promise<{ templateId: string; templateCode: string; created: boolean }> {
    const existing = await prisma.documentTemplate.findFirst({
      where: {
        OR: [{ templateCode: item.templateCode }, { templateCode: item.catalogId }],
      },
      include: { versions: { take: 1 } },
    });

    if (existing && existing.versions.length > 0) {
      return { templateId: existing.id, templateCode: existing.templateCode, created: false };
    }

    // Ensure PracticeArea row exists
    const paDef = PRACTICE_AREA_DEFAULTS.find((p) => p.id === item.practiceAreaId) || PRACTICE_AREA_DEFAULTS[3];
    await prisma.practiceArea.upsert({
      where: { id: paDef.id },
      update: {},
      create: {
        id: paDef.id,
        code: paDef.code,
        name: paDef.name,
        brandColor: paDef.brandColor,
        isActive: true,
      },
    });

    const docxBuffer = this.buildCatalogTemplateDocx(item);
    const fileName = `template_${item.templateCode}_${CATALOG_CONTENT_VERSION}.docx`;
    const stored = await StorageService.writeFile(`templates/${item.templateCode}/${fileName}`, docxBuffer);
    const mappings = this.inferFieldMappings(item);

    if (existing) {
      await prisma.templateVersion.create({
        data: {
          templateId: existing.id,
          versionNumber: CATALOG_CONTENT_VERSION,
          docxStorageKey: stored.storageKey,
          sha256Checksum: stored.sha256Checksum,
          status: 'Published',
          changeSummary: `Materialized from 300-document catalog (${item.catalogId}).`,
          createdById: userId,
          fieldMappings: {
            create: mappings.map((m) => ({
              placeholderTag: m.placeholderTag,
              sourceEntity: m.sourceEntity,
              sourceField: m.sourceField,
              isRequired: m.isRequired,
              formattingRule: m.formattingRule,
            })),
          },
        },
      });
      return { templateId: existing.id, templateCode: existing.templateCode, created: false };
    }

    const createdTemplate = await prisma.documentTemplate.create({
      data: {
        templateCode: item.templateCode,
        templateName: `${item.title} (${item.catalogId})`,
        description: `Trigger: ${item.trigger} | Fields: ${item.fields}`,
        practiceAreaId: paDef.id,
        category: item.category,
        outputFormat: 'BOTH',
        currentVersion: CATALOG_CONTENT_VERSION,
        isActive: true,
        isSystemDefault: item.isGlobal,
        createdById: userId,
        versions: {
          create: {
            versionNumber: CATALOG_CONTENT_VERSION,
            docxStorageKey: stored.storageKey,
            sha256Checksum: stored.sha256Checksum,
            status: 'Published',
            changeSummary: `Initial catalog template release (${item.catalogId}).`,
            createdById: userId,
            fieldMappings: {
              create: mappings.map((m) => ({
                placeholderTag: m.placeholderTag,
                sourceEntity: m.sourceEntity,
                sourceField: m.sourceField,
                isRequired: m.isRequired,
                formattingRule: m.formattingRule,
              })),
            },
          },
        },
      },
    });

    return { templateId: createdTemplate.id, templateCode: createdTemplate.templateCode, created: true };
  }

  /**
   * BUILT: needs no firm wording. NEEDS_FIRM_WORDING: the facts print, but it cannot be approved until the firm supplies
   * the legal text. This is what the document needs, not what was decided: see attorneyReview for that.
   */
  static contentStatus(item: CatalogAutomationItem): 'BUILT' | 'NEEDS_FIRM_WORDING' {
    return requiredWording(item) ? 'NEEDS_FIRM_WORDING' : 'BUILT';
  }

  /**
   * Adds the current catalog content as a new version of templates that still carry the first imported text.
   * Older versions and their drafts stay as they are. A template whose newest version the firm made itself is left
   * alone. Nothing is written unless dryRun is false.
   */
  static async publishCatalogContent(
    currentUser: { id: string; role?: string },
    options: { dryRun?: boolean; catalogIds?: string[] } = {}
  ) {
    const dryRun = options.dryRun !== false;
    const wanted = options.catalogIds?.length ? new Set(options.catalogIds.map((c) => c.toUpperCase())) : null;
    const templates = await prisma.documentTemplate.findMany({
      where: { templateCode: { startsWith: 'CAT-' } },
      include: { versions: { orderBy: { createdAt: 'desc' } } },
    });
    const byCode = new Map(templates.map((t: any) => [t.templateCode, t]));
    const published: string[] = [];
    const upToDate: string[] = [];
    const firmVersionKept: string[] = [];
    const notRegistered: string[] = [];

    for (const item of this.loadCatalog().items) {
      if (wanted && !wanted.has(item.catalogId)) continue;
      const template: any = byCode.get(item.templateCode);
      if (!template) {
        notRegistered.push(item.catalogId);
        continue;
      }
      if (template.versions.some((v: any) => v.versionNumber === CATALOG_CONTENT_VERSION)) {
        upToDate.push(item.catalogId);
        continue;
      }
      const latest = template.versions.find((v: any) => v.status !== 'Rejected');
      if (latest && !CATALOG_MADE.test(latest.changeSummary || '')) {
        firmVersionKept.push(item.catalogId);
        continue;
      }
      published.push(item.catalogId);
      if (dryRun) continue;

      const stored = await StorageService.writeFile(
        `templates/${item.templateCode}/template_${item.templateCode}_${CATALOG_CONTENT_VERSION}.docx`,
        this.buildCatalogTemplateDocx(item)
      );
      await prisma.$transaction([
        prisma.templateVersion.create({
          data: {
            templateId: template.id,
            versionNumber: CATALOG_CONTENT_VERSION,
            docxStorageKey: stored.storageKey,
            sha256Checksum: stored.sha256Checksum,
            status: 'Published',
            changeSummary: `Catalog content ${CATALOG_CONTENT_VERSION}: prints the document's own fields from matter records.`,
            createdById: currentUser.id,
            fieldMappings: { create: this.inferFieldMappings(item) },
          },
        }),
        prisma.documentTemplate.update({
          where: { id: template.id },
          data: { currentVersion: CATALOG_CONTENT_VERSION },
        }),
      ]);
    }

    if (!dryRun && published.length) {
      await createAuditLog({
        userId: currentUser.id,
        userRole: currentUser.role,
        action: 'CATALOG_CONTENT_PUBLISHED',
        resourceType: 'DOCUMENT_TEMPLATE',
        resourceId: CATALOG_CONTENT_VERSION,
        details: { version: CATALOG_CONTENT_VERSION, published },
      });
    }
    return { dryRun, version: CATALOG_CONTENT_VERSION, published, upToDate, firmVersionKept, notRegistered };
  }

  /**
   * Batch-materializes all 300 catalog items (or a filtered subset) into the template registry.
   */
  static async materializeCatalog(
    userId: string,
    options?: { practiceAreaId?: string; limit?: number }
  ): Promise<{ totalProcessed: number; createdCount: number; existingCount: number }> {
    const catalog = this.loadCatalog();
    let targets = catalog.items;
    if (options?.practiceAreaId) {
      targets = targets.filter((i) => i.practiceAreaId === options.practiceAreaId);
    }
    if (options?.limit && options.limit > 0) {
      targets = targets.slice(0, options.limit);
    }

    let createdCount = 0;
    let existingCount = 0;

    for (const item of targets) {
      const res = await this.ensureTemplateMaterialized(item, userId);
      if (res.created) createdCount++;
      else existingCount++;
    }

    return {
      totalProcessed: targets.length,
      createdCount,
      existingCount,
    };
  }

  /**
   * Triggers any of the 300 catalog automations on a target matter:
   * auto-materializes template -> creates idempotent DOCX draft -> creates review task.
   */
  static async triggerAutomation(
    idOrCode: string,
    matterId: string,
    currentUser: AuthenticatedUser,
    customOverrides: Record<string, any> = {},
    context: { ipAddress?: string; userAgent?: string } = {}
  ) {
    const item = this.findItem(idOrCode);

    // Enforce ethical wall & canonical matter ID resolution (prevents cross-matter leaks)
    const authorizedMatter = await MatterService.getMatterByIdOrNumber(matterId, currentUser);
    const canonicalMatterId = authorizedMatter.id;

    const mat = await this.ensureTemplateMaterialized(item, currentUser.id);

    // Idempotency check: reuse existing active non-stale draft for same matter + template (+ settlementVersionNumber when provided)
    const targetVersionNum = customOverrides?.settlementVersionNumber != null
      ? Number(customOverrides.settlementVersionNumber)
      : undefined;
    const existingDraft = await prisma.documentDraft.findFirst({
      where: {
        matterId: canonicalMatterId,
        templateId: mat.templateId,
        isStale: false,
        status: { in: ['Draft', 'Under Review'] },
        ...(targetVersionNum !== undefined && Number.isFinite(targetVersionNum)
          ? { settlementVersionNumber: targetVersionNum }
          : {}),
      },
    });

    if (existingDraft) {
      const existingFull = await DraftService.getDraftById(existingDraft.id, currentUser);
      return {
        automation: item,
        draft: existingFull,
        isDuplicate: true,
        reviewTask: null,
      };
    }

    const draft = await DraftService.generateDraft(
      {
        matterId: canonicalMatterId,
        templateId: mat.templateId,
        title: `${item.title} (${item.catalogId})`,
        allowIncomplete: true,
        customOverrides,
      },
      currentUser,
      context
    );

    const matter = await prisma.matter.findUnique({ where: { id: draft.matterId } });
    const reviewTaskResult = matter
      ? await AutoDraftService.createDraftReviewTask(matter, draft, item.title, currentUser, context)
      : null;

    await createAuditLog({
      userId: currentUser.id,
      userRole: currentUser.role,
      action: 'CATALOG_AUTOMATION_TRIGGERED',
      resourceType: 'DOCUMENT_DRAFT',
      resourceId: draft.id,
      details: {
        catalogId: item.catalogId,
        templateCode: item.templateCode,
        trigger: item.trigger,
        draftCode: draft.draftCode,
      },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return {
      automation: item,
      draft,
      isDuplicate: false,
      reviewTask: reviewTaskResult?.task || null,
    };
  }
}

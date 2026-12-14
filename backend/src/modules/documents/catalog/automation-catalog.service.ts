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

  /**
   * Infers structured field mappings from a catalog item's comma-separated fields description.
   */
  static inferFieldMappings(item: CatalogAutomationItem): Array<{
    placeholderTag: string;
    sourceEntity: string;
    sourceField: string;
    isRequired: boolean;
    formattingRule: string;
  }> {
    const mappings: Array<{
      placeholderTag: string;
      sourceEntity: string;
      sourceField: string;
      isRequired: boolean;
      formattingRule: string;
    }> = [
      { placeholderTag: '{{Client.Name}}', sourceEntity: 'Client', sourceField: 'name', isRequired: true, formattingRule: 'NONE' },
      { placeholderTag: '{{Matter.MatterNumber}}', sourceEntity: 'Matter', sourceField: 'matterNumber', isRequired: true, formattingRule: 'NONE' },
      { placeholderTag: '{{Matter.Title}}', sourceEntity: 'Matter', sourceField: 'title', isRequired: true, formattingRule: 'NONE' },
      { placeholderTag: '{{Attorney.Name}}', sourceEntity: 'ResponsibleAttorney', sourceField: 'name', isRequired: true, formattingRule: 'NONE' },
    ];

    const seen = new Set(mappings.map((m) => m.placeholderTag.toLowerCase()));
    const rawTokens = (item.fields || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const addMapping = (
      placeholderTag: string,
      sourceEntity: string,
      sourceField: string,
      isRequired = false,
      formattingRule = 'NONE'
    ) => {
      if (!seen.has(placeholderTag.toLowerCase())) {
        seen.add(placeholderTag.toLowerCase());
        mappings.push({ placeholderTag, sourceEntity, sourceField, isRequired, formattingRule });
      }
    };

    for (const token of rawTokens) {
      const lower = token.toLowerCase();
      if (lower.includes('court') || lower.includes('caption') || lower.includes('venue')) {
        addMapping('{{Court.Name}}', 'Court', 'name', false);
      }
      if (lower.includes('docket') || lower.includes('case number')) {
        addMapping('{{Matter.CaseDocketNumber}}', 'Matter', 'caseDocketNumber', false);
      }
      if (lower.includes('judge')) {
        addMapping('{{Court.Judge}}', 'Court', 'judge', false);
      }
      const isLor096 = item.catalogId === 'CAT-096';
      if (lower.includes('insured') || lower.includes('policyholder')) {
        addMapping('{{Insurance.InsuredName}}', 'Insurance', 'insuredName', isLor096);
      }
      if (lower.includes('adjuster')) {
        addMapping('{{Insurance.AdjusterName}}', 'Insurance', 'adjusterName', isLor096);
      }
      if (lower.includes('carrier') || lower.includes('insurer') || lower.includes('policy')) {
        addMapping('{{Insurance.CarrierName}}', 'Insurance', 'insuranceCompany', isLor096);
      }
      if (lower.includes('claim')) {
        addMapping('{{Insurance.ClaimNumber}}', 'Insurance', 'claimNumber', isLor096);
      }
      if (lower.includes('provider') || lower.includes('medical')) {
        addMapping('{{MedicalProvider.Name}}', 'MedicalProvider', 'name', false);
      }
      if (lower.includes('incident') || lower.includes('accident')) {
        addMapping('{{Incident.AccidentDate}}', 'Incident', 'accidentDate', isLor096, 'DATE_LONG');
      }
      if (lower.includes('demand') || lower.includes('settlement')) {
        addMapping('{{Demand.DemandedAmount}}', 'Demand', 'demandedAmount', false, 'CURRENCY_USD');
      }
      if (lower.includes('date') || lower.includes('deadline')) {
        addMapping('{{CurrentDate.Long}}', 'CurrentDate', 'long', false);
      }
      if (lower.includes('trust') || lower.includes('retainer') || lower.includes('deposit') || lower.includes('availability')) {
        addMapping('{{TrustLedger.LedgerCode}}', 'TrustLedger', 'ledgerCode', false);
        addMapping('{{TrustLedger.BalanceFormatted}}', 'TrustLedger', 'balanceFormatted', false);
      }
      if (lower.includes('payor')) {
        addMapping('{{TrustLedger.PayorName}}', 'TrustLedger', 'payorName', false);
      }
      if (lower.includes('decedent')) {
        addMapping('{{Probate.DecedentName}}', 'Probate', 'decedentName', false);
      }
      if (lower.includes('estate') || lower.includes('personal rep') || lower.includes('probate')) {
        addMapping('{{Probate.PersonalRepName}}', 'Probate', 'personalRepName', false);
        addMapping('{{Probate.CountyJurisdiction}}', 'Probate', 'countyJurisdiction', false);
      }
      if (lower.includes('custody') || lower.includes('visitation') || lower.includes('parenting')) {
        addMapping('{{FamilyLaw.CustodyArrangement}}', 'FamilyLaw', 'custodyArrangement', false);
      }
      if (lower.includes('support') || lower.includes('alimony')) {
        addMapping('{{FamilyLaw.MonthlyChildSupport}}', 'FamilyLaw', 'monthlyChildSupport', false);
      }
      if (lower.includes('defendant') || lower.includes('charge') || lower.includes('offense')) {
        addMapping('{{Criminal.DefendantName}}', 'Criminal', 'defendantName', false);
        addMapping('{{Criminal.CourtJurisdiction}}', 'Criminal', 'courtJurisdiction', false);
      }
      if (lower.includes('bail') || lower.includes('arraignment')) {
        addMapping('{{Criminal.BailAmount}}', 'Criminal', 'bailAmount', false);
      }
      if (lower.includes('appeal') || lower.includes('appellate')) {
        addMapping('{{Appeals.AppellateCourt}}', 'Appeals', 'appellateCourt', false);
        addMapping('{{Appeals.AppellateDocketNumber}}', 'Appeals', 'appellateDocketNumber', false);
      }
      if (lower.includes('tenant') || lower.includes('lease') || lower.includes('landlord') || lower.includes('evict') || lower.includes('rent')) {
        addMapping('{{Evictions.TenantName}}', 'Evictions', 'tenantName', false);
        addMapping('{{Evictions.PropertyAddress}}', 'Evictions', 'propertyAddress', false);
      }
      if (lower.includes('chapter') || lower.includes('bankrupt') || lower.includes('trustee')) {
        addMapping('{{Bankruptcy.Chapter}}', 'Bankruptcy', 'chapter', false);
        addMapping('{{Bankruptcy.CaseNumber}}', 'Bankruptcy', 'caseNumber', false);
      }
      if (lower.includes('visa') || lower.includes('uscis') || lower.includes('beneficiary') || lower.includes('alien')) {
        addMapping('{{Immigration.VisaCategory}}', 'Immigration', 'visaCategory', false);
        addMapping('{{Immigration.BeneficiaryName}}', 'Immigration', 'beneficiaryName', false);
      }
    }

    if (item.catalogId === 'CAT-143' || item.catalogId === 'CAT-144' || item.catalogId === 'CAT-150') {
      addMapping('{{Settlement.GrossRecoveryFormatted}}', 'Settlement', 'grossRecoveryFormatted', true, 'CURRENCY_USD');
      addMapping('{{Settlement.AttorneyFeeFormatted}}', 'Settlement', 'attorneyFeeFormatted', true, 'CURRENCY_USD');
      addMapping('{{Settlement.TotalExpensesFormatted}}', 'Settlement', 'totalExpensesFormatted', true, 'CURRENCY_USD');
      addMapping('{{Settlement.TotalLiensFormatted}}', 'Settlement', 'totalLiensFormatted', true, 'CURRENCY_USD');
      addMapping('{{Settlement.NetClientRecoveryFormatted}}', 'Settlement', 'netClientRecoveryFormatted', true, 'CURRENCY_USD');
    }

    if (item.catalogId === 'CAT-144') {
      addMapping('{{TrustLedger.PayorName}}', 'TrustLedger', 'payorName', true);
      addMapping('{{TrustLedger.LedgerCode}}', 'TrustLedger', 'ledgerCode', true);
      addMapping('{{TrustLedger.DepositAmountFormatted}}', 'TrustLedger', 'depositAmountFormatted', true, 'CURRENCY_USD');
      addMapping('{{TrustLedger.BalanceFormatted}}', 'TrustLedger', 'balanceFormatted', true, 'CURRENCY_USD');
      addMapping('{{TrustLedger.AvailabilityStatus}}', 'TrustLedger', 'availabilityStatus', true);
    }

    return mappings;
  }

  private static getPracticeAreaDocumentBlock(item: CatalogAutomationItem): string[] {
    if (item.category === 'Engagement') {
      return [
        'REPRESENTATION & FEE ENGAGEMENT PARTICULARS:',
        'Matter Scope: {{Matter.Description}}',
        'Billing Type: {{Matter.BillingType}} | Open Date: {{Matter.OpenDate}}',
        '{{#isContingency}}Fee Basis: Contingency Representation ({{Matter.ContingencyPercentage}}% per signed agreement){{/isContingency}}',
        '{{#isHourly}}Fee Basis: Hourly Billing Rate (\${{Matter.HourlyRate}}/hr) | IOLTA Trust Ledger: {{TrustLedger.LedgerCode}} (Balance: {{TrustLedger.BalanceFormatted}}){{/isHourly}}',
        '{{#isFlatFee}}Fee Basis: Flat Fee Arrangement (\${{Matter.FlatFeeAmount}}){{/isFlatFee}}',
      ];
    }

    const blocksByPracticeArea: Record<string, string[]> = {
      'pa-pi': [
        'INCIDENT, COVERAGE & TREATMENT DETAILS:',
        'Incident Date: {{Incident.AccidentDate}} | Type: {{Incident.AccidentType}} | Location: {{Incident.IncidentLocation}}',
        'Insurer / Carrier: {{Insurance.CarrierName}} | Named Insured: {{Insurance.InsuredName}} | Claim No.: {{Insurance.ClaimNumber}} | Policy No.: {{Insurance.PolicyNumber}}',
        'Adjuster: {{Insurance.AdjusterName}} | Phone: {{Insurance.AdjusterPhone}}',
        '{{#hasProviders}}TREATING MEDICAL PROVIDERS:',
        '{{#providers}}- {{providerName}} ({{facilityAddress}}){{/providers}}{{/hasProviders}}',
        '{{#hasLiens}}SUBROGATION & HEALTHCARE LIENS:',
        '{{#liens}}- {{lienholderName}} ({{status}}): Asserted {{assertedAmount}}{{/liens}}{{/hasLiens}}',
      ],
      'pa-bk': [
        'BANKRUPTCY PETITION & ESTATE DETAILS:',
        'Chapter: {{Bankruptcy.Chapter}} | District: {{Bankruptcy.CourtDistrict}} ({{Bankruptcy.CourtDivision}}) | Case No.: {{Bankruptcy.CaseNumber}}',
        'Assigned Judge: {{Bankruptcy.AssignedJudge}} | Trustee: {{Bankruptcy.TrusteeName}} | 341 Meeting: {{Bankruptcy.Meeting341Date}}',
        '{{#hasCreditors}}SCHEDULED CREDITORS:',
        '{{#creditors}}- {{creditorName}} ({{claimType}}): \${{claimAmount}}{{/creditors}}{{/hasCreditors}}',
      ],
      'pa-imm': [
        'IMMIGRATION FILING & PETITIONER DETAILS:',
        'Visa Category: {{Immigration.VisaCategory}} | Beneficiary: {{Immigration.BeneficiaryName}} | Country: {{Immigration.CountryOfCitizenship}}',
        'A-Number: {{Immigration.AlienRegistrationNum}} | USCIS Account: {{Immigration.UsCISOnlineAccountNum}} | I-94: {{Immigration.I94Number}} | Priority Date: {{Immigration.PriorityDate}}',
        '{{#hasParties}}LINKED CASE PARTICIPANTS:',
        '{{#parties}}- {{name}} ({{relationshipRole}}){{/parties}}{{/hasParties}}',
      ],
      'pa-civ': [
        'CIVIL LITIGATION COURT CAPTION & DOCKET:',
        'Court: {{Litigation.CourtName}} | Docket No.: {{Litigation.CaseDocketNumber}} | Presiding Judge: {{Litigation.PresidingJudge}}',
        'Litigation Stage: {{Litigation.LitigationStage}} | Filing Date: {{Litigation.FilingDate}} | Discovery Cutoff: {{Litigation.DiscoveryCutoffDate}} | Trial Date: {{Litigation.TrialDate}}',
        '{{#hasHearings}}SCHEDULED HEARINGS & APPEARANCES:',
        '{{#hearings}}- {{hearingType}} ({{hearingDate}}) — {{status}}{{/hearings}}{{/hasHearings}}',
      ],
      'pa-prob': [
        'ESTATE & PROBATE ADMINISTRATION DETAILS:',
        'Decedent: {{Probate.DecedentName}} | Date of Death: {{Probate.DateOfDeath}} | Probate Type: {{Probate.ProbateType}}',
        'County Jurisdiction: {{Probate.CountyJurisdiction}} | Case No.: {{Probate.CourtCaseNumber}} | Personal Representative: {{Probate.PersonalRepName}} | Inventory Value: {{Probate.InventoryValue}}',
        '{{#hasBeneficiaries}}HEIRS & BENEFICIARIES:',
        '{{#beneficiaries}}- {{name}} ({{relationship}}){{/beneficiaries}}{{/hasBeneficiaries}}',
      ],
      'pa-fam': [
        'DOMESTIC RELATIONS & FAMILY LAW PARTICULARS:',
        'Proceeding Type: {{FamilyLaw.CaseType}} | Court Docket No.: {{FamilyLaw.CourtDocketNumber}}',
        'Marriage Date: {{FamilyLaw.MarriageDate}} | Separation Date: {{FamilyLaw.SeparationDate}} | Custody Arrangement: {{FamilyLaw.CustodyArrangement}}',
        'Monthly Child Support: {{FamilyLaw.MonthlyChildSupport}} | Monthly Spousal Support / Alimony: {{FamilyLaw.MonthlyAlimony}}',
      ],
      'pa-crim': [
        'CRIMINAL DEFENSE DOCKET & CUSTODY DETAILS:',
        'Defendant: {{Criminal.DefendantName}} | Court: {{Criminal.CourtJurisdiction}} | Docket No.: {{Criminal.CaseDocketNumber}}',
        'Presiding Judge: {{Criminal.PresidingJudge}} | Prosecuting Agency: {{Criminal.ProsecutingAgency}}',
        'Custody Status: {{Criminal.CustodyStatus}} | Bail / Bond: {{Criminal.BailAmount}} | Arraignment Date: {{Criminal.ArraignmentDate}}',
        '{{#hasCharges}}COUNT SUMMARY:',
        '{{#charges}}- Count {{countNumber}}: {{chargeTitle}} ({{statuteCode}} — {{severityClass}}){{/charges}}{{/hasCharges}}',
      ],
      'pa-app': [
        'APPELLATE COURT & RECORD DETAILS:',
        'Appellate Court: {{Appeals.AppellateCourt}} | Appellate Docket No.: {{Appeals.AppellateDocketNumber}}',
        'Lower Tribunal: {{Appeals.LowerCourtName}} | Lower Court Docket No.: {{Appeals.LowerCourtDocketNumber}}',
        'Notice of Appeal Date: {{Appeals.NoticeOfAppealDate}} | Opening Brief Deadline: {{Appeals.OpeningBriefDeadline}}',
      ],
      'pa-evict': [
        'LANDLORD-TENANT & PREMISES PARTICULARS:',
        'Property Address: {{Evictions.PropertyAddress}} (Unit: {{Evictions.UnitNumber}})',
        'Landlord / Owner: {{Evictions.LandlordName}} | Tenant / Occupant: {{Evictions.TenantName}}',
        'Monthly Rent: {{Evictions.MonthlyRent}} | Outstanding Arrears: {{Evictions.OutstandingBalance}} | Notice: {{Evictions.NoticeType}} (Served: {{Evictions.NoticeServedDate}})',
      ],
    };

    return blocksByPracticeArea[item.practiceAreaId] || [
      'COURT & MATTER SUMMARY:',
      'Court: {{Court.Name}} | Docket No.: {{Court.CaseDocketNumber}} | Judge: {{Court.Judge}}',
      'Matter Scope: {{Matter.Description}}',
    ];
  }

  static buildCatalogTemplateDocx(item: CatalogAutomationItem): Buffer {
    this.inferFieldMappings(item);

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
        'Deposit Reference: {{TrustLedger.SourceReference}} | Audit Date: {{TrustLedger.LastAuditDate}}',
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

    if (item.catalogId === 'CAT-150') {
      const cat150Lines = [
        'HEUGLY & BLUDWORTH, ATTORNEYS AT LAW — PERSONAL INJURY',
        'PI CLOSING LETTER AND FINAL RECOVERY SUMMARY (CAT-150)',
        '',
        'Date: {{CurrentDate.Long}}',
        'Client: {{Client.Name}}',
        'Matter: {{Matter.Title}} ({{Matter.MatterNumber}})',
        'Responsible Counsel: {{Attorney.Name}}',
        '',
        'Dear {{Client.Name}},',
        '',
        'We are pleased to provide this final closing letter and recovery summary for your personal injury matter ({{Matter.MatterNumber}}).',
        '',
        'FINAL RECOVERY & DISBURSEMENT SUMMARY (Version {{Settlement.VersionNumber}}):',
        '- Gross Settlement Recovery: {{Settlement.GrossRecoveryFormatted}}',
        '- Attorney Fee ({{Settlement.FeePercentageDisplay}}): {{Settlement.AttorneyFeeFormatted}}',
        '- Total Posted Case Expenses: {{Settlement.TotalExpensesFormatted}}',
        '- Approved Medical Liens & Payoffs: {{Settlement.TotalLiensFormatted}}',
        '- Net Recovery to Client: {{Settlement.NetClientRecoveryFormatted}}',
        '',
        'RECORDS & FILE RETENTION:',
        'All final medical records, lien releases, and closing disbursement records have been archived to your matter file. Please retain a copy of this letter and your signed Settlement Disbursement Statement for your records.',
        '',
        'Sincerely,',
        '{{Attorney.Name}} | {{Firm.Name}}',
      ];
      return DraftEngine.buildDocxFromText(item.title, cat150Lines.join('\n'));
    }

    const practiceConditionalBlock = this.getPracticeAreaDocumentBlock(item);

    const bodyLines = [
      `HEUGLY & BLUDWORTH, ATTORNEYS AT LAW — ${item.practiceArea.toUpperCase()}`,
      item.title.toUpperCase(),
      '',
      `Date: {{CurrentDate.Long}}`,
      'Client: {{Client.Name}} ({{Client.ClientNumber}})',
      'Client Contact: {{Client.Email}} | {{Client.Phone}} | {{Client.Address}}',
      'Matter: {{Matter.Title}} ({{Matter.MatterNumber}})',
      'Responsible Counsel: {{Attorney.Name}} ({{Attorney.Email}})',
      '',
      'INSTRUMENT SUMMARY:',
      item.recipe?.output || `${item.title} prepared from verified client and matter records.`,
      '',
      ...practiceConditionalBlock,
      '',
      '{{#isContingency}}FEE BASIS: Contingency Fee Representation pursuant to executed engagement terms.{{/isContingency}}',
      '{{#isHourly}}FEE BASIS: Hourly Representation pursuant to executed engagement terms.{{/isHourly}}',
      '{{#isFlatFee}}FEE BASIS: Flat-Fee Representation pursuant to executed engagement terms.{{/isFlatFee}}',
      '',
      'Prepared and Reviewed by:',
      '{{Attorney.Name}}',
      '{{Firm.Name}} | {{Firm.Address}}',
    ];

    return DraftEngine.buildDocxFromText(item.title, bodyLines.join('\n'));
  }

  /**
   * Generates all 300 catalog DOCX template files on disk under storage/templates/CAT-001..CAT-300.
   */
  static async generateAllTemplateFilesOnDisk(): Promise<{ totalFiles: number; totalBytes: number }> {
    const catalog = this.loadCatalog();
    let totalBytes = 0;
    for (const item of catalog.items) {
      const docxBuffer = this.buildCatalogTemplateDocx(item);
      const fileName = `template_${item.templateCode}_v1.0.docx`;
      const stored = await StorageService.writeFile(`templates/${item.templateCode}/${fileName}`, docxBuffer);
      totalBytes += stored.fileSizeBytes;
    }
    return { totalFiles: catalog.items.length, totalBytes };
  }

  static async listAutomations(query: {
    practiceAreaId?: string;
    practiceArea?: string;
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
          i.practiceArea.toLowerCase().includes(s)
      );
    }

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
        isMaterialized: materializedCodes.has(item.templateCode) || materializedCodes.has(item.catalogId),
      })),
    };
  }

  static getSummary() {
    const catalog = this.loadCatalog();
    const byPracticeArea: Record<string, { practiceArea: string; practiceAreaId: string; count: number }> = {};
    const triggerSet = new Set<string>();

    for (const item of catalog.items) {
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
    };
  }

  static async getAutomationById(idOrCode: string) {
    const catalog = this.loadCatalog();
    const normalized = idOrCode.trim().toUpperCase();
    const item = catalog.items.find(
      (i) =>
        i.catalogId.toUpperCase() === normalized ||
        i.templateCode.toUpperCase() === normalized ||
        String(i.number) === idOrCode.trim()
    );
    if (!item) {
      throw AppError.notFound(`Catalog automation '${idOrCode}' not found.`, 'AUTOMATION_NOT_FOUND');
    }

    let dbTemplate: any = null;
    try {
      dbTemplate = await prisma.documentTemplate.findFirst({
        where: { OR: [{ templateCode: item.templateCode }, { templateCode: item.catalogId }] },
        include: { versions: { orderBy: { createdAt: 'desc' }, take: 1 } },
      });
    } catch {
      // ignore if DB not connected
    }

    return {
      ...item,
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
    const fileName = `template_${item.templateCode}_v1.0.docx`;
    const stored = await StorageService.writeFile(`templates/${item.templateCode}/${fileName}`, docxBuffer);
    const mappings = this.inferFieldMappings(item);

    if (existing) {
      await prisma.templateVersion.create({
        data: {
          templateId: existing.id,
          versionNumber: 'v1.0',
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
        currentVersion: 'v1.0',
        isActive: true,
        isSystemDefault: item.isGlobal,
        createdById: userId,
        versions: {
          create: {
            versionNumber: 'v1.0',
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
    const catalog = this.loadCatalog();
    const normalized = idOrCode.trim().toUpperCase();
    const item = catalog.items.find(
      (i) =>
        i.catalogId.toUpperCase() === normalized ||
        i.templateCode.toUpperCase() === normalized ||
        String(i.number) === idOrCode.trim()
    );

    if (!item) {
      throw AppError.notFound(`Catalog automation '${idOrCode}' not found.`, 'AUTOMATION_NOT_FOUND');
    }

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

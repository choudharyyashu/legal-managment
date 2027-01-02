/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Auto Draft Trigger Service (Phase 4)
 * Orchestrates event-driven legal document generation across Personal Injury workflows.
 */

import { prisma } from '../../../config/database.js';
import { createAuditLog } from '../../../utils/auditLogger.js';
import { MatterService } from '../../matters/matter.service.js';
import { AuthenticatedUser } from '../../auth/auth.types.js';
import { TaskService } from '../../tasks/task.service.js';
import { DraftService } from '../drafts/draft.service.js';
import { AutomationCatalogService } from '../catalog/automation-catalog.service.js';
import { CatalogEventRegistry } from './catalog-event-registry.js';
import { PIWorkflowAutomationService } from '../../personal-injury/pi.workflow.js';
import {
  DOCUMENT_EVENT,
  DocumentEventType,
  AccidentSavedPayload,
  ProviderAddedPayload,
  MissingRecordsPayload,
  DemandReadyPayload,
  AutoDraftTriggerResult,
  ConsultationBookedPayload,
  ConsultationRescheduledPayload,
  ProspectSavedPayload,
  ConflictSearchCompletedPayload,
  MatterCreatedFromIntakePayload,
  EvictionClosureReviewedPayload,
  LienPayoffPayload,
  LienPaidPayload,
} from './event.types.js';
import { DocumentEventBus, DomainEventContext } from './event-bus.js';
import { DOCUMENTS_START, DocumentsStartPayload, TASK_ADDED } from './catalog-record-triggers.js';
import { documentsNamedByTask } from './catalog-start-rules.js';
import { addDays, firmDate, firmDateIn, firmDay, firmMoment } from '../../../utils/firm-time.js';
import { isSamePerson } from '../../intakes/same-person.js';

export class AutoDraftService {
  /**
   * Concurrency Serialization Mutex: Tracks active in-flight document generations
   * Scoped to: matterId + demandPackageId + templateCode
   * Prevents TOCTOU race conditions between simultaneous concurrent requests.
   */
  private static inFlightOperations = new Map<string, Promise<AutoDraftTriggerResult>>();

  /**
   * Initialize event subscribers on application start.
   */
  static initSubscriptions(): void {
    DocumentEventBus.subscribe<DocumentsStartPayload>(DOCUMENTS_START, (payload, context) =>
      AutoDraftService.startDocuments(payload, context.user)
    );
    DocumentEventBus.subscribe<{ matterId: string; title: string }>(TASK_ADDED, (payload, context) => {
      const named = documentsNamedByTask(payload.title, AutomationCatalogService.loadCatalog().items);
      return AutoDraftService.startDocuments(
        { matterId: payload.matterId, starts: named.map((i) => ({ catalogId: i.catalogId, repeat: true })) },
        context.user
      );
    });

    DocumentEventBus.subscribe<AccidentSavedPayload>(
      DOCUMENT_EVENT.PI_ACCIDENT_SAVED,
      async (payload, context) => {
        await AutoDraftService.handleAccidentSaved(payload, context.user, {
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
        });
      }
    );

    DocumentEventBus.subscribe<ProviderAddedPayload>(
      DOCUMENT_EVENT.PI_PROVIDER_ADDED,
      async (payload, context) => {
        await AutoDraftService.handleProviderAdded(payload, context.user, {
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
        });
      }
    );

    DocumentEventBus.subscribe<MissingRecordsPayload>(
      DOCUMENT_EVENT.PI_MISSING_RECORDS,
      async (payload, context) => {
        await AutoDraftService.handleMissingRecords(payload, context.user, {
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
        });
      }
    );

    DocumentEventBus.subscribe<DemandReadyPayload>(
      DOCUMENT_EVENT.PI_DEMAND_READY,
      async (payload, context) => {
        await AutoDraftService.handleDemandReady(payload, context.user, {
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
        });
      }
    );

    // Phase 3.A: Core Intake & Priority 4 Event Subscriptions
    DocumentEventBus.subscribe<ConsultationBookedPayload>(
      DOCUMENT_EVENT.INTAKE_CONSULTATION_BOOKED,
      async (payload, context) => {
        try {
          const res = await AutoDraftService.handleConsultationBooked(payload, context.user, {
            ipAddress: context.ipAddress,
            userAgent: context.userAgent,
          });
          if (res.errors.length) console.error('[AutoDraftService] ConsultationBooked errors:', res.errors);
          if (res.skipped.length) console.log('[AutoDraftService] ConsultationBooked skipped:', res.skipped);
          if (res.draftsCreated.length) console.log('[AutoDraftService] ConsultationBooked drafts:', res.draftsCreated.map((d) => d.draftCode));
        } catch (e: any) {
          console.error('[AutoDraftService] ConsultationBooked exception:', e);
        }
      }
    );

    DocumentEventBus.subscribe<ConsultationRescheduledPayload>(
      DOCUMENT_EVENT.INTAKE_CONSULTATION_RESCHEDULED,
      async (payload, context) => {
        try {
          const res = await AutoDraftService.handleConsultationRescheduled(payload, context.user, {
            ipAddress: context.ipAddress,
            userAgent: context.userAgent,
          });
          if (res.errors.length) console.error('[AutoDraftService] ConsultationRescheduled errors:', res.errors);
          if (res.skipped.length) console.log('[AutoDraftService] ConsultationRescheduled skipped:', res.skipped);
          if (res.draftsCreated.length) console.log('[AutoDraftService] ConsultationRescheduled drafts:', res.draftsCreated.map((d) => d.draftCode));
        } catch (e: any) {
          console.error('[AutoDraftService] ConsultationRescheduled exception:', e);
        }
      }
    );

    DocumentEventBus.subscribe<ProspectSavedPayload>(
      DOCUMENT_EVENT.INTAKE_PROSPECT_SAVED,
      async (payload, context) => {
        try {
          const res = await AutoDraftService.handleProspectSaved(payload, context.user, {
            ipAddress: context.ipAddress,
            userAgent: context.userAgent,
          });
          if (res.errors.length) console.error('[AutoDraftService] ProspectSaved errors:', res.errors);
          if (res.skipped.length) console.log('[AutoDraftService] ProspectSaved skipped:', res.skipped);
          if (res.draftsCreated.length) console.log('[AutoDraftService] ProspectSaved drafts:', res.draftsCreated.map((d) => d.draftCode));
        } catch (e: any) {
          console.error('[AutoDraftService] ProspectSaved exception:', e);
        }
      }
    );

    DocumentEventBus.subscribe<ConflictSearchCompletedPayload>(
      DOCUMENT_EVENT.INTAKE_CONFLICT_SEARCH_COMPLETED,
      async (payload, context) => {
        try {
          const res = await AutoDraftService.handleConflictSearchCompleted(payload, context.user, {
            ipAddress: context.ipAddress,
            userAgent: context.userAgent,
          });
          if (res.errors.length) console.error('[AutoDraftService] ConflictSearchCompleted errors:', res.errors);
          if (res.skipped.length) console.log('[AutoDraftService] ConflictSearchCompleted skipped:', res.skipped);
          if (res.draftsCreated.length) console.log('[AutoDraftService] ConflictSearchCompleted drafts:', res.draftsCreated.map((d) => d.draftCode));
        } catch (e: any) {
          console.error('[AutoDraftService] ConflictSearchCompleted exception:', e);
        }
      }
    );

    DocumentEventBus.subscribe<MatterCreatedFromIntakePayload>(
      DOCUMENT_EVENT.MATTER_CREATED_FROM_INTAKE,
      async (payload, context) => {
        try {
          const res = await AutoDraftService.handleMatterCreatedFromIntake(payload, context.user, {
            ipAddress: context.ipAddress,
            userAgent: context.userAgent,
          });
          if (res.errors.length) console.error('[AutoDraftService] MatterCreatedFromIntake errors:', res.errors);
          if (res.skipped.length) console.log('[AutoDraftService] MatterCreatedFromIntake skipped:', res.skipped);
          if (res.draftsCreated.length) console.log('[AutoDraftService] MatterCreatedFromIntake drafts:', res.draftsCreated.map((d) => d.draftCode));
        } catch (e: any) {
          console.error('[AutoDraftService] MatterCreatedFromIntake exception:', e);
        }
      }
    );

    DocumentEventBus.subscribe<EvictionClosureReviewedPayload>(
      DOCUMENT_EVENT.EVICTION_CLOSURE_REVIEWED,
      async (payload, context) => {
        try {
          const res = await AutoDraftService.handleEvictionClosureReviewed(payload, context.user, {
            ipAddress: context.ipAddress,
            userAgent: context.userAgent,
          });
          if (res.errors.length) console.error('[AutoDraftService] EvictionClosureReviewed errors:', res.errors);
          if (res.skipped.length) console.log('[AutoDraftService] EvictionClosureReviewed skipped:', res.skipped);
          if (res.draftsCreated.length) console.log('[AutoDraftService] EvictionClosureReviewed drafts:', res.draftsCreated.map((d) => d.draftCode));
        } catch (e: any) {
          console.error('[AutoDraftService] EvictionClosureReviewed exception:', e);
        }
      }
    );

    // Personal Injury: Genuine CAT-140 Lien Payoff Confirmation Request
    DocumentEventBus.subscribe<LienPayoffPayload>(
      DOCUMENT_EVENT.PI_LIEN_PAYOFF_RECORDED,
      async (payload, context) => {
        try {
          const res = await AutoDraftService.handleLienPayoffRecorded(payload, context.user, {
            ipAddress: context.ipAddress,
            userAgent: context.userAgent,
          });
          if (res.errors.length) console.error('[AutoDraftService] LienPayoffRecorded errors:', res.errors);
          if (res.skipped.length) console.log('[AutoDraftService] LienPayoffRecorded skipped:', res.skipped);
          if (res.draftsCreated.length) console.log('[AutoDraftService] LienPayoffRecorded drafts:', res.draftsCreated.map((d) => d.draftCode));
        } catch (e: any) {
          console.error('[AutoDraftService] LienPayoffRecorded exception:', e);
        }
      }
    );

    DocumentEventBus.subscribe<LienPaidPayload>(DOCUMENT_EVENT.PI_LIEN_PAID, async (payload, context) => {
      const res = await AutoDraftService.handleLienPaid(payload, context.user, {
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      });
      if (res.errors.length) console.error('[AutoDraftService] LienPaid errors:', res.errors);
    });

    // Universal Catalog Subscriptions: Wire all 300 Document Automation Catalog triggers
    const catalogDefinitions = CatalogEventRegistry.getAllCatalogEventDefinitions();
    for (const def of catalogDefinitions) {
      DocumentEventBus.subscribe<{ matterId: string; customOverrides?: Record<string, any>; [key: string]: any }>(
        def.eventKey,
        async (payload, context) => {
          try {
            if (!payload?.matterId) return;
            const res = await AutoDraftService.handleCatalogEvent(
              def.eventKey,
              payload,
              context.user,
              { ipAddress: context.ipAddress, userAgent: context.userAgent }
            );
            if (res.errors.length) {
              console.error(`[AutoDraftService] ${def.eventKey} errors:`, res.errors);
            }
            if (res.draftsCreated.length) {
              console.log(
                `[AutoDraftService] ${def.eventKey} drafts:`,
                res.draftsCreated.map((d) => d.draftCode)
              );
            }
          } catch (e: any) {
            console.error(`[AutoDraftService] ${def.eventKey} exception:`, e);
          }
        }
      );
    }
  }

  /** Starts documents one after the other, so one save does not make many files at the same moment. */
  static async startDocuments(payload: DocumentsStartPayload, user: AuthenticatedUser): Promise<void> {
    for (const { catalogId, repeat } of payload.starts) {
      const result = await this.handleCatalogEvent(catalogId, { matterId: payload.matterId, automatic: { repeat } }, user);
      if (result.errors.length) console.error(`[AutoDraftService] ${catalogId} was not drafted:`, result.errors);
    }
  }

  /**
   * The draft that makes an automatic start needless. An open one always does, also when its data is out of date: staff
   * refresh it. A finished or rejected one does too, unless the fact can happen again on a matter.
   */
  private static earlierDraft(matterId: string, templateCode: string, repeat: boolean) {
    return prisma.documentDraft.findFirst({
      where: {
        matterId,
        template: { templateCode },
        ...(repeat ? { status: { in: ['Draft', 'Under Review'] } } : {}),
      },
      select: { draftCode: true },
    });
  }

  /**
   * Helper: Resolves an active DocumentTemplate by prioritized codes or semantic search.
   */
  private static async findTemplate(
    preferredCodes: string[],
    keyword: string
  ): Promise<any | null> {
    // 1. Try exact code matches
    for (const code of preferredCodes) {
      const template = await prisma.documentTemplate.findFirst({
        where: {
          OR: [{ templateCode: code }, { templateCode: { contains: code } }],
          isActive: true,
        },
        include: {
          versions: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: { fieldMappings: true },
          },
        },
      });
      if (template && template.versions.length > 0) return template;
    }

    // 2. Fallback to keyword matching within category or templateName
    const fallback = await prisma.documentTemplate.findFirst({
      where: {
        isActive: true,
        OR: [
          { templateName: { contains: keyword } },
          { description: { contains: keyword } },
        ],
      },
      include: {
        versions: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: { fieldMappings: true },
        },
      },
    });

    return fallback && fallback.versions.length > 0 ? fallback : null;
  }

  /**
   * Helper: Verifies that the matter exists and is within the Personal Injury practice area.
   */
  private static async verifyPIMatter(matterId: string, user: AuthenticatedUser): Promise<any> {
    try {
      // Single query tree replaces the previous double lookup (formatted matter + second full include)
      // while still enforcing the Utah RPC 1.10 Ethical Wall check.
      const fullMatter = await prisma.matter.findFirst({
        where: { OR: [{ id: matterId }, { matterNumber: matterId }] },
        include: {
          practiceArea: true,
          client: true,
          responsibleAttorney: true,
          staffAssignments: { select: { userId: true } },
        },
      });

      if (!fullMatter) return null;
      if (!MatterService.isUserAuthorizedForMatter(fullMatter, user)) return null;

      return fullMatter;
    } catch {
      return null;
    }
  }

  /**
   * Helper: Automatically assigns an attorney review task upon auto-draft generation.
   * Ensures Utah RPC 1.1, 1.3 ethical diligence so no draft is issued unreviewed.
   * Enforces retry-safe idempotency so duplicate events do not create duplicate tasks.
   */
  public static async createDraftReviewTask(
    matter: any,
    draft: any,
    templateName: string,
    user: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<any> {
    try {
      // 1. Idempotency Check: Do not create duplicate open review task for the same draftCode
      const existingTask = await prisma.task.findFirst({
        where: {
          matterId: matter.id,
          status: { not: 'Completed' },
          OR: [
            { description: { contains: `[IDEMPOTENCY_KEY: DRAFT_REVIEW_${draft.draftCode}]` } },
            { description: { contains: draft.draftCode } },
            { title: `Review Document Draft: ${draft.title}` },
          ],
        },
      });

      if (existingTask) {
        return { task: existingTask, isDuplicate: true };
      }

      const assigneeId = matter.responsibleAttorneyId || user.id;
      const dueDate = firmDateIn(2);

      const created = await TaskService.createTask(
        {
          matterId: matter.id,
          assignedToUserId: assigneeId,
          title: `Review Document Draft: ${draft.title}`,
          description: `Auto-generated draft '${draft.draftCode}' (${templateName}) requires attorney review and approval prior to transmission. [IDEMPOTENCY_KEY: DRAFT_REVIEW_${draft.draftCode}]`,
          dueDate: dueDate.toISOString().split('T')[0],
          priority: 'High',
          reminderSetting: '1 day prior',
        },
        {
          userId: user.id,
          userRole: user.role,
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
        }
      );
      return { task: created, isDuplicate: false };
    } catch (err: any) {
      console.warn(`[AutoDraft] Could not create review task for draft ${draft.draftCode}:`, err.message);
      return null;
    }
  }

  /**
   * EVENT 1: PI Client & Accident Record Saved
   * Target Document: 096 ("Liability insurer letter of representation")
   */
  static async handleAccidentSaved(
    payload: AccidentSavedPayload,
    user: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<AutoDraftTriggerResult> {
    const result: AutoDraftTriggerResult = {
      success: true,
      event: DOCUMENT_EVENT.PI_ACCIDENT_SAVED,
      matterId: payload.matterId,
      draftsCreated: [],
      skipped: [],
      errors: [],
    };

    try {
      const matter = await this.verifyPIMatter(payload.matterId, user);
      if (!matter) {
        result.skipped.push({ reason: `Matter '${payload.matterId}' not found or access restricted.` });
        return result;
      }

      // Check practice area
      const isPI =
        matter.practiceArea?.code === 'PI' ||
        matter.practiceArea?.name?.toLowerCase().includes('personal injury') ||
        matter.title?.toLowerCase().includes('pi') ||
        matter.matterNumber?.startsWith('PI-');

      if (!isPI) {
        result.skipped.push({
          reason: `Matter '${matter.matterNumber}' practice area is '${matter.practiceArea?.name || 'General'}', not Personal Injury.`,
        });
        return result;
      }

      // Find template for Document 096
      const template = await this.findTemplate(
        ['CAT-096', 'UT-PI-REP-096', 'TPL-PI-096', 'UT-PI-096', '096'],
        'Representation'
      );

      if (!template) {
        result.skipped.push({
          templateCode: '096',
          reason: 'Template for Liability Insurer Letter of Representation (096) is unavailable or has no active version.',
        });
        return result;
      }

      // Idempotency check: Do not re-trigger representation letter if already created
      // Scoped to matterId + templateId + insuranceCompany to support multiple insurers per Matter
      const draftTitle = `Representation Letter - ${payload.insuranceCompany || 'Adverse Insurer'}`;
      const existingDraft = await prisma.documentDraft.findFirst({
        where: {
          matterId: matter.id,
          templateId: template.id,
          ...(payload.insuranceCompany
            ? { title: { contains: payload.insuranceCompany } }
            : {}),
        },
      });

      if (existingDraft) {
        result.skipped.push({
          templateCode: template.templateCode,
          reason: `Draft '${existingDraft.draftCode}' already exists for this matter and insurer '${payload.insuranceCompany || 'Adverse Insurer'}' (Idempotent trigger).`,
        });
        return result;
      }

      // Populate custom overrides from accident details
      const customOverrides: Record<string, any> = {
        accident_date: payload.incidentDate,
        incident_date: payload.incidentDate,
        accident_type: payload.accidentType,
        incident_location: payload.incidentLocation,
        police_agency: payload.policeAgency,
        report_number: payload.reportNumber,
        insurance_company: payload.insuranceCompany,
        claim_number: payload.claimNumber,
        adjuster_name: payload.adjusterName,
        event_notes: `Auto-generated on PI accident save event. Police Report: ${payload.reportNumber || 'Pending'}`,
        ...payload.customOverrides,
      };

      // Generate Draft (allowIncomplete: true ensures draft is saved even if some fields are missing)
      const draft = await DraftService.generateDraft(
        {
          matterId: matter.id,
          templateId: template.id,
          title: draftTitle,
          allowIncomplete: true,
          customOverrides,
        },
        user,
        context
      );

      result.draftsCreated.push({
        id: draft.id,
        draftCode: draft.draftCode,
        templateCode: template.templateCode,
        templateName: template.templateName,
        title: draft.title,
        missingFieldsCount: draft.missingFieldsFlags.length,
        filePath: draft.docxStorageKey || '',
      });

      // Assign attorney review task
      await this.createDraftReviewTask(matter, draft, template.templateName, user, context);

      await createAuditLog({
        userId: user.id,
        action: 'CREATE',
        resourceType: 'document_drafts',
        resourceId: draft.id,
        details: {
          event: DOCUMENT_EVENT.PI_ACCIDENT_SAVED,
          matterId: matter.id,
          draftCode: draft.draftCode,
          templateCode: template.templateCode,
        },
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      });
    } catch (err: any) {
      result.success = false;
      result.errors.push(err.message || String(err));
    }

    return result;
  }

  /**
   * EVENT 2: Treating Medical Provider Linked to PI Matter
   * Target Documents:
   *   - 113: "Medical Records Request Letter"
   *   - 112: "Medical Authorization Letter" (if requested or default)
   */
  static async handleProviderAdded(
    payload: ProviderAddedPayload,
    user: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<AutoDraftTriggerResult> {
    return this.once(`provider:${payload.matterId}:${payload.providerName}`, () =>
      this.draftForProvider(payload, user, context)
    );
  }

  /** Saving a record both publishes its event and drafts directly; the second call joins the first, so one letter is made. */
  private static async once(
    key: string,
    work: () => Promise<AutoDraftTriggerResult>
  ): Promise<AutoDraftTriggerResult> {
    const running = this.inFlightOperations.get(key);
    if (running) return running;
    const operation = work().finally(() => this.inFlightOperations.delete(key));
    this.inFlightOperations.set(key, operation);
    return operation;
  }

  private static async draftForProvider(
    payload: ProviderAddedPayload,
    user: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<AutoDraftTriggerResult> {
    const result: AutoDraftTriggerResult = {
      success: true,
      event: DOCUMENT_EVENT.PI_PROVIDER_ADDED,
      matterId: payload.matterId,
      draftsCreated: [],
      skipped: [],
      errors: [],
    };

    try {
      const matter = await this.verifyPIMatter(payload.matterId, user);
      if (!matter) {
        result.skipped.push({ reason: `Matter '${payload.matterId}' not found or access restricted.` });
        return result;
      }

      // Check practice area
      const isPI =
        matter.practiceArea?.code === 'PI' ||
        matter.practiceArea?.name?.toLowerCase().includes('personal injury') ||
        matter.title?.toLowerCase().includes('pi') ||
        matter.matterNumber?.startsWith('PI-');

      if (!isPI) {
        result.skipped.push({
          reason: `Matter '${matter.matterNumber}' practice area is '${matter.practiceArea?.name || 'General'}', not Personal Injury.`,
        });
        return result;
      }

      // Document 113: Medical Records Request Letter
      if (payload.requestRecords !== false) {
        const template113 = await this.findTemplate(
          ['CAT-113', 'UT-PI-MED-113', 'TPL-PI-113', 'UT-PI-113', '113'],
          'Records Request'
        );

        if (!template113) {
          result.skipped.push({
            templateCode: '113',
            reason: 'Template for Medical Records Request (113) is unavailable or has no active version.',
          });
        } else {
          // Idempotency: check if request already exists for this provider
          const existingDraft113 = await prisma.documentDraft.findFirst({
            where: {
              matterId: matter.id,
              templateId: template113.id,
              title: { contains: payload.providerName },
            },
          });

          if (existingDraft113) {
            result.skipped.push({
              templateCode: template113.templateCode,
              reason: `Records request draft '${existingDraft113.draftCode}' already exists for '${payload.providerName}'.`,
            });
          } else {
            const draft113 = await DraftService.generateDraft(
              {
                matterId: matter.id,
                templateId: template113.id,
                title: `Medical Records Request - ${payload.providerName}`,
                allowIncomplete: true,
                customOverrides: {
                  provider_name: payload.providerName,
                  facility_address: payload.facilityAddress,
                  'MedicalProvider.Name': payload.providerName,
                  'MedicalProvider.name': payload.providerName,
                  'MedicalProvider.Address': payload.facilityAddress,
                  'MedicalProvider.address': payload.facilityAddress,
                  provider_phone: payload.phone,
                  provider_fax: payload.fax,
                  dates_of_service: payload.treatmentDates,
                  ...payload.customOverrides,
                },
              },
              user,
              context
            );

            result.draftsCreated.push({
              id: draft113.id,
              draftCode: draft113.draftCode,
              templateCode: template113.templateCode,
              templateName: template113.templateName,
              title: draft113.title,
              missingFieldsCount: draft113.missingFieldsFlags.length,
              filePath: draft113.docxStorageKey || '',
            });

            // Assign attorney review task
            await this.createDraftReviewTask(matter, draft113, template113.templateName, user, context);
          }
        }
      }

      // Document 112: Medical Authorization Letter
      if (payload.requestAuthorization !== false) {
        const template112 = await this.findTemplate(
          ['CAT-112', 'UT-PI-MED-112', 'TPL-PI-112', 'UT-PI-112', '112'],
          'Authorization'
        );

        if (!template112) {
          result.skipped.push({
            templateCode: '112',
            reason: 'Template for Medical Authorization (112) is unavailable or has no active version.',
          });
        } else {
          const existingDraft112 = await prisma.documentDraft.findFirst({
            where: {
              matterId: matter.id,
              templateId: template112.id,
              title: { contains: payload.providerName },
            },
          });

          if (existingDraft112) {
            result.skipped.push({
              templateCode: template112.templateCode,
              reason: `Medical authorization draft '${existingDraft112.draftCode}' already exists for '${payload.providerName}'.`,
            });
          } else {
            const draft112 = await DraftService.generateDraft(
              {
                matterId: matter.id,
                templateId: template112.id,
                title: `Medical Authorization - ${payload.providerName}`,
                allowIncomplete: true,
                customOverrides: {
                  provider_name: payload.providerName,
                  facility_address: payload.facilityAddress,
                  'MedicalProvider.Name': payload.providerName,
                  'MedicalProvider.name': payload.providerName,
                  'MedicalProvider.Address': payload.facilityAddress,
                  'MedicalProvider.address': payload.facilityAddress,
                  ...payload.customOverrides,
                },
              },
              user,
              context
            );

            result.draftsCreated.push({
              id: draft112.id,
              draftCode: draft112.draftCode,
              templateCode: template112.templateCode,
              templateName: template112.templateName,
              title: draft112.title,
              missingFieldsCount: draft112.missingFieldsFlags.length,
              filePath: draft112.docxStorageKey || '',
            });

            // Assign attorney review task
            await this.createDraftReviewTask(matter, draft112, template112.templateName, user, context);
          }
        }
      }
    } catch (err: any) {
      result.success = false;
      result.errors.push(err.message || String(err));
    }

    return result;
  }

  /**
   * EVENT 3: Received Medical Records Packet Marked Incomplete or Deficient
   * Target Document: 116 ("Incomplete medical records follow-up")
   * IMPORTANT CATALOG CORRECTION:
   * Client Catalog ID 115 is "Imaging and diagnostic study request".
   * Client Catalog ID 116 is "Incomplete medical records follow-up".
   * Never map ID 116 to template code 115.
   */
  static async handleMissingRecords(
    payload: MissingRecordsPayload,
    user: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<AutoDraftTriggerResult> {
    return this.once(`records:${payload.matterId}:${payload.providerName}:${payload.followUpNotes || ''}`, () =>
      this.draftForMissingRecords(payload, user, context)
    );
  }

  private static async draftForMissingRecords(
    payload: MissingRecordsPayload,
    user: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<AutoDraftTriggerResult> {
    const result: AutoDraftTriggerResult = {
      success: true,
      event: DOCUMENT_EVENT.PI_MISSING_RECORDS,
      matterId: payload.matterId,
      draftsCreated: [],
      skipped: [],
      errors: [],
    };

    try {
      const matter = await this.verifyPIMatter(payload.matterId, user);
      if (!matter) {
        result.skipped.push({ reason: `Matter '${payload.matterId}' not found or access restricted.` });
        return result;
      }

      // Find template for Document 116 (Incomplete medical records follow-up)
      const template116 = await this.findTemplate(
        ['CAT-116', 'UT-PI-DEF-116', 'TPL-PI-116', 'UT-PI-116', '116'],
        'Incomplete'
      );

      if (!template116) {
        result.skipped.push({
          templateCode: '116',
          reason: 'Template for Incomplete Medical Records Follow-up (116) is unavailable or has no active version.',
        });
        return result;
      }

      // Idempotency check: Don't create duplicate follow-up letter for the same deficiency on the same day
      const deficiencyKey = payload.followUpNotes ? payload.followUpNotes.trim().slice(0, 30) : null;
      const existingDraft116 = await prisma.documentDraft.findFirst({
        where: {
          matterId: matter.id,
          templateId: template116.id,
          AND: [
            { title: { contains: payload.providerName } },
            ...(deficiencyKey
              ? [{ title: { contains: deficiencyKey } }]
              : [{ createdAt: { gte: firmMoment(firmDay()) } }]),
          ],
        },
      });

      if (existingDraft116) {
        result.skipped.push({
          templateCode: template116.templateCode,
          reason: `Incomplete records follow-up draft '${existingDraft116.draftCode}' already exists for '${payload.providerName}' and this deficiency (Idempotent trigger).`,
        });
        return result;
      }

      const draftTitle = deficiencyKey
        ? `Incomplete Records Follow-up - ${payload.providerName} (${deficiencyKey})`
        : `Incomplete Records Follow-up - ${payload.providerName}`;

      const draft116 = await DraftService.generateDraft(
        {
          matterId: matter.id,
          templateId: template116.id,
          title: draftTitle,
          allowIncomplete: true,
          customOverrides: {
            provider_name: payload.providerName,
            initial_request_date: payload.requestDate,
            days_overdue: payload.daysOverdue,
            missing_records_summary: (payload.outstandingRecords || []).join('\n') || undefined,
            follow_up_notes: payload.followUpNotes,
            ...payload.customOverrides,
          },
        },
        user,
        context
      );

      result.draftsCreated.push({
        id: draft116.id,
        draftCode: draft116.draftCode,
        templateCode: template116.templateCode,
        templateName: template116.templateName,
        title: draft116.title,
        missingFieldsCount: draft116.missingFieldsFlags.length,
        filePath: draft116.docxStorageKey || '',
      });

      // Assign attorney review task
      await this.createDraftReviewTask(matter, draft116, template116.templateName, user, context);
    } catch (err: any) {
      result.success = false;
      result.errors.push(err.message || String(err));
    }

    return result;
  }

  /**
   * EVENT 4: PI Demand Package / Demand Ready Event
   * Target Document: 140 ("Personal Injury Settlement Demand Letter")
   * Canonical Code: UT-PI-DEM-140 / PI-DOC-005
   * Idempotency Scoped: matterId + demandPackageId + templateCode (140)
   * Guaranteed concurrency serialization via inFlightOperations mutex.
   */
  static async handleDemandReady(
    payload: DemandReadyPayload,
    user: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<AutoDraftTriggerResult> {
    const idempotencyKey = `${payload.matterId}:${payload.demandPackageId || 'default'}:140`;

    // 1. Concurrency Check: If an identical generation is currently executing, attach to active promise
    if (this.inFlightOperations.has(idempotencyKey)) {
      return await this.inFlightOperations.get(idempotencyKey)!;
    }

    // 2. Wrap execution in active operation promise to serialize concurrent requests
    const executionPromise = (async () => {
      try {
        return await this.executeDemandReady(payload, user, context);
      } finally {
        this.inFlightOperations.delete(idempotencyKey);
      }
    })();

    this.inFlightOperations.set(idempotencyKey, executionPromise);
    return await executionPromise;
  }

  private static async executeDemandReady(
    payload: DemandReadyPayload,
    user: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<AutoDraftTriggerResult> {
    const result: AutoDraftTriggerResult = {
      success: true,
      event: DOCUMENT_EVENT.PI_DEMAND_READY,
      matterId: payload.matterId,
      draftsCreated: [],
      skipped: [],
      errors: [],
    };

    try {
      const matter = await this.verifyPIMatter(payload.matterId, user);
      if (!matter) {
        result.skipped.push({ reason: `Matter '${payload.matterId}' not found or access restricted.` });
        return result;
      }

      // Check practice area
      const isPI =
        matter.practiceArea?.code === 'PI' ||
        matter.practiceArea?.name?.toLowerCase().includes('personal injury') ||
        matter.title?.toLowerCase().includes('pi') ||
        matter.matterNumber?.startsWith('PI-');

      if (!isPI) {
        result.skipped.push({
          reason: `Matter '${matter.matterNumber}' practice area is '${matter.practiceArea?.name || 'General'}', not Personal Injury.`,
        });
        return result;
      }

      // Find template for Settlement Demand Package (CAT-130 / CAT-131, backward compatible with UT-PI-DEM-140)
      const template140 = await this.findTemplate(
        ['CAT-130', 'CAT-131', 'UT-PI-DEM-140', 'PI-DOC-005', 'TPL-PI-140', 'UT-PI-140', '130', '140'],
        'Demand'
      );

      if (!template140) {
        result.skipped.push({
          templateCode: 'CAT-130',
          reason: 'Template for Settlement Demand Package (CAT-130 / CAT-131) is unavailable or has no active version.',
        });
        return result;
      }

      // Database-backed idempotency check (Does NOT rely only on document titles)
      let existingDraft140: any = null;

      if (payload.demandPackageId) {
        // 1. Direct relational check via PIDemandPackage metadata
        try {
          const pkg = await (prisma as any).pIDemandPackage.findUnique({
            where: { id: payload.demandPackageId },
            select: { id: true, checklistState: true, draftDocumentId: true },
          });

          const linkedDraftId = pkg?.checklistState?.autoDraftId || pkg?.draftDocumentId;
          if (linkedDraftId) {
            existingDraft140 = await prisma.documentDraft.findUnique({
              where: { id: linkedDraftId },
            });
          }
        } catch {}
      }

      // 2. Scoped query fallback (matterId + templateId + demandPackageId)
      if (!existingDraft140) {
        existingDraft140 = await prisma.documentDraft.findFirst({
          where: {
            matterId: matter.id,
            templateId: template140.id,
            ...(payload.demandPackageId
              ? { title: { contains: payload.demandPackageId } }
              : { title: { contains: 'Settlement Demand' } }),
          },
        });
      }

      if (existingDraft140) {
        result.skipped.push({
          templateCode: template140.templateCode,
          reason: `Settlement demand draft '${existingDraft140.draftCode}' already exists for this demand package (Idempotent trigger).`,
        });
        return result;
      }

      // Populate custom overrides from demand payload
      const customOverrides: Record<string, any> = {
        demand_package_id: payload.demandPackageId,
        settlement_demand_id: payload.settlementDemandId,
        insurance_claim_id: payload.insuranceClaimId,
        demand_title: payload.demandTitle || 'Settlement Demand Letter',
        demand_amount: payload.demandAmount,
        policy_limit: payload.policyLimit,
        recipient_carrier: payload.recipientCarrier,
        claim_number: payload.claimNumber,
        deadline_date: payload.deadlineDate,
        total_specials: payload.totalSpecialDamages,
        total_generals: payload.totalGeneralDamages,
        ...payload.customOverrides,
      };

      const draftTitle = payload.demandPackageId
        ? `${payload.demandTitle || 'Settlement Demand Letter'} - [Pkg: ${payload.demandPackageId}]`
        : payload.demandTitle
        ? payload.demandTitle
        : `Settlement Demand Letter - ${payload.recipientCarrier || 'Adverse Carrier'}`;

      const draft140 = await DraftService.generateDraft(
        {
          matterId: matter.id,
          templateId: template140.id,
          title: draftTitle,
          allowIncomplete: true,
          customOverrides,
        },
        user,
        context
      );

      result.draftsCreated.push({
        id: draft140.id,
        draftCode: draft140.draftCode,
        templateCode: template140.templateCode,
        templateName: template140.templateName,
        title: draft140.title,
        missingFieldsCount: draft140.missingFieldsFlags.length,
        filePath: draft140.docxStorageKey || '',
      });

      // Link the generated draft directly to the PIDemandPackage record in database
      if (payload.demandPackageId) {
        try {
          const currentPkg = await (prisma as any).pIDemandPackage.findUnique({
            where: { id: payload.demandPackageId },
          });
          const currentState = (currentPkg?.checklistState as Record<string, any>) || {};

          await (prisma as any).pIDemandPackage.update({
            where: { id: payload.demandPackageId },
            data: {
              checklistState: {
                ...currentState,
                autoDraftId: draft140.id,
                autoDraftCode: draft140.draftCode,
                generatedAt: new Date().toISOString(),
              },
            },
          });
        } catch (dbErr: any) {
          console.warn('[AutoDraft] Could not link draft to demandPackage checklistState:', dbErr.message);
        }
      }

      // Assign attorney review task
      await this.createDraftReviewTask(matter, draft140, template140.templateName, user, context);

      // Create dedicated demand review task for responsible attorney (Sub-Stage E)
      if (payload.demandPackageId) {
        try {
          const pkg = await (prisma as any).pIDemandPackage.findUnique({
            where: { id: payload.demandPackageId },
          });
          if (pkg) {
            await PIWorkflowAutomationService.onDemandDraftReady(matter, pkg, user, context);
          }
        } catch (demandTaskErr: any) {
          console.warn('[AutoDraft] Could not create demand review task:', demandTaskErr.message);
        }
      }

      await createAuditLog({
        userId: user.id,
        action: 'CREATE',
        resourceType: 'document_drafts',
        resourceId: draft140.id,
        details: {
          event: DOCUMENT_EVENT.PI_DEMAND_READY,
          matterId: matter.id,
          draftCode: draft140.draftCode,
          templateCode: template140.templateCode,
          demandPackageId: payload.demandPackageId,
        },
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      });
    } catch (err: any) {
      result.success = false;
      result.errors.push(err.message || String(err));
    }

    return result;
  }

  /** EVENT: a settlement paid a lien (CAT-146). One letter per payment, found again by its trust transaction. */
  static async handleLienPaid(
    payload: LienPaidPayload,
    user: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string } = {}
  ): Promise<AutoDraftTriggerResult> {
    const result: AutoDraftTriggerResult = {
      success: true,
      event: DOCUMENT_EVENT.PI_LIEN_PAID,
      matterId: payload.matterId,
      draftsCreated: [],
      skipped: [],
      errors: [],
    };
    try {
      const matter = await this.verifyPIMatter(payload.matterId, user);
      const template = matter && (await this.findTemplate(['CAT-146'], 'Lien payment cover letter'));
      if (!matter || !template) {
        result.skipped.push({ templateCode: 'CAT-146', reason: matter ? 'Template CAT-146 is unavailable.' : 'Matter not found or access restricted.' });
        return result;
      }
      const [lien, payment] = await Promise.all([
        prisma.pILien.findUnique({ where: { id: payload.lienId } }),
        prisma.trustTransaction.findUnique({ where: { id: payload.trustTransactionId } }),
      ]);
      const reference = payment?.sourceReference;
      const title = `Lien payment and receipt request - ${payload.payeeName}${reference ? ` (${reference})` : ''}`;
      const existing = await prisma.documentDraft.findFirst({
        where: { matterId: matter.id, templateId: template.id, title, status: { not: 'Archived' } },
      });
      if (existing) {
        result.skipped.push({ templateCode: 'CAT-146', reason: `Draft '${existing.draftCode}' already covers this payment.` });
        return result;
      }
      const draft = await DraftService.generateDraft(
        {
          matterId: matter.id,
          templateId: template.id,
          title,
          allowIncomplete: true,
          customOverrides: {
            Lienholder: payload.payeeName,
            AgreedAmount: new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(payload.amount),
            lien_claim_reference: lien?.accountReference,
            payment_reference: reference,
          },
        },
        user,
        context
      );
      result.draftsCreated.push({
        id: draft.id,
        draftCode: draft.draftCode,
        templateCode: template.templateCode,
        templateName: template.templateName,
        title: draft.title,
        missingFieldsCount: draft.missingFieldsFlags.length,
        filePath: draft.docxStorageKey || '',
      });
      await this.createDraftReviewTask(matter, draft, template.templateName, user, context);
    } catch (err: any) {
      result.success = false;
      result.errors.push(err.message || String(err));
    }
    return result;
  }

  /**
   * EVENT: Proposed Lien Payoff Agreement Recorded (CAT-140)
   * Catalog ID: CAT-140 | Lien payoff confirmation request
   * Trigger: Proposed payoff agreement recorded
   * Fields: Lienholder, agreed amount, release terms, payment instructions
   */
  static async handleLienPayoffRecorded(
    payload: LienPayoffPayload,
    user: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<AutoDraftTriggerResult> {
    const result: AutoDraftTriggerResult = {
      success: true,
      event: DOCUMENT_EVENT.PI_LIEN_PAYOFF_RECORDED,
      matterId: payload.matterId,
      draftsCreated: [],
      skipped: [],
      errors: [],
    };

    try {
      const matter = await this.verifyPIMatter(payload.matterId, user);
      if (!matter) {
        result.skipped.push({ reason: `Matter '${payload.matterId}' not found or access restricted.` });
        return result;
      }

      // Find template for CAT-140 (Lien payoff confirmation request)
      const template140 = await this.findTemplate(
        ['CAT-140', '140', 'UT-PI-LIEN-140', 'TPL-PI-140-LIEN'],
        'Lien'
      );

      if (!template140) {
        result.skipped.push({
          templateCode: 'CAT-140',
          reason: 'Template for Lien payoff confirmation request (CAT-140) is unavailable or has no active version.',
        });
        return result;
      }

      // Idempotency: Prevent duplicate payoff confirmation letter for same lienholder
      const existingDraft = await prisma.documentDraft.findFirst({
        where: {
          matterId: matter.id,
          templateId: template140.id,
          title: { contains: payload.lienholderName },
          status: { in: ['Draft', 'Under Review'] },
        },
      });

      if (existingDraft) {
        result.skipped.push({
          templateCode: 'CAT-140',
          reason: `Payoff request draft already exists for lienholder '${payload.lienholderName}'.`,
        });
        return result;
      }

      const agreedFormatted = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(payload.agreedAmount);
      const draft = await DraftService.generateDraft(
        {
          matterId: matter.id,
          templateId: template140.id,
          allowIncomplete: true,
          title: `Lien Payoff Confirmation Request — ${payload.lienholderName}`,
          customOverrides: {
            Lienholder: payload.lienholderName,
            AgreedAmount: agreedFormatted,
            PaymentInstructions: payload.paymentInstructions,
            ReleaseTerms: payload.releaseTerms,
            ...payload.customOverrides,
          },
        },
        user,
        context
      );

      result.draftsCreated.push({
        id: draft.id,
        draftCode: draft.draftCode,
        templateCode: 'CAT-140',
        templateName: template140.templateName,
        title: draft.title,
        missingFieldsCount: draft.missingFieldsFlags.length,
        filePath: draft.docxStorageKey || '',
      });

      // Create an Attorney Review Task for the Payoff Confirmation Request
      await TaskService.createTask(
        {
          matterId: matter.id,
          assignedToUserId: matter.responsibleAttorneyId || user.id,
          title: `Review Lien Payoff Confirmation: ${payload.lienholderName} (${agreedFormatted})`,
          description: `Verify agreed settlement terms and payment instructions before sending to ${payload.lienholderName}.`,
          dueDate: addDays(firmDay(), 2),
          priority: 'High',
          reminderSetting: '1 day prior',
        },
        {
          userId: user.id,
          userRole: user.role,
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
        }
      );

      await createAuditLog({
        userId: user.id,
        userRole: user.role,
        action: 'DOCUMENT_AUTO_DRAFT_TRIGGERED',
        resourceType: 'DOCUMENT_DRAFT',
        resourceId: draft.id,
        details: {
          event: DOCUMENT_EVENT.PI_LIEN_PAYOFF_RECORDED,
          templateCode: 'CAT-140',
          lienholder: payload.lienholderName,
          agreedAmount: payload.agreedAmount,
        },
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      });
    } catch (err: any) {
      result.success = false;
      result.errors.push(err.message || String(err));
    }

    return result;
  }

  /**
   * EVENT: Consultation Booked (CAT-001)
   */
  static async handleConsultationBooked(
    payload: ConsultationBookedPayload,
    user: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<AutoDraftTriggerResult> {
    const result: AutoDraftTriggerResult = {
      success: true,
      event: DOCUMENT_EVENT.INTAKE_CONSULTATION_BOOKED,
      matterId: payload.matterId || payload.intakeId,
      draftsCreated: [],
      skipped: [],
      errors: [],
    };

    const inFlightKey = `consultation:${payload.intakeId}:${payload.consultationDate}`;
    if (this.inFlightOperations.has(inFlightKey)) {
      return await this.inFlightOperations.get(inFlightKey)!;
    }

    const operation = (async () => {
      try {
        const matter = await this.resolveMatterForIntake(payload, user);
        if (!matter) {
          result.skipped.push({ reason: `No matter context available for intake '${payload.intakeId}'.` });
          return result;
        }

        const template = await this.findTemplate(['CAT-001', '001'], 'consultation confirmation');
        if (!template) {
          result.skipped.push({ templateCode: 'CAT-001', reason: 'Template CAT-001 is unavailable.' });
          return result;
        }

        // Idempotency check: Do not create duplicate draft for same consultation date
        const existingDraft = await prisma.documentDraft.findFirst({
          where: {
            matterId: matter.id,
            templateId: template.id,
            status: { not: 'Archived' },
            title: { contains: payload.consultationDate },
          },
        });
        if (existingDraft) {
          result.skipped.push({
            templateCode: template.templateCode,
            reason: `Consultation confirmation draft '${existingDraft.draftCode}' already exists for date '${payload.consultationDate}' (Idempotent trigger).`,
          });
          return result;
        }

        const clientName = payload.prospectiveClient || matter.client?.name || 'Prospective Client';
        const draftTitle = `Consultation confirmation - ${clientName} (${payload.consultationDate})`;

        const customOverrides = {
          client_name: clientName,
          consultation_date: payload.consultationDate,
          consultation_time: payload.consultationTime,
          consultation_location: payload.location,
          attorney_name: payload.attorneyName || matter.responsibleAttorney?.name,
          preparation_instructions: payload.preparationInstructions,
          ...payload.customOverrides,
        };

        const draft = await DraftService.generateDraft(
          {
            matterId: matter.id,
            templateId: template.id,
            title: draftTitle,
            allowIncomplete: true,
            customOverrides,
          },
          user,
          context
        );

        result.draftsCreated.push({
          id: draft.id,
          draftCode: draft.draftCode,
          templateCode: template.templateCode,
          templateName: template.templateName,
          title: draft.title,
          missingFieldsCount: draft.missingFieldsFlags.length,
          filePath: draft.docxStorageKey || '',
        });

        await this.createDraftReviewTask(matter, draft, template.templateName, user, context);

        await createAuditLog({
          userId: user.id,
          action: 'CREATE',
          resourceType: 'document_drafts',
          resourceId: draft.id,
          details: {
            event: DOCUMENT_EVENT.INTAKE_CONSULTATION_BOOKED,
            matterId: matter.id,
            intakeId: payload.intakeId,
            draftCode: draft.draftCode,
            templateCode: template.templateCode,
          },
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
        });
      } catch (err: any) {
        result.success = false;
        result.errors.push(err.message || String(err));
      }
      return result;
    })();

    this.inFlightOperations.set(inFlightKey, operation);
    try {
      return await operation;
    } finally {
      this.inFlightOperations.delete(inFlightKey);
    }
  }

  /**
   * EVENT: Consultation Rescheduled (CAT-001 explicitly approved rule)
   * Preserves previous draft, marks superseded/archived, generates new linked draft.
   */
  static async handleConsultationRescheduled(
    payload: ConsultationRescheduledPayload,
    user: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<AutoDraftTriggerResult> {
    const result: AutoDraftTriggerResult = {
      success: true,
      event: DOCUMENT_EVENT.INTAKE_CONSULTATION_RESCHEDULED,
      matterId: payload.matterId || payload.intakeId,
      draftsCreated: [],
      skipped: [],
      errors: [],
    };

    const inFlightKey = `reschedule:${payload.intakeId}:${payload.consultationDate}`;
    if (this.inFlightOperations.has(inFlightKey)) {
      return await this.inFlightOperations.get(inFlightKey)!;
    }

    const operation = (async () => {
      try {
        const matter = await this.resolveMatterForIntake(payload, user);
        if (!matter) {
          result.skipped.push({ reason: `No matter context available for intake '${payload.intakeId}'.` });
          return result;
        }

        const template = await this.findTemplate(['CAT-001', '001'], 'consultation confirmation');
        if (!template) {
          result.skipped.push({ templateCode: 'CAT-001', reason: 'Template CAT-001 is unavailable.' });
          return result;
        }

        const clientName = payload.prospectiveClient || matter.client?.name || 'Prospective Client';
        const newDraftTitle = `Rescheduled Consultation Confirmation - ${clientName} (${payload.consultationDate})`;

        // Idempotency: Prevent duplicate rescheduled draft for identical new date
        const existingNewDraft = await prisma.documentDraft.findFirst({
          where: {
            matterId: matter.id,
            templateId: template.id,
            title: newDraftTitle,
            status: { not: 'Archived' },
          },
        });
        if (existingNewDraft) {
          result.skipped.push({
            templateCode: template.templateCode,
            reason: `Rescheduled consultation confirmation '${existingNewDraft.draftCode}' already exists for date '${payload.consultationDate}' (Idempotent trigger).`,
          });
          return result;
        }

        // 1. Locate previous active draft(s)
        const priorDrafts = await prisma.documentDraft.findMany({
          where: {
            matterId: matter.id,
            templateId: template.id,
            status: { in: ['Draft', 'Under Review', 'Approved'] },
          },
          orderBy: { createdAt: 'desc' },
        });

        // 2. Mark prior draft as Archived without deleting or overwriting
        let supersededRef = '';
        if (priorDrafts.length > 0) {
          const prior = priorDrafts[0];
          supersededRef = prior.draftCode;
          await prisma.documentDraft.update({
            where: { id: prior.id },
            data: {
              status: 'Archived',
            },
          });
        }

        // 3. Generate New Linked Draft
        const customOverrides = {
          client_name: clientName,
          consultation_date: payload.consultationDate,
          consultation_time: payload.consultationTime,
          consultation_location: payload.location,
          attorney_name: payload.attorneyName || matter.responsibleAttorney?.name,
          is_rescheduled: true,
          superseded_draft_code: supersededRef || undefined,
          reschedule_reason: payload.rescheduleReason,
          ...payload.customOverrides,
        };

        const draft = await DraftService.generateDraft(
          {
            matterId: matter.id,
            templateId: template.id,
            title: newDraftTitle,
            allowIncomplete: true,
            customOverrides,
          },
          user,
          context
        );

        result.draftsCreated.push({
          id: draft.id,
          draftCode: draft.draftCode,
          templateCode: template.templateCode,
          templateName: template.templateName,
          title: draft.title,
          missingFieldsCount: draft.missingFieldsFlags.length,
          filePath: draft.docxStorageKey || '',
        });

        await this.createDraftReviewTask(matter, draft, `Rescheduled: ${template.templateName}`, user, context);

        await createAuditLog({
          userId: user.id,
          action: 'CREATE',
          resourceType: 'document_drafts',
          resourceId: draft.id,
          details: {
            event: DOCUMENT_EVENT.INTAKE_CONSULTATION_RESCHEDULED,
            matterId: matter.id,
            intakeId: payload.intakeId,
            draftCode: draft.draftCode,
            supersededDraftCode: supersededRef,
            newDate: payload.consultationDate,
          },
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
        });
      } catch (err: any) {
        result.success = false;
        result.errors.push(err.message || String(err));
      }
      return result;
    })();

    this.inFlightOperations.set(inFlightKey, operation);
    try {
      return await operation;
    } finally {
      this.inFlightOperations.delete(inFlightKey);
    }
  }

  /**
   * EVENT: Prospective Client Saved (CAT-002)
   * Segregates practice area subtypes (Family, PI, Estate).
   */
  static async handleProspectSaved(
    payload: ProspectSavedPayload,
    user: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<AutoDraftTriggerResult> {
    const result: AutoDraftTriggerResult = {
      success: true,
      event: DOCUMENT_EVENT.INTAKE_PROSPECT_SAVED,
      matterId: payload.matterId || payload.intakeId,
      draftsCreated: [],
      skipped: [],
      errors: [],
    };

    const inFlightKey = `prospect:${payload.intakeId}`;
    if (this.inFlightOperations.has(inFlightKey)) {
      return await this.inFlightOperations.get(inFlightKey)!;
    }

    const operation = (async () => {
      try {
        const matter = await this.resolveMatterForIntake(payload, user);
        if (!matter) {
          result.skipped.push({ reason: `No matter context available for intake '${payload.intakeId}'.` });
          return result;
        }

        const template = await this.findTemplate(['CAT-002', '002'], 'prospective client questionnaire');
        if (!template) {
          result.skipped.push({ templateCode: 'CAT-002', reason: 'Template CAT-002 is unavailable.' });
          return result;
        }

        // Idempotency: Do not duplicate questionnaire for same intake
        const existingDraft = await prisma.documentDraft.findFirst({
          where: {
            matterId: matter.id,
            templateId: template.id,
            status: { not: 'Archived' },
          },
        });
        if (existingDraft) {
          result.skipped.push({
            templateCode: template.templateCode,
            reason: `Questionnaire draft '${existingDraft.draftCode}' already exists for this prospect (Idempotent trigger).`,
          });
          return result;
        }

        const clientName = payload.prospectiveClient || matter.client?.name || 'Prospect';
        const paId = (payload.practiceAreaId || matter.practiceAreaId || '').toLowerCase();

        let subtypeLabel = matter.practiceArea?.name || 'General Legal';
        const conditionalFlags: Record<string, boolean> = {
          is_family_law: false,
          is_personal_injury: false,
          is_estate_probate: false,
        };

        if (paId.includes('fam')) {
          subtypeLabel = 'Family Law';
          conditionalFlags.is_family_law = true;
        } else if (paId.includes('pi') || paId.includes('injury')) {
          subtypeLabel = 'Personal Injury';
          conditionalFlags.is_personal_injury = true;
        } else if (paId.includes('prob') || paId.includes('estate') || paId.includes('trust')) {
          subtypeLabel = 'Estate & Probate';
          conditionalFlags.is_estate_probate = true;
        }

        const draftTitle = `Prospective Client Questionnaire - ${subtypeLabel} (${clientName})`;

        const customOverrides = {
          client_name: clientName,
          practice_subtype: subtypeLabel,
          matter_summary: payload.matterSummary || matter.title || 'Prospective Inquiry',
          ...conditionalFlags,
          ...payload.customOverrides,
        };

        const draft = await DraftService.generateDraft(
          {
            matterId: matter.id,
            templateId: template.id,
            title: draftTitle,
            allowIncomplete: true,
            customOverrides,
          },
          user,
          context
        );

        result.draftsCreated.push({
          id: draft.id,
          draftCode: draft.draftCode,
          templateCode: template.templateCode,
          templateName: template.templateName,
          title: draft.title,
          missingFieldsCount: draft.missingFieldsFlags.length,
          filePath: draft.docxStorageKey || '',
        });

        await this.createDraftReviewTask(matter, draft, template.templateName, user, context);

        await createAuditLog({
          userId: user.id,
          action: 'CREATE',
          resourceType: 'document_drafts',
          resourceId: draft.id,
          details: {
            event: DOCUMENT_EVENT.INTAKE_PROSPECT_SAVED,
            matterId: matter.id,
            intakeId: payload.intakeId,
            subtype: subtypeLabel,
            draftCode: draft.draftCode,
          },
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
        });
      } catch (err: any) {
        result.success = false;
        result.errors.push(err.message || String(err));
      }
      return result;
    })();

    this.inFlightOperations.set(inFlightKey, operation);
    try {
      return await operation;
    } finally {
      this.inFlightOperations.delete(inFlightKey);
    }
  }

  /**
   * EVENT: Conflict Search Completed (CAT-003)
   * Mandatory Safety: Never auto-clear pending/flagged conflicts; status must remain Under Review.
   */
  static async handleConflictSearchCompleted(
    payload: ConflictSearchCompletedPayload,
    user: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<AutoDraftTriggerResult> {
    const result: AutoDraftTriggerResult = {
      success: true,
      event: DOCUMENT_EVENT.INTAKE_CONFLICT_SEARCH_COMPLETED,
      matterId: payload.matterId || payload.intakeId,
      draftsCreated: [],
      skipped: [],
      errors: [],
    };

    const inFlightKey = `conflict:${payload.intakeId}`;
    if (this.inFlightOperations.has(inFlightKey)) {
      return await this.inFlightOperations.get(inFlightKey)!;
    }

    const operation = (async () => {
      try {
        const matter = await this.resolveMatterForIntake(payload, user);
        if (!matter) {
          result.skipped.push({ reason: `No matter context available for intake '${payload.intakeId}'.` });
          return result;
        }

        const template = await this.findTemplate(['CAT-003', '003'], 'conflict search report');
        if (!template) {
          result.skipped.push({ templateCode: 'CAT-003', reason: 'Template CAT-003 is unavailable.' });
          return result;
        }

        // Idempotency: Do not duplicate conflict report for same search
        const existingDraft = await prisma.documentDraft.findFirst({
          where: {
            matterId: matter.id,
            templateId: template.id,
            status: { in: ['Draft', 'Under Review'] },
          },
        });
        const clientName = payload.prospectiveClient || matter.client?.name || 'Subject Party';
        // Matches count as resolved only once a named reviewer has cleared this exact search.
        const isCleared = /^(cleared|review completed)$/i.test(payload.conflictStatus || '') && payload.scanComplete !== false;
        const hasOpenMatches =
          payload.hasConflicts === true ||
          Boolean(payload.matches?.some((m) => m.status === 'FLAGGED' || m.status === 'PENDING' || m.entityType === 'ADVERSE_PARTY'));
        const hasUnresolved = !isCleared || (hasOpenMatches && !payload.reviewerName);

        const draftTitle = hasUnresolved
          ? `Conflict Search Report (FLAGGED) - ${clientName}`
          : `Conflict Search Report (CLEARED) - ${clientName}`;

        const missingFieldsFlags: any[] = [];
        if (hasUnresolved) {
          missingFieldsFlags.push({
            type: 'CONFLICT_ALERT',
            status: 'FLAGGED_CONFLICT',
            details: 'Unresolved conflict or pending attorney review. Auto-clearance prohibited under Utah RPC 1.7.',
            matches: payload.matches,
          });
        }

        const customOverrides = {
          client_name: clientName,
          queried_terms: (payload.queriedTerms || []).join(', '),
          conflict_status: hasUnresolved ? 'FLAGGED / UNDER REVIEW' : 'CLEARED',
          unresolved_conflict: hasUnresolved,
          searched_sources: (payload.searchedCategories || [])
            .map((c: any) => (typeof c === 'string' ? c : c?.category))
            .filter(Boolean)
            .join(', '),
          scan_incomplete: payload.scanComplete === false,
          unread_sources: payload.incompleteCategories?.join(', '),
          match_list:
            (payload.matches || [])
              .map((m) => `${m.displayName || m.id} (${String(m.entityType || 'record').toLowerCase().replace(/_/g, ' ')}), searched as "${m.queriedTerm || ''}"`)
              .join('\n') || 'No matches found',
          reviewer_name: payload.reviewerName,
          reviewer_notes: payload.reviewerNotes,
          ...payload.customOverrides,
        };

        // The same search reported again changes nothing. A different result gets a new report; the old one is archived.
        if (existingDraft) {
          const before = DraftService.getDraftInputs(existingDraft.missingFieldsFlags);
          const compared = ['queried_terms', 'match_list', 'conflict_status', 'reviewer_name'] as const;
          if (!before.queried_terms || compared.every((k) => (before[k] || '') === ((customOverrides as any)[k] || ''))) {
            result.skipped.push({
              templateCode: template.templateCode,
              reason: `Conflict report '${existingDraft.draftCode}' already active for this matter (Idempotent trigger).`,
            });
            return result;
          }
          await prisma.documentDraft.update({ where: { id: existingDraft.id }, data: { status: 'Archived' } });
        }

        const draft = await DraftService.generateDraft(
          {
            matterId: matter.id,
            templateId: template.id,
            title: draftTitle,
            allowIncomplete: true,
            initialStatus: hasUnresolved ? 'Under Review' : 'Draft',
            missingFieldsFlags: hasUnresolved ? missingFieldsFlags : undefined,
            customOverrides,
          },
          user,
          context
        );

        result.draftsCreated.push({
          id: draft.id,
          draftCode: draft.draftCode,
          templateCode: template.templateCode,
          templateName: template.templateName,
          title: draftTitle,
          missingFieldsCount: draft.missingFieldsFlags.length,
          filePath: draft.docxStorageKey || '',
        });

        await this.createDraftReviewTask(matter, draft, `Compliance Review: ${template.templateName}`, user, context);

        await createAuditLog({
          userId: user.id,
          action: 'CREATE',
          resourceType: 'document_drafts',
          resourceId: draft.id,
          details: {
            event: DOCUMENT_EVENT.INTAKE_CONFLICT_SEARCH_COMPLETED,
            matterId: matter.id,
            intakeId: payload.intakeId,
            hasUnresolved,
            draftCode: draft.draftCode,
          },
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
        });
      } catch (err: any) {
        result.success = false;
        result.errors.push(err.message || String(err));
      }
      return result;
    })();

    this.inFlightOperations.set(inFlightKey, operation);
    try {
      return await operation;
    } finally {
      this.inFlightOperations.delete(inFlightKey);
    }
  }

  /**
   * EVENT: Matter Created From Intake (CAT-010)
   * Dispatches welcome letter on successful matter conversion.
   */
  static async handleMatterCreatedFromIntake(
    payload: MatterCreatedFromIntakePayload,
    user: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<AutoDraftTriggerResult> {
    const result: AutoDraftTriggerResult = {
      success: true,
      event: DOCUMENT_EVENT.MATTER_CREATED_FROM_INTAKE,
      matterId: payload.matterId,
      draftsCreated: [],
      skipped: [],
      errors: [],
    };

    const inFlightKey = `matter_convert:${payload.matterId}`;
    if (this.inFlightOperations.has(inFlightKey)) {
      return await this.inFlightOperations.get(inFlightKey)!;
    }

    // Converting an intake also creates the matter through MatterService, which emits
    // `catalog.matter_opened` and drafts CAT-010 through handleCatalogEvent at the same
    // moment. Share that handler's per-matter CAT-010 lock so only one welcome letter
    // is drafted: wait for a catalog run already in flight (the idempotency check below
    // then finds its draft), and hold the lock while this run drafts.
    const catalogLockKey = `${payload.matterId}::CAT-010`;
    const pendingCatalogRun = this.inFlightOperations.get(catalogLockKey);
    if (pendingCatalogRun) {
      await pendingCatalogRun.catch(() => undefined);
    }

    const operation = (async () => {
      try {
        const matter = await prisma.matter.findUnique({
          where: { id: payload.matterId },
          include: { client: true, responsibleAttorney: true },
        });
        if (!matter) {
          result.skipped.push({ reason: `Matter '${payload.matterId}' not found.` });
          return result;
        }

        const template = await this.findTemplate(['CAT-010', '010'], 'welcome letter');
        if (!template) {
          result.skipped.push({ templateCode: 'CAT-010', reason: 'Template CAT-010 is unavailable.' });
          return result;
        }

        // Idempotency: Prevent duplicate welcome letter for same converted matter
        const existingDraft = await prisma.documentDraft.findFirst({
          where: {
            matterId: matter.id,
            templateId: template.id,
            status: { not: 'Archived' },
          },
        });
        if (existingDraft) {
          result.skipped.push({
            templateCode: template.templateCode,
            reason: `Welcome letter draft '${existingDraft.draftCode}' already exists for matter '${matter.matterNumber}' (Idempotent trigger).`,
          });
          return result;
        }

        const draftTitle = `Welcome letter and next steps - ${matter.title}`;

        const customOverrides = {
          intake_number: payload.intakeNumber,
          client_name: payload.clientName || matter.client?.name,
          matter_number: payload.matterNumber || matter.matterNumber,
          matter_title: payload.matterTitle || matter.title,
          ...payload.customOverrides,
        };

        const draft = await DraftService.generateDraft(
          {
            matterId: matter.id,
            templateId: template.id,
            title: draftTitle,
            allowIncomplete: true,
            customOverrides,
          },
          user,
          context
        );

        result.draftsCreated.push({
          id: draft.id,
          draftCode: draft.draftCode,
          templateCode: template.templateCode,
          templateName: template.templateName,
          title: draft.title,
          missingFieldsCount: draft.missingFieldsFlags.length,
          filePath: draft.docxStorageKey || '',
        });

        await this.createDraftReviewTask(matter, draft, template.templateName, user, context);

        await createAuditLog({
          userId: user.id,
          action: 'CREATE',
          resourceType: 'document_drafts',
          resourceId: draft.id,
          details: {
            event: DOCUMENT_EVENT.MATTER_CREATED_FROM_INTAKE,
            matterId: matter.id,
            intakeId: payload.intakeId,
            draftCode: draft.draftCode,
          },
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
        });
      } catch (err: any) {
        result.success = false;
        result.errors.push(err.message || String(err));
      }
      return result;
    })();

    this.inFlightOperations.set(inFlightKey, operation);
    const holdsCatalogLock = !this.inFlightOperations.has(catalogLockKey);
    if (holdsCatalogLock) {
      this.inFlightOperations.set(catalogLockKey, operation);
    }
    try {
      return await operation;
    } finally {
      this.inFlightOperations.delete(inFlightKey);
      if (holdsCatalogLock && this.inFlightOperations.get(catalogLockKey) === operation) {
        this.inFlightOperations.delete(catalogLockKey);
      }
    }
  }

  /**
   * EVENT: Eviction Closure Reviewed (CAT-300)
   * Mandatory Financial Safeguard: Full satisfaction ONLY if balance=0. Partial balance preserved and release withheld.
   */
  static async handleEvictionClosureReviewed(
    payload: EvictionClosureReviewedPayload,
    user: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<AutoDraftTriggerResult> {
    const result: AutoDraftTriggerResult = {
      success: true,
      event: DOCUMENT_EVENT.EVICTION_CLOSURE_REVIEWED,
      matterId: payload.matterId,
      draftsCreated: [],
      skipped: [],
      errors: [],
    };

    const inFlightKey = `eviction_close:${payload.matterId}`;
    if (this.inFlightOperations.has(inFlightKey)) {
      return await this.inFlightOperations.get(inFlightKey)!;
    }

    const operation = (async () => {
      try {
        const matter = await prisma.matter.findUnique({
          where: { id: payload.matterId },
          include: { client: true, responsibleAttorney: true, evictionsCase: true },
        });
        if (!matter) {
          result.skipped.push({ reason: `Matter '${payload.matterId}' not found.` });
          return result;
        }

        const template = await this.findTemplate(['CAT-300', '300'], 'eviction judgment payment and closure letter');
        if (!template) {
          result.skipped.push({ templateCode: 'CAT-300', reason: 'Template CAT-300 is unavailable.' });
          return result;
        }

        // Idempotency: Prevent duplicate closure letter for this eviction case
        const existingDraft = await prisma.documentDraft.findFirst({
          where: {
            matterId: matter.id,
            templateId: template.id,
            status: { in: ['Draft', 'Under Review'] },
          },
        });
        if (existingDraft) {
          result.skipped.push({
            templateCode: template.templateCode,
            reason: `Eviction closure letter draft '${existingDraft.draftCode}' already active for matter '${matter.matterNumber}' (Idempotent trigger).`,
          });
          return result;
        }

        // An amount nobody entered is unknown, not zero, and an unknown balance is never reported as paid in full.
        const amount = (v: any) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? undefined : Number(v));
        const judgment = amount(payload.judgmentAmount);
        const collected = amount(payload.totalCollected);
        const balance = amount(payload.outstandingBalance);
        const bal = balance ?? 0;
        const addsUp =
          judgment !== undefined && collected !== undefined && balance !== undefined && Math.abs(judgment - collected - balance) < 0.01;
        const isFull = addsUp && balance === 0;

        const draftTitle = isFull
          ? `Eviction Closure Letter - Full Satisfaction ($${Number(payload.totalCollected || 0).toFixed(2)})`
          : balance === undefined
          ? 'Eviction Closure Letter - Balance Not Confirmed'
          : `Eviction Closure Letter - Partial Payment (Remaining Balance: $${bal.toFixed(2)})`;

        const customOverrides = {
          tenant_name: payload.tenantName || matter.evictionsCase?.tenantName,
          landlord_name: payload.landlordName || matter.client?.name,
          property_address: payload.propertyAddress || matter.evictionsCase?.propertyAddress,
          judgment_amount: judgment,
          total_collected: collected,
          outstanding_balance: balance,
          has_balance_due: bal > 0,
          possession_outcome: payload.possessionOutcome,
          is_full_satisfaction: isFull,
          satisfaction_declared: isFull,
          release_authorized: isFull,
          closure_review_notes: payload.closureReviewNotes || '',
          ...payload.customOverrides,
        };

        const draft = await DraftService.generateDraft(
          {
            matterId: matter.id,
            templateId: template.id,
            title: draftTitle,
            allowIncomplete: true,
            ...(isFull
              ? {}
              : {
                  initialStatus: 'Under Review' as const,
                  missingFieldsFlags: [
                    {
                      type: 'FINANCIAL_SAFEGUARD',
                      balanceStatus: 'UNSATISFIED_BALANCE',
                      remainingBalance: balance ?? null,
                      details: addsUp
                        ? `Partial payment of $${Number(collected).toFixed(2)} received against judgment $${Number(judgment).toFixed(2)}. Full satisfaction withheld. Remaining balance: $${bal.toFixed(2)}.`
                        : 'The judgment, the payments and the balance are not all entered, or do not add up. Full satisfaction withheld.',
                    },
                  ],
                }),
            customOverrides,
          },
          user,
          context
        );

        result.draftsCreated.push({
          id: draft.id,
          draftCode: draft.draftCode,
          templateCode: template.templateCode,
          templateName: template.templateName,
          title: draftTitle,
          missingFieldsCount: draft.missingFieldsFlags.length,
          filePath: draft.docxStorageKey || '',
        });

        await this.createDraftReviewTask(matter, draft, template.templateName, user, context);

        await createAuditLog({
          userId: user.id,
          action: 'CREATE',
          resourceType: 'document_drafts',
          resourceId: draft.id,
          details: {
            event: DOCUMENT_EVENT.EVICTION_CLOSURE_REVIEWED,
            matterId: matter.id,
            isFullSatisfaction: isFull,
            outstandingBalance: bal,
            draftCode: draft.draftCode,
          },
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
        });
      } catch (err: any) {
        result.success = false;
        result.errors.push(err.message || String(err));
      }
      return result;
    })();

    this.inFlightOperations.set(inFlightKey, operation);
    try {
      return await operation;
    } finally {
      this.inFlightOperations.delete(inFlightKey);
    }
  }

  /**
   * Helper: Resolves or provisions an intake-stage matter and client so that drafts
   * satisfy database foreign key requirements before formal intake conversion.
   */
  private static async resolveMatterForIntake(
    payload: { matterId?: string; clientId?: string; intakeId?: string; prospectiveClient?: string },
    user: AuthenticatedUser
  ): Promise<any | null> {
    if (payload.matterId) {
      const matter = await prisma.matter.findFirst({
        where: { OR: [{ id: payload.matterId }, { matterNumber: payload.matterId }] },
        include: { client: true, responsibleAttorney: true },
      });
      if (matter) return matter;
    }

    if (payload.intakeId) {
      const intake = await prisma.intake.findUnique({
        where: { id: payload.intakeId },
        include: {
          convertedMatter: { include: { client: true, responsibleAttorney: true } },
          convertedClient: true,
        },
      });

      if (intake?.convertedMatter) {
        return intake.convertedMatter;
      }

      if (intake) {
        return prisma.$transaction(async (tx: any) => {
        // Conversion takes the same lock, so a placeholder is never made for an intake being converted.
        if (typeof tx.$queryRaw === 'function') {
          await tx.$queryRaw`SELECT id FROM intakes WHERE id = ${intake.id} FOR UPDATE`;
          const converted = await tx.intake.findUnique({
            where: { id: intake.id },
            include: { convertedMatter: { include: { client: true, responsibleAttorney: true } } },
          });
          if (converted?.convertedMatter) return converted.convertedMatter;
        }
        // Check if an intake-phase matter already exists for this intakeNumber (clean or legacy double-prefix)
        const intakeSuffix = String(intake.intakeNumber || '').replace(/^INT-/i, '');
        const intakeMatterNumber = `INTAKE-${intakeSuffix}`;
        const legacyIntakeMatterNumber = `INTAKE-${intake.intakeNumber}`;
        const existingIntakeMatter = await tx.matter.findFirst({
          where: { matterNumber: { in: [intakeMatterNumber, legacyIntakeMatterNumber] } },
          include: { client: true, responsibleAttorney: true },
        });
        if (existingIntakeMatter) return existingIntakeMatter;

        // Provision lightweight client & matter for pre-conversion intake drafts
        let client = intake.convertedClient;
        if (!client) {
          const normalizedEmail = String(intake.email || '').trim().toLowerCase();
          if (normalizedEmail) {
            // Only the same person, as at conversion. Someone who shares the address gets a stand-in of their own.
            const sameEmail = await tx.client.findMany({
              where: {
                email: normalizedEmail,
                status: 'Active',
                NOT: { clientNumber: { startsWith: 'CLT-INT-' } },
              },
              orderBy: { createdAt: 'asc' },
            });
            client = (sameEmail || []).find((c: any) => isSamePerson(intake, c)) || null;
          }
        }
        if (!client) {
          const clientNumber = `CLT-INT-${intakeSuffix}`;
          const legacyClientNumber = `CLT-INT-${intake.intakeNumber}`;
          client = await tx.client.findFirst({
            where: { clientNumber: { in: [clientNumber, legacyClientNumber] } },
          });
          if (!client) {
            client = await tx.client.create({
              data: {
                clientNumber,
                name: intake.prospectiveClient || 'Prospective Client',
                email: intake.email,
                phone: intake.phone,
                clientType: 'Individual',
                status: 'Active',
              },
            });
          }
        }

        const activeAttorney = await tx.user.findFirst({
          where: { role: { in: ['attorney', 'super_admin'] }, status: 'Active' },
          orderBy: { createdAt: 'asc' },
        });

        let newMatter: any;
        try {
          newMatter = await tx.matter.create({
            data: {
              matterNumber: intakeMatterNumber,
              title: `${intake.prospectiveClient} - Intake Inquiry`,
              clientId: client!.id,
              practiceAreaId: intake.practiceAreaId || 'pa-civ',
              responsibleAttorneyId: activeAttorney?.id || user.id,
              billingType: 'Hourly',
              openDate: firmDate(),
              status: 'Intake',
            },
            include: { client: true, responsibleAttorney: true },
          });
        } catch (mErr: any) {
          if (mErr.code === 'P2002') {
            newMatter = await tx.matter.findFirst({
              where: { matterNumber: intakeMatterNumber },
              include: { client: true, responsibleAttorney: true },
            });
          } else {
            throw mErr;
          }
        }

        return newMatter;
        }, { maxWait: 15000, timeout: 30000 });
      }
    }

    return null;
  }

  /**
   * Universal Catalog Event Dispatcher:
   * Resolves any catalog trigger (`catalog.<snake_case>`, exact trigger label, or CAT-xxx)
   * against the target matter's practice area and generates idempotent drafts + review tasks.
   */
  static async handleCatalogEvent(
    eventOrTrigger: string,
    payload: {
      matterId: string;
      customOverrides?: Record<string, any>;
      /** Started by a saved record or a date, not by a person asking for this document. */
      automatic?: { repeat: boolean };
      [key: string]: any;
    },
    user: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string } = {}
  ): Promise<AutoDraftTriggerResult> {
    const result: AutoDraftTriggerResult = {
      success: true,
      event: eventOrTrigger as DocumentEventType,
      matterId: payload.matterId,
      draftsCreated: [],
      skipped: [],
      errors: [],
    };

    try {
      const matter = await MatterService.getMatterByIdOrNumber(payload.matterId, user);
      // Saving case details sends the "matter opened" event each time. The matter is opened once.
      const automatic = payload.automatic || (/^catalog\.([a-z]+_)?matter_opened$/.test(eventOrTrigger) ? { repeat: false } : undefined);
      const matchingItems = CatalogEventRegistry.findMatchingCatalogItems(
        eventOrTrigger,
        matter.practiceAreaId
      ).filter((i) => !automatic || i.isGlobal || i.practiceAreaId === matter.practiceAreaId);

      if (automatic && matchingItems.length === 0) {
        result.skipped.push({ reason: `Nothing for this practice area in '${eventOrTrigger}'.` });
        return result;
      }

      if (matchingItems.length === 0) {
        result.success = false;
        result.errors.push(`No catalog automation matched event '${eventOrTrigger}'.`);
        return result;
      }

      const customOverrides = payload.customOverrides || {};

      for (const item of matchingItems.slice(0, 10)) {
        const mutexKey = `${matter.id}::${item.catalogId}`;
        if (this.inFlightOperations.has(mutexKey)) {
          const existingPromise = this.inFlightOperations.get(mutexKey)!;
          const inFlightRes = await existingPromise;
          result.skipped.push(...inFlightRes.skipped);
          result.draftsCreated.push(...inFlightRes.draftsCreated);
          continue;
        }

        const runPromise = (async (): Promise<AutoDraftTriggerResult> => {
          const itemResult: AutoDraftTriggerResult = {
            success: true,
            event: eventOrTrigger as DocumentEventType,
            matterId: matter.id,
            draftsCreated: [],
            skipped: [],
            errors: [],
          };

          try {
            const earlier = automatic && (await this.earlierDraft(matter.id, item.templateCode, automatic.repeat));
            if (earlier) {
              itemResult.skipped.push({
                templateCode: item.templateCode,
                reason: `Draft '${earlier.draftCode}' already exists for ${item.catalogId}.`,
              });
              return itemResult;
            }
            const triggered = await AutomationCatalogService.triggerAutomation(
              item.catalogId,
              matter.id,
              user,
              customOverrides,
              context
            );

            if (triggered.isDuplicate) {
              itemResult.skipped.push({
                templateCode: item.templateCode,
                reason: `Draft '${triggered.draft.draftCode}' already active for ${item.catalogId}.`,
              });
            } else {
              itemResult.draftsCreated.push({
                id: triggered.draft.id,
                draftCode: triggered.draft.draftCode,
                templateCode: item.templateCode,
                templateName: item.title,
                title: triggered.draft.title,
                missingFieldsCount: triggered.draft.missingFieldsFlags?.length || 0,
                filePath: triggered.draft.docxStorageKey || '',
              });
            }
          } catch (err: any) {
            itemResult.success = false;
            itemResult.errors.push(`${item.catalogId}: ${err?.message || 'Catalog trigger failed'}`);
          }

          return itemResult;
        })();

        this.inFlightOperations.set(mutexKey, runPromise);
        try {
          const itemRes = await runPromise;
          result.draftsCreated.push(...itemRes.draftsCreated);
          result.skipped.push(...itemRes.skipped);
          result.errors.push(...itemRes.errors);
          if (!itemRes.success) result.success = false;
        } finally {
          this.inFlightOperations.delete(mutexKey);
        }
      }
    } catch (err: any) {
      result.success = false;
      result.errors.push(err?.message || 'Failed to dispatch catalog event');
    }

    return result;
  }
}

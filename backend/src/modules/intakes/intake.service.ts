import { prisma } from '../../config/database.js';
import { screenedMatterConditions } from '../../middleware/matterAccess.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { AppError } from '../../errors/AppError.js';
import { isSamePerson } from './same-person.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { numberedWrite } from '../../utils/numbered-write.js';
import { logger } from '../../utils/logger.js';
import {
  CreateIntakeInput,
  UpdateIntakeInput,
  ClearConflictInput,
  ConvertToIntakeClientInput,
  ConvertToIntakeMatterInput,
} from './intake.validation.js';
import { IntakeResponse, IntakeListQuery } from './intake.types.js';
import { ClientService } from '../clients/client.service.js';
import { MatterService } from '../matters/matter.service.js';
import type { CaseStore } from '../practice-areas/practice-records.js';
import { appealsCases } from '../appeals/appeals.service.js';
import { bankruptcyCases } from '../bankruptcy/bankruptcy.service.js';
import { criminalCases } from '../criminal/criminal.service.js';
import { evictionCases } from '../evictions/evictions.service.js';
import { familyLawCases } from '../family-law/family-law.service.js';
import { immigrationCases } from '../immigration/immigration.service.js';
import { litigationCases } from '../litigation/litigation.service.js';
import { probateCases } from '../probate/probate.service.js';
import { RelatedPartyService, stripPiMetadataBlock, type ConflictScanResult } from '../related-parties/related-party.service.js';
import { normalizePracticeAreaId } from '../../utils/practiceAreaCanonical.js';
import { DocumentEventBus } from '../documents/events/event-bus.js';
import { DOCUMENT_EVENT } from '../documents/events/event.types.js';

/** Where the answers of each practice area's intake questionnaire go. Personal injury has its own incident record. */
const PRACTICE_CASES: Record<string, CaseStore> = {
  'pa-civ': litigationCases,
  'pa-fam': familyLawCases,
  'pa-crim': criminalCases,
  'pa-prob': probateCases,
  'pa-bk': bankruptcyCases,
  'pa-evict': evictionCases,
  'pa-imm': immigrationCases,
  'pa-app': appealsCases,
};

export class IntakeService {
  private static async generateIntakeNumber(): Promise<string> {
    const year = new Date().getFullYear().toString().slice(-2);
    const prefix = `INT-${year}-`;

    if (typeof (prisma.intake as any)?.findFirst === 'function') {
      const latest = await prisma.intake.findFirst({
        where: { intakeNumber: { startsWith: prefix } },
        orderBy: { intakeNumber: 'desc' },
        select: { intakeNumber: true },
      });
      if (latest?.intakeNumber?.startsWith(prefix)) {
        const parsed = Number.parseInt(latest.intakeNumber.slice(prefix.length), 10);
        if (Number.isFinite(parsed) && parsed > 0) {
          return `${prefix}${String(parsed + 1).padStart(4, '0')}`;
        }
      }
    }

    const count = await prisma.intake.count();
    return `${prefix}${String(count + 1).padStart(4, '0')}`;
  }

  private static formatResponse(intake: any): IntakeResponse {
    return {
      id: intake.id,
      intakeNumber: intake.intakeNumber,
      prospectiveClient: intake.prospectiveClient,
      contactPerson: intake.contactPerson || null,
      email: intake.email,
      phone: intake.phone,
      practiceAreaId: intake.practiceAreaId || null,
      practiceAreaName: intake.practiceArea?.name || null,
      adverseParties: intake.adverseParties,
      matterSummary: intake.matterSummary,
      disputeAmount: Number(intake.disputeAmount || 0),
      jurisdictionVenue: intake.jurisdictionVenue || null,
      conflictStatus: intake.conflictStatus,
      reviewedByUserId: intake.reviewedByUserId || null,
      reviewedByName: intake.reviewedByUser?.name || null,
      reviewedAt: intake.reviewedAt?.toISOString() || null,
      conflictNotes: intake.conflictNotes || null,
      convertedToClient: intake.convertedToClient,
      convertedClientId: intake.convertedClientId || null,
      convertedClientNumber: intake.convertedClient?.clientNumber || null,
      convertedClientName: intake.convertedClient?.name || null,
      convertedMatterId: intake.convertedMatterId || null,
      convertedMatterNumber: intake.convertedMatter?.matterNumber || null,
      convertedMatterTitle: intake.convertedMatter?.title || null,
      createdAt: intake.createdAt instanceof Date ? intake.createdAt.toISOString() : intake.createdAt,
      updatedAt: intake.updatedAt instanceof Date ? intake.updatedAt.toISOString() : intake.updatedAt,
    };
  }

  static async getIntakes(query: IntakeListQuery, currentUser: AuthenticatedUser): Promise<{ intakes: IntakeResponse[]; pagination: any }> {
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));
    const skip = (page - 1) * limit;

    const where: any = {
      AND: await screenedMatterConditions(currentUser, { field: 'convertedMatterId', nullable: true }),
    };
    if (query.conflictStatus) where.conflictStatus = query.conflictStatus;
    if (query.practiceAreaId) {
      where.practiceAreaId = normalizePracticeAreaId(query.practiceAreaId) || query.practiceAreaId;
    }
    if (query.search) {
      where.OR = [
        { prospectiveClient: { contains: query.search } },
        { intakeNumber: { contains: query.search } },
        { email: { contains: query.search } },
        { adverseParties: { contains: query.search } },
      ];
    }

    const [total, records] = await Promise.all([
      prisma.intake.count({ where }),
      prisma.intake.findMany({
        where,
        skip,
        take: limit,
        orderBy: { [query.sortBy || 'createdAt']: query.sortOrder || 'desc' },
        include: {
          practiceArea: true,
          reviewedByUser: { select: { id: true, name: true } },
          convertedClient: { select: { id: true, clientNumber: true, name: true } },
          convertedMatter: { select: { id: true, matterNumber: true, title: true } },
        },
      }),
    ]);

    return {
      intakes: records.map(this.formatResponse),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  static async getIntakeByIdOrNumber(idOrNumber: string): Promise<IntakeResponse> {
    const intake = await prisma.intake.findFirst({
      where: {
        OR: [{ id: idOrNumber }, { intakeNumber: idOrNumber }],
      },
      include: {
        practiceArea: true,
        reviewedByUser: { select: { id: true, name: true } },
        convertedClient: { select: { id: true, clientNumber: true, name: true } },
        convertedMatter: { select: { id: true, matterNumber: true, title: true } },
      },
    });

    if (!intake) {
      throw AppError.notFound(`Intake record '${idOrNumber}' not found.`, 'INTAKE_NOT_FOUND');
    }
    return this.formatResponse(intake);
  }

  /**
   * Refuses the same form sent twice. An email alone is not enough: clients come back with a new case, and spouses or
   * colleagues share an address. Those are saved and reported as possible duplicates instead.
   */
  private static async assertNotSentTwice(input: CreateIntakeInput, email: string, practiceAreaId: string | null | undefined): Promise<void> {
    const open = await prisma.intake.findMany({
      where: { email, convertedToClient: false },
      select: { intakeNumber: true, prospectiveClient: true, email: true, phone: true, practiceAreaId: true, matterSummary: true },
    });
    const same = (open || []).find((i) => isSamePerson(i, { name: input.prospectiveClient, email, phone: input.phone }) && (i.practiceAreaId || null) === (practiceAreaId || null) && i.matterSummary === input.matterSummary);
    if (same) {
      throw AppError.conflict(`This intake is already saved as ${same.intakeNumber}. Open it, or change the summary if this is a new case.`, 'DUPLICATE_INTAKE');
    }
  }

  static async createIntake(
    input: CreateIntakeInput,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<IntakeResponse> {
    const canonicalPracticeAreaId = normalizePracticeAreaId(input.practiceAreaId);
    const normalizedEmail = input.email.trim().toLowerCase();
    await this.assertNotSentTwice(input, normalizedEmail, canonicalPracticeAreaId);

    const created: any = await numberedWrite('intake', async () =>
      prisma.intake.create({
        data: {
          intakeNumber: await this.generateIntakeNumber(),
          prospectiveClient: input.prospectiveClient,
          contactPerson: input.contactPerson,
          email: normalizedEmail,
          phone: input.phone,
          practiceAreaId: canonicalPracticeAreaId,
          adverseParties: input.adverseParties,
          matterSummary: input.matterSummary,
          disputeAmount: input.disputeAmount,
          jurisdictionVenue: input.jurisdictionVenue,
          conflictStatus: 'In Review',
        },
        include: { practiceArea: true },
      })
    );

    // Emit INTAKE_PROSPECT_SAVED event immediately for CAT-002 auto-drafting
    DocumentEventBus.emitAsync(
      DOCUMENT_EVENT.INTAKE_PROSPECT_SAVED,
      {
        intakeId: created.id,
        prospectiveClient: input.prospectiveClient,
        practiceAreaId: canonicalPracticeAreaId,
        email: input.email,
        phone: input.phone,
        contactPerson: input.contactPerson,
        matterSummary: input.matterSummary,
      },
      {
        user: { id: context.userId, role: context.userRole, name: 'Intake Staff' } as any,
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      }
    );

    // Run automated conflict scan concurrently with INTAKE_CREATED audit write; skip redundant re-fetches
    const [conflictResult] = await Promise.all([
      this.executeConflictScan(created, context),
      createAuditLog({
        userId: context.userId,
        userRole: context.userRole,
        action: 'INTAKE_CREATED',
        resourceType: 'INTAKE',
        resourceId: created.id,
        details: {
          intakeNumber: created.intakeNumber,
          prospectiveClient: input.prospectiveClient,
          practiceAreaId: canonicalPracticeAreaId,
        },
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      }),
    ]);

    return {
      ...this.formatResponse({
        ...created,
        conflictStatus: conflictResult.conflictStatus,
        reviewedByUserId: null,
        reviewedAt: null,
      }),
      possibleDuplicates: await this.findSamePerson(created),
    };
  }

  /** Earlier intakes and clients with the same email or phone. Reported so staff can decide; nothing is merged. */
  private static async findSamePerson(intake: { id: string; email: string; phone: string }) {
    const digits = (v: unknown) => String(v || '').replace(/\D+/g, '').slice(-10);
    const email = String(intake.email || '').trim().toLowerCase();
    const phone = digits(intake.phone);
    const either = [...(email ? [{ email }] : []), ...(phone.length === 10 ? [{ phone: { endsWith: phone.slice(-4) } }] : [])];
    if (either.length === 0) return [];
    try {
      const [clients, intakes] = await Promise.all([
        prisma.client.findMany({
          where: { status: 'Active', OR: either, NOT: { clientNumber: { startsWith: 'CLT-INT-' } } },
          select: { id: true, clientNumber: true, name: true, email: true, phone: true },
          take: 50,
        }),
        prisma.intake.findMany({
          where: { id: { not: intake.id }, convertedToClient: false, OR: either },
          select: { id: true, intakeNumber: true, prospectiveClient: true, email: true, phone: true },
          take: 50,
        }),
      ]);
      const matched = (r: { email: string; phone: string }) =>
        [r.email?.trim().toLowerCase() === email && 'email', phone.length === 10 && digits(r.phone) === phone && 'phone'].filter(Boolean);
      return [
        ...clients.map((c) => ({ kind: 'client', id: c.id, number: c.clientNumber, name: c.name, matchedOn: matched(c) })),
        ...intakes.map((i) => ({ kind: 'intake', id: i.id, number: i.intakeNumber, name: i.prospectiveClient, matchedOn: matched(i) })),
      ].filter((r) => r.matchedOn.length > 0);
    } catch (err) {
      // The intake is already saved; a failed look-up must not make it seem otherwise.
      logger.error('Duplicate check failed after an intake was saved', { intakeId: intake.id, error: String(err) });
      return [];
    }
  }

  static async updateIntake(
    id: string,
    input: UpdateIntakeInput,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<IntakeResponse> {
    const existing = await this.getIntakeByIdOrNumber(id);

    // Everything the conflict search looks for. A change to any of it makes the old clearance stale (Utah RPC 1.7).
    const searched = (i: {
      prospectiveClient?: string | null;
      contactPerson?: string | null;
      email?: string | null;
      phone?: string | null;
      adverseParties?: string | null;
      matterSummary?: string | null;
    }) => {
      const pi = stripPiMetadataBlock(i.matterSummary).piData;
      return [i.prospectiveClient, i.contactPerson, i.email, String(i.phone || '').replace(/\D+/g, ''), i.adverseParties, pi?.opposingParties, pi?.insuredName]
        .map((v) => String(v || '').trim().toLowerCase())
        .join('\u0000');
    };
    const given = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
    const partiesChanged = searched(existing) !== searched({ ...existing, ...given });

    const canonicalPracticeAreaId =
      input.practiceAreaId !== undefined
        ? normalizePracticeAreaId(input.practiceAreaId)
        : undefined;

    const normalizedEmail =
      input.email !== undefined ? input.email.trim().toLowerCase() : undefined;

    const updated = await prisma.intake.update({
      where: { id: existing.id },
      data: {
        prospectiveClient: input.prospectiveClient,
        contactPerson: input.contactPerson,
        ...(normalizedEmail !== undefined ? { email: normalizedEmail } : {}),
        phone: input.phone,
        adverseParties: input.adverseParties,
        matterSummary: input.matterSummary,
        disputeAmount: input.disputeAmount,
        jurisdictionVenue: input.jurisdictionVenue,
        ...(canonicalPracticeAreaId !== undefined ? { practiceAreaId: canonicalPracticeAreaId } : {}),
        ...(partiesChanged ? { conflictStatus: 'Not Started', reviewedByUserId: null, reviewedAt: null } : {}),
      },
      include: {
        practiceArea: true,
        reviewedByUser: true,
        convertedClient: { select: { id: true, clientNumber: true, name: true } },
        convertedMatter: { select: { id: true, matterNumber: true, title: true } },
      },
    });

    await createAuditLog({
      userId: context.userId,
      userRole: context.userRole,
      action: 'INTAKE_UPDATED',
      resourceType: 'INTAKE',
      resourceId: updated.id,
      details: { intakeNumber: updated.intakeNumber, conflictClearanceReset: partiesChanged },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    // Parties added to an intake that already has a matter must reach that matter's related parties too.
    if (partiesChanged && updated.convertedMatterId && updated.convertedClientId) {
      await RelatedPartyService.seedFromIntakeConversion({
        intake: updated,
        clientId: updated.convertedClientId,
        matterId: updated.convertedMatterId,
        userId: context.userId,
      });
    }

    return this.formatResponse(updated);
  }

  static async runConflictCheck(
    intakeId: string,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<{
    hasConflicts: boolean;
    matches: any[];
    queriedTerms: string[];
    searchedCategories: any[];
    conflictStatus: string;
    scanComplete: boolean;
    incompleteCategories: string[];
  }> {
    const intake = await prisma.intake.findFirst({ where: { OR: [{ id: intakeId }, { intakeNumber: intakeId }] } });
    if (!intake) throw AppError.notFound('Intake record not found.');
    return this.executeConflictScan(intake, context);
  }

  /** One search definition, so the scan, the log view and the clearance check always look for the same things. */
  private static async scanForIntake(intake: any) {
    const { piData } = stripPiMetadataBlock(intake.matterSummary);
    const own = await this.findPlaceholders(prisma, intake.intakeNumber);
    const scan = await this.scanAgainstOthers(intake, piData, own);
    if (own.client && own.matter) return scan;
    // Drafting runs in the background and may have created this intake's own stand-ins while the search ran.
    // Search again, so the intake is never reported as a conflict with itself.
    const now = await this.findPlaceholders(prisma, intake.intakeNumber);
    return now.client?.id !== own.client?.id || now.matter?.id !== own.matter?.id
      ? this.scanAgainstOthers(intake, piData, now)
      : scan;
  }

  private static scanAgainstOthers(intake: any, piData: any, own: { client: any; matter: any }) {
    return RelatedPartyService.scanConflicts({
      names: [
        intake.prospectiveClient,
        intake.contactPerson,
        intake.adverseParties,
        piData?.opposingParties,
        piData?.insuredName,
      ],
      emails: [intake.email],
      phones: [intake.phone],
      excludeIntakeId: intake.id,
      ownClientIds: [intake.convertedClientId, own.client?.id].filter(Boolean),
      ownMatterIds: [intake.convertedMatterId, own.matter?.id].filter(Boolean),
    });
  }

  /** The stand-in client and matter that intake drafts are attached to before conversion. */
  private static async findPlaceholders(db: any, intakeNumber: string): Promise<{ client: any; matter: any }> {
    const intakeSuffix = String(intakeNumber || '').replace(/^INT-/i, '');
    const clientNumbers = [`CLT-INT-${intakeSuffix}`, `CLT-INT-${intakeNumber}`];
    const matterNumbers = [`INTAKE-${intakeSuffix}`, `INTAKE-${intakeNumber}`];
    const read = () =>
      Promise.all([
        db.client.findFirst({ where: { clientNumber: { in: clientNumbers } } }),
        db.matter.findFirst({ where: { matterNumber: { in: matterNumbers } } }),
      ]);
    let [client, matter] = await read();
    // Both are saved in one transaction. Seeing only one means they were saved between the two reads: read again,
    // or the intake would be reported as a conflict with its own stand-in.
    if (Boolean(client) !== Boolean(matter)) [client, matter] = await read();
    return {
      client: client && clientNumbers.includes(client.clientNumber) ? client : null,
      matter: matter && matterNumbers.includes(matter.matterNumber) ? matter : null,
    };
  }

  private static async executeConflictScan(
    intake: any,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<{
    hasConflicts: boolean;
    matches: any[];
    queriedTerms: string[];
    searchedCategories: any[];
    conflictStatus: string;
    scanComplete: boolean;
    incompleteCategories: string[];
  }> {
    const scan = await this.scanForIntake(intake);

    const matches = scan.matches.map((m) => ({
      ...m,
      id: m.recordId,
      label: m.recordCode ? `${m.displayName} (${m.recordCode})` : m.displayName,
      queried: m.queriedTerm,
    }));

    // Automated search NEVER claims human clearance/completion without explicit attorney review
    // A converted intake keeps the review its conversion relied on; a later search only adds to the log.
    const alreadyConverted = Boolean(intake.convertedMatterId || intake.convertedClientId);
    const newStatus = alreadyConverted ? intake.conflictStatus : scan.hasConflicts ? 'Conflict Identified' : 'In Review';

    const searchLogDelegate = (prisma as any).conflictSearchLog;
    const persistSearchLogs = async () => {
      if (scan.matches.length === 0) return;
      const logRows = scan.matches.map((m) => ({
        intakeId: intake.id,
        queriedName: m.queriedTerm,
        matchedEntityType: m.entityType,
        matchedRecordId: m.recordId,
        searchedByUserId: context.userId,
      }));
      if (typeof searchLogDelegate?.createMany === 'function') {
        try {
          await searchLogDelegate.createMany({ data: logRows });
          return;
        } catch {
          // Fall back to individual inserts for partial mocks/schemas
        }
      }
      if (typeof searchLogDelegate?.create === 'function') {
        await Promise.all(
          logRows.map((data) =>
            searchLogDelegate.create({ data }).catch(() => {
              // Non-fatal if test mock only captures partial fields
            })
          )
        );
      }
    };

    const needsIntakeStatusUpdate =
      !alreadyConverted &&
      (intake.conflictStatus !== newStatus ||
      intake.reviewedByUserId != null ||
      intake.reviewedAt != null);

    await Promise.all([
      persistSearchLogs(),
      needsIntakeStatusUpdate
        ? prisma.intake.update({
            where: { id: intake.id },
            data: {
              conflictStatus: newStatus,
              reviewedByUserId: null,
              reviewedAt: null,
            },
          })
        : Promise.resolve(),
      createAuditLog({
        userId: context.userId,
        userRole: context.userRole,
        action: 'INTAKE_CONFLICT_SCAN',
        resourceType: 'INTAKE',
        resourceId: intake.id,
        details: {
          intakeNumber: intake.intakeNumber,
          queriedTerms: scan.queriedTerms,
          matchCount: matches.length,
          searchedCategories: scan.searchedCategories,
          scanComplete: scan.scanComplete,
          incompleteCategories: scan.incompleteCategories,
          resultingStatus: newStatus,
        },
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      }),
    ]);

    // Emit INTAKE_CONFLICT_SEARCH_COMPLETED event for CAT-003 auto-drafting
    DocumentEventBus.emitAsync(
      DOCUMENT_EVENT.INTAKE_CONFLICT_SEARCH_COMPLETED,
      {
        intakeId: intake.id,
        prospectiveClient: intake.prospectiveClient,
        queriedTerms: scan.queriedTerms,
        conflictStatus: newStatus,
        hasConflicts: scan.hasConflicts,
        scanComplete: scan.scanComplete,
        incompleteCategories: scan.incompleteCategories,
        searchedCategories: scan.searchedCategories,
        matches,
        searchedByUserId: context.userId,
      },
      {
        user: { id: context.userId, role: context.userRole, name: 'Compliance Reviewer' } as any,
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      }
    );

    return {
      hasConflicts: scan.hasConflicts,
      matches,
      queriedTerms: scan.queriedTerms,
      searchedCategories: scan.searchedCategories,
      conflictStatus: newStatus,
      scanComplete: scan.scanComplete,
      incompleteCategories: scan.incompleteCategories,
    };
  }

  static async getConflictLogs(idOrNumber: string, options?: { skipScan?: boolean }) {
    const intake = await this.getIntakeByIdOrNumber(idOrNumber);
    const skipScan = Boolean(options?.skipScan);

    const [searchLogs, auditTrail, currentScan] = await Promise.all([
      prisma.conflictSearchLog
        .findMany({
          where: { intakeId: intake.id },
          include: { searchedByUser: { select: { id: true, name: true } } },
          orderBy: { searchedAt: 'desc' },
          take: 100,
        })
        .catch(() => []),
      prisma.auditLog
        .findMany({
          where: {
            resourceType: 'INTAKE',
            resourceId: intake.id,
            action: { in: ['INTAKE_CONFLICT_SCAN', 'INTAKE_CONFLICT_REVIEWED'] },
          },
          orderBy: { timestamp: 'desc' },
          take: 25,
        })
        .catch(() => []),
      skipScan
        ? Promise.resolve(null)
        : this.scanForIntake(intake),
    ]);

    return {
      intake,
      searchLogs: searchLogs.map((l: any) => ({
        id: l.id,
        queriedName: l.queriedName,
        matchedEntityType: l.matchedEntityType,
        matchedRecordId: l.matchedRecordId,
        searchedByName: l.searchedByUser?.name || null,
        searchedAt: l.searchedAt instanceof Date ? l.searchedAt.toISOString() : l.searchedAt,
      })),
      auditTrail: auditTrail.map((a: any) => ({
        id: a.id,
        action: a.action,
        userName: a.userName,
        details: a.details,
        timestamp: a.timestamp instanceof Date ? a.timestamp.toISOString() : a.timestamp,
      })),
      ...(currentScan
        ? {
            liveMatches: currentScan.matches.map((m) => ({
              ...m,
              id: m.recordId,
              label: m.recordCode ? `${m.displayName} (${m.recordCode})` : m.displayName,
              queried: m.queriedTerm,
            })),
            queriedTerms: currentScan.queriedTerms,
            searchedCategories: currentScan.searchedCategories,
            scanComplete: currentScan.scanComplete,
            incompleteCategories: currentScan.incompleteCategories,
          }
        : {}),
    };
  }

  static async clearConflict(
    id: string,
    input: ClearConflictInput,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<IntakeResponse> {
    const existing = await prisma.intake.findFirst({
      where: {
        OR: [{ id }, { intakeNumber: id }],
      },
    });
    if (!existing) {
      throw AppError.notFound(`Intake record '${id}' not found.`, 'INTAKE_NOT_FOUND');
    }

    const statusMap: Record<string, string> = {
      REVIEW_COMPLETED: 'Review Completed',
      POTENTIAL_MATCH: 'Conflict Identified',
      NOT_SEARCHED: 'Not Started',
    };
    const resolvedStatus = statusMap[input.status] || input.status;

    // The decision is recorded against the signed-in user, who must be a real, active account.
    const reviewer = await prisma.user.findUnique({
      where: { id: context.userId },
      select: { id: true, status: true, name: true },
    });
    if (!reviewer || reviewer.status !== 'Active') {
      throw AppError.forbidden('Only an active staff account can record a conflict decision.', 'REVIEWER_NOT_ACTIVE');
    }

    const isClearing = this.isConflictClearedForConversion(resolvedStatus);
    const clearedScan = isClearing ? await this.assertSearchSupportsClearance(existing, context) : null;

    const [updated] = await Promise.all([
      prisma.intake.update({
        where: { id: existing.id },
        data: {
          conflictStatus: resolvedStatus,
          conflictNotes: input.notes,
          reviewedByUserId: context.userId,
          reviewedAt: new Date(),
        },
        include: {
          practiceArea: true,
          reviewedByUser: true,
          convertedClient: { select: { id: true, clientNumber: true, name: true } },
          convertedMatter: { select: { id: true, matterNumber: true, title: true } },
        },
      }),
      createAuditLog({
        userId: context.userId,
        userRole: context.userRole,
        action: 'INTAKE_CONFLICT_REVIEWED',
        resourceType: 'INTAKE',
        resourceId: existing.id,
        details: { conflictStatus: resolvedStatus, notes: input.notes },
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      }),
    ]);

    // The report on file must show the decision, not only the search that came before it.
    if (clearedScan) {
      DocumentEventBus.emitAsync(
        DOCUMENT_EVENT.INTAKE_CONFLICT_SEARCH_COMPLETED,
        {
          intakeId: existing.id,
          prospectiveClient: existing.prospectiveClient,
          queriedTerms: clearedScan.queriedTerms,
          conflictStatus: 'Cleared',
          hasConflicts: clearedScan.matches.length > 0,
          scanComplete: true,
          searchedCategories: clearedScan.searchedCategories,
          matches: clearedScan.matches.map((m) => ({
            id: m.recordId,
            entityType: m.entityType,
            displayName: m.displayName,
            queriedTerm: m.queriedTerm,
          })),
          reviewerName: reviewer.name,
          reviewerNotes: input.notes,
          searchedByUserId: context.userId,
        },
        {
          user: { id: context.userId, role: context.userRole, name: reviewer.name } as any,
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
        }
      );
    }

    return this.formatResponse(updated);
  }

  /**
   * A clearance is only worth something if every source was read and the reviewer has seen every match.
   * So the search runs again here: an unreadable source, or a match not shown before, stops the clearance.
   */
  private static async assertSearchSupportsClearance(
    intake: any,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<ConflictScanResult> {
    const scan = await this.scanForIntake(intake);
    if (!scan.scanComplete) {
      throw new AppError(
        `The conflict search could not read: ${scan.incompleteCategories.join(', ')}. Run the search again before clearing this intake.`,
        409,
        'CONFLICT_SCAN_INCOMPLETE',
        { incompleteCategories: scan.incompleteCategories }
      );
    }
    if (!scan.matches.length) return scan;
    const shown = await prisma.conflictSearchLog.findMany({
      where: { intakeId: intake.id },
      select: { matchedEntityType: true, matchedRecordId: true },
    });
    const seen = new Set(shown.map((l) => `${l.matchedEntityType}:${l.matchedRecordId}`));
    const unseen = scan.matches.filter((m) => !seen.has(`${m.entityType}:${m.recordId}`));
    if (unseen.length) {
      await this.executeConflictScan(intake, context);
      throw new AppError(
        `${unseen.length} possible match(es) have appeared since the last search. Review them, then record your decision again.`,
        409,
        'CONFLICT_REVIEW_OUTDATED',
        { matches: unseen.map((m) => ({ entityType: m.entityType, recordId: m.recordId, displayName: m.displayName, matchedField: m.matchedField })) }
      );
    }
    return scan;
  }

  private static isConflictClearedForConversion(status: string): boolean {
    return ['Cleared', 'Waiver Obtained', 'Review Completed', 'REVIEW_COMPLETED'].includes(status);
  }

  private static readonly CONVERTED_INCLUDE = {
    practiceArea: true,
    reviewedByUser: true,
    convertedClient: { select: { id: true, clientNumber: true, name: true } },
    convertedMatter: { select: { id: true, matterNumber: true, title: true } },
  };

  /** Holds the intake for the rest of the transaction, so two conversions cannot run on it together. */
  private static async lockIntake(tx: any, id: string): Promise<any> {
    await tx.$queryRaw`SELECT id FROM intakes WHERE id = ${id} FOR UPDATE`;
    return tx.intake.findUnique({ where: { id } });
  }

  private static assertCleared(intake: any, action: string): void {
    if (!this.isConflictClearedForConversion(intake.conflictStatus)) {
      throw AppError.badRequest(
        `Cannot ${action}: Conflict status is '${intake.conflictStatus}'. Conflict review must be completed (Cleared, Review Completed, or Waiver Obtained) first.`,
        'CONFLICT_NOT_CLEARED'
      );
    }
  }

  /**
   * Looks up only the id. Call it BEFORE the transaction: a plain read inside the transaction, ahead of
   * lockIntake(), fixes MySQL's snapshot, so a second request would not see the first one's conversion
   * and would open a duplicate client and matter.
   */
  private static async resolveIntakeId(idOrNumber: string): Promise<string> {
    const ref = await prisma.intake.findFirst({
      where: { OR: [{ id: idOrNumber }, { intakeNumber: idOrNumber }] },
      select: { id: true },
    });
    if (!ref) {
      throw AppError.notFound(`Intake record '${idOrNumber}' not found.`, 'INTAKE_NOT_FOUND');
    }
    return ref.id;
  }

  /** Finds or creates the client for a locked intake. Every write uses the caller's transaction. */
  private static async provisionClient(
    tx: any,
    intake: any,
    input: { clientType: ConvertToIntakeClientInput['clientType']; assignedAttorneyId?: string },
    context: { userId: string; userName?: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<{ client: any; reusedExistingClient: boolean; possibleDuplicates: any[] }> {
    const { cleanSummary } = stripPiMetadataBlock(intake.matterSummary);
    const marker = `Converted from Intake ${intake.intakeNumber}.`;

    // An earlier conversion that stopped half way left its client behind, unlinked.
    const leftover = await tx.client.findFirst({ where: { notes: { contains: marker } } });
    if (leftover) return { client: leftover, reusedExistingClient: true, possibleDuplicates: [] };

    const placeholder = (await this.findPlaceholders(tx, intake.intakeNumber)).client;

    // Same name, email and phone is the same person coming back. Anyone else is never joined to that client here: the
    // matter would be open to them in the portal. Nor can they become a client with that email, which is the portal
    // sign-in, so staff decide.
    const normalizedEmail = String(intake.email || '').trim().toLowerCase();
    const sameEmail = normalizedEmail
      ? (
          await tx.client.findMany({
            where: { email: normalizedEmail, status: 'Active' },
            select: { id: true, clientNumber: true, name: true, email: true, phone: true },
            orderBy: { createdAt: 'asc' },
          })
        ).filter(
          (c: any) =>
            c.id !== placeholder?.id &&
            !String(c.clientNumber).startsWith('CLT-INT-') &&
            String(c.email || '').trim().toLowerCase() === normalizedEmail
        )
      : [];
    const same = sameEmail.find((c: any) => isSamePerson(intake, c));
    if (same) return { client: same, reusedExistingClient: true, possibleDuplicates: [] };
    if (sameEmail.length > 0) {
      const [c] = sameEmail;
      throw AppError.conflict(
        `Client ${c.clientNumber} (${c.name}) already uses the email ${normalizedEmail}, but the name or phone differs. If this is the same client, link the intake to that client. If not, enter a different email on the intake.`,
        'DUPLICATE_CLIENT_EMAIL'
      );
    }

    const actor = await tx.user.findUnique({ where: { id: context.userId }, select: { role: true } });
    const client = await ClientService.createClient(
      {
        name: intake.prospectiveClient,
        type: input.clientType,
        primaryContact: intake.contactPerson || undefined,
        email: intake.email,
        phone: intake.phone,
        assignedAttorneyId:
          input.assignedAttorneyId ||
          (['attorney', 'super_admin'].includes(actor?.role) ? context.userId : undefined),
        status: 'Active',
        portalAccessEnabled: false,
        notes: `${marker}${cleanSummary ? ` Summary: ${cleanSummary}` : ''}`,
      },
      {
        userId: context.userId,
        userName: context.userName || 'Legal Staff',
        userRole: context.userRole,
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      },
      { tx, promoteClientId: placeholder?.id }
    );
    return {
      client,
      reusedExistingClient: false,
      possibleDuplicates: [],
    };
  }

  static async convertToClient(
    id: string,
    input: ConvertToIntakeClientInput,
    context: { userId: string; userName?: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<{ client: any; intake: IntakeResponse; reusedExistingClient: boolean; possibleDuplicates: any[] }> {
    const intakeId = await this.resolveIntakeId(id);

    return prisma.$transaction(
      async (tx: any) => {
        const intake = await this.lockIntake(tx, intakeId);
        if (intake.convertedToClient && intake.convertedClientId) {
          throw AppError.conflict('Intake has already been converted to a client.', 'ALREADY_CONVERTED');
        }
        this.assertCleared(intake, 'onboard client');

        const provisioned = await this.provisionClient(tx, intake, input, context);
        const updatedIntake = await tx.intake.update({
          where: { id: intake.id },
          data: { convertedToClient: true, convertedClientId: provisioned.client.id },
          include: this.CONVERTED_INCLUDE,
        });
        await this.auditClientConversion(tx, intake, provisioned, context);
        return { ...provisioned, intake: this.formatResponse(updatedIntake) };
      },
      { maxWait: 15000, timeout: 30000 }
    );
  }

  private static async auditClientConversion(
    tx: any,
    intake: any,
    provisioned: { client: any; reusedExistingClient: boolean },
    context: { userId: string; userName?: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<void> {
    await createAuditLog({
      userId: context.userId,
      userName: context.userName || 'Legal Staff',
      userRole: context.userRole,
      action: 'INTAKE_CONVERTED_TO_CLIENT',
      resourceType: 'INTAKE',
      resourceId: intake.id,
      details: {
        intakeNumber: intake.intakeNumber,
        clientId: provisioned.client.id,
        clientNumber: provisioned.client.clientNumber,
        clientName: provisioned.client.name,
        reusedExistingClient: provisioned.reusedExistingClient,
      },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      client: tx,
      throwOnError: true,
    });
  }

  /**
   * Opens the matter for an intake. Client, matter, related parties, incident and the intake's own link
   * are one transaction: either all of them exist afterwards or none do. Drafting starts after the commit.
   */
  static async convertToMatter(
    id: string,
    input: ConvertToIntakeMatterInput,
    context: { userId: string; userName?: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<{ matter: any; intake: IntakeResponse; warnings: Array<{ code: string; message: string }> }> {
    const intakeId = await this.resolveIntakeId(id);
    const { PersonalInjuryService } = await import('../personal-injury/pi.service.js');
    const afterCommit: Array<() => void> = [];
    const warnings: Array<{ code: string; message: string }> = [];

    const done = await prisma.$transaction(
      async (tx: any) => {
        const intake = await this.lockIntake(tx, intakeId);
        if (intake.convertedMatterId) {
          throw AppError.conflict(
            `Intake '${intake.intakeNumber}' has already been converted to a matter.`,
            'ALREADY_CONVERTED'
          );
        }
        this.assertCleared(intake, 'open matter');
        if (input.clientId && intake.convertedClientId && input.clientId !== intake.convertedClientId) {
          throw AppError.conflict(
            'This intake was already converted to a different client. Open the matter under that client.',
            'INTAKE_CLIENT_CONFLICT'
          );
        }

        const { cleanSummary, piData, answers } = stripPiMetadataBlock(intake.matterSummary);
        const practiceAreaId =
          normalizePracticeAreaId(input.practiceAreaId) || normalizePracticeAreaId(intake.practiceAreaId) || 'pa-civ';
        const isPI = practiceAreaId === 'pa-pi';

        if (input.statuteOfLimitations) {
          const deadline = Date.parse(input.statuteOfLimitations);
          const accident = isPI && piData?.accidentDate ? Date.parse(piData.accidentDate) : NaN;
          if (!Number.isNaN(accident) && deadline <= accident) {
            throw AppError.badRequest(
              'The statute of limitations date must be after the accident date.',
              'INVALID_STATUTE_OF_LIMITATIONS'
            );
          }
          if (deadline < Date.now()) {
            warnings.push({
              code: 'STATUTE_OF_LIMITATIONS_PASSED',
              message: 'The statute of limitations date entered has already passed. An attorney must confirm it.',
            });
          }
        } else if (['pa-pi', 'pa-civ'].includes(practiceAreaId)) {
          warnings.push({
            code: 'STATUTE_OF_LIMITATIONS_MISSING',
            message: 'No statute of limitations date was entered. An attorney must set it on the matter.',
          });
        }

        let clientId: string | null = input.clientId || intake.convertedClientId;
        if (!clientId) {
          const provisioned = await this.provisionClient(
            tx,
            intake,
            { clientType: 'Individual', assignedAttorneyId: input.responsibleAttorneyId },
            context
          );
          clientId = provisioned.client.id as string;
          await this.auditClientConversion(tx, intake, provisioned, context);
        }

        const hasAdverse = intake.adverseParties && !['none', 'n/a'].includes(intake.adverseParties.trim().toLowerCase());
        const title =
          input.title?.trim() ||
          (hasAdverse
            ? `${intake.prospectiveClient} v. ${intake.adverseParties}`.slice(0, 250)
            : `${intake.prospectiveClient} - Legal Matter`);

        // Only a matter left behind by this intake's own interrupted conversion is picked up again.
        // Another matter that merely has the same title is a different case and is never adopted.
        const owner = await tx.client.findUnique({ where: { id: clientId } });
        const cameFromThisIntake = String(owner?.notes || '').includes(`Converted from Intake ${intake.intakeNumber}.`);
        const leftover = cameFromThisIntake
          ? await tx.matter.findFirst({ where: { clientId, title, createdAt: { gte: intake.createdAt } } })
          : null;
        const leftoverTaken = leftover
          ? await tx.intake.findFirst({ where: { convertedMatterId: leftover.id }, select: { id: true } })
          : null;

        const placeholders = await this.findPlaceholders(tx, intake.intakeNumber);
        const matter =
          leftover && !leftoverTaken && leftover.id !== placeholders.matter?.id
            ? leftover
            : await MatterService.createMatter(
                {
                  title,
                  clientId,
                  practiceAreaId,
                  responsibleAttorneyId: input.responsibleAttorneyId,
                  assignedStaffId: input.assignedStaffId || undefined,
                  billingType: input.billingType,
                  hourlyRate: input.hourlyRate ?? undefined,
                  flatFeeAmount: input.flatFeeAmount ?? undefined,
                  contingencyPercentage: input.contingencyPercentage ?? undefined,
                  budget: input.budget ?? Number(intake.disputeAmount || 0),
                  status: input.status || 'Active',
                  openDate: input.openDate || undefined,
                  statuteOfLimitations: input.statuteOfLimitations || undefined,
                  nextCourtDate: input.nextCourtDate || undefined,
                  courtName: input.courtName !== undefined ? input.courtName : intake.jurisdictionVenue,
                  judge: input.judge ?? undefined,
                  caseDocketNumber: input.caseDocketNumber ?? undefined,
                  assignedStaffRole: 'paralegal',
                  isEthicalWallEnabled: input.isEthicalWallEnabled ?? false,
                  ethicalWallExcludedRole: input.ethicalWallExcludedRole ?? undefined,
                  description: stripPiMetadataBlock(input.description).cleanSummary || cleanSummary,
                },
                {
                  userId: context.userId,
                  userName: context.userName || 'Legal Staff',
                  userRole: context.userRole,
                  ipAddress: context.ipAddress,
                  userAgent: context.userAgent,
                },
                { tx, afterCommit, promoteMatterId: placeholders.matter?.id }
              );

        // The placeholder matter's drafts now belong to the chosen client; its stand-in client is retired.
        if (placeholders.matter && placeholders.matter.id === matter.id && placeholders.matter.clientId !== clientId) {
          const from = { matterId: matter.id, clientId: placeholders.matter.clientId };
          await tx.documentDraft.updateMany({ where: from, data: { clientId } });
          await tx.document.updateMany({ where: from, data: { clientId } });
        }
        if (placeholders.client && placeholders.client.id !== clientId) {
          await tx.client.update({
            where: { id: placeholders.client.id },
            data: { status: 'Inactive', notes: `Intake placeholder for ${intake.intakeNumber}. Replaced by ${owner?.clientNumber || clientId}.` },
          });
        }

        const updatedIntake = await tx.intake.update({
          where: { id: intake.id },
          data: { convertedToClient: true, convertedClientId: clientId, convertedMatterId: matter.id },
          include: this.CONVERTED_INCLUDE,
        });

        await RelatedPartyService.seedFromIntakeConversion({
          intake,
          clientId,
          matterId: matter.id,
          userId: context.userId,
          tx,
        });

        let incidentInput: any = null;
        let policy: any = null;
        if (isPI && piData) {
          const accidentDate = piData.accidentDate && !Number.isNaN(Date.parse(piData.accidentDate)) ? piData.accidentDate : undefined;
          if (piData.accidentDate && !accidentDate) {
            warnings.push({
              code: 'ACCIDENT_DATE_UNREADABLE',
              message: `The accident date '${piData.accidentDate}' could not be read. Enter it on the matter's incident page.`,
            });
          }
          incidentInput = {
            incidentDate: accidentDate,
            accidentType: piData.accidentType || undefined,
            incidentLocation: piData.accidentLocation || undefined,
            description: piData.incidentDescription || cleanSummary || undefined,
            notes: piData.additionalNotes || undefined,
            insurancePolicy: piData.insuranceCompany
              ? {
                  coverageType: 'Liability',
                  insuranceCompany: piData.insuranceCompany,
                  insuredName: piData.insuredName || undefined,
                  claimNumber: piData.claimNumber || undefined,
                  policyNumber: piData.policyNumber || undefined,
                  adjusterName: piData.adjusterName || undefined,
                  adjusterPhone: piData.adjusterPhone || undefined,
                  adjusterEmail: piData.adjusterEmail || undefined,
                  status: 'Active',
                }
              : undefined,
          };
          policy = (await PersonalInjuryService.writeIncident(tx, matter.id, incidentInput)).policy;
        } else if (isPI && String(intake.matterSummary).includes('[PI_INTAKE_DATA:')) {
          warnings.push({
            code: 'PI_QUESTIONNAIRE_UNREADABLE',
            message: 'The injury questionnaire on this intake is damaged and was not copied. Enter the incident on the matter.',
          });
        }

        await createAuditLog({
          userId: context.userId,
          userName: context.userName || 'Legal Staff',
          userRole: context.userRole,
          action: 'INTAKE_CONVERTED_TO_MATTER',
          resourceType: 'INTAKE',
          resourceId: intake.id,
          details: {
            intakeNumber: intake.intakeNumber,
            clientId,
            matterId: matter.id,
            matterNumber: matter.matterNumber,
            matterTitle: matter.title,
            warnings: warnings.map((w) => w.code),
          },
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
          client: tx,
          throwOnError: true,
        });

        return { intake, updatedIntake, matter, clientId, practiceAreaId, incidentInput, policy, answers };
      },
      { maxWait: 15000, timeout: 45000 }
    );

    const { intake, matter } = done;
    afterCommit.forEach((run) => run());

    // Emit MATTER_CREATED_FROM_INTAKE event for CAT-010 auto-drafting
    DocumentEventBus.emitAsync(
      DOCUMENT_EVENT.MATTER_CREATED_FROM_INTAKE,
      {
        intakeId: intake.id,
        intakeNumber: intake.intakeNumber,
        matterId: matter.id,
        matterNumber: matter.matterNumber,
        matterTitle: matter.title,
        clientId: done.clientId,
        clientName: intake.prospectiveClient,
        practiceAreaId: done.practiceAreaId,
        responsibleAttorneyId: input.responsibleAttorneyId,
      },
      {
        user: { id: context.userId, role: context.userRole, name: context.userName || 'Responsible Attorney' } as any,
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      }
    );

    if (done.incidentInput) {
      try {
        await PersonalInjuryService.draftFromIncident(
          matter.id,
          done.incidentInput,
          done.policy,
          { id: context.userId, name: context.userName || 'Responsible Attorney', email: '', role: context.userRole } as any,
          { ipAddress: context.ipAddress, userAgent: context.userAgent }
        );
      } catch (err: any) {
        logger.error('Incident draft failed after intake conversion', { matterId: matter.id, error: String(err?.message || err) });
        warnings.push({
          code: 'INCIDENT_DRAFT_FAILED',
          message: 'The matter and incident were saved, but the insurer notice draft was not created. Save the incident again to retry.',
        });
      }
    }

    const caseStore = PRACTICE_CASES[done.practiceAreaId];
    if (done.answers && caseStore && normalizePracticeAreaId(done.answers.practiceAreaId) === done.practiceAreaId) {
      try {
        await caseStore.save(matter.id, done.answers.values, { id: context.userId, role: context.userRole } as any);
      } catch (err: any) {
        logger.error('Intake answers were not copied to the case record', { matterId: matter.id, error: String(err?.message || err) });
        warnings.push({
          code: 'QUESTIONNAIRE_NOT_COPIED',
          message: `The matter was created, but the questionnaire answers were not copied to its ${caseStore.config.label} details. ${
            err instanceof AppError ? err.message : 'They are still on the intake.'
          }`,
        });
      }
    }

    return { matter, intake: this.formatResponse(done.updatedIntake), warnings };
  }

  static async bookConsultation(
    intakeId: string,
    data: {
      consultationDate: string;
      consultationTime?: string;
      location?: string;
      attorneyId?: string;
      preparationInstructions?: string;
      notes?: string;
    },
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string }
  ) {
    const intake = await this.getIntakeByIdOrNumber(intakeId);

    DocumentEventBus.emitAsync(
      DOCUMENT_EVENT.INTAKE_CONSULTATION_BOOKED,
      {
        intakeId: intake.id,
        matterId: intake.convertedMatterId || undefined,
        clientId: intake.convertedClientId || undefined,
        prospectiveClient: intake.prospectiveClient,
        consultationDate: data.consultationDate,
        consultationTime: data.consultationTime,
        location: data.location,
        attorneyId: data.attorneyId,
        preparationInstructions: data.preparationInstructions,
        notes: data.notes,
      },
      {
        user: { id: context.userId, role: context.userRole, name: 'Intake Staff' } as any,
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      }
    );

    return { success: true, intakeId: intake.id, consultationDate: data.consultationDate };
  }

  static async rescheduleConsultation(
    intakeId: string,
    data: {
      consultationDate: string;
      consultationTime?: string;
      location?: string;
      attorneyId?: string;
      rescheduleReason?: string;
      notes?: string;
    },
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string }
  ) {
    const intake = await this.getIntakeByIdOrNumber(intakeId);

    DocumentEventBus.emitAsync(
      DOCUMENT_EVENT.INTAKE_CONSULTATION_RESCHEDULED,
      {
        intakeId: intake.id,
        matterId: intake.convertedMatterId || undefined,
        clientId: intake.convertedClientId || undefined,
        prospectiveClient: intake.prospectiveClient,
        consultationDate: data.consultationDate,
        consultationTime: data.consultationTime,
        location: data.location,
        attorneyId: data.attorneyId,
        rescheduleReason: data.rescheduleReason,
        notes: data.notes,
      },
      {
        user: { id: context.userId, role: context.userRole, name: 'Intake Staff' } as any,
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      }
    );

    return { success: true, intakeId: intake.id, rescheduledDate: data.consultationDate };
  }

  /**
   * Safe administrative synchronization: Links an existing client and/or matter to an intake record
   * without creating duplicate records or bypassing conflict clearance requirements.
   */
  static async linkExistingConversion(
    intakeIdOrNumber: string,
    params: { clientId: string; matterId?: string },
    context: { userId: string; userName?: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<IntakeResponse> {
    const updated = await prisma.$transaction(async (tx) => {
      const intake = await tx.intake.findFirst({
        where: {
          OR: [{ id: intakeIdOrNumber }, { intakeNumber: intakeIdOrNumber }],
        },
        include: {
          practiceArea: true,
          reviewedByUser: true,
          convertedClient: { select: { id: true, clientNumber: true, name: true } },
          convertedMatter: { select: { id: true, matterNumber: true, title: true } },
        },
      });
      if (!intake) {
        throw AppError.notFound(`Intake '${intakeIdOrNumber}' was not found.`, 'INTAKE_NOT_FOUND');
      }

      if (!this.isConflictClearedForConversion(intake.conflictStatus)) {
        throw AppError.badRequest(
          `Cannot link conversion: Intake conflict status is '${intake.conflictStatus}'. Conflict clearance required.`,
          'CONFLICT_NOT_CLEARED'
        );
      }

      const client = await tx.client.findFirst({
        where: {
          OR: [{ id: params.clientId }, { clientNumber: params.clientId }],
        },
        select: { id: true, clientNumber: true, name: true },
      });
      if (!client) {
        throw AppError.notFound(`Target client '${params.clientId}' was not found.`, 'CLIENT_NOT_FOUND');
      }

      let matter: any = null;
      if (params.matterId) {
        matter = await tx.matter.findFirst({
          where: {
            OR: [{ id: params.matterId }, { matterNumber: params.matterId }],
          },
          select: { id: true, matterNumber: true, title: true, clientId: true },
        });
        if (!matter) {
          throw AppError.notFound(`Target matter '${params.matterId}' was not found.`, 'MATTER_NOT_FOUND');
        }
        if (matter.clientId !== client.id) {
          throw AppError.badRequest(
            `Target matter '${matter.matterNumber}' belongs to client '${matter.clientId}', not '${client.id}'.`,
            'CLIENT_MATTER_MISMATCH'
          );
        }
      }

      // Safety guard: prevent accidental cross-linking if already converted to a different record
      if (intake.convertedClientId && intake.convertedClientId !== client.id) {
        throw AppError.conflict(
          `Intake '${intake.intakeNumber}' is already converted to a different client ('${intake.convertedClientId}').`,
          'INTAKE_CLIENT_CONFLICT'
        );
      }
      if (intake.convertedMatterId && matter && intake.convertedMatterId !== matter.id) {
        throw AppError.conflict(
          `Intake '${intake.intakeNumber}' is already converted to a different matter ('${intake.convertedMatterId}').`,
          'INTAKE_MATTER_CONFLICT'
        );
      }

      const res = await tx.intake.update({
        where: { id: intake.id },
        data: {
          convertedToClient: true,
          convertedClientId: client.id,
          convertedMatterId: matter ? matter.id : intake.convertedMatterId,
        },
        include: {
          practiceArea: true,
          reviewedByUser: true,
          convertedClient: { select: { id: true, clientNumber: true, name: true } },
          convertedMatter: { select: { id: true, matterNumber: true, title: true } },
        },
      });

      return { updatedRecord: res, client, matter, intakeNumber: intake.intakeNumber, intakeId: intake.id };
    }, {
      maxWait: 10000,
      timeout: 20000,
    });

    await createAuditLog({
      userId: context.userId,
      userName: context.userName || 'Legal Staff',
      userRole: context.userRole,
      action: 'INTAKE_CONVERSION_LINKED',
      resourceType: 'INTAKE',
      resourceId: updated.intakeId,
      details: {
        intakeNumber: updated.intakeNumber,
        clientId: updated.client.id,
        clientNumber: updated.client.clientNumber,
        matterId: updated.matter?.id || null,
        matterNumber: updated.matter?.matterNumber || null,
      },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return this.formatResponse(updated.updatedRecord);
  }
}

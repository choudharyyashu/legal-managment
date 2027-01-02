import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { numberedWrite } from '../../utils/numbered-write.js';
import {
  CreateMatterInput,
  UpdateMatterInput,
  UpdateMatterStatusInput,
  AssignStaffInput,
  MatterQueryInput,
} from './matter.validation.js';
import { MatterResponse, MatterStaffResponse } from './matter.types.js';
import { contestedMatters, setLitigationContested } from '../../utils/late-columns.js';
import { withCurrentIncident } from '../../utils/incident-summary.js';
import { WorkflowRulesService } from '../workflows/workflow-rules.service.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { normalizePracticeAreaId } from '../../utils/practiceAreaCanonical.js';
import { logger } from '../../utils/logger.js';
import { isMissingTableError } from '../related-parties/related-party.service.js';
import { DocumentEventBus, buildDomainEventContext } from '../documents/events/event-bus.js';
import { RecordTriggers } from '../documents/events/catalog-record-triggers.js';
import { invalidateScreenedMatterCache } from '../../utils/screenedMatterCache.js';
import { assertMatterCanClose } from './matter-closing.js';
import { COURT_SUMMARY_SELECT, courtSummary } from '../litigation/court-summary.js';
import { firmDate } from '../../utils/firm-time.js';
import { changeCaseFile } from '../practice-areas/case-file.js';

export class MatterService {
  /**
   * Helper to parse Ethical Wall metadata from matter description.
   * Format: [ETHICAL_WALL:ENABLED:Excluded=Paralegal Staff]\n{cleanDescription}
   */
  public static parseEthicalWall(description: string | null): {
    isEthicalWallEnabled: boolean;
    ethicalWallExcludedRole: string | null;
    cleanDescription: string | null;
  } {
    if (!description) {
      return { isEthicalWallEnabled: false, ethicalWallExcludedRole: null, cleanDescription: null };
    }

    const match = description.match(/^\[ETHICAL_WALL:ENABLED(?::Excluded=([^\]]+))?\]\r?\n?/);
    if (match) {
      const excludedRole = match[1] || 'Non-Assigned Personnel';
      const clean = description.replace(match[0], '').trim() || null;
      return {
        isEthicalWallEnabled: true,
        ethicalWallExcludedRole: excludedRole,
        cleanDescription: clean,
      };
    }

    return {
      isEthicalWallEnabled: false,
      ethicalWallExcludedRole: null,
      cleanDescription: description,
    };
  }

  /**
   * Helper to serialize Ethical Wall metadata into description field.
   */
  public static serializeEthicalWall(
    cleanDescription: string | null | undefined,
    isEnabled: boolean,
    excludedRole?: string | null
  ): string | null {
    const desc = cleanDescription?.trim() || '';
    if (!isEnabled) {
      return desc || null;
    }
    const roleTag = excludedRole?.trim() || 'Non-Assigned Personnel';
    return `[ETHICAL_WALL:ENABLED:Excluded=${roleTag}]\n${desc}`.trim();
  }

  /**
   * Concurrency-safe unique matter number generator.
   * Format: {YY}-{PA_CODE}-{SEQUENCE} (e.g., 26-CIV-0101, 26-PI-0102)
   */
  public static async generateMatterNumber(practiceAreaCode: string): Promise<string> {
    const currentYearShort = String(new Date().getFullYear()).slice(-2);
    const prefix = `${currentYearShort}-${practiceAreaCode.toUpperCase()}-`;

    const latestMatter = await prisma.matter.findFirst({
      where: { matterNumber: { startsWith: prefix } },
      orderBy: { matterNumber: 'desc' },
      select: { matterNumber: true },
    });

    let nextSeq = 101;
    if (latestMatter?.matterNumber) {
      const parts = latestMatter.matterNumber.split('-');
      const lastSeq = parseInt(parts[parts.length - 1], 10);
      if (!isNaN(lastSeq)) {
        nextSeq = lastSeq + 1;
      }
    }

    let candidate = `${prefix}${String(nextSeq).padStart(4, '0')}`;

    // Collision safety is enforced by the unique constraint plus the retry loop in createMatter();
    // a pre-flight existence lookup per candidate would add an extra remote round trip on every create.
    return candidate;
  }

  /**
   * Validates whether a user has authorized access to a matter under Utah RPC 1.6 & RPC 1.10 Ethical Walls.
   */
  public static isUserAuthorizedForMatter(
    matter: any,
    user: AuthenticatedUser
  ): boolean {
    // 1. Super Admin has firm-wide supervisory authority (Utah RPC 5.1)
    if (user.role === 'super_admin') {
      return true;
    }

    // 2. Lead Responsible Attorney always has access
    if (matter.responsibleAttorneyId === user.id) {
      return true;
    }

    const { isEthicalWallEnabled, ethicalWallExcludedRole } = this.parseEthicalWall(matter.description);

    // 3. If NO ethical wall is enabled, any authenticated user with matters:view is authorized
    if (!isEthicalWallEnabled) {
      return true;
    }

    // 4. When Ethical Wall IS enabled:
    // Check if user is explicitly assigned in MatterStaffAssignment
    const assignments: any[] = matter.staffAssignments || [];
    const assignment = assignments.find((sa) => sa.userId === user.id);

    if (!assignment) {
      // User is completely unassigned on an ethical wall matter -> DENIED
      return false;
    }

    // If an excluded category is defined (e.g. "Paralegal Staff" or role match)
    if (ethicalWallExcludedRole) {
      const lowerExcluded = ethicalWallExcludedRole.toLowerCase();
      if (lowerExcluded.includes('paralegal') && user.role === 'paralegal') {
        return false;
      }
      if (lowerExcluded.includes('attorney') && user.role === 'attorney' && matter.responsibleAttorneyId !== user.id) {
        return false;
      }
    }

    return true;
  }

  /**
   * Formats raw Prisma matter record into consistent frontend MatterResponse
   */
  public static formatMatter(raw: any): MatterResponse {
    const { isEthicalWallEnabled, ethicalWallExcludedRole, cleanDescription } =
      this.parseEthicalWall(raw.description);

    const assignedStaff: MatterStaffResponse[] = (raw.staffAssignments || []).map((sa: any) => ({
      userId: sa.user?.id || sa.userId,
      userCode: sa.user?.userCode || 'USR-xxx',
      name: sa.user?.name || 'Assigned Staff',
      role: sa.user?.role || 'staff',
      title: sa.user?.title || null,
      assignmentRole: sa.assignmentRole,
      assignedAt: sa.assignedAt,
    }));

    return {
      id: raw.id,
      matterNumber: raw.matterNumber,
      clientId: raw.clientId,
      clientName: raw.client?.name || 'Client Entity',
      clientNumber: raw.client?.clientNumber,
      title: raw.title,
      practiceAreaId: raw.practiceAreaId,
      practiceAreaName: raw.practiceArea?.name || 'Practice Area',
      practiceAreaCode: raw.practiceArea?.code || 'GEN',
      practiceAreaColor: raw.practiceArea?.brandColor,
      currentStageId: raw.currentStageId || null,
      ...(raw.currentStage !== undefined ? { currentStageName: raw.currentStage?.stageName || null } : {}),
      status: raw.status,
      responsibleAttorneyId: raw.responsibleAttorneyId,
      responsibleAttorneyName: raw.responsibleAttorney?.name || 'Lead Counsel',
      billingType: raw.billingType,
      hourlyRate: raw.hourlyRate !== null ? Number(raw.hourlyRate) : null,
      flatFeeAmount: raw.flatFeeAmount !== null ? Number(raw.flatFeeAmount) : null,
      contingencyPercentage: raw.contingencyPercentage !== null ? Number(raw.contingencyPercentage) : null,
      budget: Number(raw.budget || 0),
      openDate: raw.openDate instanceof Date ? raw.openDate.toISOString().split('T')[0] : raw.openDate,
      closeDate: raw.closeDate instanceof Date ? raw.closeDate.toISOString().split('T')[0] : raw.closeDate,
      statuteOfLimitations: raw.statuteOfLimitations instanceof Date
        ? raw.statuteOfLimitations.toISOString().split('T')[0]
        : raw.statuteOfLimitations,
      nextCourtDate: raw.nextCourtDate ? new Date(raw.nextCourtDate).toISOString() : null,
      courtName: raw.courtName || null,
      judge: raw.judge || null,
      caseDocketNumber: raw.caseDocketNumber || null,
      ...(raw.litigationCase !== undefined ? { court: courtSummary(raw.litigationCase, raw.nextCourtDate) } : {}),
      description: cleanDescription,
      isEthicalWallEnabled,
      ethicalWallExcludedRole,
      assignedStaff,
      taskCount: raw._count?.tasks || 0,
      documentCount: raw._count?.documents || 0,
      timeEntryCount: raw._count?.timeEntries || 0,
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
    };
  }

  /**
   * Retrieves paginated list of matters with search, filtering, and Ethical Wall screening
   */
  static async getMatters(
    query: MatterQueryInput,
    currentUser: AuthenticatedUser
  ): Promise<{
    matters: MatterResponse[];
    pagination: {
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    };
  }> {
    const {
      search,
      clientId,
      practiceAreaId,
      responsibleAttorneyId,
      status,
      billingType,
      sortBy = 'createdAt',
      sortOrder = 'desc',
      page = 1,
      limit = 20,
    } = query;

    const skip = (page - 1) * limit;
    const where: any = {};

    if (clientId) where.clientId = clientId;
    if (practiceAreaId) where.practiceAreaId = normalizePracticeAreaId(practiceAreaId) || practiceAreaId;
    if (responsibleAttorneyId) where.responsibleAttorneyId = responsibleAttorneyId;
    if (status) where.status = status;
    if (billingType) where.billingType = billingType;

    if (search) {
      where.OR = [
        { title: { contains: search } },
        { matterNumber: { contains: search } },
        { courtName: { contains: search } },
        { caseDocketNumber: { contains: search } },
        { client: { name: { contains: search } } },
      ];
    }

    // -------------------------------------------------------------------------
    // ETHICAL WALL LIST SCREENING (Utah RPC 1.10)
    // Non-super_admins must not see or count matters from which they are screened
    // Applied uniformly to both total count and paginated findMany queries
    // -------------------------------------------------------------------------
    if (currentUser.role !== 'super_admin') {
      const ethicalWallConditions: any[] = [
        // Matter does NOT have Ethical Wall enabled
        { description: { not: { contains: '[ETHICAL_WALL:ENABLED' } } },
        { description: null },
        // OR user is the responsible attorney
        { responsibleAttorneyId: currentUser.id },
      ];

      // OR user is explicitly assigned, EXCEPT when their role is specifically excluded in the Ethical Wall header
      if (currentUser.role === 'paralegal') {
        ethicalWallConditions.push({
          AND: [
            { staffAssignments: { some: { userId: currentUser.id } } },
            { description: { not: { contains: 'Excluded=Paralegal' } } },
          ],
        });
      } else if (currentUser.role === 'attorney') {
        ethicalWallConditions.push({
          AND: [
            { staffAssignments: { some: { userId: currentUser.id } } },
            { description: { not: { contains: 'Excluded=Attorney' } } },
          ],
        });
      } else {
        ethicalWallConditions.push({
          staffAssignments: { some: { userId: currentUser.id } },
        });
      }

      where.AND = [{ OR: ethicalWallConditions }];
    }

    const orderBy: any = {};
    if (sortBy === 'title') {
      orderBy.title = sortOrder;
    } else if (sortBy === 'matterNumber') {
      orderBy.matterNumber = sortOrder;
    } else if (sortBy === 'openDate') {
      orderBy.openDate = sortOrder;
    } else {
      orderBy.createdAt = sortOrder;
    }

    const [total, rawMatters] = await Promise.all([
      prisma.matter.count({ where }),
      prisma.matter.findMany({
        where,
        skip,
        take: limit,
        orderBy,
        include: {
          client: { select: { id: true, clientNumber: true, name: true } },
          practiceArea: { select: { id: true, name: true, code: true, brandColor: true } },
          responsibleAttorney: { select: { id: true, name: true, title: true, role: true } },
          staffAssignments: {
            include: {
              user: { select: { id: true, userCode: true, name: true, role: true, title: true } },
            },
          },
          litigationCase: { select: COURT_SUMMARY_SELECT },
          currentStage: { select: { stageName: true } },
          _count: {
            select: { tasks: true, documents: true, timeEntries: true },
          },
        },
      }),
    ]);

    // Extra runtime safety filter
    const visibleMatters = rawMatters.filter((m) => this.isUserAuthorizedForMatter(m, currentUser));
    const formatted = await withCurrentIncident(visibleMatters.map((m) => this.formatMatter(m)));

    return {
      matters: formatted,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /**
   * Retrieves single matter by UUID or matterNumber with Ethical Wall gatekeeper
   */
  static async getMatterByIdOrNumber(
    idOrNumber: string,
    currentUser: AuthenticatedUser
  ): Promise<MatterResponse> {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrNumber);

    const matter = await prisma.matter.findFirst({
      where: isUuid ? { id: idOrNumber } : { matterNumber: idOrNumber },
      include: {
        client: { select: { id: true, clientNumber: true, name: true } },
        practiceArea: { select: { id: true, name: true, code: true, brandColor: true } },
        responsibleAttorney: { select: { id: true, name: true, title: true, role: true } },
        staffAssignments: {
          include: {
            user: { select: { id: true, userCode: true, name: true, role: true, title: true } },
          },
        },
        litigationCase: { select: COURT_SUMMARY_SELECT },
        currentStage: { select: { stageName: true } },
        _count: {
          select: { tasks: true, documents: true, timeEntries: true },
        },
      },
    });

    if (!matter) {
      throw AppError.notFound(`Matter '${idOrNumber}' was not found.`, 'MATTER_NOT_FOUND');
    }

    // Enforce Ethical Wall
    if (!this.isUserAuthorizedForMatter(matter, currentUser)) {
      throw AppError.forbidden(
        'Access denied: You are screened from this matter under firm ethical boundaries (Utah RPC 1.10).',
        'ETHICAL_WALL_RESTRICTION'
      );
    }

    return (await withCurrentIncident([this.formatMatter(matter)]))[0];
  }

  /**
   * Opens / Creates a new legal matter
   */
  static async createMatter(
    input: CreateMatterInput,
    creatorContext: { userId: string; userName: string; userRole: string; ipAddress?: string; userAgent?: string },
    /**
     * tx: write inside the caller's transaction. The caller must then run every function in afterCommit
     * once it has committed. promoteMatterId: turn this placeholder into the real matter, keeping its drafts.
     */
    options: { tx?: any; promoteMatterId?: string; afterCommit?: Array<() => void> } = {}
  ): Promise<MatterResponse> {
    const db: typeof prisma = options.tx ?? prisma;
    const canonicalPracticeAreaId = normalizePracticeAreaId(input.practiceAreaId) || input.practiceAreaId;

    // Resolve secondary staff IDs if provided
    const staffIdsToAssign: string[] = [];
    if (input.assignedStaffId) {
      staffIdsToAssign.push(input.assignedStaffId);
    }
    if (Array.isArray(input.assignedStaffIds)) {
      for (const sid of input.assignedStaffIds) {
        if (!staffIdsToAssign.includes(sid)) {
          staffIdsToAssign.push(sid);
        }
      }
    }

    // 1-4. Client, practice area, attorney, staff and workflow-stage lookups are independent.
    // Run them in one parallel batch (1 round trip instead of up to 6 sequential remote queries).
    const [client, practiceArea, attorney, staffUsers, explicitStage, initialStage] = await Promise.all([
      db.client.findUnique({
        where: { id: input.clientId },
        select: { id: true, clientNumber: true, name: true, status: true },
      }),
      prisma.practiceArea.findUnique({
        where: { id: canonicalPracticeAreaId },
        select: { id: true, name: true, code: true, brandColor: true },
      }),
      prisma.user.findUnique({
        where: { id: input.responsibleAttorneyId },
        select: { id: true, name: true, role: true, status: true },
      }),
      staffIdsToAssign.length > 0
        ? Promise.all(
            staffIdsToAssign.map((sid) =>
              prisma.user.findUnique({ where: { id: sid }, select: { id: true, status: true } })
            )
          )
        : Promise.resolve([] as Array<{ id: string; status: string } | null>),
      input.currentStageId
        ? prisma.workflowStage.findFirst({
            where: { id: input.currentStageId, practiceAreaId: canonicalPracticeAreaId, isActive: true },
            select: { id: true, stageName: true, autoTasks: true },
          })
        : Promise.resolve(null),
      input.currentStageId
        ? Promise.resolve(null)
        : prisma.workflowStage.findFirst({
            where: { practiceAreaId: canonicalPracticeAreaId, isActive: true },
            orderBy: { stageOrder: 'asc' },
            select: { id: true, stageName: true, autoTasks: true },
          }),
    ]);

    // 1. Verify Client existence & active state
    if (!client) {
      throw AppError.notFound('Client entity not found.', 'CLIENT_NOT_FOUND');
    }
    if (client.status === 'Inactive') {
      throw AppError.badRequest(
        `Cannot open a matter for inactive client '${client.name}'. Please reactivate client first.`,
        'CLIENT_INACTIVE'
      );
    }

    // 2. Verify Practice Area (normalizing legacy aliases)
    if (!practiceArea) {
      throw AppError.badRequest(`Practice Area '${input.practiceAreaId}' does not exist.`, 'INVALID_PRACTICE_AREA');
    }

    // 3. Verify Responsible Attorney (Utah RPC 5.1 & Practice Rules)
    if (!attorney || attorney.status !== 'Active') {
      throw AppError.badRequest('Assigned lead attorney is invalid or inactive.', 'INVALID_ATTORNEY');
    }
    if (!['attorney', 'super_admin'].includes(attorney.role)) {
      throw AppError.badRequest(
        `Assigned responsible attorney must have an Attorney or Super Admin role. User '${attorney.name}' has role '${attorney.role}'.`,
        'INVALID_ATTORNEY_ROLE'
      );
    }

    // Verify staff IDs
    for (let i = 0; i < staffIdsToAssign.length; i++) {
      const sid = staffIdsToAssign[i];
      const staffUser = staffUsers[i];
      if (!staffUser || staffUser.status !== 'Active') {
        throw AppError.badRequest(`Assigned staff user '${sid}' is invalid or inactive.`, 'INVALID_STAFF');
      }
    }

    if (input.currentStageId && !explicitStage) {
      throw AppError.badRequest('This stage is not an active stage of the matter\'s practice area.', 'INVALID_STAGE');
    }

    // 5. Serialize Ethical Wall metadata into description
    const serializedDescription = this.serializeEthicalWall(
      input.description,
      input.isEthicalWallEnabled,
      input.ethicalWallExcludedRole
    );

    // 6. Concurrency-safe matter number generation with retry loop
    let attempts = 0;
    let newMatter: any = null;

    while (attempts < 3) {
      try {
        let matterNumber = options.tx ? await this.generateMatterNumber(practiceArea.code) : '';

        const write = async (tx: any) => {
          // Initial workflow stage was resolved in the parallel lookup batch above
          const initialStageId = input.currentStageId || initialStage?.id || null;

          const matterData = {
              matterNumber,
              clientId: client.id,
              title: input.title.trim(),
              practiceAreaId: practiceArea.id,
              currentStageId: initialStageId,
              status: input.status,
              responsibleAttorneyId: attorney.id,
              billingType: input.billingType,
              hourlyRate: input.billingType === 'Hourly' ? input.hourlyRate : null,
              flatFeeAmount: input.billingType === 'Flat Fee' ? input.flatFeeAmount : null,
              contingencyPercentage: input.billingType === 'Contingency' ? input.contingencyPercentage : null,
              budget: input.budget || 0,
              openDate: input.openDate ? new Date(input.openDate) : firmDate(),
              statuteOfLimitations: input.statuteOfLimitations ? new Date(input.statuteOfLimitations) : null,
              nextCourtDate: input.nextCourtDate ? new Date(input.nextCourtDate) : null,
              courtName: input.courtName?.trim() || null,
              judge: input.judge?.trim() || null,
              caseDocketNumber: input.caseDocketNumber?.trim() || null,
              description: serializedDescription,
          };
          const matterInclude = {
            client: { select: { id: true, clientNumber: true, name: true } },
            practiceArea: { select: { id: true, name: true, code: true, brandColor: true } },
            responsibleAttorney: { select: { id: true, name: true, title: true, role: true } },
          };
          // Include relations on the write itself -> removes the extra post-write findUnique (4 queries)
          const m = options.promoteMatterId
            ? await tx.matter.update({ where: { id: options.promoteMatterId }, data: matterData, include: matterInclude })
            : await tx.matter.create({ data: matterData, include: matterInclude });

          // If an initial stage is assigned, record initial stage history entry
          if (initialStageId) {
            await tx.matterStageHistory.create({
              data: {
                matterId: m.id,
                toStageId: initialStageId,
                transitionedByUserId: creatorContext.userId,
                verifiedGatekeepers: [] as any,
              },
            });
          }

          // Insert staff assignments (single createMany when available -> 1 query instead of N)
          if (staffIdsToAssign.length > 0) {
            const assignmentRole = input.assignedStaffRole || 'paralegal';
            if (typeof tx.matterStaffAssignment?.createMany === 'function') {
              await tx.matterStaffAssignment.createMany({
                data: staffIdsToAssign.map((sid) => ({
                  matterId: m.id,
                  userId: sid,
                  assignmentRole,
                })),
              });
            } else {
              for (const sid of staffIdsToAssign) {
                await tx.matterStaffAssignment.create({
                  data: {
                    matterId: m.id,
                    userId: sid,
                    assignmentRole,
                  },
                });
              }
            }

            // Attach newly-created assignments with their user details (only the assignments relation is re-read)
            const staffInclude = {
              include: {
                user: { select: { id: true, userCode: true, name: true, role: true, title: true } },
              },
            };
            let staffAssignments: any[] | undefined;
            if (typeof tx.matterStaffAssignment?.findMany === 'function') {
              staffAssignments = await tx.matterStaffAssignment.findMany({
                where: { matterId: m.id },
                ...staffInclude,
              });
            } else if (typeof tx.matter.findUnique === 'function') {
              const withStaff = await tx.matter.findUnique({
                where: { id: m.id },
                include: { staffAssignments: staffInclude },
              });
              staffAssignments = withStaff?.staffAssignments;
            }
            return { ...m, staffAssignments: staffAssignments ?? m.staffAssignments ?? [] };
          }

          return { ...m, staffAssignments: m.staffAssignments ?? [] };
        };
        newMatter = options.tx
          ? await write(options.tx)
          : await numberedWrite('matter', async () => {
              matterNumber = await this.generateMatterNumber(practiceArea.code);
              return prisma.$transaction(write, { maxWait: 15000, timeout: 30000 });
            });

        break;
      } catch (err: any) {
        attempts++;
        if (err.code === 'P2002' && attempts < 3) {
          continue;
        }
        throw err;
      }
    }

    if (!newMatter) {
      throw AppError.internal('Failed to generate unique matter record.');
    }

    // A new matter may carry an Ethical Wall header -> refresh the screened-matter cache used by list endpoints
    invalidateScreenedMatterCache();

    await createAuditLog({
      userId: creatorContext.userId,
      userName: creatorContext.userName,
      userRole: creatorContext.userRole,
      action: 'MATTER_CREATED',
      resourceType: 'MATTER',
      resourceId: newMatter.id,
      details: {
        matterNumber: newMatter.matterNumber,
        title: newMatter.title,
        clientName: client.name,
        practiceArea: practiceArea.name,
        billingType: newMatter.billingType,
        isEthicalWallEnabled: input.isEthicalWallEnabled,
      },
      ipAddress: creatorContext.ipAddress,
      userAgent: creatorContext.userAgent,
      ...(options.tx ? { client: options.tx, throwOnError: true } : {}),
    });

    const eventContext = buildDomainEventContext({
      userId: creatorContext.userId,
      userRole: creatorContext.userRole,
      ipAddress: creatorContext.ipAddress,
      userAgent: creatorContext.userAgent,
    });

    const emitOpened = () => {
    // Emit universal catalog matter-opened event (triggers CAT-010 + practice-specific opened docs)
    DocumentEventBus.emitAsync('catalog.matter_opened', { matterId: newMatter.id }, eventContext);
    RecordTriggers.saved(
      'matter',
      { matterId: newMatter.id, before: null, after: newMatter },
      { id: creatorContext.userId, role: creatorContext.userRole }
    );

    const practiceOpenedEvents: Record<string, string> = {
      'pa-civ': 'catalog.litigation_matter_opened',
      'pa-bk': 'catalog.bankruptcy_matter_opened',
      'pa-fam': 'catalog.family_matter_opened',
      'pa-crim': 'catalog.criminal_matter_opened',
      'pa-app': 'catalog.appeal_matter_opened',
    };
    const paEvent = practiceOpenedEvents[newMatter.practiceAreaId];
    if (paEvent) {
      DocumentEventBus.emitAsync(paEvent, { matterId: newMatter.id }, eventContext);
    }
    const resolvedStage = explicitStage || initialStage;
    if (resolvedStage) {
      WorkflowRulesService.createStageTasks(newMatter.id, resolvedStage, {
        userId: creatorContext.userId,
        userRole: creatorContext.userRole,
      }).catch((err) => {
        logger.error('Stage 1 autoTasks initialization failed', {
          matterId: newMatter.id,
          stageId: resolvedStage.id,
          error: String(err),
        });
      });
    }
    };
    if (options.tx) options.afterCommit?.push(emitOpened);
    else emitOpened();

    return this.formatMatter(newMatter);
  }

  /** Adds whether each matter is marked as contested litigation. */
  static async withContestedFlag<T extends { id: string }>(matters: T[]): Promise<Array<T & { isLitigationContested: boolean }>> {
    const contested = await contestedMatters(matters.map((m) => m.id));
    return matters.map((m) => ({ ...m, isLitigationContested: contested.has(m.id) }));
  }

  /**
   * Updates an existing matter
   */
  static async updateMatter(
    idOrNumber: string,
    input: UpdateMatterInput,
    updaterUser: AuthenticatedUser,
    updaterContext: { ipAddress?: string; userAgent?: string }
  ): Promise<MatterResponse> {
    const existing = await this.getMatterByIdOrNumber(idOrNumber, updaterUser);

    const normalizedUpdatePracticeAreaId = input.practiceAreaId
      ? normalizePracticeAreaId(input.practiceAreaId) || input.practiceAreaId
      : undefined;

    // Verify practiceArea if changing
    let areaChanged = false;
    let areaStage: { id: string } | null = null;
    if (normalizedUpdatePracticeAreaId && normalizedUpdatePracticeAreaId !== existing.practiceAreaId) {
      const pa = await prisma.practiceArea.findUnique({ where: { id: normalizedUpdatePracticeAreaId } });
      if (!pa) throw AppError.badRequest('Invalid practice area ID.', 'INVALID_PRACTICE_AREA');
      // The old stage belongs to the old practice area, so the matter starts the new area's workflow.
      areaStage = await prisma.workflowStage.findFirst({
        where: { practiceAreaId: normalizedUpdatePracticeAreaId, isActive: true },
        orderBy: { stageOrder: 'asc' },
        select: { id: true },
      });
      areaChanged = true;
    }

    // Verify attorney if changing
    if (input.responsibleAttorneyId && input.responsibleAttorneyId !== existing.responsibleAttorneyId) {
      const att = await prisma.user.findUnique({ where: { id: input.responsibleAttorneyId } });
      if (!att || att.status !== 'Active') throw AppError.badRequest('Invalid or inactive lead attorney.', 'INVALID_ATTORNEY');
      if (!['attorney', 'super_admin'].includes(att.role)) {
        throw AppError.badRequest(
          `Assigned responsible attorney must have an Attorney or Super Admin role. User '${att.name}' has role '${att.role}'.`,
          'INVALID_ATTORNEY_ROLE'
        );
      }
    }

    // -------------------------------------------------------------------------
    // SEC-04: Effective Billing Validation & Transition Handling
    // -------------------------------------------------------------------------
    const effectiveBillingType = input.billingType !== undefined ? input.billingType : existing.billingType;
    const effectiveHourlyRate = input.hourlyRate !== undefined ? input.hourlyRate : existing.hourlyRate;
    const effectiveFlatFeeAmount = input.flatFeeAmount !== undefined ? input.flatFeeAmount : existing.flatFeeAmount;
    const effectiveContingency = input.contingencyPercentage !== undefined ? input.contingencyPercentage : existing.contingencyPercentage;

    if (effectiveBillingType === 'Hourly') {
      if (effectiveHourlyRate === null || effectiveHourlyRate === undefined || Number(effectiveHourlyRate) <= 0) {
        throw AppError.badRequest('Hourly billing requires a positive hourly rate.', 'INVALID_BILLING_RATE');
      }
    } else if (effectiveBillingType === 'Flat Fee') {
      if (effectiveFlatFeeAmount === null || effectiveFlatFeeAmount === undefined || Number(effectiveFlatFeeAmount) <= 0) {
        throw AppError.badRequest('Flat Fee billing requires a positive flat fee amount.', 'INVALID_BILLING_FLAT_FEE');
      }
    } else if (effectiveBillingType === 'Contingency') {
      if (effectiveContingency !== null && effectiveContingency !== undefined && (Number(effectiveContingency) < 0 || Number(effectiveContingency) > 100)) {
        throw AppError.badRequest('Contingency percentage must be between 0 and 100.', 'INVALID_CONTINGENCY_PERCENTAGE');
      }
    }

    // Clean rate assignments when billing type changes
    let resolvedHourlyRate: number | null | undefined = input.hourlyRate;
    let resolvedFlatFeeAmount: number | null | undefined = input.flatFeeAmount;
    let resolvedContingency: number | null | undefined = input.contingencyPercentage;

    if (input.billingType !== undefined && input.billingType !== existing.billingType) {
      if (input.billingType === 'Hourly') {
        resolvedHourlyRate = effectiveHourlyRate;
        resolvedFlatFeeAmount = null;
        resolvedContingency = null;
      } else if (input.billingType === 'Flat Fee') {
        resolvedFlatFeeAmount = effectiveFlatFeeAmount;
        resolvedHourlyRate = null;
        resolvedContingency = null;
      } else if (input.billingType === 'Contingency') {
        resolvedContingency = effectiveContingency;
        resolvedHourlyRate = null;
        resolvedFlatFeeAmount = null;
      } else if (input.billingType === 'No Charge' || input.billingType === 'Pro Bono') {
        resolvedHourlyRate = null;
        resolvedFlatFeeAmount = null;
        resolvedContingency = null;
      }
    }

    // Maintain or update ethical wall serialized tag
    let updatedDescription: string | null | undefined = undefined;
    if (input.description !== undefined || input.isEthicalWallEnabled !== undefined || input.ethicalWallExcludedRole !== undefined) {
      const isEnabled = input.isEthicalWallEnabled !== undefined ? input.isEthicalWallEnabled : existing.isEthicalWallEnabled;
      const excluded = input.ethicalWallExcludedRole !== undefined ? input.ethicalWallExcludedRole : existing.ethicalWallExcludedRole;
      const cleanDesc = input.description !== undefined ? input.description : existing.description;
      updatedDescription = this.serializeEthicalWall(cleanDesc, isEnabled, excluded);
    }

    const isConcluding = input.status === 'Concluded' && existing.status !== 'Concluded';
    const isReopening = input.status !== undefined && input.status !== 'Concluded' && existing.status === 'Concluded';
    const closedWithOpenItems = isConcluding ? await assertMatterCanClose(prisma, existing.id, Boolean(input.confirmOpenItems)) : null;

    // Everything above has been checked, so this is saved first: on a database without the column nothing changes at all.
    if (input.isLitigationContested !== undefined) await setLitigationContested(existing.id, input.isLitigationContested);

    const updated = await prisma.matter.update({
      where: { id: existing.id },
      data: {
        ...(input.title !== undefined ? { title: input.title.trim() } : {}),
        ...(normalizedUpdatePracticeAreaId !== undefined ? { practiceAreaId: normalizedUpdatePracticeAreaId } : {}),
        ...(areaChanged ? { currentStageId: areaStage?.id || null } : {}),
        ...(areaStage
          ? {
              stageHistories: {
                create: {
                  fromStageId: existing.currentStageId || null,
                  toStageId: areaStage.id,
                  transitionedByUserId: updaterUser.id,
                  verifiedGatekeepers: [] as any,
                },
              },
            }
          : {}),
        ...(input.responsibleAttorneyId !== undefined ? { responsibleAttorneyId: input.responsibleAttorneyId } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(isConcluding ? { closeDate: firmDate() } : isReopening ? { closeDate: null } : {}),
        ...(input.billingType !== undefined ? { billingType: input.billingType } : {}),
        ...(resolvedHourlyRate !== undefined ? { hourlyRate: resolvedHourlyRate } : {}),
        ...(resolvedFlatFeeAmount !== undefined ? { flatFeeAmount: resolvedFlatFeeAmount } : {}),
        ...(resolvedContingency !== undefined ? { contingencyPercentage: resolvedContingency } : {}),
        ...(input.budget !== undefined ? { budget: input.budget } : {}),
        ...(input.courtName !== undefined ? { courtName: input.courtName?.trim() || null } : {}),
        ...(input.judge !== undefined ? { judge: input.judge?.trim() || null } : {}),
        ...(input.caseDocketNumber !== undefined ? { caseDocketNumber: input.caseDocketNumber?.trim() || null } : {}),
        ...(input.statuteOfLimitations !== undefined ? { statuteOfLimitations: input.statuteOfLimitations ? new Date(input.statuteOfLimitations) : null } : {}),
        ...(input.nextCourtDate !== undefined ? { nextCourtDate: input.nextCourtDate ? new Date(input.nextCourtDate) : null } : {}),
        ...(updatedDescription !== undefined ? { description: updatedDescription } : {}),
      },
      include: {
        litigationCase: { select: COURT_SUMMARY_SELECT },
        client: { select: { id: true, clientNumber: true, name: true } },
        practiceArea: { select: { id: true, name: true, code: true, brandColor: true } },
        responsibleAttorney: { select: { id: true, name: true, title: true, role: true } },
        staffAssignments: {
          include: {
            user: { select: { id: true, userCode: true, name: true, role: true, title: true } },
          },
        },
      },
    });

    await createAuditLog({
      userId: updaterUser.id,
      userName: updaterUser.email,
      userRole: updaterUser.role,
      action: 'MATTER_UPDATED',
      resourceType: 'MATTER',
      resourceId: updated.id,
      details: {
        matterNumber: updated.matterNumber,
        changes: input,
        ...(closedWithOpenItems ? { closedWithOpenItems } : {}),
      },
      ipAddress: updaterContext.ipAddress,
      userAgent: updaterContext.userAgent,
    });
    // Ethical Wall metadata or ownership may have changed -> refresh screened-matter cache
    invalidateScreenedMatterCache();

    if (isConcluding) {
      DocumentEventBus.emitAsync(
        'catalog.closing_checklist_reaches_review',
        { matterId: updated.id },
        { user: updaterUser, ipAddress: updaterContext.ipAddress, userAgent: updaterContext.userAgent }
      );
    }

    RecordTriggers.saved('matter', { matterId: updated.id, before: existing, after: updated }, updaterUser);
    return this.formatMatter(updated);
  }

  /**
   * Updates matter status / workflow stage
   */
  static async updateMatterStatus(
    idOrNumber: string,
    input: UpdateMatterStatusInput,
    updaterUser: AuthenticatedUser,
    updaterContext: { ipAddress?: string; userAgent?: string }
  ): Promise<MatterResponse> {
    const existing = await this.getMatterByIdOrNumber(idOrNumber, updaterUser);

    const isConcluding = input.status === 'Concluded' && existing.status !== 'Concluded';

    const { updated, stageMove, closedWithOpenItems } = await prisma.$transaction(async (tx) => {
      // Two people moving the same matter are handled one after the other.
      await tx.$queryRaw`SELECT id FROM matters WHERE id = ${existing.id} FOR UPDATE`;
      // No stage, or null, means "only the status changes": screens send null when they do not name a stage.
      const move = input.currentStageId ? await this.planStageMove(tx, existing.id, input.currentStageId) : null;
      const openItems = isConcluding ? await assertMatterCanClose(tx, existing.id, Boolean(input.confirmOpenItems)) : null;

      const matter = await tx.matter.update({
        where: { id: existing.id },
        data: {
          status: input.status,
          ...(move ? { currentStageId: move.to.id } : {}),
          closeDate: isConcluding ? firmDate() : existing.status === 'Concluded' && input.status !== 'Concluded' ? null : undefined,
        },
        include: {
          litigationCase: { select: COURT_SUMMARY_SELECT },
          client: { select: { id: true, clientNumber: true, name: true } },
          practiceArea: { select: { id: true, name: true, code: true, brandColor: true } },
          responsibleAttorney: { select: { id: true, name: true, title: true, role: true } },
          staffAssignments: {
            include: {
              user: { select: { id: true, userCode: true, name: true, role: true, title: true } },
            },
          },
        },
      });

      if (move) {
        await tx.matterStageHistory.create({
          data: {
            matterId: existing.id,
            fromStageId: move.from?.id || null,
            toStageId: move.to.id,
            transitionedByUserId: updaterUser.id,
            verifiedGatekeepers: [] as any,
          },
        });
      }
      return { updated: matter, stageMove: move, closedWithOpenItems: openItems };
    });

    await createAuditLog({
      userId: updaterUser.id,
      userName: updaterUser.email,
      userRole: updaterUser.role,
      action: 'MATTER_STATUS_UPDATED',
      resourceType: 'MATTER',
      resourceId: updated.id,
      details: {
        matterNumber: updated.matterNumber,
        previousStatus: existing.status,
        newStatus: input.status,
        ...(stageMove ? { fromStage: stageMove.from?.stageName || null, toStage: stageMove.to.stageName } : {}),
        ...(stageMove?.branch ? { branchRule: stageMove.branch.name } : {}),
        ...(closedWithOpenItems ? { closedWithOpenItems } : {}),
      },
      ipAddress: updaterContext.ipAddress,
      userAgent: updaterContext.userAgent,
    });
    invalidateScreenedMatterCache();

    const forward = stageMove && (!stageMove.from || stageMove.to.stageOrder > stageMove.from.stageOrder);
    const stageTasks =
      forward && input.createStageTasks
        ? await WorkflowRulesService.createStageTasks(updated.id, stageMove.to, { userId: updaterUser.id, userRole: updaterUser.role })
        : null;

    if (isConcluding) {
      DocumentEventBus.emitAsync(
        'catalog.closing_checklist_reaches_review',
        { matterId: updated.id },
        { user: updaterUser, ipAddress: updaterContext.ipAddress, userAgent: updaterContext.userAgent }
      );
    }

    RecordTriggers.saved('matter', { matterId: updated.id, before: existing, after: updated }, updaterUser);
    return { ...this.formatMatter(updated), ...(stageTasks ? { stageTasks } : {}) };
  }

  /**
   * Checks a move to another workflow stage. Returns null when the matter is already there.
   * Going forward needs every checklist item of the stages being left behind; going back is a correction and is allowed.
   */
  private static async planStageMove(tx: any, matterId: string, toStageId: string) {
    const matter = await tx.matter.findUniqueOrThrow({
      where: { id: matterId },
      select: { practiceAreaId: true, currentStage: true, stageHistories: { select: { toStageId: true, verifiedGatekeepers: true } } },
    });
    const from = matter.currentStage;
    if (from?.id === toStageId) return null;

    const stages = await tx.workflowStage.findMany({
      where: { practiceAreaId: matter.practiceAreaId },
      orderBy: { stageOrder: 'asc' },
    });
    const to = stages.find((s: any) => s.id === toStageId);
    if (!to || !to.isActive) {
      throw AppError.badRequest('This stage is not an active stage of the matter\'s practice area.', 'INVALID_STAGE');
    }

    if (from && to.stageOrder > from.stageOrder) {
      const done = new Set(
        matter.stageHistories.flatMap((h: any) =>
          Array.isArray(h.verifiedGatekeepers) ? h.verifiedGatekeepers.map((item: string) => `${h.toStageId}|${item}`) : []
        )
      );
      // A branch set by the firm allows skipping the stages between. The stage being left must still be complete.
      const skipped = stages.some((s: any) => s.isActive && s.stageOrder > from.stageOrder && s.stageOrder < to.stageOrder);
      const branch = skipped ? await WorkflowRulesService.branchBetween(from.id, to.id) : null;
      const missing = stages
        .filter((s: any) =>
          branch
            ? s.id === from.id
            : (s.isActive || s.id === from.id) && s.stageOrder >= from.stageOrder && s.stageOrder < to.stageOrder
        )
        .flatMap((s: any) =>
          (Array.isArray(s.requiredFields) ? s.requiredFields : [])
            .filter((item: string) => !done.has(`${s.id}|${item}`))
            .map((item: string) => ({ stageId: s.id, stageName: s.stageName, item }))
        );
      if (missing.length) {
        throw new AppError(
          `Complete the checklist before moving to "${to.stageName}": ${missing.map((m: any) => m.item).join('; ')}.`,
          409,
          'STAGE_REQUIREMENTS_INCOMPLETE',
          { missing }
        );
      }
      return { from, to, branch };
    }
    return { from, to, branch: null };
  }

  /**
   * Assigns staff member to matter
   */
  static async assignStaff(
    idOrNumber: string,
    input: AssignStaffInput,
    currentUser: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<MatterStaffResponse[]> {
    const matter = await this.getMatterByIdOrNumber(idOrNumber, currentUser);

    const staffUser = await prisma.user.findUnique({
      where: { id: input.userId },
      select: { id: true, userCode: true, name: true, role: true, title: true, status: true },
    });

    if (!staffUser || staffUser.status !== 'Active') {
      throw AppError.badRequest('Assigned staff user was not found or is inactive.', 'INVALID_STAFF');
    }

    // Check duplicate assignment
    const existingAssignment = await prisma.matterStaffAssignment.findUnique({
      where: {
        uq_matter_staff: {
          matterId: matter.id,
          userId: input.userId,
        },
      },
    });

    if (existingAssignment) {
      throw AppError.conflict(
        `User '${staffUser.name}' is already assigned to matter '${matter.matterNumber}'.`,
        'DUPLICATE_STAFF_ASSIGNMENT'
      );
    }

    const newAssignment = await prisma.matterStaffAssignment.create({
      data: {
        matterId: matter.id,
        userId: input.userId,
        assignmentRole: input.assignmentRole,
      },
      include: {
        user: { select: { id: true, userCode: true, name: true, role: true, title: true } },
      },
    });

    await createAuditLog({
      userId: currentUser.id,
      userName: currentUser.email,
      userRole: currentUser.role,
      action: 'MATTER_STAFF_ASSIGNED',
      resourceType: 'MATTER',
      resourceId: matter.id,
      details: {
        matterNumber: matter.matterNumber,
        assignedUserId: staffUser.id,
        assignedUserName: staffUser.name,
        role: input.assignmentRole,
      },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    const allAssignments = await prisma.matterStaffAssignment.findMany({
      where: { matterId: matter.id },
      include: {
        user: { select: { id: true, userCode: true, name: true, role: true, title: true } },
      },
      orderBy: { assignedAt: 'asc' },
    });

    return allAssignments.map((sa) => ({
      userId: sa.user.id,
      userCode: sa.user.userCode,
      name: sa.user.name,
      role: sa.user.role,
      title: sa.user.title,
      assignmentRole: sa.assignmentRole,
      assignedAt: sa.assignedAt,
    }));
  }

  /**
   * Removes staff assignment from matter
   */
  static async removeStaff(
    idOrNumber: string,
    targetUserId: string,
    currentUser: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string }
  ): Promise<{ message: string }> {
    const matter = await this.getMatterByIdOrNumber(idOrNumber, currentUser);

    const assignment = await prisma.matterStaffAssignment.findUnique({
      where: {
        uq_matter_staff: {
          matterId: matter.id,
          userId: targetUserId,
        },
      },
      include: { user: { select: { name: true } } },
    });

    if (!assignment) {
      throw AppError.notFound('Staff assignment not found on this matter.', 'ASSIGNMENT_NOT_FOUND');
    }

    await prisma.matterStaffAssignment.delete({
      where: { id: assignment.id },
    });

    await createAuditLog({
      userId: currentUser.id,
      userName: currentUser.email,
      userRole: currentUser.role,
      action: 'MATTER_STAFF_REMOVED',
      resourceType: 'MATTER',
      resourceId: matter.id,
      details: {
        matterNumber: matter.matterNumber,
        removedUserId: targetUserId,
        removedUserName: assignment.user?.name,
      },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return { message: `Staff member removed from matter ${matter.matterNumber}.` };
  }

  /**
   * Retrieves persistent overview panels for a matter (Next Actions, Missing Info, Requests, Approvals)
   */
  static async getOverviewPanels(matterIdOrNumber: string, currentUser: AuthenticatedUser) {
    const matter = await this.getMatterByIdOrNumber(matterIdOrNumber, currentUser);
    const delegate = (prisma as any).matterOverviewPanels;
    if (!delegate?.findUnique) {
      return null;
    }

    let record: any = null;
    try {
      record = await delegate.findUnique({
        where: { matterId: matter.id },
      });
    } catch (err) {
      if (isMissingTableError(err, 'matter_overview_panels')) {
        return null;
      }
      throw err;
    }

    if (!record || !record.panelsData) {
      return null;
    }

    try {
      // The case path keeps its records in the same row; they have their own routes.
      const { caseRecords: _, ...panels } = JSON.parse(record.panelsData);
      return Object.keys(panels).length ? panels : null;
    } catch {
      return null;
    }
  }

  /**
   * Persists updated overview panels for a matter to the database
   */
  static async saveOverviewPanels(
    matterIdOrNumber: string,
    panelsData: any,
    currentUser: AuthenticatedUser,
    context?: { ipAddress?: string; userAgent?: string }
  ) {
    const matter = await this.getMatterByIdOrNumber(matterIdOrNumber, currentUser);
    const { caseRecords: _, ...panels } = typeof panelsData === 'string' ? JSON.parse(panelsData) : panelsData;
    const delegate = (prisma as any).matterOverviewPanels;
    if (!delegate?.upsert) {
      throw new AppError(
        "Database table 'matter_overview_panels' requires approved migration before overview panels can be saved.",
        503,
        'MIGRATION_PENDING'
      );
    }

    try {
      await changeCaseFile(matter.id, (file) => ({ ...panels, ...(file.caseRecords ? { caseRecords: file.caseRecords } : {}) }));
    } catch (err) {
      if (isMissingTableError(err, 'matter_overview_panels')) {
        throw new AppError(
          "Database table 'matter_overview_panels' does not exist in live database yet. Please apply the approved migration SQL.",
          503,
          'MIGRATION_PENDING'
        );
      }
      throw err;
    }

    await createAuditLog({
      userId: currentUser.id,
      userName: currentUser.email,
      userRole: currentUser.role,
      action: 'MATTER_PANELS_SAVED',
      resourceType: 'MATTER',
      resourceId: matter.id,
      details: { matterNumber: matter.matterNumber },
      ipAddress: context?.ipAddress,
      userAgent: context?.userAgent,
    });

    return panels;
  }
}


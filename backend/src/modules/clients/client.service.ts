import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { numberedWrite } from '../../utils/numbered-write.js';
import {
  CreateClientInput,
  UpdateClientInput,
  ClientQueryInput,
} from './client.validation.js';
import { ClientResponse, ClientStatus } from './client.types.js';
import { MatterService } from '../matters/matter.service.js';
import { getScreenedMatterIds, screenedClientWhere } from '../../middleware/matterAccess.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { isMissingTableError } from '../related-parties/related-party.service.js';

export class ClientService {
  /**
   * Concurrency-safe unique client number generator.
   * Format: CLI-1001, CLI-1002, etc.
   */
  public static async generateClientNumber(): Promise<string> {
    // Find highest numeric CLI-<digits> client number (ignores non-numeric codes like CLI-TEST-001)
    const existingClients = await prisma.client.findMany({
      where: { clientNumber: { startsWith: 'CLI-' } },
      select: { clientNumber: true },
    });

    let maxNumber = 1000;
    for (const row of existingClients) {
      const match = row.clientNumber.match(/^CLI-(\d+)$/);
      if (match && match[1]) {
        const parsed = parseInt(match[1], 10);
        if (!isNaN(parsed) && parsed > maxNumber) {
          maxNumber = parsed;
        }
      }
    }

    let candidate = `CLI-${maxNumber + 1}`;

    // Collision safety is enforced by the unique constraint plus the retry loop in createClient();
    // a pre-flight existence lookup per candidate would add an extra remote round trip on every create.
    return candidate;
  }

  /**
   * Formats raw Prisma client entity into consistent frontend-ready ClientResponse
   */
  public static formatClient(raw: any): ClientResponse {
    const totalMatters = raw._count?.matters !== undefined
      ? raw._count.matters
      : Array.isArray(raw.matters)
      ? raw.matters.length
      : 0;

    return {
      id: raw.id,
      clientNumber: raw.clientNumber,
      name: raw.name,
      type: raw.clientType,
      clientType: raw.clientType,
      primaryContact: raw.primaryContact || null,
      email: raw.email,
      phone: raw.phone,
      address: raw.address || null,
      assignedAttorneyId: raw.assignedAttorneyId || null,
      assignedAttorneyName: raw.assignedAttorney?.name || null,
      status: raw.status,
      notes: raw.notes || null,
      portalAccessEnabled: raw.portalAccessEnabled || false,
      totalMatters,
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
    };
  }

  /**
   * Retrieves paginated list of clients with search, filtering, and sorting
   */
  static async getClients(query: ClientQueryInput, currentUser?: AuthenticatedUser): Promise<{
    clients: ClientResponse[];
    pagination: {
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    };
  }> {
    const {
      search,
      status,
      clientType,
      type,
      assignedAttorneyId,
      sortBy = 'createdAt',
      sortOrder = 'desc',
      page = 1,
      limit = 20,
    } = query;

    const skip = (page - 1) * limit;
    const screenedIds = currentUser ? await getScreenedMatterIds(currentUser) : [];
    // In `AND` so the text search below can use `OR`
    const where: any = { AND: [screenedClientWhere(screenedIds)] };

    if (status) {
      where.status = status;
    }

    const resolvedType = clientType || type;
    if (resolvedType) {
      where.clientType = resolvedType;
    }

    if (assignedAttorneyId) {
      where.assignedAttorneyId = assignedAttorneyId;
    }

    if (search) {
      where.OR = [
        { name: { contains: search } },
        { clientNumber: { contains: search } },
        { email: { contains: search } },
        { primaryContact: { contains: search } },
      ];
    }

    const orderBy: any = {};
    if (sortBy === 'name') {
      orderBy.name = sortOrder;
    } else if (sortBy === 'clientNumber') {
      orderBy.clientNumber = sortOrder;
    } else {
      orderBy.createdAt = sortOrder;
    }

    const [total, rawClients] = await Promise.all([
      prisma.client.count({ where }),
      prisma.client.findMany({
        where,
        skip,
        take: limit,
        orderBy,
        include: {
          assignedAttorney: {
            select: { id: true, name: true, title: true, role: true },
          },
          _count: {
            select: { matters: true },
          },
        },
      }),
    ]);

    const clients = rawClients.map((c) => this.formatClient(c));

    return {
      clients,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /**
   * Retrieves single client by UUID or clientNumber
   */
  static async getClientByIdOrNumber(idOrNumber: string): Promise<ClientResponse> {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrNumber);

    const client = await prisma.client.findFirst({
      where: isUuid
        ? { id: idOrNumber }
        : { clientNumber: idOrNumber },
      include: {
        assignedAttorney: {
          select: { id: true, name: true, title: true, role: true },
        },
        _count: {
          select: { matters: true },
        },
      },
    });

    if (!client) {
      throw AppError.notFound(`Client '${idOrNumber}' was not found.`, 'CLIENT_NOT_FOUND');
    }

    return this.formatClient(client);
  }

  /**
   * Retrieves matters for a specific client with Ethical Wall screening (Utah RPC 1.10)
   */
  static async getClientMatters(clientIdOrNumber: string, currentUser?: AuthenticatedUser): Promise<any[]> {
    const client = await this.getClientByIdOrNumber(clientIdOrNumber);

    const where: any = { clientId: client.id };

    if (currentUser && currentUser.role !== 'super_admin') {
      const ethicalWallConditions: any[] = [
        { description: { not: { contains: '[ETHICAL_WALL:ENABLED' } } },
        { description: null },
        { responsibleAttorneyId: currentUser.id },
      ];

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

    const matters = await prisma.matter.findMany({
      where,
      include: {
        practiceArea: { select: { id: true, name: true, code: true, brandColor: true } },
        responsibleAttorney: { select: { id: true, name: true, title: true } },
        staffAssignments: {
          select: { userId: true, assignmentRole: true },
        },
        _count: {
          select: { tasks: true, timeEntries: true, documents: true },
        },
      },
      orderBy: { openDate: 'desc' },
    });

    const visibleMatters = currentUser
      ? matters.filter((m) => MatterService.isUserAuthorizedForMatter(m, currentUser))
      : matters;

    return visibleMatters.map((m) => ({
      id: m.id,
      matterNumber: m.matterNumber,
      title: m.title,
      status: m.status,
      billingType: m.billingType,
      budget: Number(m.budget),
      openDate: m.openDate,
      practiceArea: m.practiceArea,
      responsibleAttorney: m.responsibleAttorney,
      taskCount: m._count?.tasks || 0,
      documentCount: m._count?.documents || 0,
      timeEntryCount: m._count?.timeEntries || 0,
    }));
  }

  /**
   * Creates a new client record
   */
  static async createClient(
    input: CreateClientInput,
    creatorContext: { userId: string; userName: string; userRole: string; ipAddress?: string; userAgent?: string },
    /** tx: write inside the caller's transaction. promoteClientId: turn this placeholder into the real client. */
    options: { tx?: any; promoteClientId?: string } = {}
  ): Promise<ClientResponse> {
    const db: typeof prisma = options.tx ?? prisma;
    const resolvedType = input.type || input.clientType;
    if (!resolvedType) {
      throw AppError.badRequest('Client type is required.', 'CLIENT_TYPE_REQUIRED');
    }

    // Validate assigned attorney and generate the next client number concurrently
    const validateAttorney = async (): Promise<void> => {
      if (!input.assignedAttorneyId) return;
      const attorney = await prisma.user.findUnique({
        where: { id: input.assignedAttorneyId },
        select: { id: true, name: true, role: true, status: true },
      });

      if (!attorney || attorney.status !== 'Active') {
        throw AppError.badRequest(
          'Assigned attorney account was not found or is currently inactive.',
          'INVALID_ATTORNEY'
        );
      }
    };

    const normalizedEmail = input.email.trim().toLowerCase();
    if (normalizedEmail) {
      const existingByEmail = await db.client.findFirst({
        where: {
          email: normalizedEmail,
          NOT: { clientNumber: { startsWith: 'CLT-INT-' } }, // the stand-in of an open intake is not a client yet
          ...(options.promoteClientId ? { id: { not: options.promoteClientId } } : {}),
        },
        select: { id: true, clientNumber: true },
      });
      if (existingByEmail) {
        throw AppError.conflict(
          `A client with email '${normalizedEmail}' already exists (${existingByEmail.clientNumber}).`,
          'DUPLICATE_CLIENT_EMAIL'
        );
      }
    }

    // Generate unique clientNumber with collision retry mechanism
    let attempts = 0;
    let newClient: any = null;

    while (attempts < 3) {
      try {
        await validateAttorney();

        const data = {
          name: input.name.trim(),
          clientType: resolvedType,
          primaryContact: input.primaryContact?.trim() || null,
          email: input.email.trim().toLowerCase(),
          phone: input.phone.trim(),
          address: input.address?.trim() || null,
          assignedAttorneyId: input.assignedAttorneyId || null,
          status: input.status || 'Active',
          notes: input.notes?.trim() || null,
          portalAccessEnabled: input.portalAccessEnabled || false,
        };
        const include = {
          assignedAttorney: {
            select: { id: true, name: true, title: true, role: true },
          },
        };
        const write = async () => {
          const numbered = { clientNumber: await this.generateClientNumber(), ...data };
          return options.promoteClientId
            ? db.client.update({ where: { id: options.promoteClientId }, data: numbered, include })
            : db.client.create({ data: numbered, include });
        };
        // Inside a caller's transaction the caller repeats the whole transaction, so nothing is queued here.
        newClient = options.tx ? await write() : await numberedWrite('client', write);
        break; // Successfully created
      } catch (err: any) {
        attempts++;
        if (err.code === 'P2002' && attempts < 3) {
          // Unique constraint violation on clientNumber, retry with new number
          continue;
        }
        throw err;
      }
    }

    if (!newClient) {
      throw AppError.internal('Failed to generate unique client record after multiple attempts.');
    }

    await createAuditLog({
      userId: creatorContext.userId,
      userName: creatorContext.userName,
      userRole: creatorContext.userRole,
      action: 'CLIENT_CREATED',
      resourceType: 'CLIENT',
      resourceId: newClient.id,
      details: {
        clientNumber: newClient.clientNumber,
        name: newClient.name,
        clientType: newClient.clientType,
        status: newClient.status,
        assignedAttorneyId: newClient.assignedAttorneyId,
      },
      ipAddress: creatorContext.ipAddress,
      userAgent: creatorContext.userAgent,
      ...(options.tx ? { client: options.tx, throwOnError: true } : {}),
    });

    return this.formatClient(newClient);
  }

  /**
   * Updates an existing client record
   */
  static async updateClient(
    idOrNumber: string,
    input: UpdateClientInput,
    updaterContext: { userId: string; userName: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<ClientResponse> {
    // Resolve existing client and (if provided) validate the new assigned attorney concurrently
    const [existing, attorney] = await Promise.all([
      this.getClientByIdOrNumber(idOrNumber),
      input.assignedAttorneyId
        ? prisma.user.findUnique({
            where: { id: input.assignedAttorneyId },
            select: { id: true, name: true, status: true },
          })
        : Promise.resolve(null),
    ]);

    if (input.assignedAttorneyId) {
      if (!attorney || attorney.status !== 'Active') {
        throw AppError.badRequest(
          'Assigned attorney account was not found or is currently inactive.',
          'INVALID_ATTORNEY'
        );
      }
    }

    if (input.email !== undefined) {
      const normalizedEmail = input.email.trim().toLowerCase();
      if (normalizedEmail) {
        const existingByEmail = await prisma.client.findFirst({
          where: { email: normalizedEmail, id: { not: existing.id }, NOT: { clientNumber: { startsWith: 'CLT-INT-' } } },
          select: { id: true, clientNumber: true },
        });
        if (existingByEmail) {
          throw AppError.conflict(
            `A client with email '${normalizedEmail}' already exists (${existingByEmail.clientNumber}).`,
            'DUPLICATE_CLIENT_EMAIL'
          );
        }
      }
    }

    if (input.email !== undefined) {
      const normalizedEmail = input.email.trim().toLowerCase();
      if (normalizedEmail) {
        const existingByEmail = await prisma.client.findFirst({
          where: { email: normalizedEmail, id: { not: existing.id }, NOT: { clientNumber: { startsWith: 'CLT-INT-' } } },
          select: { id: true, clientNumber: true },
        });
        if (existingByEmail) {
          throw AppError.conflict(
            `A client with email '${normalizedEmail}' already exists (${existingByEmail.clientNumber}).`,
            'DUPLICATE_CLIENT_EMAIL'
          );
        }
      }
    }

    const resolvedType = input.type || input.clientType;

    const updated = await prisma.client.update({
      where: { id: existing.id },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(resolvedType !== undefined ? { clientType: resolvedType } : {}),
        ...(input.primaryContact !== undefined ? { primaryContact: input.primaryContact?.trim() || null } : {}),
        ...(input.email !== undefined ? { email: input.email.trim().toLowerCase() } : {}),
        ...(input.phone !== undefined ? { phone: input.phone.trim() } : {}),
        ...(input.address !== undefined ? { address: input.address?.trim() || null } : {}),
        ...(input.assignedAttorneyId !== undefined ? { assignedAttorneyId: input.assignedAttorneyId } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
        ...(input.portalAccessEnabled !== undefined ? { portalAccessEnabled: input.portalAccessEnabled } : {}),
      },
      include: {
        assignedAttorney: {
          select: { id: true, name: true, title: true, role: true },
        },
        _count: {
          select: { matters: true },
        },
      },
    });

    await createAuditLog({
      userId: updaterContext.userId,
      userName: updaterContext.userName,
      userRole: updaterContext.userRole,
      action: 'CLIENT_UPDATED',
      resourceType: 'CLIENT',
      resourceId: updated.id,
      details: {
        clientNumber: updated.clientNumber,
        changes: input,
      },
      ipAddress: updaterContext.ipAddress,
      userAgent: updaterContext.userAgent,
    });

    return this.formatClient(updated);
  }

  /**
   * Updates only client status (Active, Prospective, Inactive)
   */
  static async setClientStatus(
    idOrNumber: string,
    status: ClientStatus,
    updaterContext: { userId: string; userName: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<ClientResponse> {
    const existing = await this.getClientByIdOrNumber(idOrNumber);

    const updated = await prisma.client.update({
      where: { id: existing.id },
      data: { status },
      include: {
        assignedAttorney: {
          select: { id: true, name: true, title: true, role: true },
        },
        _count: {
          select: { matters: true },
        },
      },
    });

    await createAuditLog({
      userId: updaterContext.userId,
      userName: updaterContext.userName,
      userRole: updaterContext.userRole,
      action: 'CLIENT_STATUS_UPDATED',
      resourceType: 'CLIENT',
      resourceId: updated.id,
      details: {
        clientNumber: updated.clientNumber,
        previousStatus: existing.status,
        newStatus: status,
      },
      ipAddress: updaterContext.ipAddress,
      userAgent: updaterContext.userAgent,
    });

    return this.formatClient(updated);
  }

  /**
   * Returns strictly isolated Client 360 summary scoped solely by resolved `client.id`
   * (never by client name) and respecting Ethical Wall restrictions on individual matters.
   */
  static async getClient360(clientIdOrNumber: string, currentUser?: AuthenticatedUser) {
    const client = await this.getClientByIdOrNumber(clientIdOrNumber);

    const allMatters = await prisma.matter.findMany({
      where: { clientId: client.id },
      include: {
        practiceArea: { select: { id: true, name: true, code: true, brandColor: true } },
        responsibleAttorney: { select: { id: true, name: true, title: true } },
        staffAssignments: { select: { userId: true, assignmentRole: true } },
        _count: { select: { tasks: true, timeEntries: true, documents: true } },
      },
      orderBy: { openDate: 'desc' },
    });

    const visibleMatters = currentUser
      ? allMatters.filter((m) => MatterService.isUserAuthorizedForMatter(m, currentUser))
      : allMatters;

    const visibleMatterIds = visibleMatters.map((m) => m.id);
    const screenedMatterIds = allMatters
      .filter((m) => !visibleMatterIds.includes(m.id))
      .map((m) => m.id);

    const nullableMatterExclusion = screenedMatterIds.length
      ? { OR: [{ matterId: null }, { matterId: { notIn: screenedMatterIds } }] }
      : {};
    const requiredMatterExclusion = screenedMatterIds.length
      ? { matterId: { notIn: screenedMatterIds } }
      : {};

    const canViewAuditLogs = Boolean(
      currentUser?.role === 'super_admin' || currentUser?.permissions?.includes('audit_logs:view')
    );

    const [communications, documents, invoices, trustLedgers, intakes, auditLogs, relatedPartiesResult] = await Promise.all([
      prisma.communication.findMany({
        where: {
          AND: [
            {
              OR: [
                { clientId: client.id },
                ...(visibleMatterIds.length ? [{ matterId: { in: visibleMatterIds } }] : []),
              ],
            },
            nullableMatterExclusion,
          ],
        },
        include: {
          matter: { select: { id: true, matterNumber: true, title: true } },
        },
        orderBy: { date: 'desc' },
        take: 100,
      }),
      prisma.document.findMany({
        where: {
          AND: [
            {
              OR: [
                { clientId: client.id },
                ...(visibleMatterIds.length ? [{ matterId: { in: visibleMatterIds } }] : []),
              ],
            },
            requiredMatterExclusion,
          ],
        },
        include: {
          matter: { select: { id: true, matterNumber: true, title: true } },
          versions: {
            orderBy: { uploadedAt: 'desc' },
            take: 1,
            include: { uploadedByUser: { select: { id: true, name: true } } },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      prisma.invoice.findMany({
        where: {
          clientId: client.id,
          ...requiredMatterExclusion,
        },
        include: {
          matter: { select: { id: true, matterNumber: true, title: true } },
        },
        orderBy: { issueDate: 'desc' },
      }),
      prisma.trustSubLedger.findMany({
        where: {
          clientId: client.id,
          ...requiredMatterExclusion,
        },
        include: {
          matter: { select: { id: true, matterNumber: true, title: true } },
          transactions: {
            orderBy: { createdAt: 'desc' },
            include: { authorizedByUser: { select: { id: true, name: true } } },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.intake.findMany({
        where: { convertedClientId: client.id },
        include: {
          practiceArea: { select: { id: true, name: true, code: true } },
          reviewedByUser: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      canViewAuditLogs
        ? prisma.auditLog.findMany({
            where: {
              OR: [
                { resourceType: 'CLIENT', resourceId: client.id },
                ...(visibleMatterIds.length
                  ? [{ resourceType: 'MATTER', resourceId: { in: visibleMatterIds } }]
                  : []),
              ],
            },
            orderBy: { timestamp: 'desc' },
            take: 50,
          })
        : Promise.resolve([]),
      // Fetch related parties in the same parallel batch (was an extra sequential round trip)
      (async (): Promise<{ rows: any[]; pending: boolean }> => {
        const rpDelegate = (prisma as any).relatedParty;
        if (!rpDelegate?.findMany) return { rows: [], pending: true };
        try {
          const rows = await rpDelegate.findMany({
            where: {
              AND: [
                {
                  OR: [
                    { clientId: client.id },
                    ...(visibleMatterIds.length ? [{ matterId: { in: visibleMatterIds } }] : []),
                  ],
                },
                nullableMatterExclusion,
              ],
            },
            include: {
              matter: { select: { id: true, matterNumber: true, title: true } },
            },
            orderBy: { createdAt: 'desc' },
          });
          return { rows, pending: false };
        } catch (err) {
          if (isMissingTableError(err, 'related_parties')) return { rows: [], pending: true };
          throw err;
        }
      })(),
    ]);

    const relatedParties: any[] = relatedPartiesResult.rows;
    const relatedPartiesMigrationPending = relatedPartiesResult.pending;

    const totalBilled = invoices.reduce((sum, inv) => sum + Number(inv.totalAmount || 0), 0);
    const totalPaid = invoices.reduce((sum, inv) => sum + Number(inv.paidAmount || 0), 0);
    const totalOutstanding = invoices.reduce(
      (sum, inv) => sum + Number(inv.balanceDue ?? Math.max(0, Number(inv.totalAmount || 0) - Number(inv.paidAmount || 0))),
      0
    );
    const trustBalance = trustLedgers.reduce((sum, ledger) => sum + Number(ledger.balance || 0), 0);

    const trustTransactions = trustLedgers
      .flatMap((ledger: any) =>
        (ledger.transactions || []).map((tx: any) => ({
          id: tx.id,
          trustSubLedgerId: ledger.id,
          ledgerCode: ledger.ledgerCode,
          matterId: ledger.matterId,
          matterNumber: ledger.matter?.matterNumber || null,
          matterTitle: ledger.matter?.title || null,
          transactionType: tx.transactionType,
          amount: Number(tx.amount || 0),
          runningBalance: Number(tx.runningBalance || 0),
          sourceReference: tx.sourceReference || null,
          purpose: tx.purpose,
          authorizedByName: tx.authorizedByUser?.name || null,
          createdAt: tx.createdAt instanceof Date ? tx.createdAt.toISOString() : tx.createdAt,
        }))
      )
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    return {
      client,
      matters: visibleMatters.map((m) => MatterService.formatMatter(m)),
      communications: communications.map((c: any) => ({
        id: c.id,
        clientId: c.clientId,
        matterId: c.matterId,
        matterNumber: c.matter?.matterNumber || null,
        matterTitle: c.matter?.title || null,
        type: c.type,
        subject: c.subject,
        sender: c.sender,
        recipient: c.recipient,
        summary: c.summary,
        direction: c.direction,
        date: c.date instanceof Date ? c.date.toISOString() : c.date,
        status: c.status,
      })),
      documents: documents.map((d: any) => {
        const latestVer = d.versions?.[0];
        return {
          id: d.id,
          documentCode: d.documentCode,
          clientId: d.clientId,
          matterId: d.matterId,
          matterNumber: d.matter?.matterNumber || null,
          title: d.title,
          category: d.category,
          currentVersion: d.currentVersion,
          isPrivileged: d.isPrivileged,
          fileSizeBytes: latestVer ? Number(latestVer.fileSizeBytes || 0) : 0,
          fileType: latestVer?.fileType || null,
          uploadedByName: latestVer?.uploadedByUser?.name || null,
          createdAt: d.createdAt instanceof Date ? d.createdAt.toISOString() : d.createdAt,
        };
      }),
      invoices: invoices.map((inv) => ({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        clientId: inv.clientId,
        matterId: inv.matterId,
        matterNumber: inv.matter?.matterNumber || null,
        matterTitle: inv.matter?.title || null,
        issueDate: inv.issueDate instanceof Date ? inv.issueDate.toISOString().split('T')[0] : inv.issueDate,
        dueDate: inv.dueDate instanceof Date ? inv.dueDate.toISOString().split('T')[0] : inv.dueDate,
        totalAmount: Number(inv.totalAmount || 0),
        paidAmount: Number(inv.paidAmount || 0),
        balanceDue: Number(inv.balanceDue || 0),
        status: inv.status,
      })),
      trustLedgers: trustLedgers.map((l) => ({
        id: l.id,
        ledgerCode: l.ledgerCode,
        clientId: l.clientId,
        matterId: l.matterId,
        matterNumber: l.matter?.matterNumber || null,
        matterTitle: l.matter?.title || null,
        balance: Number(l.balance || 0),
        lastAuditDate: l.lastAuditDate,
      })),
      trustTransactions,
      relatedParties: relatedParties.map((rp) => ({
        ...rp,
        matterNumber: rp.matter?.matterNumber || null,
        matterTitle: rp.matter?.title || null,
      })),
      relatedPartiesMigrationPending,
      originatingIntakes: intakes.map((i) => ({
        id: i.id,
        intakeNumber: i.intakeNumber,
        practiceAreaId: i.practiceAreaId,
        practiceAreaName: i.practiceArea?.name || null,
        conflictStatus: i.conflictStatus,
        reviewedByName: i.reviewedByUser?.name || null,
        reviewedAt: i.reviewedAt instanceof Date ? i.reviewedAt.toISOString() : i.reviewedAt,
        convertedMatterId: i.convertedMatterId || null,
        createdAt: i.createdAt instanceof Date ? i.createdAt.toISOString() : i.createdAt,
      })),
      auditLogs: auditLogs.map((a) => ({
        id: a.id,
        action: a.action,
        resourceType: a.resourceType,
        resourceId: a.resourceId,
        userName: a.userName,
        userRole: a.userRole,
        details: a.details,
        timestamp: a.timestamp instanceof Date ? a.timestamp.toISOString() : a.timestamp,
      })),
      financialSummary: {
        totalBilled,
        totalPaid,
        totalOutstanding,
        trustBalance,
        activeMattersCount: visibleMatters.filter((m) => m.status !== 'Concluded').length,
      },
    };
  }
}

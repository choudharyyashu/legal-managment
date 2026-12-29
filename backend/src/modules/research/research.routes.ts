import { NextFunction, Response, Router } from 'express';
import { prisma } from '../../config/database.js';
import { AuthenticatedRequest } from '../auth/auth.types.js';
import { requireAuth, requirePermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import {
  getScreenedMatterIds,
  guardMatterParam,
  guardMatterReference,
  screenedClientWhere,
  screenedMatterConditions,
} from '../../middleware/matterAccess.js';
import { MatterService } from '../matters/matter.service.js';
import { LegalResearchService } from './legal-research.service.js';
import { AppError } from '../../errors/AppError.js';

export const researchRouter = Router();
export const globalSearchRouter = Router();

researchRouter.use(requireAuth, blockDemoFirmDataAccess);
globalSearchRouter.use(requireAuth, blockDemoFirmDataAccess);
researchRouter.param('matterId', guardMatterParam);

/** GET /api/v1/research/corpus — Lists or filters verified Utah & federal legal authorities. */
researchRouter.get(
  '/corpus',
  requirePermission('matters:view'),
  (req: AuthenticatedRequest, res: Response) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const all = (LegalResearchService as any).VERIFIED_UTAH_CORPUS || [];
    const items = q
      ? all.filter(
          (a: any) =>
            a.citation.toLowerCase().includes(q) ||
            a.title.toLowerCase().includes(q) ||
            a.summaryOfLaw.toLowerCase().includes(q)
        )
      : all;
    res.status(200).json({ success: true, data: { authorities: items, total: items.length } });
  }
);

/** POST /api/v1/research/verify-citation */
researchRouter.post(
  '/verify-citation',
  requirePermission('matters:view'),
  (req: AuthenticatedRequest, res: Response) => {
    const citation = String(req.body?.citation || '');
    const result = LegalResearchService.verifyCitation(citation);
    res.status(200).json({ success: true, data: result });
  }
);

/** POST /api/v1/research/analyze-deposition */
researchRouter.post(
  '/analyze-deposition',
  requirePermission('matters:view'),
  (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { passage, witnessName, pageNumber, startLine, endLine, transcriptTitle } = req.body || {};
      if (!passage || !String(passage).trim()) {
        throw AppError.badRequest('Deposition passage text is required.', 'PASSAGE_REQUIRED');
      }
      const analysis = LegalResearchService.analyzeDepositionPassage(String(passage), {
        witnessName: String(witnessName || 'Witness'),
        pageNumber: Number(pageNumber || 1),
        startLine: Number(startLine || 1),
        endLine: Number(endLine || 10),
        transcriptTitle: String(transcriptTitle || 'Deposition Transcript'),
      });
      res.status(200).json({ success: true, data: analysis });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/v1/research/matter/:matterId/chronology
 * Builds a verified, source-linked chronology and factual summary from matter documents (including OCR),
 * communications, tasks, and workflow stage history.
 */
researchRouter.get(
  '/matter/:matterId/chronology',
  requirePermission('matters:view'),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const matterId = req.params.matterId;
      const matter = await prisma.matter.findUnique({
        where: { id: matterId },
        include: {
          client: { select: { id: true, name: true, clientNumber: true } },
          practiceArea: { select: { id: true, name: true } },
          responsibleAttorney: { select: { id: true, name: true } },
          staffAssignments: { select: { userId: true } },
          documents: {
            select: { id: true, title: true, documentCode: true, category: true, ocrContent: true, createdAt: true },
            orderBy: { createdAt: 'asc' },
            take: 100,
          },
          communications: {
            select: { id: true, type: true, subject: true, summary: true, direction: true, date: true, sender: true, recipient: true },
            orderBy: { date: 'asc' },
            take: 100,
          },
          tasks: {
            select: { id: true, title: true, status: true, dueDate: true, createdAt: true },
            orderBy: { createdAt: 'asc' },
            take: 100,
          },
          stageHistories: {
            include: { toStage: { select: { stageName: true } } },
            orderBy: { transitionedAt: 'asc' },
            take: 50,
          },
        },
      });

      if (!matter) throw AppError.notFound('Matter not found.', 'MATTER_NOT_FOUND');
      if (req.user!.role !== 'super_admin' && !MatterService.isUserAuthorizedForMatter(matter as any, req.user!)) {
        throw AppError.forbidden('Access denied by matter-level Ethical Wall.', 'MATTER_ACCESS_DENIED');
      }

      const records: Array<{ eventDate: string; sourceDocument: string; page?: number; paragraphText: string; tags: string[] }> = [];

      if (matter.openDate) {
        records.push({
          eventDate: matter.openDate.toISOString().split('T')[0],
          sourceDocument: `Matter Record (${matter.matterNumber})`,
          paragraphText: `Matter opened for ${matter.client?.name || 'Client'} under ${matter.practiceArea?.name || 'Practice Area'} (Lead Attorney: ${matter.responsibleAttorney?.name || 'Unassigned'}).`,
          tags: ['MATTER_OPENED', matter.practiceArea?.name || 'Matter'],
        });
      }

      for (const sh of matter.stageHistories || []) {
        records.push({
          eventDate: sh.transitionedAt.toISOString().split('T')[0],
          sourceDocument: 'Workflow Stage Log',
          paragraphText: `Stage transitioned to "${sh.toStage?.stageName || 'Stage'}".`,
          tags: ['STAGE_TRANSITION'],
        });
      }

      for (const doc of matter.documents || []) {
        const excerpt = (doc.ocrContent || '').trim().slice(0, 320);
        records.push({
          eventDate: doc.createdAt.toISOString().split('T')[0],
          sourceDocument: `Document: ${doc.title} (${doc.documentCode})`,
          paragraphText: excerpt
            ? `[${doc.category || 'Document'}] ${excerpt}`
            : `Document uploaded in category "${doc.category || 'General'}": ${doc.title}.`,
          tags: ['DOCUMENT', doc.category || 'File'],
        });
      }

      for (const comm of matter.communications || []) {
        records.push({
          eventDate: comm.date.toISOString().split('T')[0],
          sourceDocument: `${comm.type} (${comm.direction})`,
          paragraphText: `${comm.subject}: ${(comm.summary || '').slice(0, 280)} [${comm.sender} -> ${comm.recipient}]`,
          tags: ['COMMUNICATION', comm.type],
        });
      }

      for (const task of matter.tasks || []) {
        records.push({
          eventDate: (task.dueDate || task.createdAt).toISOString().split('T')[0],
          sourceDocument: `Task (${task.status})`,
          paragraphText: `${task.title}${task.dueDate ? ` (Due ${task.dueDate.toISOString().split('T')[0]})` : ''}`,
          tags: ['TASK', task.status],
        });
      }

      const chronology = LegalResearchService.buildSourceLinkedChronology(records);
      const summary = {
        matterNumber: matter.matterNumber,
        matterTitle: matter.title,
        clientName: matter.client?.name || null,
        practiceArea: matter.practiceArea?.name || null,
        status: matter.status,
        documentCount: matter.documents?.length || 0,
        ocrIndexedCount: (matter.documents || []).filter((d) => Boolean(d.ocrContent && d.ocrContent.trim())).length,
        communicationCount: matter.communications?.length || 0,
        taskCount: matter.tasks?.length || 0,
        timelineEventsCount: chronology.length,
        summaryBullets: [
          `${matter.matterNumber} (${matter.title}) — Status: ${matter.status}, Practice Area: ${matter.practiceArea?.name || 'General'}.`,
          `${matter.documents?.length || 0} documents filed (${(matter.documents || []).filter((d) => d.ocrContent).length} OCR-indexed), ${matter.communications?.length || 0} communications logged, ${matter.tasks?.length || 0} tasks tracked.`,
          ...(matter.nextCourtDate ? [`Next court date scheduled for ${matter.nextCourtDate.toISOString().split('T')[0]}.`] : []),
          ...(matter.statuteOfLimitations ? [`Statute of limitations tracked for ${matter.statuteOfLimitations.toISOString().split('T')[0]}.`] : []),
        ],
      };

      res.status(200).json({ success: true, data: { summary, chronology } });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/v1/search?q=...
 * Cross-module global search across Clients, Matters (including notes/description), Tasks,
 * Documents (including ocrContent), and Communications, strictly respecting Ethical Walls.
 * With `matterId`, only that matter, its client and its records are searched.
 */
globalSearchRouter.get('/', guardMatterReference, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) {
      res.status(200).json({
        success: true,
        data: { clients: [], matters: [], tasks: [], documents: [], communications: [] },
      });
      return;
    }

    const user = req.user!;
    const isSuperAdmin = user.role === 'super_admin';

    const matterId = String(req.query.matterId || '').trim();
    const inMatter = matterId ? { matterId } : {};
    // Applied in the query, before `take`, so hidden records cannot push visible ones out of the results
    const [screenedIds, matterWall, recordWall, nullableRecordWall] = await Promise.all([
      getScreenedMatterIds(user),
      screenedMatterConditions(user, { field: 'id' }),
      screenedMatterConditions(user),
      screenedMatterConditions(user, { nullable: true }),
    ]);
    // Same scope as the task list: without team access, only tasks assigned to or created by the user
    const hasTeamScope = isSuperAdmin || user.permissions.includes('tasks:view_team');
    const taskScope = hasTeamScope ? {} : { OR: [{ assignedToUserId: user.id }, { createdByUserId: user.id }] };

    // A kind of record is searched only for users who may open its own list
    const can = (...keys: string[]) => isSuperAdmin || keys.some((key) => user.permissions.includes(key));

    const [clients, rawMatters, rawTasks, rawDocs, rawComms] = await Promise.all([
      !can('clients:view') ? [] : prisma.client.findMany({
        where: {
          AND: [
            screenedClientWhere(screenedIds),
            matterId ? { matters: { some: { id: matterId } } } : {},
            { OR: [{ name: { contains: q } }, { clientNumber: { contains: q } }, { email: { contains: q } }] },
          ],
        },
        select: { id: true, clientNumber: true, name: true, status: true },
        take: 6,
      }),
      !can('matters:view') ? [] : prisma.matter.findMany({
        where: {
          AND: [...matterWall, matterId ? { id: matterId } : {}],
          OR: [
            { title: { contains: q } },
            { matterNumber: { contains: q } },
            { description: { contains: q } },
            { caseDocketNumber: { contains: q } },
          ],
        },
        include: {
          client: { select: { name: true } },
          staffAssignments: { select: { userId: true } },
        },
        take: 15,
      }),
      !can('tasks:view_own', 'tasks:view_team') ? [] : prisma.task.findMany({
        where: { AND: [...recordWall, inMatter, taskScope, { OR: [{ title: { contains: q } }, { description: { contains: q } }] }] },
        include: { matter: { include: { staffAssignments: { select: { userId: true } } } } },
        take: 15,
      }),
      !can('documents:view') ? [] : prisma.document.findMany({
        where: {
          AND: [...recordWall, inMatter],
          OR: [{ title: { contains: q } }, { documentCode: { contains: q } }, { category: { contains: q } }, { ocrContent: { contains: q } }],
        },
        include: { matter: { include: { staffAssignments: { select: { userId: true } } } } },
        take: 15,
      }),
      !can('communications:view', 'matters:view') ? [] : prisma.communication.findMany({
        where: {
          AND: [...nullableRecordWall, inMatter],
          OR: [{ subject: { contains: q } }, { summary: { contains: q } }, { sender: { contains: q } }, { recipient: { contains: q } }],
        },
        include: { matter: { include: { staffAssignments: { select: { userId: true } } } } },
        take: 15,
      }),
    ]);

    const visibleMatters = rawMatters.filter((m) => isSuperAdmin || MatterService.isUserAuthorizedForMatter(m as any, user)).slice(0, 5);
    const visibleTasks = rawTasks.filter((t) => !t.matter || isSuperAdmin || MatterService.isUserAuthorizedForMatter(t.matter as any, user)).slice(0, 5);
    const visibleDocs = rawDocs.filter((d) => !d.matter || isSuperAdmin || MatterService.isUserAuthorizedForMatter(d.matter as any, user)).slice(0, 5);
    const visibleComms = rawComms.filter((c) => !c.matter || isSuperAdmin || MatterService.isUserAuthorizedForMatter(c.matter as any, user)).slice(0, 5);

    res.status(200).json({
      success: true,
      data: {
        clients: clients.slice(0, 5),
        matters: visibleMatters.map((m) => ({
          id: m.id,
          matterNumber: m.matterNumber,
          title: m.title,
          clientName: m.client?.name || null,
          status: m.status,
        })),
        tasks: visibleTasks.map((t) => ({
          id: t.id,
          title: t.title,
          status: t.status,
          priority: t.priority,
          dueDate: t.dueDate ? t.dueDate.toISOString().split('T')[0] : null,
          assignedToUserId: t.assignedToUserId,
          matterId: t.matterId,
          matterNumber: t.matter?.matterNumber || null,
        })),
        documents: visibleDocs.map((d) => ({
          id: d.id,
          title: d.title,
          documentCode: d.documentCode,
          category: d.category,
          matterId: d.matterId,
          matterNumber: d.matter?.matterNumber || null,
          matchedInOcr: Boolean(d.ocrContent && d.ocrContent.toLowerCase().includes(q.toLowerCase())),
        })),
        communications: visibleComms.map((c) => ({
          id: c.id,
          type: c.type,
          subject: c.subject,
          date: c.date.toISOString(),
          matterId: c.matterId,
          matterNumber: c.matter?.matterNumber || null,
        })),
      },
    });
  } catch (err) {
    next(err);
  }
});

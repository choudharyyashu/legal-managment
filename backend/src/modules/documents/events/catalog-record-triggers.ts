/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Tells the document automation that a record was saved. Services call this after the save.
 *
 * It only sends events: it never delays or fails a save, and it must not import a service (they import this file).
 */

import { prisma } from '../../../config/database.js';
import { logger } from '../../../utils/logger.js';
import { AuthenticatedUser } from '../../auth/auth.types.js';
import { buildDomainEventContext, DocumentEventBus } from './event-bus.js';
import { RECORD_RULES, RecordContext, rulesSetOff } from './catalog-start-rules.js';

export const DOCUMENTS_START = 'documents.start';
export const TASK_ADDED = 'documents.task_added';

export interface DocumentsStartPayload {
  matterId: string;
  starts: { catalogId: string; repeat: boolean }[];
}

type Actor = Pick<AuthenticatedUser, 'id' | 'role'> & Partial<AuthenticatedUser>;
const contextOf = (user: Actor) => buildDomainEventContext({ userId: user.id, userRole: user.role, email: user.email });

export class RecordTriggers {
  /**
   * before: the record as it was, or null when it is new. A document starts when its fact turns true.
   */
  static saved(
    model: string,
    record: { matterId: string | null | undefined; before: any | null; after: any; parent?: any },
    user: Actor
  ): void {
    if (!record.matterId || !record.after || !RECORD_RULES.some((r) => r.model === model)) return;
    void this.send(model, record as any, user).catch((err) =>
      logger.warn('Automatic documents could not be started', { model, matterId: record.matterId, error: String(err?.message || err) })
    );
  }

  private static async send(model: string, record: { matterId: string; before: any; after: any; parent?: any }, user: Actor) {
    const context: RecordContext = { parent: record.parent };
    if (RECORD_RULES.some((r) => r.model === model && r.needsParties)) Object.assign(context, await this.parties(record.matterId));
    const starts = [...new Map(rulesSetOff(model, record.before, record.after, context).map((r) => [r.id, r])).values()];
    if (!starts.length) return;
    DocumentEventBus.emitAsync<DocumentsStartPayload>(
      DOCUMENTS_START,
      { matterId: record.matterId, starts: starts.map((r) => ({ catalogId: r.id, repeat: Boolean(r.repeat) })) },
      contextOf(user)
    );
  }

  private static async parties(matterId: string): Promise<RecordContext> {
    const matter = await prisma.matter.findUnique({ where: { id: matterId }, select: { client: { select: { name: true } } } });
    const opposing = await (prisma as any).relatedParty.findMany({
      where: { matterId, roleId: 'opposing_party' },
      select: { name: true },
    });
    return { clientName: matter?.client?.name, opposingNames: opposing.map((p: any) => p.name) };
  }

  /** A task may ask for a document by its name or number. */
  static taskAdded(task: { matterId: string; title: string; description?: string | null }, user: Actor): void {
    this.saved('task', { matterId: task.matterId, before: null, after: task }, user);
    if (/^review document draft/i.test(task.title)) return;
    DocumentEventBus.emitAsync(TASK_ADDED, { matterId: task.matterId, title: task.title }, contextOf(user));
  }
}

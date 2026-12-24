/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Starts the documents that wait for a date or an interval (DATE_RULES).
 *
 * Nothing runs unless DOCUMENT_DATE_TRIGGERS lists the document. The firm sets every number: none is assumed here, and
 * none is a legal deadline. Example: "CAT-012,CAT-117,CAT-219:90,CAT-013:60".
 */

import { prisma } from '../../../config/database.js';
import { logger } from '../../../utils/logger.js';
import { AutoDraftService } from './auto-draft.service.js';
import { DATE_RULES } from './catalog-start-rules.js';

const DAY = 86_400_000;
/** Drafts of one document made in one run, so that old matters do not flood the attorneys when it is switched on. */
const MAX_PER_RUN = 10;
const RUN_EVERY = 6 * 60 * 60 * 1000;

/** since: a draft made on or after this day already answers the date. */
interface Due {
  matterId: string;
  since: Date;
}
const OPEN = { status: { notIn: ['Concluded', 'Closed', 'Archived'] } };
const WORKING = ['Active', 'In Discovery', 'Trial Prep'];
const dayOf = (date: Date) => new Date(`${date.toISOString().slice(0, 10)}T00:00:00Z`);
const onMatter = (practiceAreaId: string) => ({ matter: { ...OPEN, practiceAreaId } });

const DUE: Record<string, (n: number, now: Date) => Promise<Due[]>> = {
  'CAT-012': async (_, now) =>
    (
      await prisma.task.findMany({
        where: { description: { contains: '[DOC_REQ]' }, status: { notIn: ['Completed', 'Cancelled'] }, dueDate: { lt: dayOf(now) }, matter: OPEN },
        select: { matterId: true, dueDate: true },
      })
    ).map((t) => ({ matterId: t.matterId, since: t.dueDate })),
  'CAT-013': async (days, now) => {
    const since = new Date(now.getTime() - days * DAY);
    const matters = await prisma.matter.findMany({ where: { status: { in: WORKING }, openDate: { lte: since } }, select: { id: true } });
    return matters.map((m) => ({ matterId: m.id, since }));
  },
  'CAT-020': async (days, now) =>
    (
      await prisma.matter.findMany({
        where: { closeDate: { lte: new Date(now.getTime() - days * DAY) } },
        select: { id: true, closeDate: true },
      })
    ).map((m) => ({ matterId: m.id, since: new Date(m.closeDate!.getTime() + days * DAY) })),
  'CAT-022': async (_, now) => {
    const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const invoices = await prisma.invoice.findMany({
      where: { balanceDue: { gt: 0 }, status: { notIn: ['Draft', 'Void', 'Voided', 'Cancelled', 'Paid'] }, createdAt: { lt: since } },
      select: { matterId: true },
      distinct: ['matterId'],
    });
    return invoices.map((i) => ({ matterId: i.matterId, since }));
  },
  'CAT-025': async (dollars) =>
    (
      await prisma.trustSubLedger.findMany({
        // A ledger that never held money is not a retainer that has run low.
        where: { availableBalance: { lt: dollars }, transactions: { some: {} }, matter: { status: { in: WORKING } } },
        select: { matterId: true, transactions: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } } },
      })
    ).map((l) => ({ matterId: l.matterId, since: l.transactions[0].createdAt })),
  'CAT-104': async (days, now) =>
    (
      await prisma.insurancePolicy.findMany({
        where: { claimNumber: null, status: 'Active', createdAt: { lte: new Date(now.getTime() - days * DAY) }, ...onMatter('pa-pi') },
        select: { matterId: true, createdAt: true },
      })
    ).map((p) => ({ matterId: p.matterId, since: p.createdAt })),
  'CAT-117': async (_, now) =>
    (
      await prisma.medicalRecordRequest.findMany({
        where: { status: 'Sent', recordsReceivedDate: null, requestDueDate: { lt: dayOf(now) }, ...onMatter('pa-pi') },
        select: { matterId: true, requestDueDate: true },
      })
    ).map((r) => ({ matterId: r.matterId, since: r.requestDueDate! })),
  'CAT-128': async (days, now) => {
    const since = new Date(now.getTime() - days * DAY);
    const providers = await prisma.medicalProvider.findMany({
      where: { treatmentEndDate: null, createdAt: { lte: since }, ...onMatter('pa-pi') },
      select: { matterId: true },
      distinct: ['matterId'],
    });
    return providers.map((p) => ({ matterId: p.matterId, since }));
  },
  'CAT-134': async (_, now) =>
    (
      await prisma.pIDemandPackage.findMany({
        where: { sentDate: { not: null }, responseReceivedDate: null, deadlineDate: { lt: dayOf(now) }, ...onMatter('pa-pi') },
        select: { matterId: true, deadlineDate: true },
      })
    ).map((d) => ({ matterId: d.matterId, since: d.deadlineDate })),
  'CAT-219': async (days, now) =>
    (
      await prisma.immigrationParty.findMany({
        where: {
          statusExpirationDate: { gte: dayOf(now), lte: new Date(now.getTime() + days * DAY) },
          immigrationCase: { matter: OPEN },
        },
        select: { statusExpirationDate: true, immigrationCase: { select: { matterId: true } } },
      })
    ).map((p) => ({ matterId: p.immigrationCase.matterId, since: new Date(p.statusExpirationDate!.getTime() - days * DAY) })),
  'CAT-235': async (days, now) => {
    const since = new Date(now.getTime() - days * DAY);
    const cases = await prisma.probateCase.findMany({
      where: { createdAt: { lte: since }, status: { not: 'Closed' }, matter: OPEN },
      select: { matterId: true },
    });
    return cases.map((c) => ({ matterId: c.matterId, since }));
  },
};

/** The documents the firm switched on, with their numbers. An entry that makes no sense is reported and left off. */
export function readDateSettings(setting = process.env.DOCUMENT_DATE_TRIGGERS || ''): Map<string, number> {
  const on = new Map<string, number>();
  for (const entry of setting.split(',').map((e) => e.trim()).filter(Boolean)) {
    const [, id, number] = /^(CAT-\d{3})(?::(\d+(?:\.\d+)?))?$/i.exec(entry) || [];
    const rule = id && DATE_RULES[id.toUpperCase()];
    if (!rule || (rule.unit && !(Number(number) > 0))) {
      logger.warn(`DOCUMENT_DATE_TRIGGERS: "${entry}" was left off. Use a dated document, with a number of ${rule ? rule.unit : 'days'} where it needs one.`);
      continue;
    }
    on.set(id.toUpperCase(), Number(number || 0));
  }
  return on;
}

export class CatalogDateTriggers {
  private static timer: NodeJS.Timeout | null = null;
  private static running = false;

  static async run(now = new Date(), settings = readDateSettings()): Promise<{ created: number; failed: number }> {
    const result = { created: 0, failed: 0 };
    for (const [catalogId, number] of settings) {
      let made = 0;
      try {
        for (const due of this.onePerMatter(await DUE[catalogId](number, now))) {
          if (made >= MAX_PER_RUN) break;
          if (await this.answered(due, catalogId)) continue;
          const matter = await prisma.matter.findUnique({
            where: { id: due.matterId },
            select: { responsibleAttorney: { select: { id: true, role: true, email: true, status: true } } },
          });
          const attorney = matter?.responsibleAttorney;
          if (attorney?.status !== 'Active') continue;
          const user = { id: attorney.id, role: attorney.role, email: attorney.email, userCode: '', permissions: [] } as any;
          const started = await AutoDraftService.handleCatalogEvent(catalogId, { matterId: due.matterId, automatic: { repeat: true } }, user);
          made += started.draftsCreated.length;
          result.created += started.draftsCreated.length;
          if (started.errors.length) {
            result.failed += 1;
            made += 1;
            logger.warn('A dated document could not be drafted', { catalogId, matterId: due.matterId, errors: started.errors });
          }
        }
      } catch (err) {
        result.failed += 1;
        logger.error('Dated documents could not be checked', { catalogId, error: String(err) });
      }
    }
    return result;
  }

  /** One entry for each matter: several overdue requests make one reminder. The newest date decides. */
  private static onePerMatter(due: Due[]): Due[] {
    const byMatter = new Map<string, Due>();
    for (const d of due) {
      const known = byMatter.get(d.matterId);
      if (!known || d.since > known.since) byMatter.set(d.matterId, d);
    }
    return [...byMatter.values()];
  }

  private static answered(due: Due, catalogId: string) {
    return prisma.documentDraft.findFirst({
      where: {
        matterId: due.matterId,
        template: { templateCode: catalogId },
        OR: [{ createdAt: { gte: due.since } }, { status: { in: ['Draft', 'Under Review'] } }],
      },
      select: { id: true },
    });
  }

  static start(): void {
    if (this.timer || readDateSettings().size === 0) return;
    const check = async () => {
      if (this.running) return;
      this.running = true;
      try {
        const result = await this.run();
        if (result.created || result.failed) logger.info('Dated documents', result);
      } finally {
        this.running = false;
      }
    };
    this.timer = setInterval(() => void check(), RUN_EVERY);
    this.timer.unref();
    setTimeout(() => void check(), 2 * 60_000).unref();
  }
}

import { AppError } from '../../errors/AppError.js';
import { missingForClosing } from '../practice-areas/case-file.js';

const dollars = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** What is still open on a matter that someone wants to close. */
export interface ClosingOpenItems {
  openTasks: { count: number; titles: string[] };
  unpaidInvoices: { invoiceNumber: string; balanceDue: number }[];
  /** Only for a matter in its last stage: earlier stages are left behind when a case ends early. */
  openChecklistItems: string[];
  /** What the practice area still needs, such as the disposition of a charge. */
  practiceItems: string[];
}

/**
 * Checks that a matter can be closed.
 * Client money in trust always stops it. Open tasks, unpaid invoices and the last stage's unticked checklist stop it
 * until the person confirms them. Returns what was confirmed, for the audit log, or null when nothing is open.
 */
export async function assertMatterCanClose(db: any, matterId: string, confirmed: boolean): Promise<ClosingOpenItems | null> {
  const ledger = await db.trustSubLedger.findUnique({ where: { matterId }, select: { balance: true, ledgerCode: true } });
  const trustBalance = Number(ledger?.balance ?? 0);
  if (trustBalance !== 0) {
    throw new AppError(
      `This matter cannot be closed: trust ledger ${ledger.ledgerCode} still holds ${dollars(trustBalance)}. Pay it out, refund it or transfer it first.`,
      409,
      'MATTER_HAS_TRUST_BALANCE',
      { trustBalance, ledgerCode: ledger.ledgerCode }
    );
  }

  const openTaskWhere = { matterId, status: { notIn: ['Completed', 'Cancelled'] } };
  const [count, tasks, invoices, matter] = await Promise.all([
    db.task.count({ where: openTaskWhere }),
    db.task.findMany({ where: openTaskWhere, orderBy: { dueDate: 'asc' }, take: 5, select: { title: true } }),
    db.invoice.findMany({
      where: { matterId, balanceDue: { gt: 0 }, status: { notIn: ['Void', 'Cancelled'] } },
      orderBy: { invoiceNumber: 'asc' },
      select: { invoiceNumber: true, balanceDue: true },
    }),
    db.matter.findUniqueOrThrow({
      where: { id: matterId },
      select: { practiceAreaId: true, currentStage: true, stageHistories: { select: { toStageId: true, verifiedGatekeepers: true } } },
    }),
  ]);

  let openChecklistItems: string[] = [];
  const stage = matter.currentStage;
  if (stage && Array.isArray(stage.requiredFields)) {
    const later = await db.workflowStage.findFirst({
      where: { practiceAreaId: matter.practiceAreaId, isActive: true, stageOrder: { gt: stage.stageOrder } },
      select: { id: true },
    });
    if (!later) {
      const done = new Set(
        matter.stageHistories
          .filter((h: any) => h.toStageId === stage.id && Array.isArray(h.verifiedGatekeepers))
          .flatMap((h: any) => h.verifiedGatekeepers)
      );
      openChecklistItems = stage.requiredFields.filter((item: string) => !done.has(item));
    }
  }

  const practiceItems = await missingForClosing(matterId, db);
  const open: ClosingOpenItems = {
    openTasks: { count, titles: tasks.map((t: any) => t.title) },
    unpaidInvoices: invoices.map((i: any) => ({ invoiceNumber: i.invoiceNumber, balanceDue: Number(i.balanceDue) })),
    openChecklistItems,
    practiceItems,
  };
  const parts: string[] = [];
  if (count) parts.push(`${count} open task(s): ${open.openTasks.titles.join('; ')}${count > tasks.length ? '; and more' : ''}`);
  if (invoices.length) {
    parts.push(`${invoices.length} unpaid invoice(s): ${open.unpaidInvoices.map((i) => `${i.invoiceNumber} (${dollars(i.balanceDue)} due)`).join('; ')}`);
  }
  if (openChecklistItems.length) parts.push(`${openChecklistItems.length} checklist item(s) not ticked: ${openChecklistItems.join('; ')}`);
  parts.push(...practiceItems);
  if (!parts.length) return null;
  if (!confirmed) {
    throw new AppError(`This matter still has:\n- ${parts.join('\n- ')}`, 409, 'MATTER_HAS_OPEN_ITEMS', open);
  }
  return open;
}

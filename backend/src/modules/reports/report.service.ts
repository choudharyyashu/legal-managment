import { prisma } from '../../config/database.js';
import { getScreenedMatterIds, screenedClientWhere } from '../../middleware/matterAccess.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { TRUST_JOURNAL_SOURCE, TRUST_REVERSAL_SOURCE } from '../trust/trust.service.js';
import { Prisma } from '@prisma/client';
import { DashboardSummaryResponse, ArAgingResponse, BillingSummaryResponse, BillingFigures } from './report.types.js';

// Permissions of the two pages that show these totals (Billing Reports, Financial Reports)
const FINANCIAL_PERMISSIONS = ['reports:financial_view', 'billing:reports_view'];

function canViewFinancials(user?: AuthenticatedUser): boolean {
  if (!user) return false;
  return user.role === 'super_admin' || FINANCIAL_PERMISSIONS.some((p) => user.permissions?.includes(p));
}

export class ReportService {
  static async getDashboardSummary(currentUser?: AuthenticatedUser): Promise<DashboardSummaryResponse> {
    const screenedIds = currentUser ? await getScreenedMatterIds(currentUser) : [];
    const hasScreened = screenedIds.length > 0;
    const matterWhere = hasScreened ? { id: { notIn: screenedIds } } : {};
    const matterLinkedWhere = hasScreened ? { matterId: { notIn: screenedIds } } : {};
    // Ethical wall: exclude clients whose every matter is screened (clients with zero matters or at least one accessible matter remain visible).
    const clientWhere = screenedClientWhere(screenedIds);
    const calendarWhere = hasScreened
      ? {
          isCourtAppearance: true,
          startTime: { gte: new Date() },
          OR: [{ matterId: null }, { matterId: { notIn: screenedIds } }],
        }
      : {
          isCourtAppearance: true,
          startTime: { gte: new Date() },
        };

    const [
      totalClients,
      activeClients,
      prospectiveClients,
      totalMatters,
      activeMatters,
      discoveryMatters,
      trialMatters,
      concludedMatters,
      totalTasks,
      completedTasks,
      upcomingHearings,
      invoices,
      trustLedgers,
      practiceAreas,
      trustFees,
    ] = await Promise.all([
      prisma.client.count({ where: clientWhere }),
      prisma.client.count({ where: { ...clientWhere, status: 'Active' } }),
      prisma.client.count({ where: { ...clientWhere, status: 'Prospective' } }),
      prisma.matter.count({ where: matterWhere }),
      prisma.matter.count({ where: { ...matterWhere, status: 'Active' } }),
      prisma.matter.count({ where: { ...matterWhere, status: 'In Discovery' } }),
      prisma.matter.count({ where: { ...matterWhere, status: 'Trial Prep' } }),
      prisma.matter.count({ where: { ...matterWhere, status: 'Concluded' } }),
      prisma.task.count({ where: matterLinkedWhere }),
      prisma.task.count({ where: { ...matterLinkedWhere, status: 'Completed' } }),
      prisma.calendarEvent.count({ where: calendarWhere }),
      prisma.invoice.findMany({
        where: { ...matterLinkedWhere, status: { notIn: ['Void', 'Cancelled', 'Draft'] } },
        select: { totalAmount: true, paidAmount: true, balanceDue: true },
      }),
      prisma.trustSubLedger.findMany({ where: matterLinkedWhere, select: { balance: true } }),
      prisma.practiceArea.findMany({
        select: {
          name: true,
          code: true,
          _count: { select: { matters: hasScreened ? { where: matterWhere } : true } },
        },
      }),
      // An invoice paid from trust credits receivables (1200), so invoiced fees are not counted twice here
      prisma.generalLedgerEntry.aggregate({
        where: {
          accountNumber: 4000,
          journal: { sourceType: { in: [TRUST_JOURNAL_SOURCE, TRUST_REVERSAL_SOURCE] } },
          ...(hasScreened ? { OR: [{ matterId: null }, { matterId: { notIn: screenedIds } }] } : {}),
        },
        _sum: { credit: true, debit: true },
      }),
    ]);

    const totalInvoiced = invoices.reduce((sum, i) => sum + Number(i.totalAmount), 0);
    const totalCollected = invoices.reduce((sum, i) => sum + Number(i.paidAmount), 0);
    const totalOutstandingAr = invoices.reduce((sum, i) => sum + Number(i.balanceDue), 0);
    const totalTrustBalance = trustLedgers.reduce((sum, l) => sum + Number(l.balance), 0);

    return {
      clients: {
        total: totalClients,
        active: activeClients,
        prospective: prospectiveClients,
      },
      matters: {
        total: totalMatters,
        active: activeMatters,
        inDiscovery: discoveryMatters,
        trialPrep: trialMatters,
        concluded: concludedMatters,
      },
      tasks: {
        total: totalTasks,
        pending: totalTasks - completedTasks,
        completed: completedTasks,
      },
      calendar: {
        upcomingCourtAppearancesCount: upcomingHearings,
      },
      financials: !canViewFinancials(currentUser) ? null : {
        totalInvoiced: Number(totalInvoiced.toFixed(2)),
        totalCollected: Number(totalCollected.toFixed(2)),
        totalOutstandingAr: Number(totalOutstandingAr.toFixed(2)),
        totalTrustBalance: Number(totalTrustBalance.toFixed(2)),
        uninvoicedTrustFees: Number((Number(trustFees._sum.credit || 0) - Number(trustFees._sum.debit || 0)).toFixed(2)),
      },
      practiceAreas: practiceAreas.map((pa) => ({
        name: pa.name,
        code: pa.code,
        mattersCount: pa._count.matters,
      })),
    };
  }

  /**
   * Hours, billings and collections of a period by practice area. The totals are the sum of the rows, so the cards
   * and the table on a report can never disagree.
   */
  static async getBillingSummary(from: string, to: string, currentUser?: AuthenticatedUser): Promise<BillingSummaryResponse> {
    const screenedIds = currentUser ? await getScreenedMatterIds(currentUser) : [];
    const matterWhere = screenedIds.length > 0 ? { matterId: { notIn: screenedIds } } : {};
    const inPeriod = { gte: new Date(from), lte: new Date(to) };

    const [areas, time, invoices, payments, trustFees] = await Promise.all([
      prisma.practiceArea.findMany({ where: { isActive: true }, select: { name: true }, orderBy: { name: 'asc' } }),
      prisma.timeEntry.groupBy({
        by: ['matterId'],
        where: { ...matterWhere, date: inPeriod, isBillable: true, status: { not: 'Rejected' } },
        _sum: { hours: true },
      }),
      prisma.invoice.groupBy({
        by: ['matterId'],
        where: { ...matterWhere, issueDate: inPeriod, status: { notIn: ['Void', 'Cancelled', 'Draft'] } },
        _sum: { totalAmount: true },
      }),
      prisma.paymentRecord.findMany({
        where: { receivedDate: inPeriod, invoice: matterWhere },
        select: { amount: true, invoice: { select: { matterId: true } } },
      }),
      // An invoice paid from trust credits receivables (1200), so invoiced fees are not counted twice here
      prisma.generalLedgerEntry.groupBy({
        by: ['matterId'],
        where: {
          accountNumber: 4000,
          journal: { sourceType: { in: [TRUST_JOURNAL_SOURCE, TRUST_REVERSAL_SOURCE] }, transactionDate: inPeriod },
          ...(screenedIds.length > 0 ? { OR: [{ matterId: null }, { matterId: { notIn: screenedIds } }] } : {}),
        },
        _sum: { credit: true, debit: true },
      }),
    ]);

    const ids = new Set<string>();
    for (const row of [...time, ...invoices, ...trustFees]) if (row.matterId) ids.add(row.matterId);
    for (const p of payments) ids.add(p.invoice.matterId);
    const matters = await prisma.matter.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, practiceArea: { select: { name: true } } },
    });
    const areaOf = new Map(matters.map((m) => [m.id, m.practiceArea.name]));

    const zero = () => ({
      hours: new Prisma.Decimal(0),
      billed: new Prisma.Decimal(0),
      collected: new Prisma.Decimal(0),
      uninvoicedTrustFees: new Prisma.Decimal(0),
    });
    const rows = new Map(areas.map((a) => [a.name, zero()]));
    const totals = zero();
    const add = (matterId: string | null, key: keyof BillingFigures, amount: Prisma.Decimal | null) => {
      if (!amount) return;
      const name = (matterId && areaOf.get(matterId)) || 'No matter';
      if (!rows.has(name)) rows.set(name, zero());
      const row = rows.get(name)!;
      row[key] = row[key].plus(amount);
      totals[key] = totals[key].plus(amount);
    };
    for (const t of time) add(t.matterId, 'hours', t._sum.hours);
    for (const i of invoices) add(i.matterId, 'billed', i._sum.totalAmount);
    for (const p of payments) add(p.invoice.matterId, 'collected', p.amount);
    for (const f of trustFees) {
      const fee = new Prisma.Decimal(f._sum.credit ?? 0).minus(f._sum.debit ?? 0);
      for (const key of ['billed', 'collected', 'uninvoicedTrustFees'] as const) add(f.matterId, key, fee);
    }

    const plain = (f: ReturnType<typeof zero>): BillingFigures => ({
      hours: f.hours.toNumber(),
      billed: f.billed.toNumber(),
      collected: f.collected.toNumber(),
      uninvoicedTrustFees: f.uninvoicedTrustFees.toNumber(),
    });
    return { from, to, practiceAreas: [...rows].map(([name, f]) => ({ name, ...plain(f) })), totals: plain(totals) };
  }

  static async getArAging(currentUser?: AuthenticatedUser): Promise<ArAgingResponse> {
    const screenedIds = currentUser ? await getScreenedMatterIds(currentUser) : [];
    const unpaidInvoices = await prisma.invoice.findMany({
      where: {
        ...(screenedIds.length > 0 ? { matterId: { notIn: screenedIds } } : {}),
        balanceDue: { gt: 0 },
        status: { notIn: ['Void', 'Cancelled', 'Draft'] },
      },
      select: { balanceDue: true, issueDate: true },
    });

    const now = Date.now();
    let current = 0;
    let days31to60 = 0;
    let days61to90 = 0;
    let daysOver90 = 0;
    let totalOutstanding = 0;

    for (const inv of unpaidInvoices) {
      const balance = Number(inv.balanceDue);
      totalOutstanding += balance;
      const daysOld = Math.floor((now - inv.issueDate.getTime()) / (1000 * 60 * 60 * 24));

      if (daysOld <= 30) {
        current += balance;
      } else if (daysOld <= 60) {
        days31to60 += balance;
      } else if (daysOld <= 90) {
        days61to90 += balance;
      } else {
        daysOver90 += balance;
      }
    }

    return {
      current: Number(current.toFixed(2)),
      days31to60: Number(days31to60.toFixed(2)),
      days61to90: Number(days61to90.toFixed(2)),
      daysOver90: Number(daysOver90.toFixed(2)),
      totalOutstanding: Number(totalOutstanding.toFixed(2)),
    };
  }

  static async getAuditLogs(limit: number = 50, currentUser?: AuthenticatedUser) {
    const screenedIds = currentUser ? await getScreenedMatterIds(currentUser) : [];
    let blockedResourceIds = new Set<string>(screenedIds);
    let blockedMatterNumbers = new Set<string>();

    if (screenedIds.length > 0) {
      const [screenedMatters, screenedDocs, screenedDrafts, screenedLedgers] = await Promise.all([
        prisma.matter.findMany({ where: { id: { in: screenedIds } }, select: { matterNumber: true } }),
        prisma.document.findMany({ where: { matterId: { in: screenedIds } }, select: { id: true } }),
        prisma.documentDraft.findMany({ where: { matterId: { in: screenedIds } }, select: { id: true } }),
        prisma.trustSubLedger.findMany({ where: { matterId: { in: screenedIds } }, select: { id: true } }),
      ]);
      screenedMatters.forEach((m) => m.matterNumber && blockedMatterNumbers.add(m.matterNumber));
      screenedDocs.forEach((d) => blockedResourceIds.add(d.id));
      screenedDrafts.forEach((d) => blockedResourceIds.add(d.id));
      screenedLedgers.forEach((l) => blockedResourceIds.add(l.id));
    }

    const fetchCount = screenedIds.length > 0 ? Math.min(limit * 4, 250) : limit;
    const rawLogs = await prisma.auditLog.findMany({
      take: fetchCount,
      orderBy: { timestamp: 'desc' },
    });

    const visibleLogs =
      screenedIds.length > 0
        ? rawLogs
            .filter((l) => {
              if (l.resourceId && blockedResourceIds.has(l.resourceId)) return false;
              const d = l.details as Record<string, any> | null;
              if (d && typeof d === 'object') {
                if (typeof d.matterId === 'string' && blockedResourceIds.has(d.matterId)) return false;
                if (typeof d.matterNumber === 'string' && blockedMatterNumbers.has(d.matterNumber)) return false;
              }
              return true;
            })
            .slice(0, limit)
        : rawLogs;

    // Older entries say "SYSTEM" although a person was signed in; their user id is on the entry.
    const unnamed = [...new Set(visibleLogs.filter((l) => l.userId && l.userName === 'SYSTEM').map((l) => l.userId as string))];
    const people = unnamed.length
      ? await prisma.user.findMany({ where: { id: { in: unnamed } }, select: { id: true, name: true } })
      : [];
    const nameOf = new Map(people.map((u) => [u.id, u.name]));

    return visibleLogs.map((l) => ({
      id: l.id,
      timestamp: l.timestamp.toISOString().replace('T', ' ').substring(0, 16),
      user: (l.userName === 'SYSTEM' && nameOf.get(l.userId || '')) || l.userName || 'System / Auto Engine',
      role: l.userRole || 'System',
      action: l.action,
      target: `${l.resourceType}${l.resourceId ? `:${l.resourceId}` : ''}`,
      ipAddress: l.ipAddress || '127.0.0.1',
      status: 'Success',
      details: l.details,
    }));
  }
}


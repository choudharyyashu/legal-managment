/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Evictions & Unlawful Detainer Practice Module Service
 */

import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { DocumentEventBus } from '../documents/events/event-bus.js';
import { DOCUMENT_EVENT } from '../documents/events/event.types.js';

export class EvictionsService {
  static async getEvictionsCase(matterId: string) {
    if (!matterId) throw AppError.badRequest('Matter ID is required');

    let evCase = await prisma.evictionsCase.findUnique({
      where: { matterId },
      include: {
        matter: {
          select: {
            id: true,
            title: true,
            matterNumber: true,
            status: true,
            client: { select: { id: true, name: true, clientNumber: true } },
          },
        },
      },
    });

    if (!evCase) {
      const matter = await prisma.matter.findUnique({ where: { id: matterId } });
      if (!matter) throw AppError.notFound('Matter not found');

      try {
        evCase = await prisma.evictionsCase.create({
          data: {
            matterId,
            propertyAddress: '123 Main Street',
            tenantName: 'Tenant Respondent',
            landlordName: matter.title || 'Landlord Petitioner',
            monthlyRent: 1500.0,
            outstandingBalance: 1500.0,
            status: 'Notice Phase',
          },
          include: {
            matter: {
              select: {
                id: true,
                title: true,
                matterNumber: true,
                status: true,
                client: { select: { id: true, name: true, clientNumber: true } },
              },
            },
          },
        });
      } catch (err: any) {
        // Two concurrent GETs for the same matter can both miss the row and both try to create it.
        // The loser hits the unique matterId constraint (P2002): read the row the winner created.
        if (err?.code !== 'P2002') throw err;
        evCase = await prisma.evictionsCase.findUnique({
          where: { matterId },
          include: {
            matter: {
              select: {
                id: true,
                title: true,
                matterNumber: true,
                status: true,
                client: { select: { id: true, name: true, clientNumber: true } },
              },
            },
          },
        });
        if (!evCase) throw err;
      }
    }

    return evCase;
  }

  static async saveEvictionsCase(matterId: string, data: any, currentUser: AuthenticatedUser) {
    if (!matterId) throw AppError.badRequest('Matter ID is required');

    const updated = await prisma.evictionsCase.upsert({
      where: { matterId },
      update: {
        propertyAddress: data.propertyAddress,
        unitNumber: data.unitNumber,
        tenantName: data.tenantName,
        landlordName: data.landlordName,
        leaseStartDate: data.leaseStartDate ? new Date(data.leaseStartDate) : undefined,
        monthlyRent: data.monthlyRent !== undefined ? Number(data.monthlyRent) : undefined,
        outstandingBalance: data.outstandingBalance !== undefined ? Number(data.outstandingBalance) : undefined,
        noticeType: data.noticeType,
        noticeServedDate: data.noticeServedDate ? new Date(data.noticeServedDate) : undefined,
        summonsIssuedDate: data.summonsIssuedDate ? new Date(data.summonsIssuedDate) : undefined,
        occupancyHearingDate: data.occupancyHearingDate ? new Date(data.occupancyHearingDate) : undefined,
        writOfRestitutionDate: data.writOfRestitutionDate ? new Date(data.writOfRestitutionDate) : undefined,
        status: data.status,
        notes: data.notes,
      },
      create: {
        matterId,
        propertyAddress: data.propertyAddress || 'Property Address',
        unitNumber: data.unitNumber,
        tenantName: data.tenantName || 'Tenant',
        landlordName: data.landlordName || 'Landlord',
        leaseStartDate: data.leaseStartDate ? new Date(data.leaseStartDate) : undefined,
        monthlyRent: Number(data.monthlyRent) || 0,
        outstandingBalance: Number(data.outstandingBalance) || 0,
        noticeType: data.noticeType || '3-Day Notice to Pay or Quit',
        noticeServedDate: data.noticeServedDate ? new Date(data.noticeServedDate) : undefined,
        summonsIssuedDate: data.summonsIssuedDate ? new Date(data.summonsIssuedDate) : undefined,
        occupancyHearingDate: data.occupancyHearingDate ? new Date(data.occupancyHearingDate) : undefined,
        writOfRestitutionDate: data.writOfRestitutionDate ? new Date(data.writOfRestitutionDate) : undefined,
        status: data.status || 'Notice Phase',
        notes: data.notes,
      },
    });

    await createAuditLog({
      userId: currentUser.id,
      userRole: currentUser.role,
      action: 'EVICTIONS_CASE_UPDATED',
      resourceType: 'EVICTIONS_CASE',
      resourceId: updated.id,
      details: { matterId, property: updated.propertyAddress, status: updated.status },
    });

    return updated;
  }

  static async reviewClosure(
    matterId: string,
    data: {
      judgmentAmount?: number;
      totalCollected?: number;
      outstandingBalance?: number;
      closureReviewNotes?: string;
    },
    currentUser: AuthenticatedUser,
    context?: { ipAddress?: string; userAgent?: string }
  ) {
    const evCase = await this.getEvictionsCase(matterId);

    const judgmentAmount = Number(data.judgmentAmount !== undefined ? data.judgmentAmount : (Number(evCase.monthlyRent) * 2 || 3200));
    const totalCollected = Number(data.totalCollected ?? 0);
    const outstandingBalance = Number(data.outstandingBalance !== undefined ? data.outstandingBalance : (judgmentAmount - totalCollected));

    DocumentEventBus.emitAsync(
      DOCUMENT_EVENT.EVICTION_CLOSURE_REVIEWED,
      {
        matterId: evCase.matterId,
        evictionCaseId: evCase.id,
        tenantName: evCase.tenantName,
        landlordName: evCase.landlordName,
        propertyAddress: evCase.propertyAddress,
        judgmentAmount,
        totalCollected,
        outstandingBalance,
        closureReviewNotes: data.closureReviewNotes,
      },
      {
        user: currentUser,
        ipAddress: context?.ipAddress,
        userAgent: context?.userAgent,
      }
    );

    return {
      success: true,
      matterId,
      judgmentAmount,
      totalCollected,
      outstandingBalance,
      isFullSatisfaction: outstandingBalance === 0,
    };
  }
}

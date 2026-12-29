/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Communications Service - Enhanced for Priority 3
 */

import crypto from 'crypto';
import { prisma } from '../../config/database.js';
import { getScreenedMatterIds, screenedMatterConditions } from '../../middleware/matterAccess.js';
import { AppError } from '../../errors/AppError.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { TextAttachments } from './text-attachments.service.js';
import {
  CommunicationIngestionEngine,
  IngestCommunicationPayload,
  ReviewCommunicationInput,
} from './communication-ingestion.js';

export interface CreateCommunicationInput {
  clientId?: string;
  matterId?: string;
  type: string;
  subject: string;
  sender: string;
  recipient: string;
  summary: string;
  direction?: string;
  date?: string | Date;
  durationMinutes?: number;
  status?: string;
  sourceIdentifier?: string;
}

export class CommunicationService {
  static async getCommunications(
    filters: { matterId?: string; clientId?: string; type?: string; searchQuery?: string },
    currentUser: AuthenticatedUser
  ) {
    const where: any = { AND: await screenedMatterConditions(currentUser, { nullable: true }) };
    if (filters.matterId) where.matterId = filters.matterId;
    if (filters.clientId) where.clientId = filters.clientId;
    if (filters.type && filters.type !== 'ALL') where.type = filters.type;
    if (filters.searchQuery) {
      where.OR = [
        { subject: { contains: filters.searchQuery } },
        { summary: { contains: filters.searchQuery } },
        { sender: { contains: filters.searchQuery } },
        { recipient: { contains: filters.searchQuery } },
      ];
    }

    return prisma.communication.findMany({
      where,
      include: {
        client: { select: { id: true, name: true, clientNumber: true } },
        matter: { select: { id: true, title: true, matterNumber: true } },
      },
      orderBy: { date: 'desc' },
    });
  }

  static async createCommunication(input: CreateCommunicationInput, currentUser: AuthenticatedUser) {
    const subject = input.subject?.trim();
    if (!subject) {
      throw AppError.badRequest('Subject line is required.');
    }

    const type = input.type?.trim() || 'Email';
    const sender = input.sender?.trim() || currentUser?.email || 'Firm Staff';
    const recipient = input.recipient?.trim() || 'Client';

    let validClientId: string | null = null;
    if (input.clientId) {
      const clientExists = await prisma.client.findUnique({ where: { id: input.clientId }, select: { id: true } });
      if (!clientExists) {
        throw AppError.badRequest('Selected client does not exist.', 'CLIENT_NOT_FOUND');
      }
      validClientId = clientExists.id;
    }

    let validMatterId: string | null = null;
    if (input.matterId) {
      const matterExists = await prisma.matter.findUnique({
        where: { id: input.matterId },
        select: { id: true, clientId: true },
      });
      if (!matterExists) {
        throw AppError.badRequest('Selected matter does not exist.', 'MATTER_NOT_FOUND');
      }
      if (validClientId && matterExists.clientId !== validClientId) {
        throw AppError.badRequest(
          'Selected matter does not belong to the selected client.',
          'CLIENT_MATTER_MISMATCH'
        );
      }
      validMatterId = matterExists.id;
      if (!validClientId && matterExists.clientId) {
        validClientId = matterExists.clientId;
      }
    }

    const record = await prisma.communication.create({
      data: {
        clientId: validClientId,
        matterId: validMatterId,
        type,
        subject,
        sender,
        recipient,
        summary: input.summary || '',
        direction: input.direction || 'OUTBOUND',
        date: input.date ? new Date(input.date) : new Date(),
        durationMinutes: input.durationMinutes || null,
        status: input.status || 'Filed',
        sourceIdentifier: input.sourceIdentifier || null,
        createdById: currentUser?.id || null,
      },
      include: {
        client: { select: { id: true, name: true, clientNumber: true } },
        matter: { select: { id: true, title: true, matterNumber: true } },
      },
    });

    if (currentUser?.id) {
      await createAuditLog({
        userId: currentUser.id,
        userRole: currentUser.role,
        action: 'COMMUNICATION_LOGGED',
        resourceType: 'COMMUNICATION',
        resourceId: record.id,
        details: { subject: record.subject, type: record.type, matterId: record.matterId, clientId: record.clientId },
      });
    }

    return record;
  }

  /** The message number in the notes finds duplicates and attachments, so new notes must not remove it. */
  private static keepMessageId(before: string | null, notes?: string): string | null {
    if (notes === undefined) return before;
    const tag = /\[EXT_MSG_ID:[^\]]+\]/.exec(before || '')?.[0];
    return tag && !notes.includes(tag) ? `${notes} ${tag}`.trim() : notes;
  }

  static async getUnmatchedQueue(currentUser: AuthenticatedUser) {
    const screenedIds = await getScreenedMatterIds(currentUser);
    const where: any = { matchingStatus: 'Unmatched' };
    if (screenedIds.length > 0) {
      where.OR = [
        { suggestedMatterId: null },
        { suggestedMatterId: { notIn: screenedIds } },
      ];
    }
    return prisma.unmatchedCommunication.findMany({
      where,
      orderBy: { receivedAt: 'desc' },
    });
  }

  static async matchCommunication(
    id: string,
    target: {
      clientId?: string;
      matterId?: string;
      reviewNotes?: string;
      matchingStatus?: 'Matched' | 'Reviewed' | 'Unmatched';
      createFiledEntry?: boolean;
    },
    currentUser: AuthenticatedUser
  ) {
    const item = await prisma.unmatchedCommunication.findUnique({ where: { id } });
    if (!item) {
      throw AppError.notFound('Unmatched communication queue item not found.');
    }

    if (target.clientId) {
      const client = await prisma.client.findUnique({ where: { id: target.clientId }, select: { id: true } });
      if (!client) {
        await createAuditLog({
          userId: currentUser.id,
          userRole: currentUser.role,
          action: 'UNMATCHED_COMMUNICATION_MATCH_FAILED',
          resourceType: 'UNMATCHED_COMMUNICATION',
          resourceId: item.id,
          details: { reason: 'CLIENT_NOT_FOUND', clientId: target.clientId },
        });
        throw AppError.notFound('Target client not found.', 'CLIENT_NOT_FOUND');
      }
    }

    let targetMatter: { id: string; clientId: string } | null = null;
    if (target.matterId) {
      targetMatter = await prisma.matter.findUnique({
        where: { id: target.matterId },
        select: { id: true, clientId: true },
      });
      if (!targetMatter) {
        await createAuditLog({
          userId: currentUser.id,
          userRole: currentUser.role,
          action: 'UNMATCHED_COMMUNICATION_MATCH_FAILED',
          resourceType: 'UNMATCHED_COMMUNICATION',
          resourceId: item.id,
          details: { reason: 'MATTER_NOT_FOUND', matterId: target.matterId },
        });
        throw AppError.notFound('Target matter not found.', 'MATTER_NOT_FOUND');
      }
      if (target.clientId && targetMatter.clientId !== target.clientId) {
        await createAuditLog({
          userId: currentUser.id,
          userRole: currentUser.role,
          action: 'UNMATCHED_COMMUNICATION_MATCH_FAILED',
          resourceType: 'UNMATCHED_COMMUNICATION',
          resourceId: item.id,
          details: { reason: 'CLIENT_MATTER_MISMATCH', clientId: target.clientId, matterId: target.matterId },
        });
        throw AppError.badRequest('Matter does not belong to the specified client.', 'CLIENT_MATTER_MISMATCH');
      }
    }

    const effectiveClientId = target.clientId || targetMatter?.clientId || item.suggestedClientId || null;
    const effectiveMatterId = target.matterId || item.suggestedMatterId || null;
    const nextMatchingStatus = target.matchingStatus || (target.matterId ? 'Matched' : 'Reviewed');
    const shouldCreateFiled = Boolean(
      target.matterId &&
        nextMatchingStatus === 'Matched' &&
        target.createFiledEntry !== false
    );

    let comm: any = null;
    if (shouldCreateFiled) {
      const existingFiled = await prisma.communication.findFirst({
        where: { sourceIdentifier: `UNMATCHED:${item.id}` },
      });
      if (existingFiled) {
        comm = existingFiled;
      } else {
        comm = await prisma.communication.create({
          data: {
            clientId: effectiveClientId,
            matterId: target.matterId!,
            type: item.type === 'email' ? 'Email' : (item.type === 'call' ? 'Phone Call' : 'Mobile Message'),
            subject: item.subject,
            sender: item.senderName + (item.senderEmail ? ` <${item.senderEmail}>` : ''),
            recipient: 'Firm Staff',
            summary: item.preview,
            date: item.receivedAt,
            status: 'Filed',
            sourceIdentifier: `UNMATCHED:${item.id}`,
            createdById: currentUser.id,
          },
        });
      }
    }

    const updatedItem = await prisma.unmatchedCommunication.update({
      where: { id },
      data: {
        matchingStatus: nextMatchingStatus,
        suggestedClientId: effectiveClientId,
        suggestedMatterId: effectiveMatterId,
        reviewNotes: this.keepMessageId(item.reviewNotes, target.reviewNotes),
      },
    });
    if (comm) void TextAttachments.save(comm.id);

    await createAuditLog({
      userId: currentUser.id,
      userRole: currentUser.role,
      action: shouldCreateFiled ? 'UNMATCHED_COMMUNICATION_MATCHED' : 'UNMATCHED_COMMUNICATION_REVIEWED',
      resourceType: 'UNMATCHED_COMMUNICATION',
      resourceId: item.id,
      details: {
        matchingStatus: nextMatchingStatus,
        matchedCommunicationId: comm?.id || null,
        clientId: effectiveClientId,
        matterId: target.matterId || null,
      },
    });

    return comm || updatedItem;
  }

  /**
   * Ingests a new incoming/outgoing communication from Outlook, VoIP, iPhone sync or SMS adapters.
   * Prevents duplicate ingestion using providerMessageId / sourceIdentifier.
   */
  static async ingestCommunication(
    payload: IngestCommunicationPayload,
    currentUser: AuthenticatedUser
  ) {
    const channelUpper = String(payload.channel || '').toUpperCase();
    if (channelUpper === 'IPHONE_SYNC' || channelUpper === 'IMESSAGE' || channelUpper === 'APPLE_MESSAGES') {
      throw AppError.badRequest(
        'Native Apple Messages / personal iPhone sync is excluded and unsupported.',
        'APPLE_SYNC_EXCLUDED'
      );
    }

    if (!payload.content && !payload.subject) {
      throw AppError.badRequest('Communication content or subject is required.');
    }

    // Duplicate check if providerMessageId is provided
    if (payload.providerMessageId) {
      const existing = await prisma.communication.findFirst({
        where: { sourceIdentifier: payload.providerMessageId },
      });
      if (existing) {
        return { isDuplicate: true, communication: existing };
      }
      const existingQueue = await prisma.unmatchedCommunication.findFirst({
        where: { reviewNotes: { contains: `[EXT_MSG_ID:${payload.providerMessageId}]` } },
      });
      if (existingQueue) {
        return { isDuplicate: true, queuedItem: existingQueue };
      }
    }

    // Candidate lookup for matching
    const activeMatters = await prisma.matter.findMany({
      where: { status: 'Active' },
      select: {
        id: true,
        matterNumber: true,
        client: { select: { id: true, name: true, phone: true, email: true } },
      },
    });

    const candidateList = activeMatters.map((m) => ({
      id: m.id,
      matterNumber: m.matterNumber,
      clientName: m.client?.name,
      clientPhone: m.client?.phone,
      clientEmail: m.client?.email,
    }));

    const matchEvaluation = CommunicationIngestionEngine.evaluateMatterMatch(
      payload.senderIdentifier || payload.recipientIdentifier,
      candidateList
    );

    let resolvedMatterId = payload.suggestedMatterId || null;
    let resolvedClientId = payload.suggestedClientId || null;

    if (resolvedMatterId && !resolvedClientId) {
      const matchedSuggested = activeMatters.find((m) => m.id === resolvedMatterId);
      if (matchedSuggested?.client?.id) {
        resolvedClientId = matchedSuggested.client.id;
      } else {
        const dbMatter = await prisma.matter.findUnique({
          where: { id: resolvedMatterId },
          select: { id: true, clientId: true },
        });
        if (dbMatter) {
          resolvedClientId = dbMatter.clientId;
        } else {
          resolvedMatterId = null;
        }
      }
    }

    if (!resolvedMatterId && matchEvaluation.status === 'EXACT_MATCH') {
      resolvedMatterId = matchEvaluation.matchedMatterId || null;
      const matchedM = activeMatters.find((m) => m.id === resolvedMatterId);
      if (matchedM?.client?.id) {
        resolvedClientId = matchedM.client.id;
      }
    }

    const typeLabel =
      payload.channel === 'PHONE_CALL' || payload.channel === 'VOIP'
        ? 'Phone Call'
        : payload.channel === 'SMS'
        ? 'Mobile Message'
        : 'Email';

    const durationMin =
      payload.durationSeconds && Number(payload.durationSeconds) > 0
        ? Math.ceil(Number(payload.durationSeconds) / 60)
        : undefined;

    if (resolvedMatterId && resolvedClientId) {
      const boundMatter = await prisma.matter.findUnique({
        where: { id: resolvedMatterId },
        select: { id: true, clientId: true },
      });
      if (!boundMatter || boundMatter.clientId !== resolvedClientId) {
        resolvedMatterId = null;
      }
    }

    // If an exact matter match exists, file directly to Communications
    if (resolvedMatterId) {
      const comm = await prisma.communication.create({
        data: {
          clientId: resolvedClientId,
          matterId: resolvedMatterId,
          type: typeLabel,
          subject: payload.subject || `${typeLabel} with ${payload.senderName || payload.senderIdentifier}`,
          sender: payload.senderName ? `${payload.senderName} (${payload.senderIdentifier})` : payload.senderIdentifier,
          recipient: payload.recipientName ? `${payload.recipientName} (${payload.recipientIdentifier})` : payload.recipientIdentifier,
          summary: CommunicationIngestionEngine.sanitizePreview(payload.content),
          direction: payload.direction || 'INBOUND',
          date: payload.timestamp ? new Date(payload.timestamp) : new Date(),
          durationMinutes: durationMin || null,
          status: payload.initialStatus || 'Filed',
          sourceIdentifier: payload.providerMessageId || null,
          createdById: currentUser?.id || null,
        },
        include: {
          matter: { select: { id: true, matterNumber: true, title: true } },
          client: { select: { id: true, name: true, clientNumber: true } },
        },
      });

      if (currentUser?.id) {
        await createAuditLog({
          userId: currentUser.id,
          userRole: currentUser.role,
          action: 'COMMUNICATION_INGESTED',
          resourceType: 'COMMUNICATION',
          resourceId: comm.id,
          details: {
            channel: payload.channel,
            direction: payload.direction || 'INBOUND',
            status: 'FILED',
            matterId: resolvedMatterId,
            clientId: resolvedClientId,
          },
        });
      }

      return { isDuplicate: false, status: 'FILED', communication: comm };
    }

    const extTag = payload.providerMessageId ? ` [EXT_MSG_ID:${payload.providerMessageId}]` : '';
    const fallbackMatter = matchEvaluation.matchedMatterId
      ? activeMatters.find((m) => m.id === matchEvaluation.matchedMatterId)
      : resolvedClientId
      ? activeMatters.find((m) => m.client?.id === resolvedClientId)
      : null;

    // Otherwise, place in Unmatched Queue for attorney/staff review
    const unmatched = await prisma.unmatchedCommunication.create({
      data: {
        type: payload.channel === 'OUTLOOK_EMAIL' ? 'email' : (payload.channel === 'PHONE_CALL' || payload.channel === 'VOIP' ? 'call' : 'message'),
        senderName: payload.senderName || payload.senderIdentifier,
        senderEmail: payload.senderIdentifier.includes('@') ? payload.senderIdentifier : null,
        contactNumber: payload.senderIdentifier.includes('@') ? null : payload.senderIdentifier,
        subject: payload.subject || `${typeLabel} from ${payload.senderName || payload.senderIdentifier}`,
        preview: CommunicationIngestionEngine.sanitizePreview(payload.content),
        receivedAt: payload.timestamp ? new Date(payload.timestamp) : new Date(),
        suggestedClientId: fallbackMatter?.client?.id || resolvedClientId || null,
        suggestedMatterId: fallbackMatter?.id || null,
        suggestedClientName: fallbackMatter?.client?.name || null,
        suggestedMatterLabel: fallbackMatter?.matterNumber || null,
        matchingStatus: 'Unmatched',
        reviewNotes: `${matchEvaluation.reason}${extTag}`,
      },
    });

    if (currentUser?.id) {
      await createAuditLog({
        userId: currentUser.id,
        userRole: currentUser.role,
        action: 'COMMUNICATION_INGESTED',
        resourceType: 'UNMATCHED_COMMUNICATION',
        resourceId: unmatched.id,
        details: {
          channel: payload.channel,
          direction: payload.direction || 'INBOUND',
          status: 'QUEUED_UNMATCHED',
        },
      });
    }

    return { isDuplicate: false, status: 'QUEUED_UNMATCHED', queuedItem: unmatched };
  }

  /**
   * Verifies Twilio HMAC-SHA1 X-Twilio-Signature against TWILIO_AUTH_TOKEN.
   */
  static verifyTwilioSignature(fullUrl: string, params: Record<string, any>, signatureHeader?: string): boolean {
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    if (!authToken || !signatureHeader) return false;

    const sortedKeys = Object.keys(params || {}).sort();
    let payloadStr = fullUrl;
    for (const key of sortedKeys) {
      payloadStr += `${key}${params[key] ?? ''}`;
    }

    const expected = crypto.createHmac('sha1', authToken).update(payloadStr, 'utf8').digest('base64');
    const a = Buffer.from(expected);
    const b = Buffer.from(signatureHeader);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  /**
   * Processes verified Twilio Inbound/Outbound SMS & Call webhook events into matter ingestion pipeline.
   */
  static async handleTwilioWebhookEvent(
    eventType: 'SMS' | 'VOICE',
    body: Record<string, any>
  ) {
    const isOutbound = String(body.Direction || '').toLowerCase().includes('outbound');
    const externalId = body.MessageSid || body.CallSid;
    const fromNumber = body.From || '';
    const toNumber = body.To || '';
    const counterpart = isOutbound ? toNumber : fromNumber;

    const rawProviderStatus = String(body.CallStatus || body.MessageStatus || body.SmsStatus || '').toLowerCase();
    const initialStatus =
      rawProviderStatus === 'failed' ||
      rawProviderStatus === 'undelivered' ||
      rawProviderStatus === 'busy' ||
      rawProviderStatus === 'no-answer'
        ? 'Delivery Failed'
        : rawProviderStatus === 'canceled'
        ? 'Cancelled'
        : rawProviderStatus === 'queued' || rawProviderStatus === 'ringing' || rawProviderStatus === 'in-progress'
        ? 'Pending'
        : 'Filed';

    const parsedDurationSec = body.CallDuration !== undefined ? Number(body.CallDuration) : NaN;
    const validDurationSec =
      Number.isFinite(parsedDurationSec) && parsedDurationSec > 0 ? parsedDurationSec : undefined;

    const result = await this.ingestCommunication(
      {
        channel: eventType === 'VOICE' ? 'PHONE_CALL' : 'SMS',
        providerMessageId: externalId,
        senderIdentifier: counterpart || fromNumber,
        senderName: body.CallerName || counterpart || 'Twilio Contact',
        recipientIdentifier: isOutbound ? fromNumber : toNumber,
        subject:
          eventType === 'VOICE'
            ? `${isOutbound ? 'Outbound' : 'Inbound'} Firm VoIP Call (${counterpart})`
            : `${isOutbound ? 'Outbound' : 'Inbound'} SMS (${counterpart})`,
        content:
          eventType === 'VOICE'
            ? `Twilio Call SID ${externalId || 'N/A'} Status: ${body.CallStatus || 'completed'} (${validDurationSec || 0}s)`
            : TextAttachments.withNote(String(body.Body || (Number(body.NumMedia) > 0 ? '' : '(Empty SMS)')), body),
        durationSeconds: validDurationSec,
        initialStatus,
        direction: isOutbound ? 'OUTBOUND' : 'INBOUND',
        timestamp: new Date().toISOString(),
      },
      { id: '', userCode: 'SYSTEM', email: 'webhook@system', role: 'system', permissions: [] }
    );
    // Twilio waits for the answer only a few seconds, so the files are fetched after it
    if (eventType === 'SMS' && result.communication) void TextAttachments.save(result.communication.id);
    return result;
  }

  /**
   * Reviews a communication and optionally records a billable time entry.
   * Blocks billing for failed, cancelled, rejected, or zero-duration calls and enforces atomic exactly-once creation.
   */
  static async reviewAndRecordBilling(
    communicationId: string,
    review: ReviewCommunicationInput,
    currentUser: AuthenticatedUser
  ) {
    const comm = await prisma.communication.findUnique({
      where: { id: communicationId },
      include: { matter: true, client: true },
    });

    if (!comm) {
      throw AppError.notFound(`Communication '${communicationId}' not found.`);
    }

    const nonBillableStatuses = new Set([
      'Delivery Failed',
      'Failed',
      'Cancelled',
      'Canceled',
      'Rejected',
      'Archived',
    ]);
    if (review.isBillable && review.status === 'APPROVED' && nonBillableStatuses.has(comm.status)) {
      throw AppError.badRequest(
        `Cannot create a billable entry for communication with status '${comm.status}'.`,
        'NON_BILLABLE_COMMUNICATION_STATUS'
      );
    }

    const matterId = review.assignedMatterId || comm.matterId;
    const effectiveClientId = review.assignedClientId || comm.clientId;
    if (review.isBillable && !matterId) {
      throw AppError.badRequest('Cannot record billable time entry without an assigned matter.', 'MATTER_REQUIRED');
    }

    if (matterId) {
      const targetMatter = await prisma.matter.findUnique({
        where: { id: matterId },
        select: { id: true, clientId: true },
      });
      if (!targetMatter) {
        throw AppError.notFound('Assigned matter not found.', 'MATTER_NOT_FOUND');
      }
      if (effectiveClientId && targetMatter.clientId !== effectiveClientId) {
        throw AppError.badRequest(
          'Assigned matter does not belong to the communication client.',
          'CLIENT_MATTER_MISMATCH'
        );
      }
    }

    const isVoiceCall =
      comm.type === 'Phone Call' || comm.type === 'Voice Call' || comm.type === 'Telephone Call';
    const effectiveMinutes =
      review.billableDurationMinutes !== undefined
        ? Number(review.billableDurationMinutes)
        : Number(comm.durationMinutes || 0);

    if (review.isBillable && review.status === 'APPROVED' && isVoiceCall && (!Number.isFinite(effectiveMinutes) || effectiveMinutes <= 0)) {
      throw AppError.badRequest(
        'Cannot bill a zero-duration or unanswered voice call without verified positive duration.',
        'ZERO_DURATION_CALL_NOT_BILLABLE'
      );
    }

    const nextStatus =
      nonBillableStatuses.has(comm.status) && review.status !== 'REJECTED'
        ? comm.status
        : review.status === 'APPROVED'
        ? 'Filed'
        : review.status === 'REJECTED'
        ? 'Archived'
        : 'Pending Review';

    const deterministicCode = `TE-CM-${crypto
      .createHash('sha1')
      .update(communicationId)
      .digest('hex')
      .slice(0, 12)
      .toUpperCase()}`;

    const txResult = await prisma.$transaction(async (tx) => {
      const updatedComm = await tx.communication.update({
        where: { id: communicationId },
        data: {
          matterId: matterId || undefined,
          clientId: effectiveClientId || undefined,
          status: nextStatus,
          durationMinutes:
            review.billableDurationMinutes !== undefined && Number(review.billableDurationMinutes) > 0
              ? Number(review.billableDurationMinutes)
              : comm.durationMinutes,
        },
      });

      if (!review.isBillable || review.status !== 'APPROVED' || !matterId) {
        return { updatedComm, createdTimeEntry: null, duplicateEntry: null };
      }

      const existingTimeEntry = await tx.timeEntry.findFirst({
        where: {
          OR: [
            { entryCode: deterministicCode },
            { description: { contains: `[COMM_REF:${communicationId}]` } },
          ],
        },
      });

      if (existingTimeEntry) {
        return { updatedComm, createdTimeEntry: null, duplicateEntry: existingTimeEntry };
      }

      const billingMinutes =
        Number.isFinite(effectiveMinutes) && effectiveMinutes > 0 ? effectiveMinutes : 6;
      const { units } = CommunicationIngestionEngine.calculateBillingUnits(billingMinutes);
      const hours = units;

      const userRecord = await tx.user.findUnique({ where: { id: currentUser.id } });
      const rate = review.billingRate || Number(userRecord?.billingRate || 350.0);

      try {
        const createdTimeEntry = await tx.timeEntry.create({
          data: {
            entryCode: deterministicCode,
            matterId,
            userId: currentUser.id,
            date: new Date(),
            hours,
            rate,
            amount: Number((hours * rate).toFixed(2)),
            activityType: 'CLIENT_COMMUNICATION',
            description: `[COMM_REF:${communicationId}] Client conference via ${comm.type}: ${comm.subject}. ${review.activityNotes || ''}`.trim(),
            isBillable: true,
            status: 'Submitted',
          },
        });
        return { updatedComm, createdTimeEntry, duplicateEntry: null };
      } catch (err: any) {
        if (err?.code === 'P2002') {
          const raced = await tx.timeEntry.findFirst({ where: { entryCode: deterministicCode } });
          return { updatedComm, createdTimeEntry: null, duplicateEntry: raced };
        }
        throw err;
      }
    });

    if (txResult.duplicateEntry) {
      await createAuditLog({
        userId: currentUser.id,
        userRole: currentUser.role,
        action: 'COMMUNICATION_BILLING_DUPLICATE_PREVENTED',
        resourceType: 'COMMUNICATION',
        resourceId: communicationId,
        details: { existingTimeEntryId: txResult.duplicateEntry.id, matterId },
      });
      return {
        communication: txResult.updatedComm,
        billingStatus: 'ALREADY_BILLED',
        timeEntry: txResult.duplicateEntry,
      };
    }

    await createAuditLog({
      userId: currentUser.id,
      userRole: currentUser.role,
      action: 'COMMUNICATION_REVIEWED',
      resourceType: 'COMMUNICATION',
      resourceId: communicationId,
      details: {
        status: review.status,
        isBillable: review.isBillable,
        timeEntryId: txResult.createdTimeEntry?.id || null,
      },
    });

    return {
      communication: txResult.updatedComm,
      billingStatus: txResult.createdTimeEntry ? 'BILLED' : 'NOT_BILLED',
      timeEntry: txResult.createdTimeEntry,
    };
  }

  /**
   * Processes Twilio SMS delivery or Voice call completion status callbacks idempotently.
   */
  static async handleTwilioStatusWebhook(payload: {
    MessageSid?: string;
    CallSid?: string;
    MessageStatus?: string;
    SmsStatus?: string;
    CallStatus?: string;
    CallDuration?: string;
    ErrorCode?: string;
  }) {
    const sid = payload.CallSid || payload.MessageSid;
    if (!sid) {
      return { updated: false, reason: 'MISSING_SID' };
    }

    const rawStatus = (payload.CallStatus || payload.MessageStatus || payload.SmsStatus || '').toLowerCase();
    const mappedStatus =
      rawStatus === 'delivered' || rawStatus === 'completed' || rawStatus === 'sent'
        ? 'Filed'
        : rawStatus === 'failed' || rawStatus === 'undelivered' || rawStatus === 'busy' || rawStatus === 'no-answer'
        ? 'Delivery Failed'
        : rawStatus === 'canceled'
        ? 'Cancelled'
        : undefined;

    const durationSec = payload.CallDuration !== undefined ? Number(payload.CallDuration) : NaN;
    const durationMinutes =
      Number.isFinite(durationSec) && durationSec > 0
        ? Math.max(1, Math.ceil(durationSec / 60))
        : undefined;

    const existing = await prisma.communication.findFirst({
      where: { sourceIdentifier: sid },
    });

    if (!existing) {
      const unmatched = await prisma.unmatchedCommunication.findFirst({
        where: { reviewNotes: { contains: `[EXT_MSG_ID:${sid}]` } },
      });
      if (!unmatched) {
        return { updated: false, reason: 'COMMUNICATION_NOT_FOUND', sid };
      }

      const statusNote = `[TWILIO_STATUS:${mappedStatus || rawStatus || 'unknown'}, DURATION:${durationMinutes ?? 0}m]`;
      const prevNotes = unmatched.reviewNotes || '';
      if (!prevNotes.includes(statusNote)) {
        await prisma.unmatchedCommunication.update({
          where: { id: unmatched.id },
          data: {
            reviewNotes: `${prevNotes} ${statusNote}`.trim(),
          },
        });
      }
      return {
        updated: true,
        unmatchedId: unmatched.id,
        status: mappedStatus || rawStatus,
        durationMinutes: durationMinutes ?? null,
      };
    }

    const updated = await prisma.communication.update({
      where: { id: existing.id },
      data: {
        status: mappedStatus || existing.status,
        durationMinutes: durationMinutes !== undefined ? durationMinutes : existing.durationMinutes,
      },
    });

    await createAuditLog({
      userName: 'Twilio Status Webhook',
      userRole: 'system',
      action: 'TWILIO_STATUS_WEBHOOK_PROCESSED',
      resourceType: 'COMMUNICATION',
      resourceId: existing.id,
      details: {
        sid,
        rawStatus,
        mappedStatus: updated.status,
        durationMinutes: updated.durationMinutes,
        errorCode: payload.ErrorCode || null,
      },
    }).catch(() => {});

    return {
      updated: true,
      communicationId: updated.id,
      status: updated.status,
      durationMinutes: updated.durationMinutes,
    };
  }
}

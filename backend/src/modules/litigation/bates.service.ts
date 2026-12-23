/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Bates numbers for a production: which numbers each document of the matter carries.
 *
 * The numbers are recorded on the document. The stored files are not changed: nothing is printed on their pages.
 */

import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { MatterService } from '../matters/matter.service.js';
import { invalidField } from '../practice-areas/practice-records.js';

interface BatesRange {
  prefix: string;
  first: number;
  last: number;
}

function parseNumber(value: string | null | undefined): { prefix: string; number: number } | null {
  const match = /^(.*?)(\d{1,12})$/.exec(String(value || '').trim());
  return match ? { prefix: match[1].toUpperCase(), number: Number(match[2]) } : null;
}

export function batesRange(start?: string | null, end?: string | null): BatesRange | null {
  const from = parseNumber(start);
  if (!from) return null;
  const to = parseNumber(end) || from;
  return to.prefix === from.prefix ? { prefix: from.prefix, first: from.number, last: Math.max(from.number, to.number) } : null;
}

export class BatesService {
  /** Numbered documents of the matter and, for each prefix, the next free number. */
  static async overview(matterId: string, user: AuthenticatedUser) {
    const matter = await MatterService.getMatterByIdOrNumber(matterId, user);
    const documents = await prisma.document.findMany({
      where: { matterId: matter.id },
      select: { id: true, documentCode: true, title: true, isPrivileged: true, batesNumberStart: true, batesNumberEnd: true },
      orderBy: { createdAt: 'asc' },
    });
    const next: Record<string, number> = {};
    for (const doc of documents) {
      const range = batesRange(doc.batesNumberStart, doc.batesNumberEnd);
      if (range) next[range.prefix] = Math.max(next[range.prefix] || 1, range.last + 1);
    }
    return { documents, next };
  }

  /** Numbers the chosen documents one after the other. All of them are numbered, or none. */
  static async assign(
    matterId: string,
    body: { prefix?: string; start?: number; digits?: number; documents?: { documentId: string; pages: number }[]; replace?: boolean },
    user: AuthenticatedUser
  ) {
    const matter = await MatterService.getMatterByIdOrNumber(matterId, user);
    const prefix = String(body?.prefix || '').trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9 _-]{0,29}$/.test(prefix) || /\d$/.test(prefix)) {
      throw invalidField('prefix', 'must start with a letter, use letters, digits, spaces, "-" or "_", and not end with a digit');
    }
    const digits = Number(body.digits ?? 6);
    if (!Number.isInteger(digits) || digits < 3 || digits > 10) throw invalidField('digits', 'must be between 3 and 10');
    const start = Number(body.start ?? 1);
    if (!Number.isInteger(start) || start < 1) throw invalidField('start', 'must be a whole number from 1');
    const wanted = Array.isArray(body.documents) ? body.documents : [];
    if (wanted.length === 0 || wanted.length > 500) throw invalidField('documents', 'must name between 1 and 500 documents');
    if (new Set(wanted.map((d) => d?.documentId)).size !== wanted.length) throw invalidField('documents', 'names a document twice');
    for (const d of wanted) {
      if (!Number.isInteger(d.pages) || d.pages < 1 || d.pages > 100_000) throw invalidField('pages', 'must be the number of pages of each document');
    }

    const assigned = await prisma.$transaction(async (tx) => {
      // Two people numbering the same matter at once would hand out the same numbers.
      await tx.$queryRaw`SELECT id FROM matters WHERE id = ${matter.id} FOR UPDATE`;
      const documents = await tx.document.findMany({
        where: { matterId: matter.id },
        select: { id: true, title: true, isPrivileged: true, batesNumberStart: true, batesNumberEnd: true },
      });
      const byId = new Map(documents.map((d) => [d.id, d]));
      const chosen = new Set(wanted.map((d) => d.documentId));

      let number = start;
      const plan = wanted.map((d) => {
        const doc = byId.get(d.documentId);
        if (!doc) throw AppError.badRequest('A chosen document does not belong to this matter.', 'DOCUMENT_NOT_IN_MATTER');
        if (doc.isPrivileged) {
          throw AppError.conflict(`"${doc.title}" is marked privileged. Take it out of the production or remove the mark first.`, 'PRIVILEGED_DOCUMENT');
        }
        if (doc.batesNumberStart && !body.replace) {
          throw AppError.conflict(`"${doc.title}" already carries ${doc.batesNumberStart}. Confirm that it should be numbered again.`, 'ALREADY_NUMBERED');
        }
        const first = number;
        number += d.pages;
        return { doc, first, last: number - 1 };
      });
      if (String(number - 1).length > digits) throw invalidField('digits', 'is too small for this many pages');

      for (const other of documents) {
        if (chosen.has(other.id)) continue;
        const used = batesRange(other.batesNumberStart, other.batesNumberEnd);
        if (used && used.prefix === prefix && used.first < number && used.last >= start) {
          throw AppError.conflict(
            `"${other.title}" already uses ${other.batesNumberStart} to ${other.batesNumberEnd || other.batesNumberStart}. Start after ${used.last}.`,
            'BATES_RANGE_IN_USE'
          );
        }
      }

      const label = (n: number) => `${prefix}${String(n).padStart(digits, '0')}`;
      const rows = plan.map(({ doc, first, last }) => ({
        documentId: doc.id,
        title: doc.title,
        batesNumberStart: label(first),
        batesNumberEnd: label(last),
        previous: doc.batesNumberStart ? `${doc.batesNumberStart} - ${doc.batesNumberEnd || doc.batesNumberStart}` : null,
      }));
      for (const row of rows) {
        await tx.document.update({
          where: { id: row.documentId },
          data: { batesNumberStart: row.batesNumberStart, batesNumberEnd: row.batesNumberEnd },
        });
      }
      return rows;
    });

    await createAuditLog({
      userId: user.id,
      userRole: user.role,
      action: 'BATES_NUMBERS_ASSIGNED',
      resourceType: 'MATTER',
      resourceId: matter.id,
      details: { matterNumber: matter.matterNumber, assigned },
    });
    return { assigned };
  }
}

/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * What the official forms ask beyond the case, creditor and schedule records: answers to their questions, and the line
 * and details of each saved entry. It is one hidden schedule row per case, so no table had to be added.
 */

import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { creditorParts, findLine, Line, Part, scheduleLines } from '../documents/official-forms/bankruptcy-lines.js';
import { isCompany } from '../documents/official-forms/company-lines.js';
import { longestAnswer, questionFor } from '../documents/official-forms/bankruptcy-questions.js';

/** scheduleCode of the hidden row. The stores and lists leave it out. */
export const ANSWERS = 'ANSWERS';

export interface FormData {
  facts: Record<string, string>;
  /** Id of a creditor or schedule entry -> its line and details. */
  details: Record<string, Record<string, string>>;
}

/** The schedule column holds at most 64 KB. */
const MAX_BYTES = 60_000;
const SSN = /\b\d{3}[- ]?\d{2}[- ]?\d{4}\b/;

export function readFormData(row?: { description: string } | null): FormData {
  try {
    const saved = JSON.parse(row?.description || '{}');
    return { facts: saved.facts || {}, details: saved.details || {} };
  } catch {
    return { facts: {}, details: {} };
  }
}

const wrong = (field: string, message: string) => AppError.badRequest(`Please correct: ${field} ${message}.`, 'INVALID_FIELDS', { fields: [{ field, message }] });

function checkValue(label: string, value: unknown, options?: Array<[string, string]>, most = 500): string {
  const v = String(value ?? '').trim();
  if (v.length > most) throw wrong(label, `is longer than ${most} characters`);
  if (v && options && !options.some(([o]) => o === v)) throw wrong(label, 'is not one of the choices');
  if (/^\d{3}-\d{2}-\d{4}$/.test(v) || (SSN.test(v) && /ssn|social/i.test(label))) throw wrong(label, 'looks like a full Social Security number, which is never saved here');
  return v;
}

const caseWithEntries = (matterId: string) =>
  prisma.bankruptcyCase.findFirst({
    where: { OR: [{ matterId }, { matter: { matterNumber: matterId } }] },
    select: { id: true, chapter: true, debtorType: true, creditors: { select: { id: true } }, schedules: { select: { id: true, scheduleCode: true, description: true } } },
  });

/** The saved answers, and the lines and details the screen offers. */
export async function getFormData(matterId: string) {
  const found = await caseWithEntries(matterId);
  // The details of a plan are asked only in a case of its chapter.
  const chapter = found?.chapter.match(/\b(7|11|12|13)\b/)?.[1];
  const asked = (parts: Part[]) => parts.filter((p) => !p.chapter || p.chapter === chapter);
  const company = isCompany(found?.debtorType);
  const offered = (list: Line[]) => list.map(({ code, number, label, parts }) => ({ code, number: number || code, label, parts: asked(parts || []) }));
  return {
    ...readFormData(found?.schedules.find((s) => s.scheduleCode === ANSWERS)),
    lines: Object.fromEntries(Object.entries(scheduleLines(company)).map(([code, list]) => [code, offered(list)])),
    company,
    creditorParts: Object.fromEntries(Object.entries(creditorParts(company)).map(([group, parts]) => [group, asked(parts)])),
  };
}

/** Adds to or changes what is saved. An empty answer takes the saved one out. */
export async function saveFormData(matterId: string, change: Partial<FormData>, user: AuthenticatedUser): Promise<FormData> {
  const found = await caseWithEntries(matterId);
  if (!found) throw new AppError('Save the bankruptcy case details first.', 409, 'CASE_DETAILS_REQUIRED');

  const facts: Record<string, string> = {};
  for (const [fact, value] of Object.entries(change.facts || {})) {
    const asked = questionFor(fact);
    if (!asked || asked.private) throw wrong(fact, 'is not an answer that is kept');
    facts[fact] = checkValue(asked.label, value, asked.options, longestAnswer(asked));
  }
  // A case may be corrected from one kind of debtor to the other, so details of both stay valid.
  const allCreditorParts = [false, true].flatMap((company) => Object.values(creditorParts(company)).flat());
  const details: FormData['details'] = {};
  for (const [id, parts] of Object.entries(change.details || {})) {
    const entry = found.schedules.find((s) => s.id === id && s.scheduleCode !== ANSWERS);
    if (!entry && !found.creditors.some((c) => c.id === id)) throw wrong('Entry', 'does not belong to this case');
    const line = entry && findLine(entry.scheduleCode, parts.line);
    if (entry && parts.line && !line) throw wrong('Line', `is not on Schedule ${entry.scheduleCode}`);
    const known = entry ? line?.parts || [] : allCreditorParts;
    details[id] = {};
    for (const [key, value] of Object.entries(parts)) {
      if (entry && key === 'line') {
        if (value) details[id].line = value;
        continue;
      }
      const same = known.filter((p) => p.key === key);
      if (!same.length) throw wrong(key, 'is not asked on this line');
      // One detail can have different choices for secured, priority and unsecured claims.
      const options = same.every((p) => p.options) ? same.flatMap((p) => p.options!) : undefined;
      const v = checkValue(same[0].label, value, options);
      if (v) details[id][key] = v;
    }
  }

  const saved = await prisma.$transaction(async (tx: any) => {
    // Two people saving at once must neither lose an answer nor make a second row.
    await tx.$queryRaw`SELECT id FROM bankruptcy_cases WHERE id = ${found.id} FOR UPDATE`;
    const rows = await tx.bankruptcyScheduleItem.findMany({ where: { bankruptcyCaseId: found.id } });
    const creditorIds = (await tx.bankruptcyCreditor.findMany({ where: { bankruptcyCaseId: found.id }, select: { id: true } })).map((c: any) => c.id);
    const row = rows.find((r: any) => r.scheduleCode === ANSWERS);
    const before = readFormData(row);
    const present = new Set([...creditorIds, ...rows.map((r: any) => r.id)]);
    const next: FormData = {
      facts: Object.fromEntries(Object.entries({ ...before.facts, ...facts }).filter(([, v]) => v)),
      details: Object.fromEntries(Object.entries({ ...before.details, ...details }).filter(([id, v]) => present.has(id) && Object.keys(v).length)),
    };
    const description = JSON.stringify(next);
    if (Buffer.byteLength(description) > MAX_BYTES) throw AppError.badRequest('The answers of this case are too long to save.', 'FORM_DATA_TOO_LARGE');
    if (row) await tx.bankruptcyScheduleItem.update({ where: { id: row.id }, data: { description } });
    else await tx.bankruptcyScheduleItem.create({ data: { bankruptcyCaseId: found.id, scheduleCode: ANSWERS, description, valueAmount: 0 } });
    return next;
  });
  await createAuditLog({
    userId: user.id,
    userRole: user.role,
    action: 'BANKRUPTCY_FORM_DATA_SAVED',
    resourceType: 'BANKRUPTCY_CASE',
    resourceId: found.id,
    // Which answers changed, never what they say.
    details: { matterId, answers: Object.keys(facts), entries: Object.keys(details) },
  });
  return saved;
}

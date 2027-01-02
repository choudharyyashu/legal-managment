/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * What the questionnaire and the USCIS forms ask beyond the case and party records. It is one block at the end of the
 * case notes, so no table had to be added. The notes are shown and saved without it.
 */

import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { AuthenticatedUser } from '../auth/auth.types.js';

const MARKER = '[IMMIGRATION_FORM_DATA]';
/** Written by the first questionnaire of the program. It is read, never changed. */
const OLD_MARKER = '[BIODATA_VAULT_JSON]';
/** The notes column holds at most 64 KB. */
const MAX_BYTES = 64_000;

export interface ImmigrationAnswers {
  facts: Record<string, string>;
  /** What the records said when an answer was given in their place. Once they say something else, they count again. */
  basis: Record<string, string>;
}

export interface SplitNotes {
  /** What a person typed as notes. */
  notes: string;
  old: Record<string, string>;
  answers: ImmigrationAnswers;
  hidden: string;
}

const parse = (json: string): any => {
  try {
    const value = JSON.parse(json);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
};

export function splitNotes(saved: string | null | undefined): SplitNotes {
  let notes = String(saved || '');
  const at = notes.lastIndexOf(MARKER);
  const data = at < 0 ? null : parse(notes.slice(at + MARKER.length));
  let hidden = '';
  if (data) {
    hidden = notes.slice(at);
    notes = notes.slice(0, at);
  }
  // Text that cannot be read stays visible: nobody's notes disappear.
  const oldAt = notes.lastIndexOf(OLD_MARKER);
  const old = oldAt < 0 ? null : parse(notes.slice(oldAt + OLD_MARKER.length));
  if (old) {
    hidden = `${notes.slice(oldAt).trim()}${hidden ? `\n\n${hidden}` : ''}`;
    notes = notes.slice(0, oldAt);
  }
  return {
    notes: notes.trim(),
    old: Object.fromEntries(Object.entries(old || {}).filter(([, v]) => typeof v === 'string' && v.trim())) as Record<string, string>,
    answers: { facts: data?.facts || {}, basis: data?.basis || {} },
    hidden,
  };
}

const join = (notes: string, hidden: string): string | null => [notes.trim(), hidden].filter(Boolean).join('\n\n') || null;

/** The case as the screens may see it. */
export const withoutAnswers = <T>(c: T): T => (c && typeof c === 'object' && 'notes' in c ? { ...c, notes: splitNotes((c as any).notes).notes || null } : c);

async function change(matterId: string, work: (now: SplitNotes) => string | null): Promise<{ id: string }> {
  return prisma.$transaction(async (tx: any) => {
    // Two people saving at once must not lose each other's answers.
    const [row] = await tx.$queryRaw`SELECT id, notes FROM immigration_cases WHERE matter_id = ${matterId} FOR UPDATE`;
    if (!row) throw new AppError('Save the immigration case details first.', 409, 'CASE_DETAILS_REQUIRED');
    const notes = work(splitNotes(row.notes));
    if (Buffer.byteLength(notes || '') > MAX_BYTES) throw AppError.badRequest('The notes and answers of this case are too long to save.', 'FORM_DATA_TOO_LARGE');
    await tx.immigrationCase.update({ where: { id: row.id }, data: { notes } });
    return { id: row.id };
  });
}

/** Notes typed by a person. The answers behind them stay. */
export const saveNotes = (matterId: string, notes: unknown) => change(matterId, (now) => join(splitNotes(String(notes ?? '')).notes, now.hidden));

/** Adds to or changes the answers. An empty answer takes the saved one out. `records` says what the records hold now. */
export async function saveAnswers(matterId: string, facts: Record<string, string>, basisOf: (fact: string) => string | undefined, user: AuthenticatedUser): Promise<void> {
  const { id } = await change(matterId, (now) => {
    const next: ImmigrationAnswers = { facts: { ...now.answers.facts }, basis: { ...now.answers.basis } };
    for (const [fact, value] of Object.entries(facts)) {
      delete next.facts[fact];
      delete next.basis[fact];
      // An answer taken out where a record has a value is kept as an empty one, so the form stays empty there.
      const said = basisOf(fact);
      if (value || said !== undefined) next.facts[fact] = value;
      if (said !== undefined) next.basis[fact] = said;
    }
    const old = now.hidden.includes(OLD_MARKER) ? now.hidden.slice(0, now.hidden.includes(MARKER) ? now.hidden.lastIndexOf(MARKER) : undefined).trim() : '';
    return join(now.notes, [old, `${MARKER}${JSON.stringify(next)}`].filter(Boolean).join('\n\n'));
  });
  await createAuditLog({
    userId: user.id,
    userRole: user.role,
    action: 'IMMIGRATION_ANSWERS_SAVED',
    resourceType: 'IMMIGRATION_CASE',
    resourceId: id,
    // Which answers changed, never what they say.
    details: { matterId, answers: Object.keys(facts) },
  });
}

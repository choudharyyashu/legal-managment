/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Two columns added by migration 20261223120000: documents.client_visible and matters.is_litigation_contested.
 *
 * Prisma selects every known column on every read. If these were normal fields, no document or matter could be opened
 * on a database where the migration has not run yet. They are marked @ignore in the schema and read here instead.
 */

import { Prisma } from '@prisma/client';
import { prisma } from '../config/database.js';
import { AppError } from '../errors/AppError.js';

/** True when the database says that a table or column does not exist, or the Prisma client is older than the schema. */
export function isMissingStructure(err: any): boolean {
  if (err?.code === 'P2021' || err?.code === 'P2022') return true;
  // MySQL 1054: unknown column. 1146: unknown table.
  return err?.code === 'P2010' && ['1054', '1146'].includes(String(err?.meta?.code));
}

export function databaseUpdateRequired(): AppError {
  return new AppError(
    'This feature needs the database update "add_practice_records_and_trust_approvals", which has not been applied yet. Nothing was saved.',
    503,
    'DATABASE_UPDATE_REQUIRED'
  );
}

async function read<T>(work: () => Promise<T>, before: T): Promise<T> {
  try {
    return (await work()) ?? before;
  } catch (err) {
    if (isMissingStructure(err)) return before; // not migrated yet: nothing can have been set
    throw err;
  }
}

async function write(work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch (err) {
    throw isMissingStructure(err) ? databaseUpdateRequired() : err;
  }
}

/** Documents of these matters that the firm has hidden from the client. */
export function hiddenFromClient(matterIds: string[]): Promise<Set<string>> {
  if (matterIds.length === 0) return Promise.resolve(new Set());
  return read(async () => {
    const rows = await prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM documents WHERE client_visible = 0 AND matter_id IN (${Prisma.join(matterIds)})`;
    return new Set((rows || []).map((r) => r.id));
  }, new Set<string>());
}

export function setClientVisible(documentId: string, visible: boolean): Promise<void> {
  return write(() => prisma.$executeRaw`UPDATE documents SET client_visible = ${visible} WHERE id = ${documentId}`);
}

/** Which of these matters are marked as contested litigation. */
export function contestedMatters(matterIds: string[]): Promise<Set<string>> {
  if (matterIds.length === 0) return Promise.resolve(new Set());
  return read(async () => {
    const rows = await prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM matters WHERE is_litigation_contested = 1 AND id IN (${Prisma.join(matterIds)})`;
    return new Set((rows || []).map((r) => r.id));
  }, new Set<string>());
}

export function setLitigationContested(matterId: string, contested: boolean): Promise<void> {
  return write(() => prisma.$executeRaw`UPDATE matters SET is_litigation_contested = ${contested} WHERE id = ${matterId}`);
}

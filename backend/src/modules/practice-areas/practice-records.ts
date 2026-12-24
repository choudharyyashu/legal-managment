/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Shared storage rules for the practice-area records (probate, litigation, bankruptcy, immigration, family law,
 * criminal, appeals, evictions).
 *
 * - Reading never writes: a matter with no saved details returns null, not a made-up case.
 * - Facts are never filled in. Missing required facts are named in the error.
 * - Only listed fields are stored, and dates, amounts and percentages are checked before they are.
 */

import { NextFunction, Request, Response, Router } from 'express';
import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { requirePermission } from '../../middleware/auth.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { databaseUpdateRequired } from '../../utils/late-columns.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { RecordTriggers } from '../documents/events/catalog-record-triggers.js';

export interface FieldSpec {
  kind: 'text' | 'date' | 'money' | 'percent' | 'int' | 'bool' | 'checks';
  /** Longest text, or the amount from which the column is too small. */
  max?: number;
  /** Must be given when the record is created and cannot be cleared later. */
  required?: boolean;
  /** The column has a neutral default (such as "Pending") and cannot be empty: a blank leaves it alone. */
  hasDefault?: boolean;
  oneOf?: string[];
  /** The points of a checklist. Any other key sent with them is not stored. */
  points?: string[];
}
export type FieldSpecs = Record<string, FieldSpec>;

type FieldOptions = Omit<FieldSpec, 'kind' | 'max'>;
export const text = (max: number, o: FieldOptions = {}): FieldSpec => ({ kind: 'text', max, ...o });
export const longText = (o: FieldOptions = {}): FieldSpec => ({ kind: 'text', ...o });
export const date = (o: FieldOptions = {}): FieldSpec => ({ kind: 'date', ...o });
export const money = (o: FieldOptions & { max?: number } = {}): FieldSpec => ({ kind: 'money', ...o });
export const percent = (o: FieldOptions = {}): FieldSpec => ({ kind: 'percent', ...o });
export const int = (o: FieldOptions = {}): FieldSpec => ({ kind: 'int', ...o });
export const bool = (o: FieldOptions = {}): FieldSpec => ({ kind: 'bool', ...o });
export const checks = (points: string[]): FieldSpec => ({ kind: 'checks', points, hasDefault: true });

export const REQUIRED = { required: true };
export const DEFAULTED = { hasDefault: true };

function readDate(raw: unknown): Date | string {
  const value = raw instanceof Date ? raw.toISOString() : String(raw);
  const day = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/.exec(value);
  const parsed = new Date(value);
  if (!day || Number.isNaN(parsed.getTime())) return 'must be a date such as 2026-03-31';
  const [, y, m, d] = day.map(Number);
  // JavaScript turns 31 February into 3 March.
  if (m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return 'is not a real calendar date';
  if (y < 1800 || y > 2200) return 'has a year that is out of range';
  return parsed;
}

function readValue(spec: FieldSpec, raw: unknown): { value?: any; problem?: string } {
  switch (spec.kind) {
    case 'text': {
      if (typeof raw !== 'string' && typeof raw !== 'number') return { problem: 'must be text' };
      const value = String(raw).trim();
      if (spec.max && value.length > spec.max) return { problem: `must be ${spec.max} characters or fewer` };
      if (spec.oneOf && !spec.oneOf.includes(value)) return { problem: `must be one of: ${spec.oneOf.join(', ')}` };
      return { value };
    }
    case 'date': {
      const value = readDate(raw);
      return typeof value === 'string' ? { problem: value } : { value };
    }
    case 'bool':
      if (raw === true || raw === 'true') return { value: true };
      if (raw === false || raw === 'false') return { value: false };
      return { problem: 'must be true or false' };
    case 'checks': {
      const ticks = Object.entries(raw as object).filter(([key]) => spec.points?.includes(key));
      if (typeof raw !== 'object' || Array.isArray(raw) || !ticks.length || ticks.some(([, tick]) => typeof tick !== 'boolean')) {
        return { problem: 'must mark each point true or false' };
      }
      return { value: Object.fromEntries(ticks) };
    }
    default: {
      const value = typeof raw === 'number' || typeof raw === 'string' ? Number(raw) : NaN;
      if (!Number.isFinite(value)) return { problem: 'must be a number' };
      if (value < 0) return { problem: 'cannot be negative' };
      if (spec.kind === 'int') return Number.isInteger(value) && value < 1e6 ? { value } : { problem: 'must be a whole number' };
      if (spec.kind === 'percent' && value > 100) return { problem: 'cannot be more than 100' };
      if (value >= (spec.max || 1e10)) return { problem: 'is too large' };
      return { value: Math.round(value * 100) / 100 };
    }
  }
}

/** Turns a request body into column values. Throws one error that names every problem. */
export function readFields(specs: FieldSpecs, body: any, creating: boolean): Record<string, any> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw AppError.badRequest('The request must contain the fields to save.', 'INVALID_FIELDS');
  }
  const values: Record<string, any> = {};
  const problems: { field: string; message: string }[] = [];

  for (const [field, spec] of Object.entries(specs)) {
    const raw = body[field];
    if (raw === undefined && !creating) continue;
    const blank = raw === undefined || raw === null || (typeof raw === 'string' && !raw.trim());
    if (blank) {
      if (spec.required) problems.push({ field, message: 'is required' });
      // Written as empty on purpose: some columns would otherwise get a made-up default such as a court name.
      else if (!spec.hasDefault) values[field] = null;
      continue;
    }
    const { value, problem } = readValue(spec, raw);
    if (problem) problems.push({ field, message: problem });
    else values[field] = value;
  }

  if (problems.length) {
    throw AppError.badRequest(
      `Please correct: ${problems.map((p) => `${p.field} ${p.message}`).join('; ')}.`,
      problems.every((p) => p.message === 'is required') ? 'REQUIRED_FIELDS_MISSING' : 'INVALID_FIELDS',
      { fields: problems }
    );
  }
  if (!creating && Object.keys(values).length === 0) {
    throw AppError.badRequest('Nothing to save: no known field was sent.', 'INVALID_FIELDS');
  }
  return values;
}

export interface CaseConfig {
  model: string;
  resource: string;
  label: string;
  fields: FieldSpecs;
  include?: Record<string, any>;
  /** Extra rule on the whole record as it will be stored. */
  check?: (record: any) => void;
  auditDetails: (record: any) => Record<string, any>;
  afterSave?: (record: any, parent: any, user: AuthenticatedUser) => void;
}

const MATTER_SUMMARY = {
  id: true,
  title: true,
  matterNumber: true,
  status: true,
  practiceArea: true,
  judge: true,
  courtName: true,
  nextCourtDate: true,
  client: { select: { id: true, name: true, clientNumber: true } },
};

async function resolveMatterId(idOrNumber: string): Promise<string> {
  if (!idOrNumber) throw AppError.badRequest('Matter ID is required');
  const matter = await prisma.matter.findFirst({
    where: { OR: [{ id: idOrNumber }, { matterNumber: idOrNumber }] },
    select: { id: true },
  });
  if (!matter) throw AppError.notFound('Matter', 'MATTER_NOT_FOUND');
  return matter.id;
}

/** The table behind a store. A Prisma client generated before the table was added does not know it. */
export function tableOf(model: string): any {
  const table = (prisma as any)[model];
  if (!table) throw databaseUpdateRequired();
  return table;
}

/** The one record of case details that a matter can have. */
export class CaseStore {
  constructor(readonly config: CaseConfig) {}

  private get table(): any {
    return tableOf(this.config.model);
  }

  /** Saved details, or null when nothing has been saved yet. */
  async get(matterIdOrNumber: string): Promise<any | null> {
    const matterId = await resolveMatterId(matterIdOrNumber);
    return this.table.findUnique({
      where: { matterId },
      include: { matter: { select: MATTER_SUMMARY }, ...(this.config.include || {}) },
    });
  }

  async save(matterIdOrNumber: string, body: any, user: AuthenticatedUser): Promise<any> {
    const matterId = await resolveMatterId(matterIdOrNumber);
    let existing = await this.table.findUnique({ where: { matterId } });
    let saved: any;

    if (!existing) {
      const values = readFields(this.config.fields, body, true);
      this.config.check?.(values);
      try {
        saved = await this.table.create({ data: { matterId, ...values } });
      } catch (err: any) {
        if (err?.code !== 'P2002') throw err;
        existing = await this.table.findUnique({ where: { matterId } }); // saved by someone else just now
      }
    }
    if (!saved) {
      const values = readFields(this.config.fields, body, false);
      this.config.check?.({ ...existing, ...values });
      saved = await this.table.update({ where: { id: existing.id }, data: values });
    }

    await createAuditLog({
      userId: user.id,
      userRole: user.role,
      action: `${this.config.resource}_${existing ? 'UPDATED' : 'CREATED'}`,
      resourceType: this.config.resource,
      resourceId: saved.id,
      details: { matterId, ...this.config.auditDetails(saved) },
    });
    RecordTriggers.saved(this.config.model, { matterId, before: existing, after: saved }, user);
    return saved;
  }

  /** The case a new entry belongs to. Opened blank only where a blank case states nothing untrue. */
  async forEntry(matterIdOrNumber: string): Promise<any> {
    const existing = await this.get(matterIdOrNumber);
    if (existing) return existing;
    const needed = Object.entries(this.config.fields).filter(([, s]) => s.required).map(([name]) => name);
    if (needed.length) {
      throw new AppError(
        `Save the ${this.config.label} details first (${needed.join(', ')}).`,
        409,
        'CASE_DETAILS_REQUIRED',
        { fields: needed }
      );
    }
    const matterId = await resolveMatterId(matterIdOrNumber);
    try {
      return await this.table.create({ data: { matterId, ...readFields(this.config.fields, {}, true) } });
    } catch (err: any) {
      if (err?.code !== 'P2002') throw err;
      return this.table.findUnique({ where: { matterId } });
    }
  }
}

export interface EntryConfig {
  model: string;
  resource: string;
  label: string;
  /** Column that points at the case. */
  parentKey: string;
  fields: FieldSpecs;
  orderBy: Record<string, 'asc' | 'desc'>;
  check?: (record: any) => void;
  auditDetails: (record: any) => Record<string, any>;
  afterSave?: (record: any, parent: any, user: AuthenticatedUser) => void;
}

/** A list of records under a case: beneficiaries, hearings, creditors, charges and so on. */
export class EntryStore {
  constructor(readonly parent: CaseStore, readonly config: EntryConfig) {}

  private get table(): any {
    return tableOf(this.config.model);
  }

  async list(matterId: string): Promise<any[]> {
    const parent = await this.parent.get(matterId);
    if (!parent) return [];
    return this.table.findMany({ where: { [this.config.parentKey]: parent.id }, orderBy: this.config.orderBy });
  }

  async create(matterId: string, body: any, user: AuthenticatedUser): Promise<any> {
    const values = readFields(this.config.fields, body, true);
    this.config.check?.(values);
    const parent = await this.parent.forEntry(matterId);
    const saved = await this.unique(() => this.table.create({ data: { [this.config.parentKey]: parent.id, ...values } }));
    await this.audit('CREATED', saved, user, { matterId: parent.matterId, ...this.config.auditDetails(saved) });
    RecordTriggers.saved(this.config.model, { matterId: parent.matterId, before: null, after: saved, parent }, user);
    this.config.afterSave?.(saved, parent, user);
    return saved;
  }

  async update(matterId: string, entryId: string, body: any, user: AuthenticatedUser): Promise<any> {
    const { parent, entry } = await this.find(matterId, entryId);
    const values = readFields(this.config.fields, body, false);
    this.config.check?.({ ...entry, ...values });
    const saved = await this.unique(() => this.table.update({ where: { id: entry.id }, data: values }));
    const before = Object.fromEntries(Object.keys(values).map((key) => [key, entry[key]]));
    await this.audit('UPDATED', saved, user, { matterId: parent.matterId, before, after: values });
    RecordTriggers.saved(this.config.model, { matterId: parent.matterId, before: entry, after: saved, parent }, user);
    this.config.afterSave?.(saved, parent, user);
    return saved;
  }

  /** The removed record is kept whole in the audit log. */
  async remove(matterId: string, entryId: string, user: AuthenticatedUser): Promise<{ id: string }> {
    const { parent, entry } = await this.find(matterId, entryId);
    await this.table.delete({ where: { id: entry.id } });
    await this.audit('DELETED', entry, user, { matterId: parent.matterId, removed: entry });
    return { id: entry.id };
  }

  private async unique<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (err: any) {
      if (err?.code !== 'P2002') throw err;
      throw AppError.conflict(`${this.config.label}: this number or title is already recorded.`, 'DUPLICATE_RECORD');
    }
  }

  /** An entry of another matter is reported as not found. */
  private async find(matterId: string, entryId: string): Promise<{ parent: any; entry: any }> {
    const parent = await this.parent.get(matterId);
    const entry = parent && (await this.table.findFirst({ where: { id: entryId, [this.config.parentKey]: parent.id } }));
    if (!entry) throw AppError.notFound(this.config.label, `${this.config.resource}_NOT_FOUND`);
    return { parent, entry };
  }

  private audit(verb: string, record: any, user: AuthenticatedUser, details: Record<string, any>) {
    return createAuditLog({
      userId: user.id,
      userRole: user.role,
      action: `${this.config.resource}_${verb}`,
      resourceType: this.config.resource,
      resourceId: record.id,
      details: JSON.parse(JSON.stringify(details)),
    });
  }
}

/** Refuses a record, naming the field that is wrong. */
export function invalidField(field: string, message: string): AppError {
  return AppError.badRequest(`Please correct: ${field} ${message}.`, 'INVALID_FIELDS', { fields: [{ field, message }] });
}

export const handle = (work: (req: Request) => Promise<any>, status = 200) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(status).json({ success: true, data: await work(req) });
  } catch (err) {
    next(err);
  }
};

/** Adds GET (list), POST, PATCH and DELETE for a kind of entry. The router must already check sign-in and matter access. */
export function mountRecordRoutes(router: Router, path: string, store: EntryStore): void {
  router.get(`/matter/:matterId/${path}`, requirePermission('matters:view'), handle((req) => store.list(req.params.matterId)));
  router.post(`/matter/:matterId/${path}`, requirePermission('matters:edit'), handle((req) =>
    store.create(req.params.matterId, req.body, (req as any).user), 201));
  mountEntryRoutes(router, path, store);
}

/** Adds one GET that is worked out from saved records. */
export function mountSummary(router: Router, path: string, summary: (matterId: string) => Promise<any>): void {
  router.get(`/matter/:matterId/${path}`, requirePermission('matters:view'), handle((req) => summary(req.params.matterId)));
}

/** Adds PATCH and DELETE for one entry. The router must already check sign-in and matter access. */
export function mountEntryRoutes(router: Router, path: string, store: EntryStore): void {
  const route = `/matter/:matterId/${path}/:entryId`;
  router.patch(route, requirePermission('matters:edit'), handle((req) =>
    store.update(req.params.matterId, req.params.entryId, req.body, (req as any).user)));
  router.delete(route, requirePermission('matters:edit'), handle((req) =>
    store.remove(req.params.matterId, req.params.entryId, (req as any).user)));
}

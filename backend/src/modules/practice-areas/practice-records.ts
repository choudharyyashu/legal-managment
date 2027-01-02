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
import { caseChanged } from './case-hooks.js';
import { FieldSpecs, readFields } from './field-specs.js';

export * from './field-specs.js';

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
    await caseChanged(matterId, user);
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
  /** Rows of the table that are entries; others are neither listed nor changed here. */
  where?: Record<string, unknown>;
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
    return this.table.findMany({ where: { [this.config.parentKey]: parent.id, ...this.config.where }, orderBy: this.config.orderBy });
  }

  async create(matterId: string, body: any, user: AuthenticatedUser): Promise<any> {
    const values = readFields(this.config.fields, body, true);
    this.config.check?.(values);
    const parent = await this.parent.forEntry(matterId);
    const saved = await this.unique(() => this.table.create({ data: { [this.config.parentKey]: parent.id, ...values } }));
    await this.audit('CREATED', saved, user, { matterId: parent.matterId, ...this.config.auditDetails(saved) });
    RecordTriggers.saved(this.config.model, { matterId: parent.matterId, before: null, after: saved, parent }, user);
    this.config.afterSave?.(saved, parent, user);
    await caseChanged(parent.matterId, user);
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
    await caseChanged(parent.matterId, user);
    return saved;
  }

  /** The removed record is kept whole in the audit log. */
  async remove(matterId: string, entryId: string, user: AuthenticatedUser): Promise<{ id: string }> {
    const { parent, entry } = await this.find(matterId, entryId);
    await this.table.delete({ where: { id: entry.id } });
    await this.audit('DELETED', entry, user, { matterId: parent.matterId, removed: entry });
    await caseChanged(parent.matterId, user);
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
    const entry = parent && (await this.table.findFirst({ where: { id: entryId, [this.config.parentKey]: parent.id, ...this.config.where } }));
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

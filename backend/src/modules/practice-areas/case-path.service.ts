/**
 * The path of a case: its events, the dates that follow from them with their tasks, and the extra record lists.
 *
 * When an event changes, every date that counts from it is worked out again, its task moves, and the date waits for an
 * attorney to confirm it. No date is final before that.
 */
import { randomBytes, randomUUID } from 'crypto';
import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { actorName, createAuditLog } from '../../utils/auditLogger.js';
import { addDays, firmDay } from '../../utils/firm-time.js';
import { appealsCases } from '../appeals/appeals.service.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { criminalCases } from '../criminal/criminal.service.js';
import { RecordTriggers } from '../documents/events/catalog-record-triggers.js';
import { evictionCases } from '../evictions/evictions.service.js';
import { familyLawCases } from '../family-law/family-law.service.js';
import { litigationCases } from '../litigation/litigation.service.js';
import { probateCases } from '../probate/probate.service.js';
import { WorkflowRulesService } from '../workflows/workflow-rules.service.js';
import { CaseFile, changeRecords, readCaseFile, StoredDeadline } from './case-file.js';
import { onCaseChanged } from './case-hooks.js';
import { Anchor, AreaId, DeadlineRule, ListConfig } from './case-path.config.js';
import { courtDate, spanText } from './court-days.js';
import { invalidField, readFields } from './field-specs.js';
import { CaseStore } from './practice-records.js';

const STORES: Partial<Record<AreaId, CaseStore>> = {
  'pa-pi': litigationCases,
  'pa-civ': litigationCases,
  'pa-prob': probateCases,
  'pa-fam': familyLawCases,
  'pa-crim': criminalCases,
  'pa-app': appealsCases,
  'pa-evict': evictionCases,
};
const DONE = ['Completed', 'Cancelled'];
const us = (day: string) => `${day.slice(5, 7)}/${day.slice(8, 10)}/${day.slice(0, 4)}`;
const midnight = (day: string) => new Date(`${day}T00:00:00.000Z`);

interface Worked {
  key: string;
  rule: DeadlineRule;
  anchor: Anchor;
  due: string;
  span: DeadlineRule['span'];
  fromLabel: string;
}

/** Every date that follows from what is recorded. Reads only. */
function workOut({ area, facts }: CaseFile): Worked[] {
  return area.rules
    .filter((rule) => !rule.when || rule.when(facts))
    .flatMap((rule) => {
      const done = rule.done ? facts.events[rule.done]?.date : undefined;
      const event = typeof rule.from === 'string' ? facts.events[rule.from] : null;
      const anchors: Anchor[] = typeof rule.from === 'string' ? (event ? [{ key: '', day: event.date }] : []) : rule.from(facts);
      const fromLabel = rule.fromLabel || area.events.find((e) => e.id === rule.from)?.label || '';
      return anchors.map((anchor) => {
        const span = anchor.span || rule.span;
        return {
          key: anchor.key ? `${rule.id}:${anchor.key}` : rule.id,
          rule, span, fromLabel,
          anchor: { ...anchor, done: anchor.done || done || null },
          due: courtDate(anchor.day, span),
        };
      });
    });
}

const titleOf = (w: Worked) => `${w.rule.title}${w.anchor.label ? `: ${w.anchor.label}` : ''}`.slice(0, 250);
function describe(w: Worked, d: StoredDeadline): string {
  const basis = `${spanText(w.span)} "${w.fromLabel}" (${us(w.anchor.day)}). Source: ${w.rule.source}.`;
  const review = d.review
    ? `Date confirmed by ${d.review.by}${d.review.note ? `: ${d.review.note}` : ''}.`
    : 'Attorney review needed: this date was worked out by the system.';
  return [basis, d.previousDue && !d.review ? `It was ${us(d.previousDue)} before.` : '', w.rule.caution || '', review].filter(Boolean).join('\n');
}

export class CasePathService {
  /** Everything the screen shows. Dates that were never stored are shown too, without a task. */
  static async get(matterIdOrNumber: string) {
    const file = await readCaseFile(await this.matterId(matterIdOrNumber));
    const { area, facts, records } = file;
    const worked = workOut(file);
    const ids = worked.map((w) => records.deadlines[w.key]?.taskId).filter(Boolean) as string[];
    const tasks = await prisma.task.findMany({
      where: { id: { in: ids } },
      select: { id: true, taskCode: true, status: true, dueDate: true, assignee: { select: { name: true } } },
    });
    const today = firmDay();
    return {
      matterId: file.matter.id,
      matterNumber: file.matter.matterNumber,
      area: file.areaId,
      areaName: area.name,
      detailsSaved: !area.model || Boolean(facts.case),
      events: area.events.map((e) => ({
        id: e.id, label: e.label, stage: e.stage, detailLabel: e.detail || null, planned: Boolean(e.planned),
        needsDetails: Boolean(e.column) && !facts.case,
        date: facts.events[e.id]?.date || null, detail: facts.events[e.id]?.detail || null,
      })),
      deadlines: worked
        .map((w) => {
          const kept = records.deadlines[w.key];
          const current = kept?.computed === w.due && kept.from === w.anchor.day ? kept : undefined;
          const task = tasks.find((t) => t.id === kept?.taskId);
          const due = current?.due || w.due;
          const doneOn = w.anchor.done || null;
          const { earliest } = w.rule;
          return {
            key: w.key, title: titleOf(w), due, computed: w.due,
            basis: `${spanText(w.span)} ${w.fromLabel} (${us(w.anchor.day)})`,
            source: w.rule.source, legal: w.rule.legal, caution: w.rule.caution || null,
            previousDue: current?.previousDue || null, doneOn, late: Boolean(!earliest && doneOn && doneOn > due), overdue: !earliest && !doneOn && due < today,
            tooEarly: Boolean(earliest && doneOn && (earliest === 'after' ? doneOn <= due : doneOn < due)),
            review: current?.review || null, saved: Boolean(current),
            task: task ? { code: task.taskCode, status: task.status, assignee: task.assignee?.name || null } : null,
          };
        })
        .sort((a, b) => a.due.localeCompare(b.due)),
      waiting: area.rules
        .filter((r) => typeof r.from === 'string' && !facts.events[r.from] && (!r.when || r.when(facts)))
        .map((r) => ({ title: r.title, after: area.events.find((e) => e.id === r.from)!.label })),
      closing: area.closing(facts),
      totals: area.totals?.(facts) || null,
    };
  }

  static async recordEvent(matterIdOrNumber: string, eventId: string, body: any, user: AuthenticatedUser) {
    const file = await readCaseFile(await this.matterId(matterIdOrNumber));
    const { area, facts } = file;
    const event = this.event(file, eventId);
    const raw = readFields({ date: { kind: 'date', required: true }, detail: { kind: 'text', max: 1000, required: Boolean(event.detail) } }, body, true);
    const day = raw.date.toISOString().slice(0, 10);
    if (!event.planned && day > firmDay()) throw invalidField('date', 'cannot be in the future');

    const label = (id: string) => area.events.find((e) => e.id === id)!.label;
    for (const before of event.after || []) {
      if (facts.events[before] && facts.events[before].date > day) throw invalidField('date', `cannot be before "${label(before)}" (${us(facts.events[before].date)})`);
    }
    for (const later of area.events.filter((e) => e.after?.includes(eventId))) {
      if (facts.events[later.id] && facts.events[later.id].date < day) throw invalidField('date', `cannot be after "${later.label}" (${us(facts.events[later.id].date)})`);
    }

    const matterId = file.matter.id;
    const before = facts.events[eventId] || null;
    if (event.column && before?.date !== day) await this.saveColumns(file, { [event.column]: day }, user);
    await changeRecords(matterId, (records) => {
      if (event.column) {
        if (raw.detail) records.events[eventId] = { detail: raw.detail };
        else delete records.events[eventId];
      } else records.events[eventId] = { date: day, ...(raw.detail ? { detail: raw.detail } : {}) };
    });
    await this.audit(user, 'CASE_EVENT_RECORDED', matterId, { event: event.label, before, after: { date: day, detail: raw.detail } });
    RecordTriggers.saved('caseEvent', { matterId, before: before ? { event: eventId } : null, after: { event: eventId, date: day } }, user);
    await this.recalculate(matterId, user);
    return this.get(matterId);
  }

  static async clearEvent(matterIdOrNumber: string, eventId: string, user: AuthenticatedUser) {
    const file = await readCaseFile(await this.matterId(matterIdOrNumber));
    const event = this.event(file, eventId);
    const before = file.facts.events[eventId];
    if (!before) throw AppError.notFound('Event', 'CASE_EVENT_NOT_FOUND');
    if (event.column) await this.saveColumns(file, { [event.column]: null }, user);
    await changeRecords(file.matter.id, (records) => void delete records.events[eventId]);
    await this.audit(user, 'CASE_EVENT_REMOVED', file.matter.id, { event: event.label, before });
    await this.recalculate(file.matter.id, user);
    return this.get(file.matter.id);
  }

  /** Works every date out again and brings the tasks in line with it. */
  static async recalculate(matterIdOrNumber: string, user: Pick<AuthenticatedUser, 'id' | 'role'>) {
    const matterId = await this.matterId(matterIdOrNumber);
    const first = await readCaseFile(matterId);
    if (!workOut(first).length && !Object.keys(first.records.deadlines).length) return;
    const people: Record<string, string> = {};
    for (const role of new Set(first.area.rules.map((r) => r.role))) people[role] = await WorkflowRulesService.assignee(first.matter, role);

    const changes = await changeRecords(matterId, async (records, tx) => {
      // Read again under the lock: two people may have saved at the same moment.
      const file = await readCaseFile(matterId, tx);
      const worked = workOut(file);
      const today = firmDay();
      const list: { deadline: string; from: string | null; to: string | null }[] = [];
      const linked = await tx.task.findMany({ where: { id: { in: Object.values(records.deadlines).map((d) => d.taskId).filter(Boolean) } } });
      const taskOf = (d?: StoredDeadline) => linked.find((t: any) => t.id === d?.taskId);

      for (const w of worked) {
        const old = records.deadlines[w.key];
        const moved = !old || old.computed !== w.due || old.from !== w.anchor.day;
        const kept: StoredDeadline = moved
          ? { computed: w.due, due: w.due, from: w.anchor.day, taskId: old?.taskId, doneOn: old?.doneOn, closedTask: old?.closedTask, ...(old && old.due !== w.due ? { previousDue: old.due } : {}) }
          : old;
        if (moved) list.push({ deadline: titleOf(w), from: old?.due || null, to: w.due });
        kept.doneOn = w.anchor.done || undefined;
        records.deadlines[w.key] = kept;

        const task = taskOf(kept);
        const open = task && !DONE.includes(task.status);
        if (kept.doneOn) {
          if (open) {
            await tx.task.update({ where: { id: task.id }, data: { status: 'Completed', completedAt: new Date() } });
            kept.closedTask = true;
          }
        } else if (!task) {
          // A date long past belongs to a case that was entered late. It is shown, but it is no work for anyone.
          if (file.matter.status !== 'Concluded' && kept.due >= addDays(today, -30)) {
            const created = await tx.task.create({
              data: {
                taskCode: `TSK-${today.slice(2, 4)}-D${randomBytes(4).toString('hex').toUpperCase()}`,
                matterId, title: titleOf(w), description: describe(w, kept), dueDate: midnight(kept.due),
                assignedToUserId: people[w.rule.role], createdByUserId: user.id,
                priority: w.rule.priority || 'Medium', urcpRuleReference: w.rule.legal ? w.rule.source.slice(0, 50) : null,
              },
            });
            kept.taskId = created.id;
          }
        } else {
          const reopen = kept.closedTask && task.status === 'Completed';
          if (reopen || (moved && task.status !== 'Completed')) {
            await tx.task.update({
              where: { id: task.id },
              data: {
                title: titleOf(w), description: describe(w, kept), dueDate: midnight(kept.due),
                ...(reopen || task.status === 'Cancelled' ? { status: 'Not Started', completedAt: null } : {}),
              },
            });
          }
          if (reopen) delete kept.closedTask;
        }
      }

      for (const [key, gone] of Object.entries(records.deadlines)) {
        if (worked.some((w) => w.key === key)) continue;
        const task = taskOf(gone);
        if (task && !DONE.includes(task.status)) await tx.task.update({ where: { id: task.id }, data: { status: 'Cancelled' } });
        list.push({ deadline: task?.title || key, from: gone.due, to: null });
        delete records.deadlines[key];
      }
      return list;
    });
    if (changes.length) await this.audit(user, 'CASE_DATES_WORKED_OUT', matterId, { changes });
  }

  /** An attorney confirms a date, or sets another one and says why. */
  static async confirm(matterIdOrNumber: string, key: string, body: any, user: AuthenticatedUser) {
    const matterId = await this.matterId(matterIdOrNumber);
    await this.recalculate(matterId, user);
    const raw = readFields({ date: { kind: 'date' }, note: { kind: 'text', max: 500 }, computed: { kind: 'date' } }, body || {}, true);
    const name = (await actorName(user.id)) || user.email;

    const { rule, due, before } = await changeRecords(matterId, async (records, tx) => {
      const file = await readCaseFile(matterId, tx);
      const w = workOut(file).find((x) => x.key === key);
      const kept = records.deadlines[key];
      if (!w || !kept) throw AppError.notFound('Deadline', 'CASE_DATE_NOT_FOUND');
      if (raw.computed && raw.computed.toISOString().slice(0, 10) !== w.due) {
        throw new AppError(`This date was worked out again and is now ${us(w.due)}. Look at it once more before you confirm it.`, 409, 'CASE_DATE_CHANGED');
      }
      const day = raw.date ? raw.date.toISOString().slice(0, 10) : w.due;
      if (day !== w.due && !raw.note) throw invalidField('note', 'is needed when the date differs from the one worked out');
      const was = kept.due;
      kept.due = day;
      kept.review = { by: name, byId: user.id, at: new Date().toISOString(), ...(raw.note ? { note: raw.note } : {}) };
      if (kept.taskId) {
        await tx.task.updateMany({ where: { id: kept.taskId, status: { notIn: DONE } }, data: { dueDate: midnight(day), description: describe(w, kept) } });
      }
      return { rule: w.rule, due: day, before: was };
    });
    await this.audit(user, 'CASE_DATE_CONFIRMED', matterId, { deadline: rule.title, before, date: due, note: raw.note });
    if (rule.column) await this.saveColumns(await readCaseFile(matterId), { [rule.column]: due }, user);
    return this.get(matterId);
  }

  // ---- Record lists ----

  static async list(matterIdOrNumber: string, listId: string): Promise<any[]> {
    const file = await readCaseFile(await this.matterId(matterIdOrNumber));
    return this.sorted(this.listOf(file, listId), file.records.lists[listId]);
  }

  static async addRow(matterIdOrNumber: string, listId: string, body: any, user: AuthenticatedUser) {
    return this.changeList(matterIdOrNumber, listId, user, 'ADDED', (config, rows, file) => {
      if (rows.length >= 2000) throw new AppError('This list is full.', 409, 'LIST_FULL');
      const row = { id: randomUUID(), ...this.values(config, body, true), createdAt: new Date().toISOString(), createdById: user.id };
      this.check(config, row, file);
      rows.push(row);
      return { row, before: null };
    });
  }

  static async updateRow(matterIdOrNumber: string, listId: string, rowId: string, body: any, user: AuthenticatedUser) {
    return this.changeList(matterIdOrNumber, listId, user, 'UPDATED', (config, rows, file) => {
      this.correctable(config);
      const row = this.row(config, rows, rowId);
      const before = { ...row };
      Object.assign(row, this.values(config, body, false));
      this.check(config, row, file);
      return { row, before };
    });
  }

  static async removeRow(matterIdOrNumber: string, listId: string, rowId: string, user: AuthenticatedUser) {
    return this.changeList(matterIdOrNumber, listId, user, 'REMOVED', (config, rows) => {
      this.correctable(config);
      const row = this.row(config, rows, rowId);
      rows.splice(rows.indexOf(row), 1);
      return { row: { id: row.id }, before: row };
    });
  }

  /** Whether the list holds money, so that the people who keep the books may write to it. */
  static async isMoneyList(matterIdOrNumber: string, listId: string): Promise<boolean> {
    return Boolean(this.listOf(await readCaseFile(await this.matterId(matterIdOrNumber)), listId).money);
  }

  private static async changeList(
    matterIdOrNumber: string, listId: string, user: AuthenticatedUser, verb: string,
    change: (config: ListConfig, rows: any[], file: CaseFile) => { row: any; before: any }
  ) {
    const matterId = await this.matterId(matterIdOrNumber);
    const config = this.listOf(await readCaseFile(matterId), listId);
    const { row, before, all } = await changeRecords(matterId, async (records, tx) => {
      const file = await readCaseFile(matterId, tx);
      const rows = (records.lists[listId] ||= []);
      const result = change(config, rows, { ...file, facts: { ...file.facts, lists: records.lists } });
      return { ...result, all: this.sorted(config, rows) };
    });
    await this.audit(user, `CASE_LIST_${verb}`, matterId, { list: config.label, before, after: verb === 'REMOVED' ? null : row });
    const columns = config.sync?.(all);
    const file = await readCaseFile(matterId);
    if (columns && Object.keys(columns).length && file.facts.case) await this.saveColumns(file, columns, user);
    await this.recalculate(matterId, user);
    return row;
  }

  private static values(config: ListConfig, body: any, creating: boolean): Record<string, any> {
    const values = readFields(config.fields, body, creating);
    return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v instanceof Date ? v.toISOString().slice(0, 10) : v]));
  }
  private static check(config: ListConfig, row: any, file: CaseFile) {
    const problem = config.check?.(row, file.facts);
    if (problem) throw invalidField(problem[0], problem[1]);
  }
  private static correctable(config: ListConfig) {
    if (config.money) throw new AppError('An entry in a ledger is not changed or removed. Add a credit or a reversal instead.', 409, 'LEDGER_ENTRY_FIXED');
  }
  private static row(config: ListConfig, rows: any[], id: string) {
    const row = rows.find((r) => r.id === id);
    if (!row) throw AppError.notFound(config.label, 'CASE_ROW_NOT_FOUND');
    return row;
  }
  private static sorted(config: ListConfig, rows: any[] = []) {
    return [...rows].sort((a, b) => String(a[config.sort] || '9').localeCompare(String(b[config.sort] || '9')) || String(a.createdAt).localeCompare(String(b.createdAt)));
  }
  private static listOf(file: CaseFile, listId: string): ListConfig {
    const config = file.area.lists.find((l) => l.id === listId);
    if (!config) throw AppError.notFound('Record list', 'CASE_LIST_NOT_FOUND');
    return config;
  }
  private static event(file: CaseFile, eventId: string) {
    const event = file.area.events.find((e) => e.id === eventId);
    if (!event) throw AppError.notFound('Event', 'CASE_EVENT_NOT_FOUND');
    return event;
  }

  /** Writes to the case record the way its own form does, with the same checks, audit entry and document starts. */
  private static async saveColumns(file: CaseFile, values: Record<string, any>, user: AuthenticatedUser) {
    const store = STORES[file.areaId];
    if (!store) return;
    if (!file.facts.case) await store.forEntry(file.matter.id); // names the details that have to be saved first
    await store.save(file.matter.id, values, user);
  }

  private static async matterId(idOrNumber: string): Promise<string> {
    const matter = await prisma.matter.findFirst({ where: { OR: [{ id: idOrNumber }, { matterNumber: idOrNumber }] }, select: { id: true } });
    if (!matter) throw AppError.notFound('Matter', 'MATTER_NOT_FOUND');
    return matter.id;
  }

  private static audit(user: Pick<AuthenticatedUser, 'id' | 'role'>, action: string, matterId: string, details: Record<string, any>) {
    return createAuditLog({ userId: user.id, userRole: user.role, action, resourceType: 'CASE_PATH', resourceId: matterId, details: JSON.parse(JSON.stringify({ matterId, ...details })) });
  }
}

onCaseChanged((matterId, user) =>
  CasePathService.recalculate(matterId, user as any).catch((err) => {
    if (err?.code !== 'NO_CASE_PATH') throw err;
  })
);

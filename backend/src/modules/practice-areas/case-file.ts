/**
 * Where the case path keeps its own records: in the matter's row of matter_overview_panels, next to the panels of the
 * matter page. Also reads everything a case path is worked out from.
 *
 * Closing a matter and the matter service use this file, so it must not import a service.
 */
import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { firmDay } from '../../utils/firm-time.js';
import { databaseUpdateRequired, isMissingStructure } from '../../utils/late-columns.js';
import { AreaConfig, AreaId, AREAS, dayOf, Facts } from './case-path.config.js';

/** One date that was worked out, with its task and the attorney's review. */
export interface StoredDeadline {
  /** What the rule gives. */
  computed: string;
  /** The date that counts: the computed one, or the one an attorney set. */
  due: string;
  from: string;
  previousDue?: string;
  taskId?: string;
  doneOn?: string;
  /** The task was completed here, so it is opened again when the event is taken back. */
  closedTask?: boolean;
  review?: { by: string; byId: string; at: string; note?: string };
}

export interface CaseRecords {
  events: Record<string, { date?: string; detail?: string }>;
  lists: Record<string, any[]>;
  deadlines: Record<string, StoredDeadline>;
}

const parse = (raw: string | null | undefined): any => {
  if (!raw) return {};
  try {
    return JSON.parse(raw) || {};
  } catch {
    throw new AppError('The saved records of this matter cannot be read, so nothing was changed.', 500, 'CASE_FILE_UNREADABLE');
  }
};
const recordsOf = (file: any): CaseRecords => ({ events: {}, lists: {}, deadlines: {}, ...(file.caseRecords || {}) });

/** Changes the row while nobody else can. Returns what was stored. */
export async function changeCaseFile(matterId: string, change: (file: any, tx: any) => any | Promise<any>): Promise<any> {
  if (!(prisma as any).matterOverviewPanels) throw databaseUpdateRequired();
  return prisma.$transaction(
    async (tx: any) => {
      await tx.$queryRaw`SELECT id FROM matters WHERE id = ${matterId} FOR UPDATE`;
      const row = await tx.matterOverviewPanels.findUnique({ where: { matterId } });
      const next = await change(parse(row?.panelsData), tx);
      const panelsData = JSON.stringify(next);
      await tx.matterOverviewPanels.upsert({ where: { matterId }, update: { panelsData }, create: { matterId, panelsData } });
      return next;
    },
    { timeout: 20000, maxWait: 10000 }
  );
}

export async function changeRecords<T>(matterId: string, change: (records: CaseRecords, tx: any) => T | Promise<T>): Promise<T> {
  let result!: T;
  await changeCaseFile(matterId, async (file, tx) => {
    const records = recordsOf(file);
    result = await change(records, tx);
    return { ...file, caseRecords: records };
  });
  return result;
}

export interface CaseFile {
  matter: any;
  areaId: AreaId;
  area: AreaConfig;
  facts: Facts;
  records: CaseRecords;
  /** Nothing at all has been recorded for the practice area. */
  empty: boolean;
}

/** db: the transaction to read in, when there is one. */
export async function readCaseFile(matterId: string, db: any = prisma): Promise<CaseFile> {
  const matter = await db.matter.findUnique({
    where: { id: matterId },
    select: {
      id: true, matterNumber: true, title: true, status: true, practiceAreaId: true, description: true, courtName: true,
      responsibleAttorneyId: true, staffAssignments: { select: { userId: true, assignmentRole: true } },
    },
  });
  if (!matter) throw AppError.notFound('Matter', 'MATTER_NOT_FOUND');
  const areaId = matter.practiceAreaId as AreaId;
  const area = AREAS[areaId];
  if (!area) throw new AppError('This practice area has no case path.', 404, 'NO_CASE_PATH');

  const injury = areaId === 'pa-pi';
  const [details, row, depositions, liens, settlements] = await Promise.all([
    area.model ? db[area.model].findUnique({ where: { matterId }, include: area.include }) : null,
    db.matterOverviewPanels?.findUnique({ where: { matterId } }),
    area.rules.length ? db.calendarEvent.findMany({ where: { matterId, eventType: 'Deposition' }, select: { id: true, title: true, startTime: true } }) : [],
    injury ? db.pILien.findMany({ where: { matterId }, select: { id: true, status: true } }) : [],
    injury
      ? db.pISettlementDisbursement.findMany({ where: { matterId }, select: { id: true, versions: { select: { executionRecord: { select: { id: true } } } } } })
      : [],
  ]);

  const records = recordsOf(parse(row?.panelsData));
  const events: Facts['events'] = {};
  for (const event of area.events) {
    const kept = records.events[event.id];
    const day = event.column ? dayOf(details?.[event.column]) : kept?.date;
    if (day) events[event.id] = { date: day, ...(kept?.detail ? { detail: kept.detail } : {}) };
  }
  const facts: Facts = {
    events,
    lists: records.lists,
    case: details,
    depositions: depositions.map((d: any) => ({ id: d.id, title: d.title, day: firmDay(d.startTime) })),
    liens,
    settlements: settlements.map((s: any) => ({ id: s.id, paid: s.versions.some((v: any) => v.executionRecord) })),
  };
  const empty = !details && !Object.keys(events).length && !Object.values(records.lists).some((l) => l.length) && !liens.length && !settlements.length;
  return { matter, areaId, area, facts, records, empty };
}

/** What the practice area still needs before the matter is closed. Nothing for a matter that never got that far. */
export async function missingForClosing(matterId: string, db: any): Promise<string[]> {
  try {
    const file = await readCaseFile(matterId, db);
    return file.empty ? [] : file.area.closing(file.facts);
  } catch (err: any) {
    if (err?.code === 'NO_CASE_PATH' || isMissingStructure(err)) return [];
    throw err;
  }
}

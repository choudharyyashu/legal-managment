import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { logger } from '../../utils/logger.js';
import { RecordTriggers } from '../documents/events/catalog-record-triggers.js';
import { getScreenedMatterIds } from '../../middleware/matterAccess.js';
import { MatterService } from '../matters/matter.service.js';
import { AuthenticatedUser } from '../auth/auth.types.js';

export const RELATED_PARTY_ROLE_LABELS: Record<string, string> = {
  opposing_party: 'Opposing Party',
  opposing_counsel: 'Opposing Counsel',
  co_counsel: 'Co-Counsel / Local Counsel',
  expert_witness: 'Expert Witness',
  fact_witness: 'Fact Witness',
  judge: 'Presiding Judge / Magistrate',
  insurer: 'Insurance Carrier / Adjuster',
  lienholder: 'Medical / Statutory Lienholder',
  registered_agent: 'Corporate Registered Agent',
  witness: 'Witness',
  other: 'Other Related Party',
};

export interface ConflictMatchEvidence {
  entityType:
    | 'Client'
    | 'Matter'
    | 'Intake'
    | 'RelatedParty'
    | 'PIIncidentParty'
    | 'ImmigrationParty'
    | 'BankruptcyCreditor';
  recordId: string;
  recordCode?: string;
  displayName: string;
  roleOrType: string;
  queriedTerm: string;
  matchedField: string;
  matchedValue: string;
  matterId?: string | null;
  clientId?: string | null;
  intakeId?: string | null;
}

export interface ConflictCategoryStatus {
  category: string;
  /** 'truncated' = more records matched the first filter than were read, so the search is not complete. */
  status: 'searched' | 'skipped_unmigrated' | 'unavailable' | 'truncated';
  scannedCount: number;
}

export interface ConflictScanResult {
  matches: ConflictMatchEvidence[];
  queriedTerms: string[];
  searchedCategories: ConflictCategoryStatus[];
  hasConflicts: boolean;
  /** False when a source could not be read in full. "No matches" then proves nothing. */
  scanComplete: boolean;
  incompleteCategories: string[];
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'inc',
  'llc',
  'llp',
  'corp',
  'ltd',
  'esq',
  'none',
  'n/a',
  'unknown',
  'pending',
  'tbd',
  'none known',
  'not known',
  'not applicable',
]);

export function canonicalizeRoleLabel(roleId: string, providedLabel?: string): string {
  if (providedLabel && providedLabel.trim()) return providedLabel.trim();
  return RELATED_PARTY_ROLE_LABELS[roleId] || 'Related Party';
}

export function isMissingTableError(err: unknown, tableHint?: string): boolean {
  if (!err || typeof err !== 'object') return false;
  const anyErr = err as { code?: string; message?: string; meta?: { table?: string } };
  if (anyErr.code === 'P2021') {
    if (!tableHint) return true;
    const msg = `${anyErr.message || ''} ${anyErr.meta?.table || ''}`.toLowerCase();
    return msg.includes(tableHint.toLowerCase());
  }
  const msg = String(anyErr.message || '').toLowerCase();
  if (msg.includes("doesn't exist") || msg.includes('1146')) {
    return tableHint ? msg.includes(tableHint.toLowerCase()) : true;
  }
  return false;
}

/** Separates what a person wrote in a summary from the questionnaire answers the intake form keeps in the same text. */
export function stripPiMetadataBlock(text: string | null | undefined): {
  cleanSummary: string;
  /** Injury questionnaire. */
  piData: Record<string, any> | null;
  /** Questionnaire of any other practice area: the answers are fields of that area's case record. */
  answers: { practiceAreaId: string; values: Record<string, any> } | null;
} {
  const pi = takeBlock(String(text || ''), PI_TAG);
  const other = takeBlock(pi.text, ANSWERS_TAG);
  const answers = other.data?.practiceAreaId && other.data.values && typeof other.data.values === 'object' ? (other.data as any) : null;
  return { cleanSummary: other.text.trim(), piData: pi.data, answers };
}

function takeBlock(raw: string, tag: string): { text: string; data: Record<string, any> | null } {
  let data: Record<string, any> | null = null;
  for (let start = raw.indexOf(tag); start !== -1; start = raw.indexOf(tag)) {
    const end = findPiBlockEnd(raw, start + tag.length);
    if (end) {
      try {
        const parsed = JSON.parse(raw.slice(end.jsonStart, end.jsonEnd));
        if (parsed && typeof parsed === 'object') data = parsed;
      } catch {
        // Damaged block: removed below so it is never shown as text.
      }
    }
    // The form always writes the block last, so a damaged one runs to the end of the text.
    raw = `${raw.slice(0, start)}${end ? raw.slice(end.blockEnd) : ''}`;
  }
  return { text: raw, data };
}

const PI_TAG = '[PI_INTAKE_DATA:';
const ANSWERS_TAG = '[INTAKE_ANSWERS:';

/** Walks the JSON object (so a ']' or '}' typed inside an answer does not end it early). */
function findPiBlockEnd(
  text: string,
  from: number
): { jsonStart: number; jsonEnd: number; blockEnd: number } | null {
  let i = from;
  while (/\s/.test(text[i] || '')) i++;
  if (text[i] !== '{') return null;
  const jsonStart = i;
  let depth = 0;
  let inString = false;
  for (; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}' && --depth === 0) {
      const jsonEnd = i + 1;
      let j = jsonEnd;
      while (/\s/.test(text[j] || '')) j++;
      return text[j] === ']' ? { jsonStart, jsonEnd, blockEnd: j + 1 } : null;
    }
  }
  return null;
}

const NAME_SUFFIX = /,\s*(inc|llc|l\.l\.c|llp|lp|corp|co|ltd|pc|p\.c|pllc|plc|jr|sr|ii|iii|iv|esq|md|m\.d)\b(\.?)/gi;

/** Splits a typed list of parties without cutting "Pioneer Logistics, Inc." into two names. */
export function splitPartyNames(raw: string | null | undefined): string[] {
  return String(raw || '')
    .replace(/\bn\/a\b/gi, ' ')
    .replace(NAME_SUFFIX, ' $1$2')
    .split(/[,;\n/|]+/)
    .map((piece) => piece.trim())
    .filter((piece) => {
      const name = piece.replace(/\([^)]*\)/g, ' ').trim();
      return name.length >= 2 && !STOP_WORDS.has(name.toLowerCase().replace(/\.$/, ''));
    });
}

export function parsePartyTokens(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const pieces = splitPartyNames(raw)
    .flatMap((piece) => piece.split(/\bvs\.?(?=\s)|\bv\.?(?=\s)/i))
    .map((s) => s.trim())
    .filter(Boolean);

  const tokens = new Set<string>();
  for (const piece of pieces) {
    const stripped = piece.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    for (const candidate of [piece, stripped]) {
      const normalized = candidate.trim();
      if (normalized.length >= 2 && !STOP_WORDS.has(normalized.toLowerCase())) {
        tokens.add(normalized);
      }
    }
  }
  return Array.from(tokens);
}

/** Digits of a phone number, without an extension or the leading US country code. */
function digitsOnly(val: string | null | undefined): string {
  const digits = String(val || '')
    .replace(/(?:ext\.?|extension|x)\s*\d+\s*$/i, '')
    .replace(/\D+/g, '');
  return digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
}

const SCAN_PAGE = 500;
const SCAN_MAX_ROWS = 20000;

/** Reads every candidate row in pages; marks the result when the ceiling is reached. */
function readAllRows(delegate: any): any {
  if (!delegate?.findMany) return delegate;
  return {
    findMany: async (args: any) => {
      const rows: any[] & { truncated?: boolean } = [];
      for (let skip = 0; ; skip += SCAN_PAGE) {
        const page = await delegate.findMany({ ...args, orderBy: { id: 'asc' }, skip, take: SCAN_PAGE });
        rows.push(...page);
        if (page.length < SCAN_PAGE) return rows;
        if (rows.length >= SCAN_MAX_ROWS) {
          rows.truncated = true;
          return rows;
        }
      }
    },
  };
}

function buildSearchTerms(input: {
  rawQuery?: string;
  additionalStrings?: Array<string | null | undefined>;
  emails?: Array<string | null | undefined>;
  phones?: Array<string | null | undefined>;
}): { textTerms: string[]; emailTerms: string[]; phoneDigits: string[] } {
  const textSet = new Set<string>();
  const emailSet = new Set<string>();
  const phoneSet = new Set<string>();

  const collectText = (val?: string | null) => {
    if (!val) return;
    for (const token of parsePartyTokens(val)) {
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(token)) {
        emailSet.add(token.toLowerCase());
      } else {
        textSet.add(token);
      }
    }
  };

  collectText(input.rawQuery);
  for (const s of input.additionalStrings || []) collectText(s);

  for (const em of input.emails || []) {
    const clean = String(em || '').trim().toLowerCase();
    if (clean.length >= 3) emailSet.add(clean);
  }

  for (const ph of input.phones || []) {
    const digits = digitsOnly(ph);
    if (digits.length >= 7) phoneSet.add(digits);
  }

  if (input.rawQuery) {
    const rawDigits = digitsOnly(input.rawQuery);
    if (rawDigits.length >= 7) phoneSet.add(rawDigits);
  }

  return {
    textTerms: Array.from(textSet),
    emailTerms: Array.from(emailSet),
    phoneDigits: Array.from(phoneSet),
  };
}

function matchFields(
  fields: Array<{ field: string; value: string | null | undefined; isPhone?: boolean }>,
  terms: { textTerms: string[]; emailTerms: string[]; phoneDigits: string[] }
): { queriedTerm: string; matchedField: string; matchedValue: string } | null {
  for (const { field, value, isPhone } of fields) {
    if (!value) continue;
    const rawVal = String(value).trim();
    if (!rawVal) continue;
    const lowerVal = rawVal.toLowerCase();

    for (const email of terms.emailTerms) {
      if (lowerVal === email || lowerVal.includes(email)) {
        return { queriedTerm: email, matchedField: field, matchedValue: rawVal };
      }
    }

    if (isPhone) {
      const valDigits = digitsOnly(rawVal);
      if (valDigits.length >= 7) {
        for (const qDigits of terms.phoneDigits) {
          if (valDigits === qDigits || valDigits.includes(qDigits) || qDigits.includes(valDigits)) {
            return { queriedTerm: qDigits, matchedField: field, matchedValue: rawVal };
          }
        }
      }
    }

    for (const term of terms.textTerms) {
      const lowerTerm = term.toLowerCase();
      if (lowerTerm.length < 2) continue;
      if (lowerVal.includes(lowerTerm)) {
        return { queriedTerm: term, matchedField: field, matchedValue: rawVal };
      }
    }
  }
  return null;
}

export class RelatedPartyService {
  static async scanConflicts(
    options: {
      rawQuery?: string;
      names?: Array<string | null | undefined>;
      emails?: Array<string | null | undefined>;
      phones?: Array<string | null | undefined>;
      excludeIntakeId?: string;
      excludeClientId?: string;
      excludeMatterId?: string;
      /** The intake's own client and matter records, which would otherwise match themselves. */
      ownClientIds?: string[];
      ownMatterIds?: string[];
    },
    currentUser?: AuthenticatedUser
  ): Promise<ConflictScanResult> {
    const terms = buildSearchTerms({
      rawQuery: options.rawQuery,
      additionalStrings: options.names,
      emails: options.emails,
      phones: options.phones,
    });

    const queriedTerms = Array.from(
      new Set([...terms.textTerms, ...terms.emailTerms, ...terms.phoneDigits])
    );

    if (queriedTerms.length === 0) {
      return {
        matches: [],
        queriedTerms: [],
        searchedCategories: [],
        hasConflicts: false,
        scanComplete: false,
        incompleteCategories: [],
      };
    }

    const matches: ConflictMatchEvidence[] = [];
    const seenKeys = new Set<string>();
    const searchedCategories: ConflictCategoryStatus[] = [];

    const ownClients = new Set(options.ownClientIds || []);
    const ownMatters = new Set(options.ownMatterIds || []);
    const screenedMatterSet = new Set(
      currentUser ? await getScreenedMatterIds(currentUser).catch(() => []) : []
    );

    const addMatch = (m: ConflictMatchEvidence) => {
      if (m.entityType === 'Client' && ownClients.has(m.recordId)) return;
      if (m.entityType !== 'Client' && m.matterId && ownMatters.has(m.matterId)) return;
      let sanitized = m;
      if (m.matterId && screenedMatterSet.has(m.matterId)) {
        sanitized = {
          entityType: 'Matter',
          recordId: `screened-${m.entityType.toLowerCase()}`,
          displayName: 'Confidential / Ethical-Wall Screened Matter',
          roleOrType: 'Ethical Wall Conflict Hit (Utah RPC 1.10)',
          queriedTerm: m.queriedTerm,
          matchedField: 'redacted',
          matchedValue: '[Redacted — Escalate conflict check to Managing Partner]',
          matterId: null,
          clientId: null,
          intakeId: null,
        };
      }
      const key = `${sanitized.entityType}:${sanitized.recordId}:${sanitized.matchedField}:${sanitized.matchedValue.toLowerCase()}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        matches.push(sanitized);
      }
    };

    const validTextTerms = terms.textTerms.filter((t) => t.trim().length >= 2);
    const hasMatchableTerms =
      validTextTerms.length > 0 || terms.emailTerms.length > 0 || terms.phoneDigits.length > 0;

    const orFiltersFor = (columns: string[], phoneCols: string[] = []) => {
      const or: Array<Record<string, unknown>> = [];
      for (const t of [...validTextTerms, ...terms.emailTerms]) {
        for (const col of columns) {
          or.push({ [col]: { contains: t } });
        }
      }
      for (const ph of terms.phoneDigits) {
        const tail = ph.slice(-4);
        for (const pCol of phoneCols) {
          or.push({ [pCol]: { contains: tail } });
        }
      }
      return or;
    };

    type CategoryScanResult = {
      category?: ConflictCategoryStatus;
      found: ConflictMatchEvidence[];
    };

    const runCategoryScan = async (
      category: string,
      delegate: any,
      queryFn: () => Promise<any[]>,
      extractFn: (rows: any[]) => ConflictMatchEvidence[],
      mapErrorStatus?: (err: unknown) => ConflictCategoryStatus['status']
    ): Promise<CategoryScanResult> => {
      if (!delegate?.findMany) {
        return { found: [] };
      }
      if (!hasMatchableTerms) {
        return {
          category: { category, status: 'searched', scannedCount: 0 },
          found: [],
        };
      }
      try {
        const rows = await queryFn();
        return {
          category: {
            category,
            status: (rows as any).truncated ? 'truncated' : 'searched',
            scannedCount: rows.length,
          },
          found: extractFn(rows),
        };
      } catch (err) {
        logger.error(`Conflict search could not read ${category}`, { error: String(err) });
        return {
          category: {
            category,
            status: mapErrorStatus ? mapErrorStatus(err) : 'unavailable',
            scannedCount: 0,
          },
          found: [],
        };
      }
    };

    const clientDelegate = readAllRows((prisma as any).client);
    const matterDelegate = readAllRows((prisma as any).matter);
    const intakeDelegate = readAllRows((prisma as any).intake);
    const rpDelegate = readAllRows((prisma as any).relatedParty);
    const piPartyDelegate = readAllRows((prisma as any).incidentParty);
    const immPartyDelegate = readAllRows((prisma as any).immigrationParty);
    const bkCredDelegate = readAllRows((prisma as any).bankruptcyCreditor);

    // Scan all 7 entity sources concurrently to avoid compounding network latency
    const categoryResults = await Promise.all([
      // 1. Clients
      runCategoryScan(
        'Clients',
        clientDelegate,
        () => {
          const clientOr = orFiltersFor(['name', 'email', 'primaryContact', 'notes'], ['phone']);
          return clientDelegate.findMany({
            where: {
              ...(options.excludeClientId ? { id: { not: options.excludeClientId } } : {}),
              ...(clientOr.length ? { OR: clientOr } : {}),
            },
            select: {
              id: true,
              clientNumber: true,
              name: true,
              email: true,
              phone: true,
              primaryContact: true,
              status: true,
              notes: true,
            },
          });
        },
        (clients) => {
          const found: ConflictMatchEvidence[] = [];
          for (const c of clients) {
            if (options.excludeClientId && c.id === options.excludeClientId) continue;
            const hit = matchFields(
              [
                { field: 'name', value: c.name },
                { field: 'email', value: c.email },
                { field: 'primaryContact', value: c.primaryContact },
                { field: 'phone', value: c.phone, isPhone: true },
                { field: 'notes', value: c.notes },
              ],
              terms
            );
            if (hit) {
              found.push({
                entityType: 'Client',
                recordId: c.id,
                recordCode: c.clientNumber,
                displayName: c.name,
                roleOrType: `Existing Client (${c.status || 'Active'})`,
                clientId: c.id,
                ...hit,
              });
            }
          }
          return found;
        }
      ),

      // 2. Matters
      runCategoryScan(
        'Matters',
        matterDelegate,
        () => {
          const matterOr = orFiltersFor(['title', 'description', 'matterNumber']);
          return matterDelegate.findMany({
            where: {
              ...(options.excludeMatterId ? { id: { not: options.excludeMatterId } } : {}),
              ...(matterOr.length ? { OR: matterOr } : {}),
            },
            select: {
              id: true,
              matterNumber: true,
              title: true,
              description: true,
              clientId: true,
              status: true,
            },
          });
        },
        (matters) => {
          const found: ConflictMatchEvidence[] = [];
          for (const m of matters) {
            if (options.excludeMatterId && m.id === options.excludeMatterId) continue;
            const hit = matchFields(
              [
                { field: 'title', value: m.title },
                { field: 'description', value: m.description },
              ],
              terms
            );
            if (hit) {
              found.push({
                entityType: 'Matter',
                recordId: m.id,
                recordCode: m.matterNumber,
                displayName: m.title,
                roleOrType: `Legal Matter (${m.status || 'Active'})`,
                matterId: m.id,
                clientId: m.clientId,
                ...hit,
              });
            }
          }
          return found;
        }
      ),

      // 3. Intakes (former & prospective intakes, opposing parties)
      runCategoryScan(
        'Intakes',
        intakeDelegate,
        () => {
          const intakeOr = orFiltersFor(
            ['prospectiveClient', 'contactPerson', 'email', 'adverseParties'],
            ['phone']
          );
          return intakeDelegate.findMany({
            where: {
              ...(options.excludeIntakeId ? { id: { not: options.excludeIntakeId } } : {}),
              ...(intakeOr.length ? { OR: intakeOr } : {}),
            },
            select: {
              id: true,
              intakeNumber: true,
              prospectiveClient: true,
              contactPerson: true,
              email: true,
              phone: true,
              adverseParties: true,
              conflictStatus: true,
              convertedMatterId: true,
            },
          });
        },
        (intakes) => {
          const found: ConflictMatchEvidence[] = [];
          for (const i of intakes) {
            if (options.excludeIntakeId && i.id === options.excludeIntakeId) continue;
            const hit = matchFields(
              [
                { field: 'prospectiveClient', value: i.prospectiveClient },
                { field: 'adverseParties', value: i.adverseParties },
                { field: 'contactPerson', value: i.contactPerson },
                { field: 'email', value: i.email },
                { field: 'phone', value: i.phone, isPhone: true },
              ],
              terms
            );
            if (hit) {
              found.push({
                entityType: 'Intake',
                recordId: i.id,
                recordCode: i.intakeNumber,
                displayName: i.prospectiveClient,
                roleOrType: `Prospective / Prior Intake (${i.conflictStatus || 'Intake'})`,
                intakeId: i.id,
                matterId: i.convertedMatterId || null,
                ...hit,
              });
            }
          }
          return found;
        }
      ),

      // 4. Related Parties (table may be pending migration on live DB)
      runCategoryScan(
        'RelatedParties',
        rpDelegate,
        () => {
          const rpOr = orFiltersFor(
            ['name', 'aliases', 'firmName', 'contactPerson', 'email'],
            ['phone']
          );
          return rpDelegate.findMany({
            where: rpOr.length ? { OR: rpOr } : undefined,
            select: {
              id: true,
              name: true,
              aliases: true,
              roleId: true,
              roleLabel: true,
              firmName: true,
              contactPerson: true,
              email: true,
              phone: true,
              matterId: true,
              clientId: true,
              intakeId: true,
            },
          });
        },
        (relatedParties) => {
          const found: ConflictMatchEvidence[] = [];
          for (const rp of relatedParties) {
            if (options.excludeIntakeId && rp.intakeId === options.excludeIntakeId) continue;
            if (options.excludeMatterId && rp.matterId === options.excludeMatterId) continue;
            const hit = matchFields(
              [
                { field: 'name', value: rp.name },
                { field: 'aliases', value: rp.aliases },
                { field: 'firmName', value: rp.firmName },
                { field: 'contactPerson', value: rp.contactPerson },
                { field: 'email', value: rp.email },
                { field: 'phone', value: rp.phone, isPhone: true },
              ],
              terms
            );
            if (hit) {
              found.push({
                entityType: 'RelatedParty',
                recordId: rp.id,
                displayName: rp.name,
                roleOrType: `Related Party: ${rp.roleLabel || rp.roleId}`,
                matterId: rp.matterId,
                clientId: rp.clientId,
                intakeId: rp.intakeId,
                ...hit,
              });
            }
          }
          return found;
        },
        (err) => (isMissingTableError(err, 'related_parties') ? 'skipped_unmigrated' : 'unavailable')
      ),

      // 5. Personal Injury Incident Parties
      runCategoryScan(
        'PIIncidentParties',
        piPartyDelegate,
        () => {
          const piOr = orFiltersFor(['fullName', 'insuranceCarrier'], ['phone']);
          return piPartyDelegate.findMany({
            where: piOr.length ? { OR: piOr } : undefined,
            select: {
              id: true,
              fullName: true,
              partyType: true,
              phone: true,
              insuranceCarrier: true,
              incident: { select: { matterId: true } },
            },
          });
        },
        (piParties) => {
          const found: ConflictMatchEvidence[] = [];
          for (const pip of piParties) {
            if (options.excludeMatterId && pip.incident?.matterId === options.excludeMatterId) continue;
            const hit = matchFields(
              [
                { field: 'fullName', value: pip.fullName },
                { field: 'insuranceCarrier', value: pip.insuranceCarrier },
                { field: 'phone', value: pip.phone, isPhone: true },
              ],
              terms
            );
            if (hit) {
              found.push({
                entityType: 'PIIncidentParty',
                recordId: pip.id,
                displayName: pip.fullName,
                roleOrType: `PI Incident Party (${pip.partyType})`,
                matterId: pip.incident?.matterId || null,
                ...hit,
              });
            }
          }
          return found;
        }
      ),

      // 6. Immigration Parties
      runCategoryScan(
        'ImmigrationParties',
        immPartyDelegate,
        () => {
          const immOr = orFiltersFor(['name', 'email'], ['phone']);
          return immPartyDelegate.findMany({
            where: immOr.length ? { OR: immOr } : undefined,
            select: {
              id: true,
              name: true,
              relationshipRole: true,
              email: true,
              phone: true,
              immigrationCase: { select: { matterId: true } },
            },
          });
        },
        (immParties) => {
          const found: ConflictMatchEvidence[] = [];
          for (const imp of immParties) {
            if (options.excludeMatterId && imp.immigrationCase?.matterId === options.excludeMatterId) continue;
            const hit = matchFields(
              [
                { field: 'name', value: imp.name },
                { field: 'email', value: imp.email },
                { field: 'phone', value: imp.phone, isPhone: true },
              ],
              terms
            );
            if (hit) {
              found.push({
                entityType: 'ImmigrationParty',
                recordId: imp.id,
                displayName: imp.name,
                roleOrType: `Immigration Party (${imp.relationshipRole})`,
                matterId: imp.immigrationCase?.matterId || null,
                ...hit,
              });
            }
          }
          return found;
        }
      ),

      // 7. Bankruptcy Creditors
      runCategoryScan(
        'BankruptcyCreditors',
        bkCredDelegate,
        () => {
          const bkOr = orFiltersFor(['creditorName']);
          return bkCredDelegate.findMany({
            where: bkOr.length ? { OR: bkOr } : undefined,
            select: {
              id: true,
              creditorName: true,
              claimType: true,
              bankruptcyCase: { select: { matterId: true } },
            },
          });
        },
        (creditors) => {
          const found: ConflictMatchEvidence[] = [];
          for (const cr of creditors) {
            if (options.excludeMatterId && cr.bankruptcyCase?.matterId === options.excludeMatterId) continue;
            const hit = matchFields([{ field: 'creditorName', value: cr.creditorName }], terms);
            if (hit) {
              found.push({
                entityType: 'BankruptcyCreditor',
                recordId: cr.id,
                displayName: cr.creditorName,
                roleOrType: `Bankruptcy Creditor (${cr.claimType})`,
                matterId: cr.bankruptcyCase?.matterId || null,
                ...hit,
              });
            }
          }
          return found;
        }
      ),
    ]);

    for (const res of categoryResults) {
      if (res.category) searchedCategories.push(res.category);
      for (const m of res.found) addMatch(m);
    }

    const notRead = searchedCategories.filter((c) => c.status === 'unavailable' || c.status === 'truncated');
    return {
      matches,
      queriedTerms,
      searchedCategories,
      hasConflicts: matches.length > 0,
      scanComplete: notRead.length === 0,
      incompleteCategories: notRead.map((c) => c.category),
    };
  }

  private static async assertMatterAccess(
    matterId: string,
    user?: { userId?: string; id?: string; role?: string; email?: string; name?: string }
  ) {
    const matter = await prisma.matter.findUnique({
      where: { id: matterId },
      include: { staffAssignments: true },
    });
    if (!matter) {
      throw AppError.notFound('Matter');
    }
    const uid = user?.userId || user?.id;
    if (uid && user?.role) {
      const authorized = MatterService.isUserAuthorizedForMatter(matter, {
        id: uid,
        userCode: '',
        email: user.email || '',
        role: user.role,
        permissions: [],
      });
      if (!authorized) {
        throw AppError.forbidden('Ethical Wall active: Access to this matter is restricted.');
      }
    }
    return matter;
  }

  static async listRelatedParties(
    filters: {
      matterId?: string;
      clientId?: string;
      intakeId?: string;
      roleId?: string;
      search?: string;
    },
    user?: { userId?: string; id?: string; role?: string }
  ): Promise<{ parties: any[]; migrationPending: boolean }> {
    if (filters.matterId) {
      await this.assertMatterAccess(filters.matterId, user);
    }

    const delegate = (prisma as any).relatedParty;
    if (!delegate?.findMany) {
      return { parties: [], migrationPending: true };
    }

    const where: Record<string, unknown> = {};
    if (filters.matterId) where.matterId = filters.matterId;
    if (filters.clientId) where.clientId = filters.clientId;
    if (filters.intakeId) where.intakeId = filters.intakeId;
    if (filters.roleId && filters.roleId !== 'ALL') where.roleId = filters.roleId;
    if (filters.search) {
      where.OR = [
        { name: { contains: filters.search } },
        { aliases: { contains: filters.search } },
        { firmName: { contains: filters.search } },
        { contactPerson: { contains: filters.search } },
        { email: { contains: filters.search } },
      ];
    }

    try {
      const rows = await delegate.findMany({
        where,
        include: {
          matter: {
            select: {
              id: true,
              matterNumber: true,
              title: true,
              description: true,
              responsibleAttorneyId: true,
              staffAssignments: { select: { userId: true } },
            },
          },
          client: { select: { id: true, clientNumber: true, name: true } },
        },
        orderBy: [{ createdAt: 'desc' }],
      });

      const uid = user?.userId || user?.id;
      const role = user?.role;
      const filtered = rows.filter((r: any) => {
        if (!r.matter || !uid || !role) return true;
        return MatterService.isUserAuthorizedForMatter(r.matter, {
          id: uid,
          userCode: '',
          email: '',
          role,
          permissions: [],
        });
      });

      return {
        parties: filtered.map((r: any) => ({
          id: r.id,
          matterId: r.matterId,
          matterTitle: r.matter?.title || null,
          matterNumber: r.matter?.matterNumber || null,
          clientId: r.clientId,
          clientName: r.client?.name || null,
          intakeId: r.intakeId,
          name: r.name,
          aliases: r.aliases,
          roleId: r.roleId,
          roleLabel: r.roleLabel,
          firmName: r.firmName,
          contactPerson: r.contactPerson,
          email: r.email,
          phone: r.phone,
          address: r.address,
          serviceType: r.serviceType,
          notes: r.notes,
          createdByUserId: r.createdByUserId,
          createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : r.createdAt,
          updatedAt: r.updatedAt instanceof Date ? r.updatedAt.toISOString() : r.updatedAt,
        })),
        migrationPending: false,
      };
    } catch (err) {
      if (isMissingTableError(err, 'related_parties')) {
        return { parties: [], migrationPending: true };
      }
      throw err;
    }
  }

  static async createRelatedParty(
    data: any,
    context: {
      userId: string;
      userName: string;
      userRole: string;
      ipAddress?: string;
      userAgent?: string;
    }
  ) {
    let resolvedClientId = data.clientId || null;
    if (data.matterId) {
      const matter = await this.assertMatterAccess(data.matterId, {
        userId: context.userId,
        role: context.userRole,
      });
      if (!resolvedClientId) {
        resolvedClientId = matter.clientId;
      }
    } else if (resolvedClientId) {
      const client = await prisma.client.findUnique({ where: { id: resolvedClientId } });
      if (!client) throw AppError.notFound('Client');
    }

    const delegate = (prisma as any).relatedParty;
    if (!delegate?.create) {
      throw new AppError(
        "Related Parties storage is unavailable because database table 'related_parties' has not been migrated yet.",
        503,
        'MIGRATION_PENDING'
      );
    }

    const roleLabel = canonicalizeRoleLabel(data.roleId, data.roleLabel);
    try {
      const created = await delegate.create({
        data: {
          matterId: data.matterId || null,
          clientId: resolvedClientId,
          intakeId: data.intakeId || null,
          name: data.name,
          aliases: data.aliases || null,
          roleId: data.roleId || 'opposing_party',
          roleLabel,
          firmName: data.firmName || null,
          contactPerson: data.contactPerson || null,
          email: data.email || null,
          phone: data.phone || null,
          address: data.address || null,
          serviceType: data.serviceType || null,
          notes: data.notes || null,
          createdByUserId: context.userId,
        },
        include: {
          matter: { select: { id: true, matterNumber: true, title: true } },
          client: { select: { id: true, clientNumber: true, name: true } },
        },
      });

      await createAuditLog({
        userId: context.userId,
        userName: context.userName,
        userRole: context.userRole,
        action: 'CREATE',
        resourceType: 'RELATED_PARTY',
        resourceId: created.id,
        details: {
          matterId: created.matterId,
          clientId: created.clientId,
          name: created.name,
          roleId: created.roleId,
        },
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      });

      RecordTriggers.saved('relatedParty', { matterId: created.matterId, before: null, after: created }, { id: context.userId, role: context.userRole });
      return {
        ...created,
        matterTitle: created.matter?.title || null,
        matterNumber: created.matter?.matterNumber || null,
        clientName: created.client?.name || null,
      };
    } catch (err) {
      if (isMissingTableError(err, 'related_parties')) {
        throw new AppError(
          "Cannot persist related party because database table 'related_parties' has not been created yet. Please approve and apply the pending migration SQL.",
          503,
          'MIGRATION_PENDING'
        );
      }
      throw err;
    }
  }

  static async updateRelatedParty(
    id: string,
    data: any,
    context: {
      userId: string;
      userName: string;
      userRole: string;
      ipAddress?: string;
      userAgent?: string;
    }
  ) {
    const delegate = (prisma as any).relatedParty;
    if (!delegate?.findUnique || !delegate?.update) {
      throw new AppError(
        "Database table 'related_parties' requires pending migration before updates can be saved.",
        503,
        'MIGRATION_PENDING'
      );
    }

    try {
      const existing = await delegate.findUnique({ where: { id } });
      if (!existing) throw AppError.notFound('Related party');
      if (existing.matterId) {
        await this.assertMatterAccess(existing.matterId, {
          userId: context.userId,
          role: context.userRole,
        });
      }

      const nextRoleId = data.roleId || existing.roleId;
      const roleLabel =
        data.roleId || data.roleLabel
          ? canonicalizeRoleLabel(nextRoleId, data.roleLabel)
          : existing.roleLabel;

      const updated = await delegate.update({
        where: { id },
        data: {
          ...(data.matterId !== undefined ? { matterId: data.matterId } : {}),
          ...(data.clientId !== undefined ? { clientId: data.clientId } : {}),
          ...(data.intakeId !== undefined ? { intakeId: data.intakeId } : {}),
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.aliases !== undefined ? { aliases: data.aliases } : {}),
          ...(data.roleId !== undefined ? { roleId: nextRoleId } : {}),
          roleLabel,
          ...(data.firmName !== undefined ? { firmName: data.firmName } : {}),
          ...(data.contactPerson !== undefined ? { contactPerson: data.contactPerson } : {}),
          ...(data.email !== undefined ? { email: data.email || null } : {}),
          ...(data.phone !== undefined ? { phone: data.phone } : {}),
          ...(data.address !== undefined ? { address: data.address } : {}),
          ...(data.serviceType !== undefined ? { serviceType: data.serviceType } : {}),
          ...(data.notes !== undefined ? { notes: data.notes } : {}),
        },
        include: {
          matter: { select: { id: true, matterNumber: true, title: true } },
          client: { select: { id: true, clientNumber: true, name: true } },
        },
      });

      await createAuditLog({
        userId: context.userId,
        userName: context.userName,
        userRole: context.userRole,
        action: 'UPDATE',
        resourceType: 'RELATED_PARTY',
        resourceId: id,
        details: { name: updated.name, roleId: updated.roleId },
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      });

      RecordTriggers.saved('relatedParty', { matterId: updated.matterId, before: existing, after: updated }, { id: context.userId, role: context.userRole });
      return {
        ...updated,
        matterTitle: updated.matter?.title || null,
        matterNumber: updated.matter?.matterNumber || null,
        clientName: updated.client?.name || null,
      };
    } catch (err) {
      if (isMissingTableError(err, 'related_parties')) {
        throw new AppError(
          "Cannot update related party because database table 'related_parties' has not been created yet.",
          503,
          'MIGRATION_PENDING'
        );
      }
      throw err;
    }
  }

  static async deleteRelatedParty(
    id: string,
    context: {
      userId: string;
      userName: string;
      userRole: string;
      ipAddress?: string;
      userAgent?: string;
    }
  ) {
    const delegate = (prisma as any).relatedParty;
    if (!delegate?.findUnique || !delegate?.delete) {
      throw new AppError(
        "Database table 'related_parties' requires pending migration before deletion.",
        503,
        'MIGRATION_PENDING'
      );
    }

    try {
      const existing = await delegate.findUnique({ where: { id } });
      if (!existing) throw AppError.notFound('Related party');
      if (existing.matterId) {
        await this.assertMatterAccess(existing.matterId, {
          userId: context.userId,
          role: context.userRole,
        });
      }

      await delegate.delete({ where: { id } });

      await createAuditLog({
        userId: context.userId,
        userName: context.userName,
        userRole: context.userRole,
        action: 'DELETE',
        resourceType: 'RELATED_PARTY',
        resourceId: id,
        details: { name: existing.name, matterId: existing.matterId },
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      });

      return { deleted: true, id };
    } catch (err) {
      if (isMissingTableError(err, 'related_parties')) {
        throw new AppError(
          "Cannot delete related party because database table 'related_parties' has not been created yet.",
          503,
          'MIGRATION_PENDING'
        );
      }
      throw err;
    }
  }

  /**
   * Automatically links opposing parties & insurers from intake conversion to related_parties when table exists.
   * Non-blocking when migration is pending so intake-to-matter conversion is never broken.
   */
  static async seedFromIntakeConversion(params: {
    intake: {
      id: string;
      intakeNumber?: string;
      adverseParties?: string | null;
      matterSummary?: string | null;
    };
    clientId: string;
    matterId: string;
    userId: string;
    tx?: any;
  }): Promise<void> {
    const delegate = ((params.tx ?? prisma) as any).relatedParty;
    if (!delegate?.create || !delegate?.findMany) return;

    try {
      const existing = await delegate.findMany({ where: { matterId: params.matterId } });
      const existingNames = new Set(existing.map((e: any) => String(e.name || '').toLowerCase().trim()));
      const candidates: Array<{
        name: string;
        roleId: string;
        roleLabel: string;
        notes?: string;
        firmName?: string;
        contactPerson?: string;
        email?: string;
        phone?: string;
      }> = [];

      const { piData } = stripPiMetadataBlock(params.intake.matterSummary);

      const typedParties = [
        ...splitPartyNames(params.intake.adverseParties),
        ...splitPartyNames(piData?.opposingParties),
      ];
      for (const rawPiece of typedParties) {
        const cleaned = rawPiece.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
        const lowerFull = rawPiece.toLowerCase();
        const isInsurer = lowerFull.includes('insur') || lowerFull.includes('adjuster') || lowerFull.includes('geico') || lowerFull.includes('state farm') || lowerFull.includes('progressive') || lowerFull.includes('allstate') || lowerFull.includes('travelers');
        candidates.push({
          name: cleaned,
          roleId: isInsurer ? 'insurer' : 'opposing_party',
          roleLabel: isInsurer ? RELATED_PARTY_ROLE_LABELS.insurer : RELATED_PARTY_ROLE_LABELS.opposing_party,
          notes: `Imported from Intake ${params.intake.intakeNumber || params.intake.id}${rawPiece !== cleaned ? ` (${rawPiece.trim()})` : ''}`,
        });
      }

      // The intake form stores the carrier as insuranceCompany; atFaultInsurer is the older key.
      const insurer = String(piData?.insuranceCompany || piData?.atFaultInsurer || '').trim();
      if (insurer) {
        candidates.unshift({
          name: insurer,
          roleId: 'insurer',
          roleLabel: RELATED_PARTY_ROLE_LABELS.insurer,
          contactPerson: String(piData?.adjusterName || '').trim() || undefined,
          phone: String(piData?.adjusterPhone || '').trim() || undefined,
          email: String(piData?.adjusterEmail || '').trim() || undefined,
          notes: `At-fault liability insurer imported from PI intake ${params.intake.intakeNumber || params.intake.id}`,
        });
      }

      for (const item of candidates) {
        if (!item.name || existingNames.has(item.name.toLowerCase())) continue;
        existingNames.add(item.name.toLowerCase());
        await delegate.create({
          data: {
            matterId: params.matterId,
            clientId: params.clientId,
            intakeId: params.intake.id,
            name: item.name,
            roleId: item.roleId,
            roleLabel: item.roleLabel,
            contactPerson: item.contactPerson || null,
            phone: item.phone || null,
            email: item.email || null,
            notes: item.notes || null,
            createdByUserId: params.userId,
          },
        });
      }
    } catch (err) {
      // Only a missing table may be skipped; any other failure must reach the caller.
      if (!isMissingTableError(err, 'related_parties')) throw err;
    }
  }
}

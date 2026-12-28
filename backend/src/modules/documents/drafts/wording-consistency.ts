/**
 * Compares wording that a person typed with the facts on the matter record.
 *
 * Wording is free text, so nothing fills it in from the record: a letter could print the right accident date in its
 * claim section and another one in its body. A statement is only reported when the sentence plainly says what it is
 * about ("the October 15, 2026 collision", "claim number X"). Any other date, name or number is left alone.
 */
export interface MatterFacts {
  incidentDates: string[]; // YYYY-MM-DD
  clientNames: string[];
  insuredNames: string[];
  claimNumbers: string[];
  policyNumbers: string[];
  matterNumbers: string[];
  settlementAmounts: number[];
}

export interface WordingConflict {
  kind: 'INCIDENT_DATE' | 'CLIENT_NAME' | 'INSURED_NAME' | 'CLAIM_NUMBER' | 'POLICY_NUMBER' | 'MATTER_NUMBER' | 'SETTLEMENT_AMOUNT' | 'UNFILLED_PLACEHOLDER';
  label: string;
  found: string;
  expected: string;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const DATE = `(?:${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH},?\\s+\\d{4}|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}/\\d{1,2}/\\d{4})`;
const EVENT = '(?:accident|collision|crash|wreck|incident|loss)';
/** Words that show the date belongs to something else: "treated on July 21, 2026 after the accident". */
const OTHER_EVENT =
  /\b(?:after|since|following|before|until|from|because|regarding|about|concerning|relating|arising|for|to|and|treat\w*|visit\w*|saw|seen|sign\w*|filed|sent|receiv\w*|report\w*|letter|surgery|hospital\w*|admitted|deposition|hearing)\b/i;
const OTHER_ACCIDENT = /\b(?:prior|previous|earlier|subsequent|later|unrelated|another|different|other)\b[^.;]{0,40}$/i;

export function toIsoDay(text: string): string | null {
  const t = text.trim().toLowerCase();
  let y = 0, m = 0, d = 0;
  let hit = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (hit) [y, m, d] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  else if ((hit = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t))) [m, d, y] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  else {
    const name = /[a-z]{3,}/.exec(t.replace(/\d+(?:st|nd|rd|th)/g, (x) => x.replace(/\D/g, '')))?.[0] || '';
    m = MONTHS.findIndex((x) => x.startsWith(name.slice(0, 3))) + 1;
    const numbers = t.match(/\d+/g) || [];
    d = Number(numbers[0]);
    y = Number(numbers[1]);
  }
  const at = new Date(Date.UTC(y, m - 1, d));
  if (!m || at.getUTCMonth() !== m - 1 || at.getUTCDate() !== d) return null;
  return at.toISOString().slice(0, 10);
}

const longDay = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const code = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const usd = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

/** "Ms. Zylber" and "Elena M. Zylber" are Elena Zylber; "Maria Lopez" is not. */
function sameName(found: string, known: string): boolean {
  const drop = /^(?:mr|mrs|ms|dr|the|llc|inc|corp|co|company|ltd|lp|llp|pllc|jr|sr|ii|iii)$/;
  const words = (s: string) => plain(s).split(' ').filter((w) => w.length > 1 && !drop.test(w));
  const [a, b] = [words(found), words(known)];
  if (!a.length || !b.length) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.every((w) => long.includes(w));
}

function statedIncidentDates(sentence: string): string[] {
  const found: string[] = [];
  const add = (date: string, between: string, before: string) => {
    if (!OTHER_EVENT.test(between) && !OTHER_ACCIDENT.test(before)) found.push(date);
  };
  // "the October 15, 2026 motor vehicle collision"
  for (const m of sentence.matchAll(new RegExp(`(${DATE}),?((?:\\s+[\\w'/-]+){0,5}?)\\s+${EVENT}\\b`, 'gi'))) {
    add(m[1], m[2], sentence.slice(0, m.index));
  }
  // "the collision that occurred in Salt Lake City on or about October 15, 2026"
  for (const m of sentence.matchAll(new RegExp(`\\b${EVENT}\\b((?:,?\\s+[\\w'-]+){0,10}?)\\s+(?:on|of|about|dated)\\s+(${DATE})`, 'gi'))) {
    add(m[2], m[1], sentence.slice(0, m.index));
  }
  // "Date of accident: October 15, 2026"
  for (const m of sentence.matchAll(new RegExp(`\\bdate\\s+of\\s+(?:the\\s+)?(?:${EVENT}|injury)\\s*(?::|is|was)?\\s*(${DATE})`, 'gi'))) add(m[1], '', '');
  // "injured on October 15, 2026"
  for (const m of sentence.matchAll(new RegExp(`\\binjured\\s+on\\s+(?:or\\s+about\\s+)?(${DATE})`, 'gi'))) {
    add(m[1], '', sentence.slice(0, m.index));
  }
  return [...new Set(found)];
}

const NAME = "([A-Z][\\w.'’&-]*(?:\\s+(?:[A-Z][\\w.'’-]*|&|of|de|la|van|von))*)";

export function findWordingConflicts(text: string, facts: MatterFacts): WordingConflict[] {
  const conflicts: WordingConflict[] = [];
  const add = (c: WordingConflict) => {
    if (!conflicts.some((x) => x.kind === c.kind && x.found === c.found)) conflicts.push(c);
  };
  // "Oct. 15" and "No. 12" do not end a sentence.
  const sentences = String(text || '').split(/\r?\n|(?<=[a-z0-9)]{3}[.!?])\s+(?=[A-Z])/);

  for (const sentence of sentences) {
    if (facts.incidentDates.length) {
      for (const date of statedIncidentDates(sentence)) {
        const day = toIsoDay(date);
        if (day && facts.incidentDates.includes(day)) continue;
        add({ kind: 'INCIDENT_DATE', label: 'Accident date', found: date, expected: facts.incidentDates.map(longDay).join(' or ') });
      }
    }
    if (facts.clientNames.length) {
      const re = new RegExp(`\\b(?:[Ff]irm|[Ww]e|[Oo]ffice|Bludworth|[Uu]ndersigned|LLC|PLLC|P\\.C\\.)\\s+(?:now\\s+|currently\\s+)?(?:represents?|has been retained by|have been retained by)\\s+${NAME}`, 'g');
      for (const m of sentence.matchAll(re)) {
        if (!facts.clientNames.some((n) => sameName(m[1], n))) {
          add({ kind: 'CLIENT_NAME', label: 'Client name', found: m[1], expected: facts.clientNames[0] });
        }
      }
    }
    if (facts.insuredNames.length) {
      for (const m of sentence.matchAll(new RegExp(`\\b[Yy]our insured(?:,|:| is)?\\s+${NAME}`, 'g'))) {
        if (!facts.insuredNames.some((n) => sameName(m[1], n))) {
          add({ kind: 'INSURED_NAME', label: 'Insured', found: m[1], expected: facts.insuredNames.join(' or ') });
        }
      }
    }
    for (const [kind, label, word, known] of [
      ['CLAIM_NUMBER', 'Claim number', 'claim', facts.claimNumbers],
      ['POLICY_NUMBER', 'Policy number', 'policy', facts.policyNumbers],
    ] as const) {
      if (!known.length) continue;
      const re = new RegExp(`\\b${word}\\s*(?:number|no\\.?|#)\\s*(?::|is)?\\s*#?((?=[\\w-]*\\d)[A-Za-z0-9][\\w-]{3,})`, 'gi');
      for (const m of sentence.matchAll(re)) {
        if (!known.some((k) => code(k) === code(m[1]))) add({ kind, label, found: m[1], expected: known.join(' or ') });
      }
    }
    if (facts.matterNumbers.length) {
      for (const m of sentence.matchAll(/\b\d{2}-[A-Z]{2,6}-\d{4}\b/g)) {
        if (/\b(?:related|companion|other)\b[^.;]{0,30}$/i.test(sentence.slice(0, m.index))) continue;
        if (!facts.matterNumbers.includes(m[0])) {
          add({ kind: 'MATTER_NUMBER', label: 'Matter number', found: m[0], expected: facts.matterNumbers[0] });
        }
      }
    }
    if (facts.settlementAmounts.length) {
      for (const m of sentence.matchAll(/\b(?:gross settlement|settlement amount|settled for|settlement of|settlement in the amount of)(?:\s+(?:of|is|was))?\s*:?\s*\$\s?([\d,]+(?:\.\d{2})?)/gi)) {
        const amount = Number(m[1].replace(/,/g, ''));
        if (!facts.settlementAmounts.some((a) => Math.abs(a - amount) < 0.01)) {
          add({ kind: 'SETTLEMENT_AMOUNT', label: 'Settlement amount', found: usd(amount), expected: facts.settlementAmounts.map(usd).join(' or ') });
        }
      }
    }
    for (const m of sentence.matchAll(/\{\{[^{}]*\}\}|\[(?:insert|enter|client|name|date|amount|address|claim number|your)\b[^\]]{0,60}\]|\blorem ipsum\b/gi)) {
      add({ kind: 'UNFILLED_PLACEHOLDER', label: 'Unfilled placeholder', found: m[0], expected: 'the actual text' });
    }
  }
  return conflicts;
}

/** Everything a person typed for a draft: the wording by section, then the other free text. */
export function typedTexts(inputs: Record<string, any> | undefined): Array<{ key: string; isWording: boolean; text: string }> {
  const texts: Array<{ key: string; isWording: boolean; text: string }> = [];
  for (const [key, value] of Object.entries(inputs || {})) {
    if (key === 'approvedWording' && value && typeof value === 'object') {
      for (const [section, text] of Object.entries(value)) {
        if (typeof text === 'string' && text.trim()) texts.push({ key: section, isWording: true, text });
      }
    } else if (typeof value === 'string' && /\s/.test(value.trim())) {
      texts.push({ key, isWording: key === 'approvedWording', text: value });
    }
  }
  return texts;
}

/** An accident date typed for the draft is printed instead of the record's, so it must be the same day. */
export function typedIncidentDateConflict(inputs: Record<string, any> | undefined, facts: MatterFacts): WordingConflict | null {
  if (!facts.incidentDates.length) return null;
  for (const key of ['accident_date', 'incident_date', 'Incident.accidentDate', 'Incident.AccidentDate', 'accidentDate']) {
    const typed = inputs?.[key];
    if (!typed) continue;
    const day = toIsoDay(typed instanceof Date ? typed.toISOString() : String(typed));
    if (!day || !facts.incidentDates.includes(day)) {
      return { kind: 'INCIDENT_DATE', label: 'Accident date', found: String(typed), expected: facts.incidentDates.map(longDay).join(' or ') };
    }
  }
  return null;
}

const list = (values: any[]): string[] => [...new Set(values.map((v) => String(v ?? '').trim()).filter(Boolean))];

/** The facts as they stand on the record. What was typed into the draft is not a fact. */
export function matterFacts(matter: any): MatterFacts {
  const policies = matter?.insurancePolicies || [];
  return {
    incidentDates: list(
      (matter?.incidents || []).map((i: any) =>
        i?.incidentDate && !Number.isNaN(new Date(i.incidentDate).getTime()) ? new Date(i.incidentDate).toISOString().slice(0, 10) : ''
      )
    ),
    clientNames: list([matter?.client?.name]),
    insuredNames: list(policies.map((p: any) => p?.insuredName)),
    claimNumbers: list([...policies, ...(matter?.demandPackages || [])].map((p: any) => p?.claimNumber)),
    policyNumbers: list(policies.map((p: any) => p?.policyNumber)),
    matterNumbers: list([matter?.matterNumber]),
    settlementAmounts: (matter?.settlementDisbursements || [])
      .flatMap((s: any) => s?.versions || [])
      .map((v: any) => Number(v?.grossSettlementAmount))
      .filter((n: number) => Number.isFinite(n) && n > 0),
  };
}

export const describeConflict = (c: WordingConflict): string =>
  c.kind === 'UNFILLED_PLACEHOLDER'
    ? `the text still has "${c.found}" in it`
    : `${c.label}: the text says ${c.found}, but the matter record says ${c.expected}`;

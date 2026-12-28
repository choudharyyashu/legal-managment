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
  demandAmounts?: number[];
  deathDates?: string[]; // YYYY-MM-DD
  decedentNames?: string[];
  caseNumbers?: string[];
}

export interface WordingConflict {
  kind: 'INCIDENT_DATE' | 'CLIENT_NAME' | 'INSURED_NAME' | 'CLAIM_NUMBER' | 'POLICY_NUMBER' | 'MATTER_NUMBER' | 'SETTLEMENT_AMOUNT' | 'DEMAND_AMOUNT' | 'DATE_OF_DEATH' | 'DECEDENT_NAME' | 'CASE_NUMBER' | 'TYPED_FACT' | 'UNFILLED_PLACEHOLDER';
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

/** "in the related case no. 12" is another record, so it need not agree with this one. */
const OTHER_RECORD = /\b(?:related|companion|other|another|prior|previous|separate)\b[^.;]{0,30}$/i;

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
    if (facts.demandAmounts?.length) {
      for (const m of sentence.matchAll(/\bdemand(?:ed|s|ing)?(?:\s+(?:amount|payment))?(?:\s*:|(?:\s+(?:is|was))?(?:\s+(?:of|for))?)\s*(?:the\s+(?:amount|sum)\s+of\s+)?\$\s?([\d,]+(?:\.\d{2})?)/gi)) {
        const amount = Number(m[1].replace(/,/g, ''));
        if (/\b(?:prior|previous|earlier|first|initial|original)\b[^.;]{0,30}$/i.test(sentence.slice(0, m.index))) continue;
        if (!facts.demandAmounts.some((a) => Math.abs(a - amount) < 0.01)) {
          add({ kind: 'DEMAND_AMOUNT', label: 'Demand amount', found: usd(amount), expected: facts.demandAmounts.map(usd).join(' or ') });
        }
      }
    }
    if (facts.deathDates?.length) {
      const re = new RegExp(`(?:\\bdate\\s+of\\s+death\\s*(?::|is|was)?|\\b(?:decedent|deceased)\\b[^.;]{0,40}?\\b(?:died|passed\\s+away)\\s+on(?:\\s+or\\s+about)?)\\s*(${DATE})`, 'gi');
      for (const m of sentence.matchAll(re)) {
        const day = toIsoDay(m[1]);
        if (day && facts.deathDates.includes(day)) continue;
        add({ kind: 'DATE_OF_DEATH', label: 'Date of death', found: m[1], expected: facts.deathDates.map(longDay).join(' or ') });
      }
    }
    if (facts.decedentNames?.length) {
      for (const m of sentence.matchAll(new RegExp(`\\b[Ee](?:state|STATE)\\s+(?:of|OF)\\s+${NAME}`, 'g'))) {
        if (OTHER_RECORD.test(sentence.slice(0, m.index)) || facts.decedentNames.some((n) => sameName(m[1], n))) continue;
        add({ kind: 'DECEDENT_NAME', label: 'Decedent', found: m[1], expected: facts.decedentNames.join(' or ') });
      }
    }
    if (facts.caseNumbers?.length) {
      for (const m of sentence.matchAll(/\b(?:case|docket)\s*(?:number|no\.?|#)\s*(?::|is)?\s*#?((?=[\w-]*\d)[A-Za-z0-9][\w:-]{2,})/gi)) {
        if (OTHER_RECORD.test(sentence.slice(0, m.index)) || facts.caseNumbers.some((k) => code(k) === code(m[1]))) continue;
        add({ kind: 'CASE_NUMBER', label: 'Case number', found: m[1], expected: facts.caseNumbers.join(' or ') });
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

type RecordFact = { label: string; keys: string[]; type?: 'date' | 'amount'; read: (m: any) => any[] };
const each = (rows: any, field: string): any[] => (Array.isArray(rows) ? rows : rows ? [rows] : []).map((r) => r?.[field]);
const caseNumbersOf = (m: any): any[] => [
  m?.caseDocketNumber, m?.litigationCase?.caseDocketNumber, m?.bankruptcyCase?.caseNumber, m?.criminalCase?.caseDocketNumber,
  m?.familyLawCase?.courtDocketNumber, m?.probateCase?.courtCaseNumber, m?.appealsCase?.appellateDocketNumber, m?.appealsCase?.lowerCourtDocketNumber,
];

/**
 * Facts a matter record holds that can also be typed for a draft, where the typed value is what gets printed. `keys`
 * are the input names without case or punctuation: claim_number, claimNumber and Insurance.claimNumber are the same.
 */
const RECORD_FACTS: RecordFact[] = [
  { label: 'Insurance company', keys: ['insurancecompany', 'insuranceinsurancecompany', 'insurancecarriername', 'carriername'], read: (m) => each(m?.insurancePolicies, 'insuranceCompany') },
  { label: 'Insured', keys: ['insuredname', 'insuranceinsuredname'], read: (m) => each(m?.insurancePolicies, 'insuredName') },
  { label: 'Claim number', keys: ['claimnumber', 'insuranceclaimnumber', 'demandclaimnumber'], read: (m) => [...each(m?.insurancePolicies, 'claimNumber'), ...each(m?.demandPackages, 'claimNumber')] },
  { label: 'Policy number', keys: ['policynumber', 'insurancepolicynumber'], read: (m) => each(m?.insurancePolicies, 'policyNumber') },
  { label: 'Adjuster', keys: ['adjustername', 'insuranceadjustername'], read: (m) => each(m?.insurancePolicies, 'adjusterName') },
  { label: 'Provider', keys: ['providername', 'medicalprovidername', 'medicalproviderprovidername'], read: (m) => each(m?.medicalProviders, 'providerName') },
  { label: 'Provider address', keys: ['facilityaddress', 'provideraddress', 'medicalprovideraddress', 'medicalproviderfacilityaddress'], read: (m) => each(m?.medicalProviders, 'facilityAddress') },
  { label: 'Police report number', keys: ['reportnumber', 'incidentreportnumber'], read: (m) => each(m?.incidents, 'reportNumber') },
  { label: 'Demand amount', keys: ['demandamount', 'demandedamount', 'demanddemandedamount'], type: 'amount', read: (m) => each(m?.demandPackages, 'demandedAmount') },
  { label: 'Demand recipient', keys: ['recipientcarrier', 'demandrecipientcarrier'], read: (m) => [...each(m?.demandPackages, 'recipientCarrier'), ...each(m?.insurancePolicies, 'insuranceCompany')] },
  { label: 'Response deadline', keys: ['deadlinedate', 'demanddeadlinedate'], type: 'date', read: (m) => each(m?.demandPackages, 'deadlineDate') },
  { label: 'Employer', keys: ['employername', 'wagelossemployername'], read: (m) => each(m?.wageLossRecords, 'employerName') },
  { label: 'Lienholder', keys: ['lienholder', 'lienholdername'], read: (m) => each(m?.liens, 'lienholderName') },
  { label: 'Trustee', keys: ['trusteename', 'bankruptcytrusteename'], read: (m) => each(m?.bankruptcyCase, 'trusteeName') },
  { label: 'Chapter', keys: ['chapter', 'bankruptcychapter'], read: (m) => each(m?.bankruptcyCase, 'chapter') },
  { label: 'Meeting of creditors', keys: ['meeting341date', 'bankruptcymeeting341date'], type: 'date', read: (m) => each(m?.bankruptcyCase, 'meeting341Date') },
  { label: 'Monthly income', keys: ['monthlygrossincome', 'bankruptcymonthlygrossincome'], type: 'amount', read: (m) => each(m?.bankruptcyCase, 'monthlyGrossIncome') },
  { label: 'Category', keys: ['visacategory', 'immigrationvisacategory'], read: (m) => each(m?.immigrationCase, 'visaCategory') },
  { label: 'Beneficiary', keys: ['beneficiaryname', 'immigrationbeneficiaryname'], read: (m) => each(m?.immigrationCase, 'beneficiaryName') },
  { label: 'Decedent', keys: ['decedentname', 'probatedecedentname'], read: (m) => each(m?.probateCase, 'decedentName') },
  { label: 'Date of death', keys: ['dateofdeath', 'probatedateofdeath'], type: 'date', read: (m) => each(m?.probateCase, 'dateOfDeath') },
  { label: 'Personal representative', keys: ['personalrepname', 'probatepersonalrepname'], read: (m) => each(m?.probateCase, 'personalRepName') },
  { label: 'Defendant', keys: ['defendantname', 'criminaldefendantname'], read: (m) => each(m?.criminalCase, 'defendantName') },
  { label: 'Prosecutor', keys: ['prosecutingagency', 'criminalprosecutingagency'], read: (m) => each(m?.criminalCase, 'prosecutingAgency') },
  { label: 'Custody arrangement', keys: ['custodyarrangement', 'familylawcustodyarrangement'], read: (m) => each(m?.familyLawCase, 'custodyArrangement') },
  { label: 'Appellate court', keys: ['appellatecourt', 'appealsappellatecourt'], read: (m) => each(m?.appealsCase, 'appellateCourt') },
  { label: 'Opening brief deadline', keys: ['openingbriefdeadline', 'appealsopeningbriefdeadline'], type: 'date', read: (m) => each(m?.appealsCase, 'openingBriefDeadline') },
  { label: 'Tenant', keys: ['tenantname', 'evictionstenantname'], read: (m) => each(m?.evictionsCase, 'tenantName') },
  { label: 'Landlord', keys: ['landlordname', 'evictionslandlordname'], read: (m) => [...each(m?.evictionsCase, 'landlordName'), ...(m?.evictionsCase ? [m?.client?.name] : [])] },
  { label: 'Property', keys: ['propertyaddress', 'evictionspropertyaddress'], read: (m) => each(m?.evictionsCase, 'propertyAddress') },
  { label: 'Monthly rent', keys: ['monthlyrent', 'evictionsmonthlyrent'], type: 'amount', read: (m) => each(m?.evictionsCase, 'monthlyRent') },
  { label: 'Case number', keys: ['casenumber', 'casedocketnumber', 'docketnumber', 'courtdocketnumber', 'courtcasedocketnumber', 'bankruptcycasenumber', 'familylawcourtdocketnumber', 'criminalcasedocketnumber'], read: caseNumbersOf },
];
const FACT_BY_KEY = new Map(RECORD_FACTS.flatMap((f) => f.keys.map((k) => [k, f] as const)));
const isoOf = (v: any): string | null => (v instanceof Date ? v.toISOString().slice(0, 10) : toIsoDay(String(v)));
const numberOf = (v: any): number => Number(String(v).replace(/[$,\s]/g, ''));

/** Facts typed for a draft that differ from the ones the matter record holds. A fact the record lacks may be typed. */
export function typedFactConflicts(inputs: Record<string, any> | undefined, matter: any): Array<WordingConflict & { key: string }> {
  const out: Array<WordingConflict & { key: string }> = [];
  for (const [key, typed] of Object.entries(inputs || {})) {
    if (typed === null || typed === undefined || typeof typed === 'object' || !String(typed).trim()) continue;
    const fact = FACT_BY_KEY.get(code(key));
    if (!fact) continue;
    const known = fact.read(matter).filter((v) => v !== null && v !== undefined && String(v).trim() !== '');
    if (!known.length) continue;
    const agrees = known.some((v) =>
      fact.type === 'date' ? isoOf(typed) === isoOf(v) : fact.type === 'amount' ? Math.abs(numberOf(typed) - numberOf(v)) < 0.01 : plain(String(typed)) === plain(String(v))
    );
    if (agrees) continue;
    const show = (v: any) => (fact.type === 'date' ? longDay(isoOf(v) || '') : fact.type === 'amount' ? usd(numberOf(v)) : String(v));
    const found = fact.type === 'amount' && Number.isFinite(numberOf(typed)) ? usd(numberOf(typed)) : String(typed);
    if (!out.some((c) => c.label === fact.label && c.found === found)) {
      out.push({ key, kind: 'TYPED_FACT', label: fact.label, found, expected: [...new Set(known.map(show))].join(' or ') });
    }
  }
  return out;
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
    demandAmounts: (matter?.demandPackages || []).map((d: any) => Number(d?.demandedAmount)).filter((n: number) => Number.isFinite(n) && n > 0),
    deathDates: list([matter?.probateCase?.dateOfDeath].map((d) => (d ? isoOf(d) : ''))),
    decedentNames: list([matter?.probateCase?.decedentName]),
    caseNumbers: list(caseNumbersOf(matter)),
  };
}

export const describeConflict = (c: WordingConflict): string =>
  c.kind === 'UNFILLED_PLACEHOLDER'
    ? `the text still has "${c.found}" in it`
    : `${c.label}: the text says ${c.found}, but the matter record says ${c.expected}`;

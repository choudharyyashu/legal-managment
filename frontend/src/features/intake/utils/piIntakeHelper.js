/**
 * HEUGLY & BLUDWORTH Legal Practice Management
 * Personal Injury Intake Questionnaire Serialization & Parsing Helper
 */

export const EMPTY_PI_DATA = {
  accidentDate: '',
  accidentType: 'Motor Vehicle Collision',
  accidentLocation: '',
  incidentDescription: '',
  injuredClient: '',
  relevantParticipants: '',
  opposingParties: '',
  knownInjuries: '',
  treatingProviders: '',
  medicalFacilities: '',
  insuranceCompany: '',
  insuredName: '',
  claimNumber: '',
  policyNumber: '',
  adjusterName: '',
  adjusterPhone: '',
  adjusterEmail: '',
  knownEvidence: '',
  outstandingInformation: '',
  additionalNotes: '',
};

function findPiBlockBounds(text = '', tag = 'PI_INTAKE_DATA') {
  if (!text || typeof text !== 'string') return null;
  const startMatch = text.match(new RegExp(`\\[${tag}:\\s*`));
  if (!startMatch) return null;
  const startIdx = startMatch.index;
  const jsonStart = text.indexOf('{', startIdx + startMatch[0].length);
  if (jsonStart === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = jsonStart; i < text.length; i += 1) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        const closeBracket = text.indexOf(']', i + 1);
        const endIdx = closeBracket !== -1 ? closeBracket + 1 : i + 1;
        return { startIdx, endIdx, jsonText: text.slice(jsonStart, i + 1) };
      }
    }
  }
  return null;
}

function stripAllPiBlocks(text = '', tag = 'PI_INTAKE_DATA') {
  let out = String(text || '');
  let bounds = findPiBlockBounds(out, tag);
  while (bounds) {
    out = `${out.slice(0, bounds.startIdx)}${out.slice(bounds.endIdx)}`.trim();
    bounds = findPiBlockBounds(out, tag);
  }
  return out.trim();
}

/** The lines the questionnaire adds to the summary. An answer that is not known yet is left out. */
function questionnaireLines(piData = {}) {
  const sections = [];
  if (piData.accidentDate || piData.accidentType || piData.accidentLocation) {
    sections.push(
      `Incident: ${piData.accidentType || 'Accident'}${piData.accidentDate ? ` on ${piData.accidentDate}` : ''}${piData.accidentLocation ? ` at ${piData.accidentLocation}` : ''}.`
    );
  }
  if (piData.incidentDescription) {
    sections.push(`Details: ${piData.incidentDescription}`);
  }
  if (piData.opposingParties) {
    sections.push(`Opposing / Adverse Parties: ${piData.opposingParties}`);
  }
  if (piData.knownInjuries || piData.treatingProviders) {
    sections.push(`Injuries & Treatment: ${piData.knownInjuries || 'Injuries reported'}. Treating: ${piData.treatingProviders || 'Pending records'}`);
  }
  if (piData.insuranceCompany || piData.claimNumber) {
    sections.push(`Adverse Insurance: ${piData.insuranceCompany || 'Unknown Carrier'} (Claim #: ${piData.claimNumber || 'Pending'}, Adjuster: ${piData.adjusterName || 'Not Assigned'})`);
  }
  return sections;
}

/** The summary as staff typed it, without the questionnaire's lines, so that editing an intake does not repeat them. */
export function getTypedMatterSummary(matterSummary = '') {
  const piData = parsePIIntakeData(matterSummary);
  const added = questionnaireLines(piData);
  const earlier = `Incident: ${piData.accidentType || 'Accident'} on ${piData.accidentDate || 'Unknown Date'} at ${piData.accidentLocation || 'Unknown Location'}.`;
  return getCleanMatterSummary(matterSummary)
    .split('\n\n')
    .filter((part) => part !== earlier && !added.includes(part))
    .join('\n\n')
    .trim();
}

export function serializePIIntakeData(piData = {}, userSummary = '') {
  const cleanSummary = stripAllPiBlocks(userSummary);

  // Create human-readable summary
  const summaryParts = [];
  if (cleanSummary) {
    summaryParts.push(cleanSummary);
  }

  const sections = questionnaireLines(piData);
  const humanReadable = summaryParts.concat(sections).join('\n\n');
  const metadataTag = `\n\n[PI_INTAKE_DATA: ${JSON.stringify(piData)}]`;

  return (humanReadable + metadataTag).trim();
}

export function parsePIIntakeData(matterSummary = '') {
  const bounds = findPiBlockBounds(matterSummary);
  if (bounds?.jsonText) {
    try {
      const parsed = JSON.parse(bounds.jsonText);
      return { ...EMPTY_PI_DATA, ...parsed };
    } catch (e) {
      console.warn('Failed to parse embedded PI intake JSON:', e);
    }
  }

  return { ...EMPTY_PI_DATA };
}

export function getCleanMatterSummary(matterSummary = '') {
  return stripAllPiBlocks(stripAllPiBlocks(matterSummary), 'INTAKE_ANSWERS');
}

/** Adds the answers of a practice area's questionnaire to the summary. The server copies them to the case record. */
export function serializeIntakeAnswers(practiceAreaId, fields, values, userSummary = '') {
  const filled = fields
    .map((f) => [f, String(values[f.name] ?? '').trim()])
    .filter(([, text]) => text !== '')
    .map(([f, text]) => [f.name, ['true', 'false'].includes(text) ? text === 'true' : ['money', 'number'].includes(f.type) ? Number(text) : text]);
  const summary = getCleanMatterSummary(userSummary);
  if (filled.length === 0) return summary;
  return `${summary}\n\n[INTAKE_ANSWERS: ${JSON.stringify({ practiceAreaId, values: Object.fromEntries(filled) })}]`.trim();
}

/** { practiceAreaId, values } with every value as text for the form, or null. */
export function parseIntakeAnswers(matterSummary = '') {
  try {
    const parsed = JSON.parse(findPiBlockBounds(matterSummary, 'INTAKE_ANSWERS')?.jsonText || 'null');
    if (!parsed?.values) return null;
    return { practiceAreaId: parsed.practiceAreaId, values: Object.fromEntries(Object.entries(parsed.values).map(([k, v]) => [k, String(v)])) };
  } catch {
    return null;
  }
}

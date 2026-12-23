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

function findPiBlockBounds(text = '') {
  if (!text || typeof text !== 'string') return null;
  const startMatch = text.match(/\[PI_INTAKE_DATA:\s*/);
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

function stripAllPiBlocks(text = '') {
  let out = String(text || '');
  let bounds = findPiBlockBounds(out);
  while (bounds) {
    out = `${out.slice(0, bounds.startIdx)}${out.slice(bounds.endIdx)}`.trim();
    bounds = findPiBlockBounds(out);
  }
  return out.trim();
}

export function serializePIIntakeData(piData = {}, userSummary = '') {
  const cleanSummary = stripAllPiBlocks(userSummary);

  // Create human-readable summary
  const summaryParts = [];
  if (cleanSummary) {
    summaryParts.push(cleanSummary);
  }

  const sections = [];
  if (piData.accidentDate || piData.accidentType || piData.accidentLocation) {
    sections.push(`Incident: ${piData.accidentType || 'Accident'} on ${piData.accidentDate || 'Unknown Date'} at ${piData.accidentLocation || 'Unknown Location'}.`);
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
  return stripAllPiBlocks(matterSummary);
}

/**
 * A matter converted from an injury intake carries a sentence written at intake:
 * "Incident: Motor Vehicle Collision on Unknown Date at Unknown Location."
 * The incident record is filled in or corrected later, so the sentence is rebuilt from that record when it is read.
 */
import { prisma } from '../config/database.js';

const SENTENCE = /^Incident: (.+?) on (?:Unknown Date|\d{4}-\d{2}-\d{2}|[A-Z][a-z]+ \d{1,2}, \d{4})(?: at .+)?\.$/gm;
const has = (text: string | null | undefined) => Boolean(text && text.search(SENTENCE) >= 0);

export interface IncidentFacts {
  incidentDate: Date | null;
  incidentLocation: string | null;
  accidentType: string | null;
}

export function describeIncident(description: string, incident: IncidentFacts | null | undefined): string {
  return description.replace(SENTENCE, (written, type: string) => {
    // Without a record the intake's own answers stand; only the "Unknown" words go.
    if (!incident) return written.replace(' on Unknown Date', '').replace(' at Unknown Location', '');
    const date = incident.incidentDate?.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    const place = incident.incidentLocation?.trim().replace(/\.+$/, '');
    return `Incident: ${incident.accidentType?.trim() || type}${date ? ` on ${date}` : ''}${place ? ` at ${place}` : ''}.`;
  });
}

/** The same matters, with the incident sentence of each description taken from its incident record. */
export async function withCurrentIncident<T extends { id: string; description?: string | null }>(matters: T[]): Promise<T[]> {
  const ids = matters.filter((m) => has(m.description)).map((m) => m.id);
  if (ids.length === 0) return matters;
  const incidents = await prisma.incident.findMany({
    where: { matterId: { in: ids } },
    orderBy: { createdAt: 'asc' },
    select: { matterId: true, incidentDate: true, incidentLocation: true, accidentType: true },
  });
  const latest = new Map(incidents.map((i) => [i.matterId, i]));
  return matters.map((m) => (has(m.description) ? { ...m, description: describeIncident(m.description!, latest.get(m.id)) } : m));
}

const text = (v: unknown) => String(v || '').trim().toLowerCase();
const digits = (v: unknown) => String(v || '').replace(/\D+/g, '').slice(-10);

/** The person of an intake and a client record are the same only when name, email and phone all agree. */
export function isSamePerson(
  intake: { prospectiveClient: string; email: string | null; phone: string | null },
  person: { name: string; email: string | null; phone: string | null }
): boolean {
  return text(intake.prospectiveClient) === text(person.name) && text(intake.email) === text(person.email) && digits(intake.phone) === digits(person.phone);
}

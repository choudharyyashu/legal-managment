/**
 * Lets the case path know that a record it counts from has changed. This file imports nothing of the modules, so any
 * of them can use it.
 */
import { logger } from '../../utils/logger.js';

type Actor = { id: string; role: string; [key: string]: any };
let listener: ((matterId: string, user: Actor) => Promise<unknown>) | null = null;

export const onCaseChanged = (run: NonNullable<typeof listener>): void => {
  listener = run;
};

/** The save itself is done by now, so a problem here is logged and never undoes it. */
export async function caseChanged(matterId: string | null | undefined, user: Actor): Promise<void> {
  if (!matterId || !listener) return;
  try {
    await listener(matterId, user);
  } catch (err) {
    logger.error('The dates of the case path were not worked out again', { matterId, error: String(err) });
  }
}

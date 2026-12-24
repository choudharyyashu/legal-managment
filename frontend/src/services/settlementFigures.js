import { piService } from './piService';
import { expenseService } from './expenseService';

const PARTS = ['saved settlement', 'liens', 'case expenses'];

/**
 * Reads what a settlement is calculated from: [settlements, liens, expenses].
 * Throws when any part cannot be read. A missing part counted as zero would overstate the client's net proceeds.
 */
export async function loadSettlementFigures(matterId) {
  const results = await Promise.allSettled([
    piService.getSettlements(matterId),
    piService.getLiens(matterId),
    expenseService.getExpenses({ matterId }),
  ]);

  const failed = results
    .map((r, i) => (r.status === 'rejected' ? { part: PARTS[i], denied: r.reason?.status === 403 } : null))
    .filter(Boolean);
  if (failed.length > 0) {
    const denied = failed.filter((f) => f.denied).map((f) => f.part);
    const unread = failed.filter((f) => !f.denied).map((f) => f.part);
    const reasons = [
      denied.length > 0 && `your role does not have access to this matter's ${denied.join(' and ')}`,
      unread.length > 0 && `the ${unread.join(' and ')} could not be loaded`,
    ].filter(Boolean);
    throw new Error(`The settlement cannot be calculated: ${reasons.join(', and ')}.`);
  }

  return results.map((r) => r.value);
}

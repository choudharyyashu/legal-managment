/**
 * Saving records that take the next number of a series (TRU-26-0012, PAY-26-00031 ...).
 *
 * The next number comes from a count, so two people saving at the same moment work out the same one and the unique
 * index refuses the second. On one server the writes of a series are done one after the other. When another server took
 * the number, or MySQL chose the write as a deadlock victim, it is done again.
 */
export type NumberSeries = 'money' | 'matter' | 'client' | 'intake' | 'time-entry' | 'expense' | 'vendor-bill' | 'record-request';

const queues = new Map<NumberSeries, Promise<unknown>>();
const NUMBER_TAKEN = /ledger_?code|matter_?id|payment_?reference|invoice_?number|matter_?number|client_?number|intake_?number|journal_?number|entry_?code|expense_?code|bill_?code|request_?code/i;

function canRepeat(err: any): boolean {
  if (err?.code === 'P2034') return true;
  if (err?.code === 'P2010') return /1213|deadlock/i.test(String(err.message));
  return err?.code === 'P2002' && NUMBER_TAKEN.test(`${JSON.stringify(err.meta ?? '')} ${err.message}`);
}

/**
 * `work` must take the number and save in one go, and leave nothing behind when it fails (one insert or one transaction).
 * Never call this inside work that is itself queued for the same series: it would wait for itself.
 */
export function numberedWrite<T>(series: NumberSeries, work: () => Promise<T>): Promise<T> {
  const attempt = async (left: number): Promise<T> => {
    try {
      return await work();
    } catch (err: any) {
      if (!canRepeat(err) || left <= 0) throw err;
      await new Promise((done) => setTimeout(done, 20 + Math.random() * 80));
      return attempt(left - 1);
    }
  };
  const run = (queues.get(series) ?? Promise.resolve()).then(() => attempt(5));
  queues.set(series, run.catch(() => undefined));
  return run;
}

/**
 * Days shown and offered on the screens must be the same day in Utah as in the record. No database is used.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const SRC = resolve(process.cwd(), '../frontend/src');
const RealDate = Date;

/** Runs `check` with the computer's clock at `moment` in `zone`. */
function at(zone: string, moment: string, check: () => void) {
  process.env.TZ = zone;
  const now = new RealDate(moment).getTime();
  globalThis.Date = class extends RealDate {
    constructor(...args: any[]) {
      super(...((args.length ? args : [now]) as [any]));
    }
    static now() {
      return now;
    }
  } as DateConstructor;
  try {
    check();
  } finally {
    globalThis.Date = RealDate;
  }
}

async function main() {
  const d = await import(pathToFileURL(join(SRC, 'utils/formatDate.js')).href);

  for (const zone of ['America/Denver', 'Asia/Kolkata', 'UTC', 'Pacific/Auckland']) {
    at(zone, '2027-02-02T18:00:00Z', () => {
      for (const saved of ['2027-02-02', '2027-02-02T00:00:00.000Z', '2027-02-02T00:00:00Z']) {
        assert.equal(d.formatDate(saved, { short: true }), 'Feb 2, 2027', `${zone} ${saved}`);
        assert.equal(d.formatDate(saved), 'February 2, 2027');
        assert.equal(d.localDay(saved), '2027-02-02');
      }
      assert.equal(d.toLocalDate('2027-01-01').getMonth(), 0, 'an invoice of January 1 counts in January');
      assert.equal(d.formatDate('not a date'), 'not a date');
      assert.equal(d.formatDate(''), '—');
    });
  }

  // 6:30 in the evening of December 31 in Utah is already January 1 in UTC.
  at('America/Denver', '2027-01-01T01:30:00Z', () => {
    assert.equal(d.localDay(), '2026-12-31', 'a form offers the day it is in Utah');
    assert.equal(d.dayFromToday(30), '2027-01-30');
    assert.equal(d.formatRelativeDays('2026-12-31'), 'Due today');
    assert.equal(d.formatRelativeDays('2027-01-01'), 'Due tomorrow');
    assert.equal(d.formatRelativeDays('2026-12-30'), '1d overdue');
    assert.equal(d.formatDate('2027-01-01T01:30:00.000Z', { short: true }), 'Dec 31, 2026', 'a moment keeps its local day');
  });
  // Clocks change on March 14, 2027.
  at('America/Denver', '2027-03-13T18:00:00Z', () => {
    assert.equal(d.dayFromToday(2), '2027-03-15');
    assert.equal(d.daysUntil('2027-03-15'), 2);
  });

  const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((f) => /\.jsx?$/.test(f));
  const wrong = files.filter((f) => /new Date\(\)\.toISOString\(\)\.(split|slice)\(/.test(readFileSync(join(SRC, f), 'utf8')));
  assert.deepEqual(wrong, [], 'these files take "today" from UTC; use localDay()');

  console.log('PASS  Days are the same in Utah as in the record, and "today" is the local day');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

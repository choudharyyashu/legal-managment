/**
 * What differs between two drafts of the same document.
 *
 * The values a document prints are compared first. Rows of a list (liens, expenses) and typed wording are not single
 * values, so the text of the two documents is compared as well: a line no listed value accounts for is listed itself.
 * Two different documents are therefore never reported as the same.
 */
import { FieldDiffItem } from './regeneration.types.js';

export interface DraftSide {
  /** The value a tag printed in this draft. */
  value: (tag: string) => unknown;
  /** The paragraphs of this draft's document, or null when its file cannot be read or made. */
  text: string[] | null;
}

const blankAsNull = (value: unknown): any =>
  value === undefined || value === null || value === '' || (typeof value === 'object' && !(value instanceof Date)) ? null : value;

/** The day a document is made is not a change in the records. */
const isMadeOnDate = (tag: string): boolean => /^(CurrentDate\.|today$|currentYear$)/i.test(tag);

/** Finds a value on its own: 1 is found in "v1", not in "21" or "$1,100.00". */
function wholeValue(value: string): string {
  const start = /^\d/.test(value) ? '(?<!\\d|\\d[.,]|\\$)' : /^\p{L}/u.test(value) ? '(?<!\\p{L})' : '';
  const end = /\d$/.test(value) ? '(?!\\d|[.,]\\d)' : /\p{L}$/u.test(value) ? '(?!\\p{L})' : '';
  return start + value.replace(/[.*+?^${}()|[\]\\/]/g, (c) => `\\${c}`) + end;
}

/** Puts the later values into a line of the earlier document. */
function withLaterValues(line: string, pairs: Array<[string, string]>): string {
  if (!pairs.length) return line;
  const later = new Map(pairs);
  const longestFirst = [...later.keys()].sort((a, b) => b.length - a.length).map(wholeValue).join('|');
  return line.replace(new RegExp(longestFirst, 'gu'), (found) => later.get(found) ?? found);
}

function linesOf(text: string[]): string[] {
  return text.flatMap((paragraph) => paragraph.split('\n')).map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

/** The lines of `from` that `other` does not have. A line that stands twice must be there twice. */
function linesMissing(from: string[], other: string[]): string[] {
  const left = new Map<string, number>();
  for (const line of other) left.set(line, (left.get(line) || 0) + 1);
  return from.filter((line) => {
    const count = left.get(line) || 0;
    if (count) left.set(line, count - 1);
    return !count;
  });
}

export function diffDrafts(
  tags: Array<{ tag: string; sourceEntity: string }>,
  previous: DraftSide,
  candidate: DraftSide
): FieldDiffItem[] {
  const items: FieldDiffItem[] = [];
  const replaced: Array<[string, string]> = [];

  for (const { tag, sourceEntity } of tags) {
    const before = blankAsNull(previous.value(tag));
    const after = blankAsNull(candidate.value(tag));
    if (String(before) === String(after)) continue;
    if (before !== null) replaced.push([String(before), after === null ? '' : String(after)]);
    if (isMadeOnDate(tag)) continue;
    items.push({
      field: `{{${tag}}}`,
      sourceEntity,
      previousValue: before,
      currentValue: after,
      changeType: before === null ? 'ADDED' : after === null ? 'REMOVED' : 'MODIFIED',
    });
  }

  if (previous.text && candidate.text) {
    const before = linesOf(previous.text);
    const after = linesOf(candidate.text);
    const gone = linesMissing(before, after);
    const come = linesMissing(after, before);
    const accountedFor = linesOf(gone.map((line) => withLaterValues(line, replaced)));
    for (const line of gone) {
      const now = linesOf([withLaterValues(line, replaced)])[0];
      if (now === line || !come.includes(now)) {
        items.push({ field: 'Document text', sourceEntity: 'Document', previousValue: line, currentValue: null, changeType: 'REMOVED' });
      }
    }
    for (const line of linesMissing(come, accountedFor)) {
      items.push({ field: 'Document text', sourceEntity: 'Document', previousValue: null, currentValue: line, changeType: 'ADDED' });
    }
  }
  return items;
}

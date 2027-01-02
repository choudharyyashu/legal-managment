/**
 * The fields a practice-area record can have, and the checks on what is sent for them.
 */

import { AppError } from '../../errors/AppError.js';

export interface FieldSpec {
  kind: 'text' | 'date' | 'money' | 'percent' | 'int' | 'bool' | 'checks';
  /** Longest text, or the amount from which the column is too small. */
  max?: number;
  /** Must be given when the record is created and cannot be cleared later. */
  required?: boolean;
  /** The column has a neutral default (such as "Pending") and cannot be empty: a blank leaves it alone. */
  hasDefault?: boolean;
  oneOf?: string[];
  /** The points of a checklist. Any other key sent with them is not stored. */
  points?: string[];
}
export type FieldSpecs = Record<string, FieldSpec>;

type FieldOptions = Omit<FieldSpec, 'kind' | 'max'>;
export const text = (max: number, o: FieldOptions = {}): FieldSpec => ({ kind: 'text', max, ...o });
export const longText = (o: FieldOptions = {}): FieldSpec => ({ kind: 'text', ...o });
export const date = (o: FieldOptions = {}): FieldSpec => ({ kind: 'date', ...o });
export const money = (o: FieldOptions & { max?: number } = {}): FieldSpec => ({ kind: 'money', ...o });
export const percent = (o: FieldOptions = {}): FieldSpec => ({ kind: 'percent', ...o });
export const int = (o: FieldOptions = {}): FieldSpec => ({ kind: 'int', ...o });
export const bool = (o: FieldOptions = {}): FieldSpec => ({ kind: 'bool', ...o });
export const checks = (points: string[]): FieldSpec => ({ kind: 'checks', points, hasDefault: true });

export const REQUIRED = { required: true };
export const DEFAULTED = { hasDefault: true };

function readDate(raw: unknown): Date | string {
  const value = raw instanceof Date ? raw.toISOString() : String(raw);
  const day = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/.exec(value);
  const parsed = new Date(value);
  if (!day || Number.isNaN(parsed.getTime())) return 'must be a date such as 2026-03-31';
  const [, y, m, d] = day.map(Number);
  // JavaScript turns 31 February into 3 March.
  if (m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return 'is not a real calendar date';
  if (y < 1800 || y > 2200) return 'has a year that is out of range';
  return parsed;
}

function readValue(spec: FieldSpec, raw: unknown): { value?: any; problem?: string } {
  switch (spec.kind) {
    case 'text': {
      if (typeof raw !== 'string' && typeof raw !== 'number') return { problem: 'must be text' };
      const value = String(raw).trim();
      if (spec.max && value.length > spec.max) return { problem: `must be ${spec.max} characters or fewer` };
      if (spec.oneOf && !spec.oneOf.includes(value)) return { problem: `must be one of: ${spec.oneOf.join(', ')}` };
      return { value };
    }
    case 'date': {
      const value = readDate(raw);
      return typeof value === 'string' ? { problem: value } : { value };
    }
    case 'bool':
      if (raw === true || raw === 'true') return { value: true };
      if (raw === false || raw === 'false') return { value: false };
      return { problem: 'must be true or false' };
    case 'checks': {
      const ticks = Object.entries(raw as object).filter(([key]) => spec.points?.includes(key));
      if (typeof raw !== 'object' || Array.isArray(raw) || !ticks.length || ticks.some(([, tick]) => typeof tick !== 'boolean')) {
        return { problem: 'must mark each point true or false' };
      }
      return { value: Object.fromEntries(ticks) };
    }
    default: {
      const value = typeof raw === 'number' || typeof raw === 'string' ? Number(raw) : NaN;
      if (!Number.isFinite(value)) return { problem: 'must be a number' };
      if (value < 0) return { problem: 'cannot be negative' };
      if (spec.kind === 'int') return Number.isInteger(value) && value < 1e6 ? { value } : { problem: 'must be a whole number' };
      if (spec.kind === 'percent' && value > 100) return { problem: 'cannot be more than 100' };
      if (value >= (spec.max || 1e10)) return { problem: 'is too large' };
      return { value: Math.round(value * 100) / 100 };
    }
  }
}

/** Turns a request body into column values. Throws one error that names every problem. */
export function readFields(specs: FieldSpecs, body: any, creating: boolean): Record<string, any> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw AppError.badRequest('The request must contain the fields to save.', 'INVALID_FIELDS');
  }
  const values: Record<string, any> = {};
  const problems: { field: string; message: string }[] = [];

  for (const [field, spec] of Object.entries(specs)) {
    const raw = body[field];
    if (raw === undefined && !creating) continue;
    const blank = raw === undefined || raw === null || (typeof raw === 'string' && !raw.trim());
    if (blank) {
      if (spec.required) problems.push({ field, message: 'is required' });
      // Written as empty on purpose: some columns would otherwise get a made-up default such as a court name.
      else if (!spec.hasDefault) values[field] = null;
      continue;
    }
    const { value, problem } = readValue(spec, raw);
    if (problem) problems.push({ field, message: problem });
    else values[field] = value;
  }

  if (problems.length) {
    throw AppError.badRequest(
      `Please correct: ${problems.map((p) => `${p.field} ${p.message}`).join('; ')}.`,
      problems.every((p) => p.message === 'is required') ? 'REQUIRED_FIELDS_MISSING' : 'INVALID_FIELDS',
      { fields: problems }
    );
  }
  if (!creating && Object.keys(values).length === 0) {
    throw AppError.badRequest('Nothing to save: no known field was sent.', 'INVALID_FIELDS');
  }
  return values;
}

/** Refuses a record, naming the field that is wrong. */
export function invalidField(field: string, message: string): AppError {
  return AppError.badRequest(`Please correct: ${field} ${message}.`, 'INVALID_FIELDS', { fields: [{ field, message }] });
}

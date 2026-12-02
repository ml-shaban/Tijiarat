import { BadRequestException } from '@nestjs/common';
import { AttributeType } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-codes';

export interface AttributeDef {
  key: string;
  label: string;
  type: AttributeType;
  required: boolean;
  options?: unknown;
  min?: number | null;
  max?: number | null;
}

/**
 * Validates listing attribute values against category attribute definitions.
 * - Unknown keys are rejected; null/empty values are dropped.
 * - `requireAll` additionally enforces `required` attributes (used at publish time).
 * Returns the cleaned values or throws VALIDATION_ERROR with per-field details.
 */
export function validateAttributeValues(
  defs: AttributeDef[],
  values: unknown,
  requireAll: boolean,
): Record<string, string | number | boolean> {
  const errors: { field: string; messages: string[] }[] = [];
  const fail = (key: string, msg: string) => errors.push({ field: `attributes.${key}`, messages: [msg] });

  if (values === undefined || values === null) values = {};
  if (typeof values !== 'object' || Array.isArray(values)) {
    throw new BadRequestException({
      message: 'Validation failed',
      code: ErrorCode.VALIDATION_ERROR,
      details: [{ field: 'attributes', messages: ['attributes must be an object'] }],
    });
  }
  const input = values as Record<string, unknown>;
  const byKey = new Map(defs.map((d) => [d.key, d]));
  const out: Record<string, string | number | boolean> = {};

  for (const [key, raw] of Object.entries(input)) {
    const def = byKey.get(key);
    if (!def) {
      fail(key, `Unknown attribute "${key}" for this category`);
      continue;
    }
    if (raw === null || raw === undefined || raw === '') continue;
    switch (def.type) {
      case 'TEXT':
        if (typeof raw !== 'string' || raw.trim().length === 0 || raw.length > 200) fail(key, `${def.label} must be text up to 200 characters`);
        else out[key] = raw.trim();
        break;
      case 'NUMBER':
        if (typeof raw !== 'number' || !Number.isFinite(raw)) fail(key, `${def.label} must be a number`);
        else if (def.min != null && raw < def.min) fail(key, `${def.label} must be at least ${def.min}`);
        else if (def.max != null && raw > def.max) fail(key, `${def.label} must be at most ${def.max}`);
        else out[key] = raw;
        break;
      case 'BOOLEAN':
        if (typeof raw !== 'boolean') fail(key, `${def.label} must be true or false`);
        else out[key] = raw;
        break;
      case 'SELECT': {
        const options = Array.isArray(def.options) ? (def.options as string[]) : [];
        if (typeof raw !== 'string' || !options.includes(raw)) fail(key, `${def.label} must be one of: ${options.join(', ')}`);
        else out[key] = raw;
        break;
      }
    }
  }

  if (requireAll) {
    for (const def of defs) if (def.required && out[def.key] === undefined && !errors.some((e) => e.field === `attributes.${def.key}`)) fail(def.key, `${def.label} is required`);
  }

  if (errors.length) throw new BadRequestException({ message: 'Validation failed', code: ErrorCode.VALIDATION_ERROR, details: errors });
  return out;
}

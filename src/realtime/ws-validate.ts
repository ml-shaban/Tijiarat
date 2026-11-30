import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

export class WsError extends Error {
  constructor(public readonly code: string, message: string, public readonly details: unknown[] = []) {
    super(message);
  }
}

/** Same rules as the HTTP pipe (whitelist, no unknown fields, sanitising transforms) for socket payloads. */
export function parsePayload<T extends object>(cls: new () => T, data: unknown): T {
  const obj = plainToInstance(cls, data && typeof data === 'object' ? data : {});
  const errors = validateSync(obj, { whitelist: true, forbidNonWhitelisted: true });
  if (errors.length) {
    throw new WsError('VALIDATION_ERROR', 'Validation failed', errors.map((e) => ({ field: e.property, messages: Object.values(e.constraints ?? {}) })));
  }
  return obj;
}

import { NextFunction, Request, Response } from 'express';
import { ErrorCode } from '../constants/error-codes';

/** PostgreSQL cannot store U+0000 in text: such input would surface as a 500 from deep inside a query. */
function hasNul(v: unknown, depth = 0): boolean {
  if (typeof v === 'string') return v.includes('\u0000');
  if (depth > 10 || v === null || typeof v !== 'object') return false;
  return Array.isArray(v) ? v.some((x) => hasNul(x, depth + 1)) : Object.entries(v).some(([k, x]) => k.includes('\u0000') || hasNul(x, depth + 1));
}

/** Rejects NUL bytes anywhere in the URL (path or query) or the JSON body with a clean 400. Mount after the body parsers. */
export function rejectNullBytes(req: Request, res: Response, next: NextFunction): void {
  let urlHasNul = /%00/i.test(req.url);
  if (!urlHasNul) {
    try { urlHasNul = decodeURIComponent(req.url).includes('\u0000'); } catch { urlHasNul = false; /* malformed escapes are handled by the framework */ }
  }
  if (urlHasNul || hasNul(req.body)) {
    res.status(400).json({ success: false, message: 'Request contains an invalid character', error: { code: ErrorCode.BAD_REQUEST, details: [] } });
    return;
  }
  next();
}

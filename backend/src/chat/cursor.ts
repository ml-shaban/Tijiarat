/** Opaque keyset cursor over (createdAt, id): stable under concurrent inserts, unlike offsets. */
export interface Cursor { at: Date; id: string }

export const encodeCursor = (c: Cursor): string => Buffer.from(`${c.at.toISOString()}|${c.id}`).toString('base64url');

export function decodeCursor(raw: string): Cursor | null {
  try {
    const [iso, id] = Buffer.from(raw, 'base64url').toString().split('|');
    const at = new Date(iso);
    return Number.isNaN(at.getTime()) || !/^[0-9a-f-]{36}$/i.test(id ?? '') ? null : { at, id };
  } catch {
    return null;
  }
}

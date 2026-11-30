import { TransformFnParams } from 'class-transformer';
import { normalizePkPhone } from './phone.util';

export const trim = ({ value }: TransformFnParams) => (typeof value === 'string' ? value.trim() : value);
export const toEmail = ({ value }: TransformFnParams) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
/** Normalizes to E.164 when possible; otherwise leaves the raw value so validation reports it. */
export const toE164 = ({ value }: TransformFnParams) => normalizePkPhone(value) ?? value;

/** Strips HTML tags and control characters so stored text is plain text (defence in depth against XSS). */
export function stripHtml(s: string): string {
  return s
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?[a-zA-Z][^>]*>/g, '')
    .replace(/<(?=[a-zA-Z/!?])/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}
/** Single-line text: no HTML, collapsed whitespace. */
export const sanitizeLine = ({ value }: TransformFnParams) => (typeof value === 'string' ? stripHtml(value).replace(/\s+/g, ' ').trim() : value);
/** Multi-line text: no HTML, newlines kept (max one blank line in a row). */
export const sanitizeBlock = ({ value }: TransformFnParams) =>
  typeof value === 'string' ? stripHtml(value).replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() : value;

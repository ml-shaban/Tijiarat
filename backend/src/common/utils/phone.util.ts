/**
 * Normalizes a Pakistani MOBILE number to E.164 (+923XXXXXXXXX).
 * Accepts: 0300 1234567, 300-1234567, 923001234567, +92 300 1234567, 00923001234567.
 * Returns null when the input is not a valid Pakistani mobile number.
 */
export function normalizePkPhone(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  let d = input.replace(/[\s\-().]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('92')) d = d.slice(2);
  else if (d.startsWith('0')) d = d.slice(1);
  return /^3\d{9}$/.test(d) ? `+92${d}` : null;
}

export const PK_E164_REGEX = /^\+923\d{9}$/;

export function maskPhone(phone: string): string {
  return phone.length > 6 ? `${phone.slice(0, 5)}*****${phone.slice(-2)}` : '***';
}

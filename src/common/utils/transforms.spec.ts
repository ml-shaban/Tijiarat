import { sanitizeBlock, sanitizeLine, stripHtml } from './transforms';

const run = (fn: Function, value: unknown) => fn({ value } as any);

describe('text sanitizers', () => {
  it('strips tags and control characters', () => {
    expect(stripHtml('<script>alert(1)</script>Hello<b>!</b>')).toBe('alert(1)Hello!');
    expect(stripHtml('a\u0000b\u0007c')).toBe('abc');
  });
  it('removes unterminated tags', () => {
    expect(stripHtml('Hi <img src=x onerror=alert(1)')).toBe('Hi img src=x onerror=alert(1)');
    expect(stripHtml('Hi <img src=x onerror=alert(1)')).not.toContain('<');
  });
  it('keeps legitimate comparisons', () => {
    expect(stripHtml('size < 5cm and 3 > 2')).toBe('size < 5cm and 3 > 2');
  });
  it('sanitizeLine collapses whitespace; sanitizeBlock keeps paragraphs', () => {
    expect(run(sanitizeLine, '  a \n\t b  ')).toBe('a b');
    expect(run(sanitizeBlock, 'a\r\n\r\n\r\n\r\nb  \nc')).toBe('a\n\nb\nc');
  });
  it('passes non-strings through for the validator to reject', () => {
    expect(run(sanitizeLine, 5)).toBe(5);
    expect(run(sanitizeBlock, undefined)).toBeUndefined();
  });
});

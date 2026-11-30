import { BadRequestException } from '@nestjs/common';
import { AttributeDef, validateAttributeValues } from './attribute-validator';

const defs: AttributeDef[] = [
  { key: 'year', label: 'Year', type: 'NUMBER', required: true, min: 1950, max: 2030 },
  { key: 'fuel', label: 'Fuel', type: 'SELECT', required: false, options: ['Petrol', 'Diesel'] },
  { key: 'model', label: 'Model', type: 'TEXT', required: false },
  { key: 'pta', label: 'PTA', type: 'BOOLEAN', required: false },
];
const details = (fn: () => unknown) => {
  try { fn(); } catch (e) { return (e as BadRequestException).getResponse() as any; }
  throw new Error('expected to throw');
};

describe('validateAttributeValues', () => {
  it('accepts valid values and trims text', () => {
    expect(validateAttributeValues(defs, { year: 2020, fuel: 'Petrol', model: '  Civic ', pta: true }, true))
      .toEqual({ year: 2020, fuel: 'Petrol', model: 'Civic', pta: true });
  });

  it('drops null/empty values', () => {
    expect(validateAttributeValues(defs, { year: 2020, model: '', fuel: null }, true)).toEqual({ year: 2020 });
  });

  it('does not enforce required when requireAll is false (drafts)', () => {
    expect(validateAttributeValues(defs, {}, false)).toEqual({});
  });

  it('enforces required when requireAll is true', () => {
    const r = details(() => validateAttributeValues(defs, { model: 'x' }, true));
    expect(r.code).toBe('VALIDATION_ERROR');
    expect(r.details[0].field).toBe('attributes.year');
  });

  it.each([
    [{ year: '2020' }, 'number'],
    [{ year: 1900 }, 'at least'],
    [{ year: 2031 }, 'at most'],
    [{ year: Infinity }, 'number'],
    [{ year: 2020, fuel: 'Water' }, 'one of'],
    [{ year: 2020, pta: 'yes' }, 'true or false'],
    [{ year: 2020, model: 5 }, 'text'],
    [{ year: 2020, model: 'x'.repeat(201) }, 'text'],
    [{ year: 2020, color: 'red' }, 'Unknown attribute'],
  ])('rejects %j', (input, text) => {
    expect(JSON.stringify(details(() => validateAttributeValues(defs, input, true)).details)).toContain(text);
  });

  it('rejects non-object payloads', () => {
    expect(() => validateAttributeValues(defs, [1], false)).toThrow(BadRequestException);
    expect(() => validateAttributeValues(defs, 'x', false)).toThrow(BadRequestException);
  });

  it('treats __proto__ style keys as unknown', () => {
    expect(() => validateAttributeValues(defs, JSON.parse('{"__proto__":{"x":1},"year":2020}'), true)).not.toThrow(TypeError);
  });
});

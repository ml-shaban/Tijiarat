import { maskPhone, normalizePkPhone } from './phone.util';

describe('normalizePkPhone', () => {
  it.each([
    ['03001234567', '+923001234567'],
    ['3001234567', '+923001234567'],
    ['+92 300 1234567', '+923001234567'],
    ['0092-300-1234567', '+923001234567'],
    ['923451234567', '+923451234567'],
    ['(0300) 123 4567', '+923001234567'],
  ])('normalizes %s', (input, expected) => expect(normalizePkPhone(input)).toBe(expected));

  it.each(['', '0211234567', '+14155550123', '0300123456', '030012345678', 'abc', null, undefined, 12345])(
    'rejects %p',
    (input) => expect(normalizePkPhone(input)).toBeNull(),
  );

  it('masks phones for logs', () => expect(maskPhone('+923001234567')).toBe('+9230*****67'));
});

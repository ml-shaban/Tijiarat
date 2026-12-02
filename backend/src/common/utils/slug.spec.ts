import { slugify } from './slug';

describe('slugify', () => {
  it.each([
    ['Mobiles & Tablets', 'mobiles-and-tablets'],
    ['  Café  Décor!! ', 'cafe-decor'],
    ["Men's Clothing", 'men-s-clothing'],
    ['Sq. Ft.', 'sq-ft'],
    ['اردو', 'item'],
    ['', 'item'],
  ])('%s -> %s', (i, o) => expect(slugify(i)).toBe(o));

  it('truncates without trailing dash', () => {
    const s = slugify('a'.repeat(10) + ' ' + 'b'.repeat(80), 11);
    expect(s.length).toBeLessThanOrEqual(11);
    expect(s.endsWith('-')).toBe(false);
  });
});

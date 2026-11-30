import { filterClauses } from './postgres-search.provider';
import { SearchParams } from './search.provider';

const base: SearchParams = { sort: 'recent', offset: 0, limit: 20 };
const render = (p: Partial<SearchParams>) => filterClauses({ ...base, ...p }).map((c) => ({ sql: c.sql, values: c.values }));

describe('filterClauses', () => {
  it('adds nothing without filters', () => expect(render({})).toEqual([]));

  it('parameterizes every user value (no interpolation into SQL text)', () => {
    const out = render({ minPrice: 10, maxPrice: 99, brand: "o'brien", condition: 'USED', cityId: '11111111-1111-1111-1111-111111111111', categoryId: '22222222-2222-2222-2222-222222222222' });
    expect(out.map((c) => c.sql).join(' ')).not.toMatch(/o'brien|USED|11111111|22222222/);
    expect(out.flatMap((c) => c.values)).toEqual(expect.arrayContaining([10, 99, "o'brien", 'USED']));
  });

  it('expands categories to their descendants', () => {
    expect(render({ categoryId: '22222222-2222-2222-2222-222222222222' })[0].sql).toMatch(/WITH RECURSIVE/);
  });

  it('adds one clause per filter', () => {
    expect(render({ minPrice: 1, maxPrice: 2, negotiable: false, postedWithinDays: 7, areaId: '33333333-3333-3333-3333-333333333333' })).toHaveLength(5);
  });
});

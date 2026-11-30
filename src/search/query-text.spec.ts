import { escapeLike, normalizeText, queryTerms, toTsQuery } from './query-text';

describe('query-text', () => {
  it('normalizes case and whitespace', () => expect(normalizeText('  Honda   CIVIC\t2020 ')).toBe('honda civic 2020'));
  it('strips control characters', () => expect(normalizeText('a\u0000b​c')).toBe('a b c'));

  it('keeps letters and digits of any script, drops everything else', () => {
    expect(queryTerms('iPhone-13 (128GB)!')).toEqual(['iphone', '13', '128gb']);
    expect(queryTerms('گاڑی ہنڈا')).toEqual(['گاڑی', 'ہنڈا']);
  });

  it('builds an AND query with a prefix match on the last word', () => {
    expect(toTsQuery('honda civ')).toBe('honda & civ:*');
    expect(toTsQuery('civic')).toBe('civic:*');
  });

  it('cannot inject tsquery operators', () => {
    expect(toTsQuery("a' | b & !c <-> d:*")).toBe('a & b & c & d:*');
    expect(toTsQuery("') ; DROP TABLE listings; --")).toBe('drop & table & listings:*');
  });

  it('returns null when nothing is searchable', () => {
    expect(toTsQuery('!!! ???')).toBeNull();
    expect(toTsQuery('   ')).toBeNull();
  });

  it('limits the number and length of terms', () => {
    expect(queryTerms('a b c d e f g h i j k')).toHaveLength(8);
    expect(queryTerms('x'.repeat(100))[0]).toHaveLength(40);
  });

  it('escapes LIKE wildcards', () => expect(escapeLike('50%_off\\')).toBe('50\\%\\_off\\\\'));
});

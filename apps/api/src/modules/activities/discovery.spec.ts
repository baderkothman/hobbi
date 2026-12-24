import { toPrefixQuery } from './search-query.js';

describe('toPrefixQuery', () => {
  it('turns words into an AND of prefix terms', () => {
    expect(toPrefixQuery('Beginner Bouldering')).toBe('beginner:* & bouldering:*');
    expect(toPrefixQuery('kézműves 2027')).toBe('kézműves:* & 2027:*');
  });

  it('drops every tsquery operator and duplicate, and caps the number of terms', () => {
    expect(toPrefixQuery("a&b|c!(d):*<->e'f\\g")).toBe('a:* & b:* & c:* & d:* & e:* & f:* & g:*');
    expect(toPrefixQuery('x x X')).toBe('x:*');
    expect(toPrefixQuery('1 2 3 4 5 6 7 8 9 10')!.split(' & ')).toHaveLength(8);
  });

  it('is null when nothing searchable remains', () => {
    expect(toPrefixQuery('&& !! <-> :*')).toBeNull();
    expect(toPrefixQuery('   ')).toBeNull();
  });
});

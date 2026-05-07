import { escapeRegex, isObjectId, pick, toPositiveInt } from './query';

describe('query helpers', () => {
  it('toPositiveInt falls back on missing, junk, zero and negatives, and caps at max', () => {
    expect(toPositiveInt(undefined, 1)).toBe(1);
    expect(toPositiveInt('abc', 10)).toBe(10);
    expect(toPositiveInt('0', 5)).toBe(5);
    expect(toPositiveInt('-3', 5)).toBe(5);
    expect(toPositiveInt('7', 5)).toBe(7);
    expect(toPositiveInt('500', 10, 100)).toBe(100);
  });

  it('isObjectId accepts only 24-char hex strings', () => {
    expect(isObjectId('66b1f0c2a1b2c3d4e5f60718')).toBe(true);
    expect(isObjectId('not-an-id')).toBe(false);
    expect(isObjectId(undefined)).toBe(false);
    expect(isObjectId({ $ne: null })).toBe(false);
  });

  it('escapeRegex makes user text match literally', () => {
    const re = new RegExp(escapeRegex('(a+b)*'));
    expect(re.test('(a+b)*')).toBe(true);
    expect(re.test('aab')).toBe(false);
  });

  it('pick keeps only allowed keys that are present', () => {
    const out = pick({ a: 1, b: undefined, c: 3, role: 'Host' }, [
      'a',
      'b',
      'c',
    ]);
    expect(out).toEqual({ a: 1, c: 3 });
    expect(pick(null, ['a'])).toEqual({});
  });
});

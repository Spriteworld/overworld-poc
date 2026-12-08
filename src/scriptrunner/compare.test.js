import { NUMERIC_OPS, numericCompare } from './compare.js';

describe('numericCompare', () => {
  test('NUMERIC_OPS holds exactly the ordering ops', () => {
    expect([...NUMERIC_OPS].sort()).toEqual(['gt', 'gte', 'lt', 'lte']);
  });

  test.each([
    [2, 'lt', 3, true], [3, 'lt', 3, false],
    [3, 'lte', 3, true], [4, 'lte', 3, false],
    [3, 'gte', 3, true], [2, 'gte', 3, false],
    [4, 'gt', 3, true], [3, 'gt', 3, false],
  ])('%p %s %p → %p', (a, op, b, expected) => {
    expect(numericCompare(a, op, b)).toBe(expected);
  });

  test('compares numeric strings as numbers, not text', () => {
    expect(numericCompare('10', 'gt', '9')).toBe(true);
    expect(numericCompare(10, 'lt', '9')).toBe(false);
  });

  test('unset or empty counts as 0', () => {
    expect(numericCompare(undefined, 'lt', 1)).toBe(true);
    expect(numericCompare(null, 'gte', 0)).toBe(true);
    expect(numericCompare('', 'gt', 0)).toBe(false);
  });

  test('booleans and boolean strings count as 1 / 0', () => {
    expect(numericCompare(true, 'gt', 0)).toBe(true);
    expect(numericCompare('true', 'gte', 1)).toBe(true);
    expect(numericCompare(false, 'lt', 1)).toBe(true);
    expect(numericCompare('false', 'gt', 0)).toBe(false);
  });

  test('a non-numeric side always fails', () => {
    for (const op of NUMERIC_OPS) {
      expect(numericCompare('abc', op, 1)).toBe(false);
      expect(numericCompare(1, op, 'abc')).toBe(false);
    }
  });

  test('an unknown op fails', () => {
    expect(numericCompare(1, 'eq', 1)).toBe(false);
  });
});

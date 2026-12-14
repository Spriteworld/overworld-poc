/**
 * Numeric comparison modes shared by `if_var` and `if_flag` (the lt/lte/gte/gt
 * entries of the Tiled `compare-op` / `var-compare-op` enums).
 */
export const NUMERIC_OPS = new Set(['lt', 'lte', 'gte', 'gt']);

/** Unset/empty counts as 0 and booleans as 0/1; anything else non-numeric is NaN. */
function toNumber(v) {
  if (v == null || v === '') return 0;
  if (v === true || v === 'true') return 1;
  if (v === false || v === 'false') return 0;
  return Number(v);
}

/**
 * Compare `a` against `b` with a numeric op. Fails (false) when either side
 * is not a number, so a typo never silently passes.
 * @param {*} a
 * @param {'lt'|'lte'|'gte'|'gt'} op
 * @param {*} b
 * @returns {boolean}
 */
export function numericCompare(a, op, b) {
  const x = toNumber(a);
  const y = toNumber(b);
  if (Number.isNaN(x) || Number.isNaN(y)) return false;
  switch (op) {
    case 'lt':  return x <  y;
    case 'lte': return x <= y;
    case 'gte': return x >= y;
    case 'gt':  return x >  y;
    default:    return false;
  }
}

const coerce = (v) => (v === 'true' ? true : v === 'false' ? false : v);

/**
 * The `if_flag` comparison: does a flag's value pass `comparison` against `value` (one value or a list)? Equality
 * is loose, so `'2'` matches 2 and `'true'` matches true; a missing value means true. Also used by `only_if` for
 * derived flags, whose values aren't booleans (`quest:<id>` is a status, `player_gender` a word).
 * @param {*} flagVal
 * @param {string} [comparison='eq'] - eq | neq | in | nin | lt | lte | gte | gt
 * @param {*} value
 * @returns {boolean}
 */
export function flagMatches(flagVal, comparison = 'eq', value) {
  const targets = Array.isArray(value) ? value : (value != null ? [value] : []);
  if (NUMERIC_OPS.has(comparison)) return numericCompare(flagVal, comparison, coerce(targets[0]));
  if (comparison === 'in')  return targets.some(t  => flagVal == coerce(t));  // eslint-disable-line eqeqeq
  if (comparison === 'nin') return targets.every(t => flagVal != coerce(t));  // eslint-disable-line eqeqeq
  const target = coerce(targets[0] ?? true);
  // eslint-disable-next-line eqeqeq
  return comparison === 'neq' ? flagVal != target : flagVal == target;
}

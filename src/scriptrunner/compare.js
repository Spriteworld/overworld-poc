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

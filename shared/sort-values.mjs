const collator = new Intl.Collator('ru', {
  numeric: true,
  sensitivity: 'base',
});
const missing = (value) =>
  value === null ||
  value === undefined ||
  (typeof value === 'number' && !Number.isFinite(value));

export function compareSortValues(a, b, direction = 'asc') {
  if (missing(a) || missing(b))
    return missing(a) === missing(b) ? 0 : missing(a) ? 1 : -1;
  let result;
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      result = compareSortValues(a[i], b[i]);
      if (result) break;
    }
    result ??= 0;
  } else
    result =
      typeof a === 'number' && typeof b === 'number'
        ? a - b
        : collator.compare(String(a), String(b));
  return direction === 'desc' ? -result : result;
}

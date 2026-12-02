const formatters = new Map();
const MAX_FORMATTERS = 64;

export function getDateFormatter(locales, options = {}) {
  const entries = Object.entries(options)
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  // Node's implicit system zone can change through TZ during the process lifetime.
  const systemZone =
    options.timeZone === undefined && typeof process !== 'undefined'
      ? process.env?.TZ
      : undefined;
  const key = JSON.stringify([
    Intl.getCanonicalLocales(locales),
    entries,
    systemZone,
  ]);
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locales, options);
    if (formatters.size >= MAX_FORMATTERS)
      formatters.delete(formatters.keys().next().value);
    formatters.set(key, formatter);
  }
  return formatter;
}

export function formatDate(value, locales = 'ru-RU') {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Invalid Date'
    : getDateFormatter(locales).format(date);
}

export function formatDateTime(value, locales = 'ru-RU', options = {}) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Invalid Date'
    : getDateFormatter(locales, {
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
        ...options,
      }).format(date);
}

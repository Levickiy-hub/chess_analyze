import { getDateFormatter } from '../../shared/date-format.mjs';

export const pct = (n, d) => (d ? (100 * n) / d : null);

export const round = (value) =>
  Number.isFinite(value) ? Math.round(value * 100) / 100 : null;

export function bucket(items, key) {
  const m = new Map();
  for (const item of items) {
    const k = key(item);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(item);
  }
  return [...m].map(([key, items]) => ({ key, items }));
}

export function localTime(seconds, timezone) {
  if (!Number.isFinite(seconds)) return null;
  const formatter = getDateFormatter('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  });
  const parts = formatter.formatToParts(new Date(seconds * 1000));
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    hour: Number(p.hour),
    weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(
      p.weekday,
    ),
  };
}

export function ratingDifference(game) {
  return Number.isFinite(game.rating) && Number.isFinite(game.opponentRating)
    ? game.opponentRating - game.rating
    : null;
}

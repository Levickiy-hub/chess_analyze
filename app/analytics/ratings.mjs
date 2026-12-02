import { mean } from '../utils/statistics.mjs';
import { bucket, localTime } from './helpers.mjs';
export function buildRatings({ games, timezone }) {
  const ratings = bucket(
    games.filter(
      (g) => Number.isFinite(g.rating) && g.rated && Number.isFinite(g.end),
    ),
    (g) => g.timeClass,
  ).map(({ key, items }) => ({
    format: key,
    min: Math.min(...items.map((g) => g.rating)),
    max: Math.max(...items.map((g) => g.rating)),
    currentObserved: items.at(-1)?.rating,
    change: items.at(-1).rating - items[0].rating,
    series: items.map((g) => ({ time: g.end, rating: g.rating, gameId: g.id })),
    monthly: bucket(items, (g) =>
      localTime(g.end, timezone)?.date.slice(0, 7),
    ).map(({ key, items }) => ({
      month: key,
      games: items.length,
      change: items.at(-1).rating - items[0].rating,
      average: mean(items.map((g) => g.rating)),
    })),
  }));

  return ratings;
}

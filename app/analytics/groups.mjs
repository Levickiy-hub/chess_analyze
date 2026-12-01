import { bucket } from './helpers.mjs';
import { outcomes } from './results.mjs';
import { quality } from './quality.mjs';
export function createGroupStats(byGame) {
  const groupStats = (items, key) =>
    bucket(items, key).map(({ key, items }) => ({
      key,
      ...outcomes(items),
      ...quality(items.flatMap((g) => byGame.get(g.id) ?? [])),
      gameIds: items.map((g) => g.id),
    }));

  return groupStats;
}

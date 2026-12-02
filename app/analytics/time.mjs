import { mean, median } from '../utils/statistics.mjs';
import { timeControl } from '../chess/clocks.mjs';
import { bucket, localTime } from './helpers.mjs';
import { outcomes } from './results.mjs';
import { quality } from './quality.mjs';

export function buildTime({ games, playerMoves, timezone }) {
  const timeMoves = playerMoves.filter(
    (m) => m.clockEligible && Number.isFinite(m.spent),
  );
  const timeGroups = [
    [0, 1],
    [1, 3],
    [3, 5],
    [5, 10],
    [10, 20],
    [20, 30],
    [30, Infinity],
  ].map(([low, high]) => ({
    label: high === Infinity ? '30+' : `${low}–${high}`,
    ...quality(timeMoves.filter((m) => m.spent >= low && m.spent < high)),
  }));
  const pressure = playerMoves.filter(
      (m) => m.clockEligible && Number.isFinite(m.clock) && m.clock < 30,
    ),
    enough = playerMoves.filter(
      (m) => m.clockEligible && Number.isFinite(m.clock) && m.clock >= 60,
    );
  const heatmap = bucket(
    games.filter(
      (g) =>
        g.timeClass !== 'daily' &&
        g.endPrecision !== 'day' &&
        Number.isFinite(g.end),
    ),
    (g) => {
      const t = localTime(g.end, timezone);
      return t.weekday + ':' + Math.floor(t.hour / 3) * 3;
    },
  ).map(({ key, items }) => ({ key, ...outcomes(items) }));

  return {
    time: {
      clockMoves: timeMoves.length,
      mean: mean(timeMoves.map((m) => m.spent)),
      median: median(timeMoves.map((m) => m.spent)),
      buckets: timeGroups,
      pressure: quality(pressure),
      enough: quality(enough),
      remaining: mean(
        games
          .filter(
            (g) =>
              g.timeClass !== 'daily' && timeControl(g.timeControl) !== null,
          )
          .map(
            (g) =>
              [...g.moves]
                .reverse()
                .find((m) => m.color === g.color && Number.isFinite(m.clock))
                ?.clock,
          ),
      ),
      timeouts: games.filter(
        (g) => g.outcome === 'loss' && g.reason === 'timeout',
      ).length,
    },
    heatmap,
    pressure,
    enough,
  };
}

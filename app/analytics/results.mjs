import { mean } from '../utils/statistics.mjs';
import { pct, bucket, localTime } from './helpers.mjs';
import { quality } from './quality.mjs';
const resultScore = (g) =>
  g.outcome === 'win'
    ? 1
    : g.outcome === 'draw'
      ? 0.5
      : g.outcome === 'loss'
        ? 0
        : null;
export function outcomes(games) {
  const wins = games.filter((g) => g.outcome === 'win').length,
    losses = games.filter((g) => g.outcome === 'loss').length,
    draws = games.filter((g) => g.outcome === 'draw').length,
    score = mean(games.map(resultScore));
  return {
    games: games.length,
    wins,
    losses,
    draws,
    unknown: games.length - wins - losses - draws,
    winRate: pct(wins, wins + losses + draws),
    score: score === null ? null : score * 100,
  };
}

export function buildResults({
  games,
  timezone,
  playerMoves,
  opponentMoves,
  groupStats,
}) {
  const basic = outcomes(games),
    q = quality(playerMoves);
  let bestWin = 0,
    bestLoss = 0,
    bestUnbeaten = 0,
    win = 0,
    loss = 0,
    unbeaten = 0;
  for (const g of games) {
    if (!Number.isFinite(g.end) || g.endPrecision === 'day') {
      win = 0;
      loss = 0;
      unbeaten = 0;
      continue;
    }
    win = g.outcome === 'win' ? win + 1 : 0;
    loss = g.outcome === 'loss' ? loss + 1 : 0;
    unbeaten = ['win', 'draw'].includes(g.outcome) ? unbeaten + 1 : 0;
    bestWin = Math.max(bestWin, win);
    bestLoss = Math.max(bestLoss, loss);
    bestUnbeaten = Math.max(bestUnbeaten, unbeaten);
  }
  const durations = games.map((g) => g.duration).filter(Number.isFinite);

  return {
    summary: {
      ...basic,
      ...q,
      plies: games.reduce((s, g) => s + g.plies, 0),
      averageMoves: mean(games.map((g) => Math.ceil(g.plies / 2))),
      minMoves: games.length
        ? Math.min(...games.map((g) => Math.ceil(g.plies / 2)))
        : null,
      maxMoves: games.length
        ? Math.max(...games.map((g) => Math.ceil(g.plies / 2)))
        : null,
      totalSeconds: durations.length
        ? durations.reduce((a, b) => a + b, 0)
        : null,
      durationCoverage: durations.length,
      averageDuration: mean(durations),
      activeDays: new Set(
        games.map((g) => localTime(g.end, timezone)?.date).filter(Boolean),
      ).size,
      bestWinStreak: bestWin,
      bestLossStreak: bestLoss,
      bestUnbeatenStreak: bestUnbeaten,
      streakExcluded: games.filter(
        (g) => !Number.isFinite(g.end) || g.endPrecision === 'day',
      ).length,
      opponentAccuracy: quality(opponentMoves).accuracy,
    },
    formats: groupStats(games, (g) => g.timeClass),
    colors: groupStats(games, (g) => g.color),
    reasons: bucket(games, (g) =>
      g.outcome === 'win' ? (g.opponentReason ?? g.reason) : g.reason,
    ).map(({ key, items }) => ({ key, ...outcomes(items) })),
  };
}

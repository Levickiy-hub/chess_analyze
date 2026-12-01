import { matchesOpponent } from '../games/opponent-kind.mjs';
import { quality } from './quality.mjs';
import { outcomes } from './results.mjs';
export function buildSessions({ allGames, games, filter, settings, byGame }) {
  const sessions = [];
  let current = null;
  const selectedIds = new Set(games.map((g) => g.id)),
    gameStart = (g) =>
      Number.isFinite(g.start) && g.start <= g.end ? g.start : g.end;
  for (const game of allGames
    .filter(
      (g) =>
        matchesOpponent(g, filter.opponentType ?? 'all') &&
        g.timeClass !== 'daily' &&
        g.endPrecision !== 'day' &&
        Number.isFinite(g.end),
    )
    .slice()
    .sort((a, b) => gameStart(a) - gameStart(b) || a.id.localeCompare(b.id))) {
    const start = gameStart(game);
    if (!current || start - current.end > settings.sessionGap * 60) {
      current = { id: game.id, start, end: game.end, items: [] };
      sessions.push(current);
    }
    current.items.push(game);
    current.end = Math.max(current.end, game.end);
  }
  const relevantSessions = sessions.filter((s) =>
    s.items.some((g) => selectedIds.has(g.id)),
  );
  const sessionRows = relevantSessions.map((s) => {
    const selected = s.items.filter((g) => selectedIds.has(g.id)),
      rated = selected.filter((g) => g.rated && Number.isFinite(g.rating)),
      sameFormat = new Set(rated.map((g) => g.timeClass)).size === 1;
    return {
      id: s.id,
      start: s.start,
      end: s.end,
      duration: s.end - s.start,
      totalGames: s.items.length,
      ...outcomes(selected),
      ...quality(selected.flatMap((g) => byGame.get(g.id) ?? [])),
      ratingChange:
        rated.length > 1 && sameFormat
          ? rated.at(-1).rating - rated[0].rating
          : null,
      gameIds: selected.map((g) => g.id),
    };
  });
  const sessionPosition = Array.from(
    {
      length: Math.min(
        20,
        Math.max(0, ...relevantSessions.map((s) => s.items.length)),
      ),
    },
    (_, i) => {
      const selected = relevantSessions
        .map((s) => s.items[i])
        .filter((g) => g && selectedIds.has(g.id));
      return {
        position: i + 1,
        ...outcomes(selected),
        ...quality(selected.flatMap((g) => byGame.get(g.id) ?? [])),
      };
    },
  );
  const afterResult = ['win', 'loss', 'draw'].map((outcome) => {
    const selected = relevantSessions.flatMap((s) =>
      s.items.filter(
        (g, i) =>
          selectedIds.has(g.id) && i > 0 && s.items[i - 1].outcome === outcome,
      ),
    );
    return {
      after: outcome,
      ...outcomes(selected),
      ...quality(selected.flatMap((g) => byGame.get(g.id) ?? [])),
    };
  });

  return { sessions: sessionRows, sessionRows, sessionPosition, afterResult };
}

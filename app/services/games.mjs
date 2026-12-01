import { selectGames } from '../analytics/selection.mjs';
import { analysisQueue } from '../../shared/analysis-status.mjs';
import { chesscomAccuracy } from '../../shared/game-quality.mjs';
import {
  GAME_SORT_KEYS,
  gameListRow,
  sortGameRows,
} from '../games/game-list.mjs';
import { openingTheory } from '../openings/opening-theory.mjs';
import { habitReport, habitEntries } from '../training/habits.mjs';
export function historyPage(store, profile, query) {
  const { games, analyses } = selectGames(store, profile, query);
  const sort = GAME_SORT_KEYS.includes(query.sort) ? query.sort : 'date',
    direction = query.direction === 'asc' ? 'asc' : 'desc';
  const queue = analysisQueue(
    store.db
      .prepare(
        "SELECT id FROM jobs WHERE profile=? AND kind='analysis' AND status IN ('running','queued') ORDER BY created_at",
      )
      .all(profile)
      .map((row) => store.job(row.id)),
  );
  const rows = sortGameRows(
    games.map((game) =>
      gameListRow(game, analyses.get(game.id), queue.get(game.id)),
    ),
    sort,
    direction,
  );
  const page = Math.max(1, Number(query.page) || 1),
    limit = Math.min(100, Math.max(10, Number(query.limit) || 25));
  return {
    total: rows.length,
    page,
    limit,
    sort,
    direction,
    games: rows.slice((page - 1) * limit, page * limit),
  };
}
export function reviewGame(store, game, profile, opponents) {
  game.chesscomAccuracy = chesscomAccuracy(game);
  delete game.raw;
  game.theory = openingTheory(game);
  const insights = habitReport(
    selectGames(store, profile, {
      format: game.timeClass,
      opponentType: opponents,
    }),
    { format: game.timeClass, opponentType: opponents },
  );
  game.habitTags = insights.priorities.flatMap((p) =>
    habitEntries(
      [game],
      store.analyses(profile),
      p.kind,
      p.format,
      p.preset,
      opponents,
    )
      .filter((e) => e.matches)
      .map((e) => ({
        ply: e.move.ply,
        title: p.title,
        key: p.key,
        evidence: e.evidence,
        format: p.format,
      })),
  );

  return game;
}

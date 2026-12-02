import { selectGames } from '../app/analytics/selection.mjs';
import {
  GAME_SORT_KEYS,
  gameListRow,
  sortGameRows,
} from '../app/games/game-list.mjs';
import { analysisQueue } from '../shared/analysis-status.mjs';
export function historyPage(store, profile, query) {
  const { games, analyses } = selectGames(store, profile, query, {
    compact: true,
  });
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
    games: rows.slice((page - 1) * limit, (page - 1) * limit + limit),
  };
}

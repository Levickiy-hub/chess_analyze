import { json } from '../http/response.mjs';
import { analytics } from '../analytics/analytics.mjs';
import { selectGames } from '../analytics/selection.mjs';
import { coachReport, explainMove } from '../training/coach.mjs';
export function createAnalyticsRoutes({ store, reports }) {
  return async function handle({ req, res, route, query, url, profile }) {
    if (route === '/api/coach' && req.method === 'GET') {
      json(
        res,
        200,
        reports.get(
          'coach:' + profile + ':' + url.searchParams.toString(),
          () => coachReport(selectGames(store, profile, query), query),
        ),
      );
      return true;
    }
    const explanationMatch = /^\/api\/games\/([^/]+)\/explanation$/.exec(route);
    if (explanationMatch && req.method === 'GET') {
      const game = store.game(decodeURIComponent(explanationMatch[1]));
      if (!game || game.profile !== profile) {
        json(res, 404, { error: 'Партия не найдена.' });
        return true;
      }
      const ply = Number(query.ply);
      if (!Number.isInteger(ply) || ply < 1 || ply > game.plies)
        throw new Error('Выберите существующий ход партии.');
      json(res, 200, explainMove(game, game.analysis, ply));
      return true;
    }
    if (route === '/api/analytics' && req.method === 'GET') {
      json(
        res,
        200,
        reports.get(
          'analytics:' + profile + ':' + url.searchParams.toString(),
          () => analytics(store, profile, query),
        ),
      );
      return true;
    }

    return false;
  };
}

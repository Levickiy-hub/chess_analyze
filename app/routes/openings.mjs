import { json } from '../http/response.mjs';
import { body } from '../http/request.mjs';
import { matchesOpponent } from '../games/opponent-kind.mjs';
import { positionHistory } from '../games/position-history.mjs';
import { openingPosition } from '../openings/opening-position.mjs';
import { openingStudy } from '../openings/opening-study.mjs';
import {
  openingProgress,
  saveOpeningProgress,
} from '../openings/opening-progress.mjs';
import { selectGames } from '../analytics/selection.mjs';
export function createOpeningsRoutes({ store }) {
  return async function handle({ req, res, route, query, profile, opponents }) {
    if (route === '/api/opening-position' && req.method === 'POST') {
      const input = await body(req);
      const result = openingPosition(input.fen);
      result.personal = positionHistory(
        store.games(profile).filter((g) => matchesOpponent(g, opponents)),
        result.fen,
      );
      json(res, 200, result);
      return true;
    }
    if (route === '/api/opening-study' && req.method === 'GET') {
      json(
        res,
        200,
        openingStudy(
          selectGames(store, profile, query, { compact: true }).games,
          {
            q: query.q,
            line: query.line ?? null,
            order: query.order,
          },
        ),
      );
      return true;
    }
    if (route === '/api/opening-progress' && req.method === 'GET') {
      json(res, 200, openingProgress(store, profile));
      return true;
    }
    if (route === '/api/opening-progress' && req.method === 'PUT') {
      json(res, 200, saveOpeningProgress(store, profile, await body(req)));
      return true;
    }

    return false;
  };
}

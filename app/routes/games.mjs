import { json } from '../http/response.mjs';
import { body } from '../http/request.mjs';
import { historyPage, reviewGame } from '../services/games.mjs';
export function createGamesRoutes({ store }) {
  return async function handle({ req, res, route, query, profile, opponents }) {
    if (route === '/api/games' && req.method === 'GET') {
      json(res, 200, historyPage(store, profile, query));
      return true;
    }
    const gameMatch = /^\/api\/games\/([^/]+)(?:\/(pgn|versions))?$/.exec(
      route,
    );
    if (gameMatch && req.method === 'GET') {
      const game = store.game(decodeURIComponent(gameMatch[1]));
      if (!game || game.profile !== profile) {
        json(res, 404, { error: 'Партия не найдена.' });
        return true;
      }
      if (gameMatch[2] === 'pgn') {
        res.writeHead(200, {
          'Content-Type': 'application/x-chess-pgn; charset=utf-8',
          'Content-Disposition': 'attachment; filename="game.pgn"',
        });
        res.end(game.pgn);
      } else if (gameMatch[2] === 'versions')
        json(
          res,
          200,
          store.db
            .prepare(
              'SELECT id,source,preset,created_at FROM analyses WHERE game_id=? ORDER BY created_at DESC',
            )
            .all(game.id),
        );
      else {
        json(res, 200, reviewGame(store, game, profile, opponents));
      }
      return true;
    }
    if (route === '/api/import' && req.method === 'POST') {
      const input = await body(req);
      if (typeof input.pgn !== 'string') throw new Error('Нужен текст PGN.');
      const pgns = input.pgn
        .split(/\n\s*\n(?=\[Event )/)
        .filter((x) => x.trim());
      let imported = 0;
      const errors = [];
      for (const pgn of pgns) {
        const result = store.importGame({ pgn }, profile);
        if (result.error) errors.push(result.error);
        else if (result.inserted) imported++;
      }
      json(res, 200, { imported, errors });
      return true;
    }

    return false;
  };
}

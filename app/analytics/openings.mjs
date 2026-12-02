import { mean, median } from '../utils/statistics.mjs';
import { quality } from './quality.mjs';
export function buildOpenings({ games, analyses, byGame, groupStats }) {
  const openings = groupStats(
    games,
    (g) => (g.eco ? g.eco + ' · ' : '') + g.opening,
  )
    .sort((a, b) => b.games - a.games)
    .map((row) => {
      const moves = row.gameIds
        .flatMap((id) => byGame.get(id) ?? [])
        .filter((m) => m.features.phase === 'opening');
      return {
        ...row,
        openingAccuracy: quality(moves).accuracy,
        firstError: median(
          row.gameIds.map(
            (id) =>
              (byGame.get(id) ?? []).find(
                (m) =>
                  m.features.phase === 'opening' &&
                  ['mistake', 'blunder'].includes(m.category),
              )?.fullmove,
          ),
        ),
        thinking: mean(moves.map((m) => m.spent)),
        checkpoints: [5, 10, 15, 20].map((n) => ({
          move: n,
          evaluation: mean(
            row.gameIds.map((id) => {
              const g = games.find((g) => g.id === id),
                m = analyses
                  .get(id)
                  ?.moves.find((m) => m.fullmove === n && m.color === g.color);
              return m?.scoreAfter?.kind === 'cp' && !m.scoreAfter.bound
                ? m.scoreAfter.value * (g.color === 'w' ? 1 : -1)
                : null;
            }),
          ),
        })),
      };
    });
  return { openings, tree: buildOpeningTree(games) };
}

export function buildOpeningTree(games) {
  const tree = {
    san: 'Начальная позиция',
    games: 0,
    wins: 0,
    draws: 0,
    children: {},
  };
  for (const g of games) {
    let node = tree;
    node.games++;
    node.wins += g.outcome === 'win' ? 1 : 0;
    node.draws += g.outcome === 'draw' ? 1 : 0;
    for (const m of g.moves.slice(0, 24)) {
      node.children[m.uci] ??= {
        san: m.san,
        uci: m.uci,
        fen: m.after,
        games: 0,
        wins: 0,
        draws: 0,
        children: {},
      };
      node = node.children[m.uci];
      node.games++;
      node.wins += g.outcome === 'win' ? 1 : 0;
      node.draws += g.outcome === 'draw' ? 1 : 0;
    }
  }

  return tree;
}

import { mean } from '../utils/statistics.mjs';
import { sustainedAdvantage } from '../chess/evaluation.mjs';
import { quality } from './quality.mjs';
import { outcomes } from './results.mjs';
export const PHASES = {
  opening: 'Дебют',
  middlegame: 'Миттельшпиль',
  endgame: 'Эндшпиль',
};

export function buildStages({
  games,
  playerMoves,
  byGame,
  wholeGame,
  groupStats,
}) {
  const phases = Object.entries(PHASES).map(([key, label]) => ({
    key,
    label,
    ...quality(playerMoves.filter((m) => m.features.phase === key)),
    thinking: mean(
      playerMoves.filter((m) => m.features.phase === key).map((m) => m.spent),
    ),
    games: new Set(
      playerMoves.filter((m) => m.features.phase === key).map((m) => m.gameId),
    ).size,
  }));
  const endings = groupStats(
    games.filter((g) => g.moves.some((m) => m.features.ending)),
    (g) =>
      [...g.moves].reverse().find((m) => m.features.ending)?.features.ending ??
      'unknown',
  );
  for (const row of endings) {
    const moves = row.gameIds
      .flatMap((id) => byGame.get(id) ?? [])
      .filter((m) => m.features.phase === 'endgame');
    Object.assign(row, quality(moves));
  }
  const conversion = [100, 200, 300, 500, 1000].map((threshold) => {
    const reached = games.filter((g) =>
      sustainedAdvantage(wholeGame.get(g.id) ?? [], g.color, threshold),
    );
    return {
      threshold,
      ...outcomes(reached),
      gameIds: reached.map((g) => g.id),
    };
  });
  const comeback = games.filter((g) =>
    (wholeGame.get(g.id) ?? []).some(
      (m) =>
        m.before?.kind === 'cp' &&
        m.before.value * (g.color === 'w' ? 1 : -1) <= -300,
    ),
  );

  return { phases, endings, conversion, comebacks: outcomes(comeback) };
}

import { mean } from '../utils/statistics.mjs';
import { timeControl } from '../chess/clocks.mjs';
import { pct, round, bucket } from './helpers.mjs';
export function quality(moves) {
  const rated = moves.filter((m) => Number.isFinite(m.accuracy));
  return {
    moves: moves.length,
    evaluated: rated.length,
    accuracy: round(mean(rated.map((m) => m.accuracy))),
    acpl: round(mean(moves.map((m) => m.loss))),
    agreement: pct(rated.filter((m) => m.isBest).length, rated.length),
    mistakes: rated.filter((m) => ['mistake', 'blunder'].includes(m.category))
      .length,
    blunders: rated.filter((m) => m.category === 'blunder').length,
    errorsPer100: pct(
      rated.filter((m) =>
        ['mistake', 'blunder', 'inaccuracy'].includes(m.category),
      ).length,
      rated.length,
    ),
  };
}

export function prepareMoves({ games, analyses, settings }, filter) {
  const includeRecovered =
    filter.includeRecovered === undefined
      ? settings.includeRecovered
      : filter.includeRecovered === 'true';
  const playerMoves = [],
    opponentMoves = [],
    byGame = new Map(),
    wholeGame = new Map(),
    critical = [];
  let verified = 0,
    recovered = 0,
    boundedMoves = 0,
    invalidatedPositions = 0;
  for (const game of games) {
    const a = analyses.get(game.id);
    if (a?.source === 'verified') verified++;
    else if (a?.source === 'recovered') recovered++;
    if (!a || (!includeRecovered && a.source !== 'verified')) continue;
    invalidatedPositions += a.invalidatedPositions ?? 0;
    const own = [];
    wholeGame.set(
      game.id,
      a.moves.filter((m) => m.color === game.color),
    );
    for (const m of a.moves) {
      const entry = {
        ...m,
        gameId: game.id,
        opponent: game.opponent,
        date: game.end,
        source: a.source,
        format: game.timeClass,
        clockEligible:
          game.timeClass !== 'daily' && timeControl(game.timeControl) !== null,
      };
      if (m.color === game.color) {
        if (
          (filter.phase && m.features.phase !== filter.phase) ||
          (filter.category && m.category !== filter.category) ||
          (filter.motif && !m.motifs.includes(filter.motif))
        )
          continue;
        if (m.before?.bound || m.scoreAfter?.bound) boundedMoves++;
        own.push(entry);
        playerMoves.push(entry);
        if (['blunder', 'mistake'].includes(m.category) || m.missedMate)
          critical.push({
            gameId: game.id,
            ply: m.ply,
            san: m.san,
            opponent: game.opponent,
            date: game.end,
            loss: m.loss,
            probabilityLoss: m.probabilityLoss,
            category: m.category,
            missedMate: m.missedMate,
            phase: m.features.phase,
            source: a.source,
          });
      } else opponentMoves.push(entry);
    }
    byGame.set(game.id, own);
  }
  return {
    includeRecovered,
    playerMoves,
    opponentMoves,
    byGame,
    wholeGame,
    critical,
    verified,
    recovered,
    boundedMoves,
    invalidatedPositions,
  };
}
export function buildQuality({
  games,
  playerMoves,
  critical,
  verified,
  recovered,
  boundedMoves,
  invalidatedPositions,
  includeRecovered,
}) {
  const motifs = bucket(
    playerMoves.flatMap((m) => m.motifs.map((motif) => ({ motif, move: m }))),
    (x) => x.motif,
  ).map(({ key, items }) => ({
    key,
    count: items.length,
    errors: items.filter((x) =>
      ['mistake', 'blunder'].includes(x.move.category),
    ).length,
    examples: items
      .slice(0, 20)
      .map((x) => ({ gameId: x.move.gameId, ply: x.move.ply })),
  }));
  const positional = [
    'isolated',
    'doubled',
    'passed',
    'kingDanger',
    'center',
    'undeveloped',
  ].map((key) => ({
    key,
    average: mean(
      games.flatMap((g) =>
        g.moves
          .filter((m) => m.color === g.color)
          .map((m) => m.features[g.color][key]),
      ),
    ),
    qualityWhenPresent: quality(
      playerMoves.filter((m) => m.features[m.color][key] > 0),
    ),
    examples: playerMoves
      .filter((m) => m.features[m.color][key] > 0)
      .slice(0, 20)
      .map((m) => ({ gameId: m.gameId, ply: m.ply })),
  }));

  return {
    specialMoves: {
      ...Object.fromEntries(
        ['brilliant', 'rescue'].map((key) => {
          const found = playerMoves.filter((m) => m.category === key);
          return [
            key,
            {
              count: found.length,
              examples: found
                .slice(-6)
                .reverse()
                .map((m) => ({
                  gameId: m.gameId,
                  ply: m.ply,
                  san: m.san,
                  opponent: m.opponent,
                })),
            },
          ];
        }),
      ),
      pending: playerMoves.filter((m) => m.special?.brilliantPending).length,
    },
    coverage: analysisCoverage({
      games,
      verified,
      recovered,
      boundedMoves,
      invalidatedPositions,
      includeRecovered,
    }),
    categories: Object.fromEntries(
      bucket(playerMoves, (m) => m.category).map((x) => [
        x.key,
        x.items.length,
      ]),
    ),
    missedMates: critical.filter((m) => m.missedMate),
    critical: [...critical]
      .sort((a, b) => (b.probabilityLoss ?? 0) - (a.probabilityLoss ?? 0))
      .slice(0, 200),
    motifs,
    positional,
  };
}

export function analysisCoverage({
  games,
  verified,
  recovered,
  boundedMoves,
  invalidatedPositions,
  includeRecovered,
}) {
  return {
    verified,
    recovered,
    boundedMoves,
    invalidatedPositions,
    missing: games.length - verified - recovered,
    includeRecovered,
    estimated: includeRecovered && recovered > 0,
  };
}

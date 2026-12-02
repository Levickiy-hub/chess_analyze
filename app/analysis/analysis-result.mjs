import { annotateSpecialMoves } from '../chess/special-moves.mjs';
import {
  FORMULA_VERSION,
  positionBounds,
  moveQuality,
  isPrematureDraw,
} from '../chess/evaluation.mjs';
import { tacticalHints } from '../chess/tactical-hints.mjs';

export function finishAnalysis(game, positions, metadata = {}) {
  positions = positions.map((p, i) =>
    positionBounds(p, game.moves[i]?.fen ?? game.finalFen),
  );
  const moves = game.moves.map((move, i) => {
    const before = positions[i] ?? null,
      after = positions[i + 1] ?? null;
    return {
      ...move,
      before: before?.score ?? null,
      scoreAfter: after?.score ?? null,
      bestMove: before?.bestMove ?? null,
      pv: before?.lines ?? [],
      wdl: before?.wdl ?? null,
      depth: before?.depth ?? null,
      nodes: before?.nodes ?? null,
      ...moveQuality(before?.score, after?.score, move, before?.bestMove),
      motifs: tacticalHints(move, game.moves[i + 1]),
    };
  });
  return annotateSpecialMoves(
    {
      version: FORMULA_VERSION,
      createdAt: new Date().toISOString(),
      ...metadata,
      positions,
      moves,
    },
    game,
  );
}

export function upgradeSavedAnalysis(analysis, game) {
  return annotateSpecialMoves(upgradeSavedAnalysisBase(analysis, game), game);
}

function upgradeSavedAnalysisBase(analysis, game) {
  if (!analysis || analysis.version !== 'personal-v2' || !game) return analysis;
  const originals = new Map(game.moves.map((m) => [m.ply, m]));
  let invalidated = 0;
  const positions = analysis.positions?.map((p, i) => {
    const fen = game.moves[i]?.fen ?? game.finalFen;
    if (p && isPrematureDraw(p, fen)) {
      invalidated++;
      return {
        ...p,
        score: null,
        warning:
          'Нельзя считать позицию автоматической ничьей только по правилу 50 ходов; требуется новый поиск.',
      };
    }
    return positionBounds(p, fen);
  });
  return {
    ...analysis,
    previousVersion: analysis.version,
    version: FORMULA_VERSION,
    ...(positions ? { positions } : {}),
    invalidatedPositions: invalidated,
    moves: analysis.moves.map((m) => {
      const original = originals.get(m.ply),
        move = original
          ? {
              ...m,
              clock: original.clock,
              spent: original.spent,
              features: original.features,
            }
          : { ...m };
      if (positions?.[move.ply - 1])
        move.before = positions[move.ply - 1].score;
      if (positions?.[move.ply]) move.scoreAfter = positions[move.ply].score;
      const motifs =
        move.motifs?.includes('fork-candidate') &&
        !tacticalHints(move, game.moves[move.ply]).includes('fork-candidate')
          ? move.motifs.filter((x) => x !== 'fork-candidate')
          : move.motifs;
      return {
        ...move,
        ...moveQuality(move.before, move.scoreAfter, move, move.bestMove),
        motifs: motifs ?? [],
      };
    }),
  };
}

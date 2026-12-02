import { digest } from '../utils/identifiers.mjs';
import { FORMULA_VERSION } from '../chess/evaluation.mjs';
import { NORMALIZATION_VERSION } from '../chess/game-normalization.mjs';
import { SPECIAL_VERSION } from '../chess/special-moves.mjs';
import { captureProof } from '../chess/capture-proof.mjs';

export const SUMMARY_VERSION = `summary-v1:${FORMULA_VERSION}:${SPECIAL_VERSION}:${NORMALIZATION_VERSION}`;

export function summaryGameKey(game) {
  return digest(
    JSON.stringify([
      game.pgn,
      game.timeControl,
      game.color,
      game.rating,
      game.opponentRating,
    ]),
  );
}

export function analysisSummary(analysis, game) {
  const { positions, moves = [], specialEvidence, ...metadata } = analysis;
  const captureProofs = {};
  if (analysis.source === 'verified') {
    for (const move of moves) {
      if (move.color === game.color)
        captureProofs[move.ply] = captureProof(analysis, move);
    }
  }
  return {
    ...metadata,
    summaryVersion: SUMMARY_VERSION,
    summaryDepths: (positions ?? [])
      .map((position) => position?.depth)
      .filter((n) => Number.isInteger(n) && n > 0),
    captureProofs,
    moves: moves.map(({ pv, fen, after, comment, ...move }) => move),
  };
}

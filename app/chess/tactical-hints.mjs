import { Chess } from 'chess.js';
import { VALUES } from './board-features.mjs';

export function tacticalHints(move, nextMove) {
  const hints = [],
    board = new Chess(move.after),
    opponent = move.color === 'w' ? 'b' : 'w';
  if (move.san.includes('#')) hints.push('checkmate');
  if (move.san.includes('+')) hints.push('check');
  if (move.features[move.color].hanging.length) hints.push('hanging-piece');
  if (nextMove?.captured && VALUES[nextMove.captured] >= 3)
    hints.push('material-loss');
  if (move.captured && VALUES[move.captured] > VALUES[move.piece])
    hints.push('favorable-capture');
  const mover = board.get(move.to);
  // Fork candidate: isolate the moved piece to compute its geometric attacks.
  if (mover && mover.type !== 'k') {
    const probe = new Chess(move.after);
    for (const p of probe.board().flat().filter(Boolean))
      if (p.color === move.color && p.square !== move.to)
        probe.remove(p.square);
    const targets = board
      .board()
      .flat()
      .filter(
        (p) =>
          p &&
          p.color === opponent &&
          VALUES[p.type] >= 3 &&
          probe.isAttacked(p.square, move.color),
      );
    if (targets.length >= 2) hints.push('fork-candidate');
  }
  // Ray from a king through one own piece to an enemy sliding piece: absolute pin.
  const pieces = board.board().flat().filter(Boolean),
    king = pieces.find((p) => p.color === move.color && p.type === 'k');
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ]) {
    let seen = null;
    for (let k = 1; k < 8; k++) {
      const x = king.square.charCodeAt(0) - 97 + dx * k,
        y = Number(king.square[1]) + dy * k;
      if (x < 0 || x > 7 || y < 1 || y > 8) break;
      const p = board.get(String.fromCharCode(97 + x) + y);
      if (!p) continue;
      if (!seen && p.color === move.color) {
        seen = p;
        continue;
      }
      if (
        seen &&
        p.color !== move.color &&
        (p.type === 'q' || (dx && dy ? p.type === 'b' : p.type === 'r'))
      )
        hints.push('pin-candidate');
      break;
    }
  }
  return [...new Set(hints)];
}

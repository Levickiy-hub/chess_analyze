import { Chess } from 'chess.js';

export const FORMULA_VERSION = 'personal-v3';

export function whiteScore(score, fen) {
  if (!score || !Number.isFinite(score.value)) return null;
  const turn = fen.split(' ')[1],
    sign = turn === 'w' ? 1 : -1;
  const kind = score.kind ?? score.type;
  if (!['cp', 'mate'].includes(kind) || !['w', 'b'].includes(turn)) return null;
  const bound =
    score.bound && sign === -1
      ? score.bound === 'lowerbound'
        ? 'upperbound'
        : 'lowerbound'
      : score.bound;
  return {
    kind,
    value: score.value * sign,
    pov: 'white',
    ...(bound ? { bound } : {}),
    ...(kind === 'mate'
      ? { winner: score.value > 0 ? turn : turn === 'w' ? 'b' : 'w' }
      : {}),
  };
}

export function positionBounds(position, fen) {
  const bound = position?.lines?.[0]?.bound;
  if (!position?.score || position.score.bound || !bound) return position;
  const normalized =
    fen.split(' ')[1] === 'b'
      ? bound === 'lowerbound'
        ? 'upperbound'
        : 'lowerbound'
      : bound;
  return { ...position, score: { ...position.score, bound: normalized } };
}

export function expectation(score, color = 'w') {
  if (!score || score.bound) return null;
  if (score.kind === 'mate')
    return ['w', 'b'].includes(score.winner)
      ? score.winner === color
        ? 1
        : 0
      : null;
  if (score.kind !== 'cp' || !Number.isFinite(score.value)) return null;
  const x = score.value * (color === 'w' ? 1 : -1);
  return 1 / (1 + Math.exp(-x / 250));
}

export function moveQuality(before, after, move, bestMove) {
  if (
    expectation(before, move.color) === null ||
    expectation(after, move.color) === null
  )
    return {
      loss: null,
      probabilityLoss: null,
      accuracy: null,
      category: 'unknown',
      missedMate: false,
      isBest: false,
    };
  const sign = move.color === 'w' ? 1 : -1,
    isBest = Boolean(bestMove) && move.uci === bestMove;
  const probabilityLoss = isBest
    ? 0
    : Math.max(
        0,
        expectation(before, move.color) - expectation(after, move.color),
      );
  const loss =
    before.kind === 'cp' && after.kind === 'cp'
      ? isBest
        ? 0
        : Math.max(0, (before.value - after.value) * sign)
      : null;
  const missedMate =
    !isBest &&
    before.kind === 'mate' &&
    before.winner === move.color &&
    !(after.kind === 'mate' && after.winner === move.color);
  const category = isBest
    ? 'best'
    : missedMate || probabilityLoss >= 0.3 || (loss ?? 0) >= 300
      ? 'blunder'
      : probabilityLoss >= 0.15 || (loss ?? 0) >= 150
        ? 'mistake'
        : probabilityLoss >= 0.05 || (loss ?? 0) >= 50
          ? 'inaccuracy'
          : (loss ?? 0) <= 10
            ? 'excellent'
            : 'good';
  return {
    loss,
    probabilityLoss,
    accuracy: 100 * Math.exp(-4 * probabilityLoss),
    category,
    missedMate,
    isBest,
  };
}

export function isPrematureDraw(result, fen) {
  const halfmove = Number(fen.split(' ')[4]);
  if (
    halfmove < 100 ||
    halfmove >= 150 ||
    result?.depth !== 0 ||
    result.bestMove ||
    result.score?.kind !== 'cp' ||
    result.score.value !== 0
  )
    return false;
  const board = new Chess(fen);
  return (
    !board.isStalemate() &&
    !board.isInsufficientMaterial() &&
    !board.isCheckmate()
  );
}

export function sustainedAdvantage(moves, color, threshold = 200) {
  let consecutive = 0,
    previousPly = null;
  for (const m of moves) {
    if (m.color !== color) continue;
    if (!Number.isInteger(m.ply)) {
      consecutive = 0;
      previousPly = null;
      continue;
    }
    const good =
      !m.before?.bound &&
      ((m.before?.kind === 'cp' &&
        Number.isFinite(m.before.value) &&
        m.before.value * (color === 'w' ? 1 : -1) >= threshold) ||
        (m.before?.kind === 'mate' && m.before.winner === color));
    if (
      Number.isInteger(m.ply) &&
      previousPly !== null &&
      m.ply !== previousPly + 2
    )
      consecutive = 0;
    consecutive = good ? consecutive + 1 : 0;
    previousPly = Number.isInteger(m.ply) ? m.ply : null;
    if (consecutive >= 2) return true;
  }
  return false;
}

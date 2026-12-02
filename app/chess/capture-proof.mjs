import { Chess } from 'chess.js';
const round = (n) => Math.round(n * 10) / 10;
const material = (b, c) =>
  b
    .board()
    .flat()
    .filter(Boolean)
    .reduce(
      (n, p) =>
        n +
        { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }[p.type] *
          (p.color === c ? 1 : -1),
      0,
    );

export function captureProof(a, m) {
  const p = a.positions?.[m.ply],
    line = p?.lines?.[0];
  if (
    !line ||
    p.score?.bound ||
    !Number.isFinite(line.depth) ||
    line.depth < 8 ||
    line.bound ||
    line.score?.bound ||
    !Array.isArray(line.pv) ||
    line.pv.length < 3 ||
    line.pv[0] !== p.bestMove
  )
    return null;
  try {
    const board = new Chess(m.after),
      before = material(new Chess(m.fen), m.color),
      played = [];
    for (const uci of line.pv.slice(0, 6)) {
      // Stockfish already supplies coordinates; avoid parsing them as SAN.
      const input =
        typeof uci === 'string' && /^[a-h][1-8][a-h][1-8][nbrq]?$/.test(uci)
          ? { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }
          : uci;
      played.push(board.move(input));
    }
    const first = played[0],
      loss = before - material(board, m.color);
    return {
      matches: Boolean(first.captured && first.captured !== 'p' && loss >= 2),
      evidence: `Ответ движка: ${played.map((p) => p.san).join(' ')}. Материальный баланс в конце линии хуже исходного на ${round(loss)}.`,
    };
  } catch {
    return null;
  }
}

import { Chess } from 'chess.js';

export const VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export function boardFeatures(fen) {
  const chess = new Chess(fen),
    pieces = chess.board().flat().filter(Boolean),
    features = {};
  for (const color of ['w', 'b']) {
    const own = pieces.filter((p) => p.color === color),
      pawns = own.filter((p) => p.type === 'p'),
      files = pawns.map((p) => p.square.charCodeAt(0) - 97);
    const nonPawn = own
      .filter((p) => !['p', 'k'].includes(p.type))
      .reduce((s, p) => s + VALUES[p.type], 0);
    const isolated = pawns.filter(
      (p) =>
        !files.some((f) => Math.abs(f - (p.square.charCodeAt(0) - 97)) === 1),
    ).length;
    const doubled = Array.from(new Set(files)).reduce(
      (s, f) => s + Math.max(0, files.filter((x) => x === f).length - 1),
      0,
    );
    const passed = pawns.filter(
      (p) =>
        !pieces.some(
          (q) =>
            q.type === 'p' &&
            q.color !== color &&
            Math.abs(q.square.charCodeAt(0) - p.square.charCodeAt(0)) <= 1 &&
            (color === 'w'
              ? q.square[1] > p.square[1]
              : q.square[1] < p.square[1]),
        ),
    ).length;
    const king = own.find((p) => p.type === 'k');
    const kingFile = king.square.charCodeAt(0) - 97,
      kingRank = Number(king.square[1]);
    let kingDanger = 0;
    for (let x = -1; x <= 1; x++)
      for (let y = -1; y <= 1; y++) {
        const f = kingFile + x,
          r = kingRank + y;
        if (
          f >= 0 &&
          f < 8 &&
          r >= 1 &&
          r <= 8 &&
          chess.isAttacked(
            String.fromCharCode(97 + f) + r,
            color === 'w' ? 'b' : 'w',
          )
        )
          kingDanger++;
      }
    const hanging = own
      .filter(
        (p) =>
          p.type !== 'k' &&
          chess.isAttacked(p.square, color === 'w' ? 'b' : 'w') &&
          !chess.isAttacked(p.square, color),
      )
      .map((p) => ({ square: p.square, piece: p.type, value: VALUES[p.type] }));
    const home = color === 'w' ? '1' : '8';
    const undeveloped = own.filter(
      (p) =>
        (p.type === 'n' && ['b' + home, 'g' + home].includes(p.square)) ||
        (p.type === 'b' && ['c' + home, 'f' + home].includes(p.square)),
    ).length;
    const center = ['d4', 'e4', 'd5', 'e5'].filter((s) =>
      chess.isAttacked(s, color),
    ).length;
    features[color] = {
      material: own.reduce((s, p) => s + VALUES[p.type], 0),
      nonPawn,
      isolated,
      doubled,
      passed,
      bishopPair: own.filter((p) => p.type === 'b').length >= 2,
      kingDanger,
      hanging,
      undeveloped,
      center,
    };
  }
  const nonPawn = features.w.nonPawn + features.b.nonPawn;
  const queens = pieces.filter((p) => p.type === 'q').length;
  const fullmove = Number(fen.split(' ')[5]);
  const phase =
    nonPawn <= 20 || (!queens && nonPawn <= 26)
      ? 'endgame'
      : fullmove <= 12 && nonPawn >= 44
        ? 'opening'
        : 'middlegame';
  const types = new Set(
    pieces.filter((p) => !['p', 'k'].includes(p.type)).map((p) => p.type),
  );

  let ending = null;
  if (phase === 'endgame') {
    ending =
      types.size === 0
        ? 'pawn'
        : types.size === 1
          ? { r: 'rook', q: 'queen', b: 'bishop', n: 'knight' }[[...types][0]]
          : 'mixed';
    const bishops = pieces.filter((p) => p.type === 'b');
    if (
      ending === 'bishop' &&
      bishops.length === 2 &&
      bishops[0].color !== bishops[1].color
    ) {
      const colors = bishops.map(
        (p) => (p.square.charCodeAt(0) + Number(p.square[1])) % 2,
      );
      ending = colors[0] === colors[1] ? 'same-bishops' : 'opposite-bishops';
    }
  }
  return { ...features, phase, ending, pieceCount: pieces.length };
}

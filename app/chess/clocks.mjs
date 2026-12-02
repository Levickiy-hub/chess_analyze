import { Chess } from 'chess.js';

export function timeControl(value) {
  const m = /^(\d+)(?:\+(\d+))?$/.exec(value ?? '');
  if (!m) return null;
  const base = Number(m[1]),
    increment = Number(m[2] ?? 0);
  return Number.isSafeInteger(base) &&
    Number.isSafeInteger(increment) &&
    base + increment > 0
    ? { base, increment }
    : null;
}

export const seconds = (text) => {
  const parts = text.split(':').map(Number);
  return parts.length === 3 &&
    parts.every(Number.isFinite) &&
    parts[0] >= 0 &&
    parts[1] >= 0 &&
    parts[1] < 60 &&
    parts[2] >= 0 &&
    parts[2] < 60
    ? parts[0] * 3600 + parts[1] * 60 + parts[2]
    : null;
};

export function clockMoves(moves, control, initialFen) {
  const tc = timeControl(control),
    standard = initialFen === new Chess().fen(),
    previous = {
      w: standard ? (tc?.base ?? null) : null,
      b: standard ? (tc?.base ?? null) : null,
    };
  return moves.map((move) => {
    const clk = /\[%clk\s+(\d+:\d+:\d+(?:\.\d+)?)\]/.exec(move.comment ?? ''),
      clock = clk ? seconds(clk[1]) : null;
    const t =
      clock !== null && previous[move.color] !== null && tc
        ? previous[move.color] + tc.increment - clock
        : null;
    previous[move.color] = clock;
    return {
      ...move,
      clock,
      spent: t !== null && t >= -0.1 ? Math.max(0, t) : null,
    };
  });
}

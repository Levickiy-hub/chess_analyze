export function chesscomAccuracy(game) {
  const values = game.chesscomAccuracy ?? game.raw?.accuracies;
  const valid = (value) =>
    Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
  return { white: valid(values?.white), black: valid(values?.black) };
}
export function gameQuality(game) {
  const side = (color) => {
    const evaluated = (game.analysis?.moves ?? []).filter(
        (m) => m.color === color && Number.isFinite(m.accuracy),
      ),
      total = game.moves.filter((m) => m.color === color).length;
    return {
      color,
      total,
      evaluated: evaluated.length,
      value: evaluated.length
        ? evaluated.reduce((sum, m) => sum + m.accuracy, 0) / evaluated.length
        : null,
    };
  };
  return {
    player: side(game.color),
    opponent: side(game.color === 'w' ? 'b' : 'w'),
  };
}

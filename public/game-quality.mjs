const number = (value) =>
  new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(value);
export function compactGameQuality(player, opponent, { percent = false } = {}) {
  const text = (value) =>
      Number.isFinite(value) ? number(value) + (percent ? '%' : '') : '—',
    own = text(player),
    other = text(opponent);
  const title = `Вы: ${own} · Соперник: ${other}`;
  if (!Number.isFinite(player) && !Number.isFinite(opponent))
    return /* HTML */ `
      <span
        class="game-quality-values"
        title="${title}"
        aria-label="${title}"
      >
        —
      </span>
    `;
  return /* HTML */ `
    <span
      class="game-quality-values"
      title="${title}"
      aria-label="${title}"
    >
      <span>${own}</span>
      <span
        class="game-quality-divider"
        aria-hidden="true"
      >
        /
      </span>
      <span class="game-quality-opponent">${other}</span>
    </span>
  `;
}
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
export function gameQualityHTML(game) {
  const quality = gameQuality(game),
    official = chesscomAccuracy(game);
  return /* HTML */ `
    <section
      class="review-quality"
      aria-label="Качество исходной партии"
    >
      <h3
        title="Собственный показатель по анализу Stockfish. Ходы без оценки не учитываются."
      >
        Качество партии
      </h3>
      <div class="review-quality-sides">
        ${[
          ['Вы', quality.player],
          ['Соперник', quality.opponent],
        ]
          .map(([label, s]) => {
            const accuracy = official[s.color === 'w' ? 'white' : 'black'];
            return /* HTML */ `
              <div>
                <span>${label} · ${s.color === 'w' ? 'белые' : 'чёрные'}</span>
                <strong>
                  ${s.value === null ? '—' : number(s.value)}
                  <small>/ 100</small>
                </strong>
                <small>
                  ${s.total ? `${s.evaluated} / ${s.total} ходов оценено` : 'Нет ходов'}
                </small>
                <div
                  class="review-chesscom-accuracy"
                  title="Оригинальная точность из данных Chess.com. Прочерк — значение не передано."
                >
                  <span>Точность Chess.com</span>
                  <b>${accuracy === null ? '—' : number(accuracy) + '%'}</b>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    </section>
  `;
}

import { gameQuality, chesscomAccuracy } from '../shared/game-quality.mjs';
export { gameQuality, chesscomAccuracy } from '../shared/game-quality.mjs';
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

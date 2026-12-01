import { habitCardsHTML } from './habit-view.mjs';
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  );
const exampleLink = (e) => /* HTML */ `
  <a href="#game/${encodeURIComponent(e.gameId)}/${e.ply}">
    ${esc(e.opponent ?? 'Партия')} · ${esc(e.san ?? 'ход')} · полуход ${e.ply}
  </a>
`;

export function explanationHTML(e) {
  if (!e.available)
    return /* HTML */ `
      <p>${esc(e.text)}</p>
    `;
  return /* HTML */ `
    <div class="coach-explanation">
      <h3>Что проверить в этой позиции</h3>
      <ul>
        ${e.observations
          .map(
            (s) => /* HTML */ `
              <li>${esc(s)}</li>
            `,
          )
          .join('')}
      </ul>
      ${
        e.best
          ? /* HTML */ `
              <p>
                <strong>Ход движка: ${esc(e.best)}</strong>
                ${e.variation.length ? '<br>Сохранённый вариант: ' + esc(e.variation.join(' ')) : ''}
              </p>
            `
          : '<p>Корректный лучший ход в сохранённых данных отсутствует.</p>'
      }
      <p>${esc(e.advice)}</p>
      <small class="subtle">
        ${esc(e.note)} Глубина: ${e.depth ?? 'неизвестна'}.
      </small>
    </div>
  `;
}

export function coachHTML(r, completed = []) {
  const metric = (label, value) => /* HTML */ `
    <article class="card">
      <div class="metric-label">${label}</div>
      <div class="metric-value">${value}</div>
    </article>
  `;
  return /* HTML */ `
    <div class="coach-intro card">
      <div><h2>План тренировок</h2></div>
      <div class="section-actions">
        <button
          class="button secondary"
          data-action="coach-export"
        >
          Скопировать отчёт
        </button>
        <a
          class="button"
          href="#training"
        >
          Задачи из своих партий
        </a>
      </div>
    </div>
    <div class="grid three">
      ${metric('Партий с оценёнными ходами', r.coverage.used)}
      ${metric('Оценённых своих ходов', r.evaluated)}
      ${metric('Ошибок и зевков', r.errors)}
    </div>
    <div class="section-actions coach-questions">
      <button
        class="button secondary small"
        data-coach-jump="coach-patterns"
      >
        Какие ошибки повторяются?
      </button>
      <button
        class="button secondary small"
        data-coach-jump="coach-plan"
      >
        Что тренировать на неделе?
      </button>
      <button
        class="button secondary small"
        data-coach-jump="coach-progress"
      >
        Есть ли прогресс?
      </button>
    </div>
    <section
      class="card"
      id="coach-patterns"
    >
      <div class="card-head">
        <h2>На чём сосредоточиться</h2>
        <small>По выбранным партиям</small>
      </div>
      ${habitCardsHTML(r.insights)}
      <p class="method">${esc(r.insights?.note ?? '')}</p>
    </section>
    <section
      class="card"
      id="coach-plan"
    >
      <div class="card-head">
        <h2>План на семь дней</h2>
        <small>По 15 минут · отмечайте выполненное</small>
      </div>
      <div class="coach-plan">
        ${r.plan
          .map(
            (d) => /* HTML */ `
              <article class="coach-day">
                <label>
                  <input
                    type="checkbox"
                    data-coach-day="${d.day}"
                    ${completed.includes(d.day) ? 'checked' : ''}
                  />
                  <strong>День ${d.day} · ${esc(d.title)}</strong>
                </label>
                <p>${esc(d.task)}</p>
                <div class="coach-links">
                  ${d.examples.slice(0, 3).map(exampleLink).join('')}
                </div>
              </article>
            `,
          )
          .join('')}
      </div>
      <p class="subtle">
        Отметки сохраняются в этом браузере на текущую неделю с учётом профиля и
        фильтров.
      </p>
    </section>
    <section
      class="card"
      id="coach-examples"
    >
      <div class="card-head">
        <h2>Позиции для разбора</h2>
        <small>До 12 ошибок с наибольшей потерей ожидаемого результата</small>
      </div>
      ${
        r.examples.length
          ? r.examples
              .map(
                (e) => /* HTML */ `
                  <details class="coach-example">
                    <summary>
                      ${esc(e.opponent)} · ${esc(e.san)} · полуход ${e.ply} ·
                      ${esc(e.format)}
                    </summary>
                    ${explanationHTML(e)}
                    <p>${exampleLink(e)}</p>
                  </details>
                `,
              )
              .join('')
          : '<p>В выбранных оценённых ходах нет ошибок и зевков. Расширьте период или выберите партии с готовым анализом.</p>'
      }
    </section>
    <section
      class="card"
      id="coach-progress"
    >
      <div class="card-head"><h2>Как меняется частота ошибок</h2></div>
      ${
        r.progress.length
          ? r.progress
              .map(
                (p) => /* HTML */ `
                  <div class="coach-pattern">
                    <h3>
                      ${esc(p.format)} ·
                      ${p.source === 'verified' ? 'новый анализ' : 'исторические оценки'}
                    </h3>
                    <p>
                      Предыдущие ${p.previous.games} партий:
                      ${p.previous.errors} ошибок на ${p.previous.moves} ходов
                      (${p.previous.rate}%). Последние ${p.recent.games}:
                      ${p.recent.errors} на ${p.recent.moves}
                      (${p.recent.rate}%).
                    </p>
                    <p>
                      <strong>
                        ${p.change < 0 ? 'Снижение' : p.change > 0 ? 'Рост' : 'Без изменения'}:
                        ${Math.abs(p.change)} п. п.
                      </strong>
                    </p>
                  </div>
                `,
              )
              .join('')
          : '<p>Для сравнения нужны две группы партий одного формата с одним источником анализа; в каждой — не меньше минимальной выборки из настроек (и не меньше трёх партий).</p>'
      }
      <p class="method">
        Две последние группы до 20 партий. Различия соперников, позиций и
        глубины анализа могут влиять на результат.
      </p>
    </section>
    <details class="card">
      <summary>Данные и ограничения</summary>
      <p>
        В выборке ${r.coverage.total} партий: новый анализ —
        ${r.coverage.verified}, исторические оценки — ${r.coverage.recovered},
        без оценок — ${r.coverage.missing}. Использованы свои оценённые ходы из
        ${r.coverage.used} партий. Исторические оценки
        ${r.coverage.includeRecovered ? 'включены' : 'исключены'}.
      </p>
      ${r.warnings
        .map(
          (s) => /* HTML */ `
            <p class="method">${esc(s)}</p>
          `,
        )
        .join('')}
    </details>
  `;
}

import { formatDate, formatDateTime } from '../shared/date-format.mjs';
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  );
const number = (v, d = 0) =>
  Number.isFinite(v)
    ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(v)
    : '—';
const format = {
  rapid: 'Рапид',
  blitz: 'Блиц',
  bullet: 'Пуля',
  daily: 'Заочные',
};
const focus = {
  safety: 'Проверка ответа соперника',
  conversion: 'Сохранение перевеса',
};
const card = (title, body) => /* HTML */ `
  <section class="card">
    <div class="card-head"><h2>${title}</h2></div>
    ${body}
  </section>
`;
const rate = (s) =>
  s?.evaluated
    ? /* HTML */ `
        ${number(s.errorRate, 1)}%
        <small class="subtle">(${s.errors} / ${s.evaluated})</small>
      `
    : 'Пока нет оценённых позиций';
export function randomPracticeHTML(practice) {
  const pool = practice.random ?? {
    total: practice.archive?.length ?? 0,
    puzzles: practice.archive ?? [],
    solved: 0,
  };
  return card(
    'Случайные задачи из моих партий',
    /* HTML */ `
      <p class="subtle">
        Без дневного лимита. Расписание учебного цикла не меняется.
      </p>
      <div class="learning-heading">
        <span class="subtle">
          В наборе:
          <strong id="random-total">${number(pool.total)}</strong>
          · Самостоятельно решено:
          <strong id="random-solved">${number(pool.solved)}</strong>
        </span>
      </div>
      <div class="section-actions">
        <button
          class="button"
          data-action="random-puzzle"
          ${pool.total ? '' : 'disabled'}
        >
          Решать случайную задачу
        </button>
        <button
          class="button secondary"
          data-action="random-generate"
        >
          Добавить до 5 новых задач
        </button>
      </div>
      <div id="random-generation"></div>
      ${
        !pool.total
          ? '<p class="subtle">Набор пока пуст. Нажмите «Добавить до 5 новых задач».</p>'
          : /* HTML */ `
              <details class="learning-library">
                <summary>Выбрать задачу из набора (${pool.total})</summary>
                <div class="puzzle-list">
                  ${pool.puzzles
                    .map(
                      (p, i) => /* HTML */ `
                        <article
                          class="card puzzle-card"
                          tabindex="0"
                          role="button"
                          aria-label="Случайная задача ${i + 1}"
                          data-puzzle="${esc(p.id)}"
                          data-practice-mode="random"
                        >
                          <div
                            class="mini-board"
                            id="mini-random-${esc(p.id)}"
                          ></div>
                          <h3>
                            Позиция ${i + 1} ·
                            ${p.color === 'w' ? 'белые' : 'чёрные'}
                          </h3>
                          <p class="subtle">
                            Ходов решающего: ${number(p.playerMoves)}
                          </p>
                        </article>
                      `,
                    )
                    .join('')}
                </div>
              </details>
            `
      }
    `,
  );
}
export function learningViewHTML(report, practice) {
  const c = report.cycle,
    history = learningHistoryHTML(report.history ?? []);
  const guide = /* HTML */ `
    <ol class="learning-steps">
      <li>
        <strong>Реши</strong>
        <span>Три позиции из своих партий.</span>
      </li>
      <li>
        <strong>Повтори</strong>
        <span>
          После ошибки или подсказки — через 10 минут. Самостоятельно: через 1,
          2, 4 дня и далее.
        </span>
      </li>
      <li>
        <strong>Проверь прогресс</strong>
        <span>Сравни ошибки до и после цикла.</span>
      </li>
    </ol>
  `;
  if (!c)
    return (
      history +
      card(
        'Учимся на собственных ошибках',
        /* HTML */ `
          ${guide}
          <div class="learning-options">
            <label>
              Формат
              <select id="learning-format">
                <option value="rapid">Рапид</option>
                <option value="blitz">Блиц</option>
                <option value="bullet">Пуля</option>
                <option value="daily">Заочные</option>
              </select>
            </label>
            <label>
              Направление
              <select id="learning-focus">
                <option value="safety">Проверка ответа соперника</option>
                <option value="conversion">Сохранение перевеса</option>
              </select>
            </label>
          </div>
          <button
            class="button"
            data-action="learning-start"
          >
            Начать учебный цикл
          </button>
          <p class="method">
            Исходная выборка — последние 100 партий выбранного формата.
          </p>
        `,
      ) +
      '<div id="puzzle-workspace"></div><br>' +
      randomPracticeHTML(practice)
    );
  const p = report.progress,
    done = practice.today.completed,
    goal = c.dailyGoal,
    ready = report.ready;
  const progress = card(
    'Прогресс в новых партиях',
    /* HTML */ `
      <p class="subtle">
        ${esc({ humans: 'Люди', bots: 'Боты', all: 'Все' }[c.opponentType ?? 'all'])}
        · ${esc(format[c.format])} · цикл с
        ${formatDate(new Date(c.startedAt), 'ru-RU')}
      </p>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Показатель</th>
              <th>До начала цикла</th>
              <th>Новые партии</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Партий с новым анализом</td>
              <td>${c.baseline.analysed} / ${c.baseline.games}</td>
              <td>${p.analysed} / ${p.games}</td>
            </tr>
            <tr>
              <td>Серьёзные ошибки в равных позициях</td>
              <td>${rate(c.baseline)}</td>
              <td>${rate(p)}</td>
            </tr>
            <tr>
              <td>Победы после устойчивого перевеса +2</td>
              <td>
                ${c.baseline.reached ? `${c.baseline.wins} / ${c.baseline.reached}` : '—'}
              </td>
              <td>${p.reached ? `${p.wins} / ${p.reached}` : '—'}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p role="status">
        ${report.baselineReady === false ? 'Для исходной выборки нужны 20 проанализированных партий и 100 подходящих ходов. Дополните анализ и начните новый цикл. Задачи доступны уже сейчас.' : ready ? `Изменение частоты ошибок: ${report.change > 0 ? '+' : ''}${number(report.change, 1)} п.п. ${report.change < 0 ? 'В новых партиях ошибки встречаются реже.' : report.change > 0 ? 'В новых партиях ошибки встречаются чаще.' : 'Пока без изменения.'}` : `Для сравнения: ${p.analysed} / 20 новых партий, ${p.evaluated} / 100 подходящих ходов.`}
      </p>
      <details class="learning-library">
        <summary>Условия сравнения</summary>
        <p class="method">
          ${esc(report.note)} На сравнение влияют глубина анализа и сложность
          позиций.
        </p>
      </details>
      <button
        class="button secondary small"
        data-action="learning-refresh"
      >
        Обновить после новых партий
      </button>
      <a
        class="button ghost small"
        href="#settings"
      >
        Импорт и анализ новых партий
      </a>
    `,
  );
  return (
    history +
    card(
      c.status === 'paused' ? 'Учебный цикл на паузе' : 'Занятие на сегодня',
      /* HTML */ `
        ${trainingControls(c, 'learning')}
        <div class="learning-heading">
          <div>
            <strong>${esc(focus[c.focus])}</strong>
            <p class="subtle">
              ${esc({ humans: 'Люди', bots: 'Боты', all: 'Все' }[c.opponentType ?? 'all'])}
              · ${esc(format[c.format])} · около 10–15 минут
            </p>
          </div>
          <span class="pill">Сегодня ${done} / ${goal} позиций</span>
        </div>
        <div class="learning-numbers">
          <div>
            <strong>${practice.due}</strong>
            <span>В очереди на сейчас</span>
          </div>
          <div>
            <strong>${practice.today.clean}</strong>
            <span>Самостоятельно сегодня</span>
          </div>
          <div>
            <strong>${practice.mastered}</strong>
            <span>Закреплено повторениями</span>
          </div>
        </div>
        <div class="section-actions">
          <button
            class="button"
            data-action="practice-session"
            ${c.status === 'paused' || !practice.queue.length || (done >= goal && !practice.repeatQueue?.length) ? 'disabled' : ''}
          >
            ${done >= goal ? (practice.repeatQueue?.length ? 'Повторить назначенные позиции' : 'План на сегодня выполнен') : 'Начать занятие · до 3 позиций'}
          </button>
          <button
            class="button secondary"
            data-action="generate-puzzles"
            ${c.status === 'paused' ? 'disabled' : ''}
          >
            Подготовить ещё до 5 позиций
          </button>
        </div>
        ${
          !practice.due
            ? /* HTML */ `
                <p class="subtle">
                  ${practice.nextDue ? 'Ближайшее повторение: ' + formatDateTime(new Date(practice.nextDue), 'ru-RU') : practice.total ? 'Все позиции пока отложены.' : 'Подготовьте первый набор позиций.'}
                </p>
              `
            : ''
        }
        <details class="learning-library">
          <summary>Правила повторений</summary>
          ${guide}
          <p class="method">
            «Закреплено» — три самостоятельных решения в назначенные дни. Ранний
            повтор не увеличивает интервал. Повторы доступны и после дневного
            плана.
          </p>
        </details>
        <div id="training-generation"></div>
      `,
    ) +
    /* HTML */ `
      <div id="puzzle-workspace"></div>
      <br />
      ${randomPracticeHTML(practice)}
      <br />
      ${progress}
      <details class="learning-library">
        <summary>Все позиции цикла (${practice.total})</summary>
        <div class="puzzle-list">
          ${practice.puzzles
            .map(
              (p, i) => /* HTML */ `
                <article
                  class="card puzzle-card"
                  tabindex="0"
                  role="button"
                  aria-label="Открыть упражнение ${i + 1}"
                  data-puzzle="${esc(p.id)}"
                >
                  <div
                    class="mini-board"
                    id="mini-${esc(p.id)}"
                  ></div>
                  <h3>
                    Упражнение ${i + 1} ·
                    ${p.color === 'w' ? 'белые' : 'чёрные'}
                  </h3>
                  <p class="subtle">
                    ${Date.parse(p.dueAt) <= Date.now() ? 'Пора повторить' : 'Повтор: ' + formatDateTime(new Date(p.dueAt), 'ru-RU')}
                  </p>
                </article>
              `,
            )
            .join('')}
        </div>
      </details>
      <details class="learning-library">
        <summary>Настроить следующий цикл</summary>
        <p class="method">
          Предыдущая исходная выборка сохранится. Расписание повторений не
          сбрасывается.
        </p>
        <div class="learning-options">
          <label>
            Формат
            <select id="learning-format">
              ${Object.entries(format)
                .map(
                  ([key, name]) => /* HTML */ `
                    <option
                      value="${key}"
                      ${key === c.format ? 'selected' : ''}
                    >
                      ${name}
                    </option>
                  `,
                )
                .join('')}
            </select>
          </label>
          <label>
            Направление
            <select id="learning-focus">
              ${Object.entries(focus)
                .map(
                  ([key, name]) => /* HTML */ `
                    <option
                      value="${key}"
                      ${key === c.focus ? 'selected' : ''}
                    >
                      ${name}
                    </option>
                  `,
                )
                .join('')}
            </select>
          </label>
        </div>
        <button
          class="button secondary"
          data-action="learning-restart"
        >
          Начать новый цикл с этими настройками
        </button>
      </details>
    `
  );
}

export function trainingControls(t, kind) {
  const paused = t.status === 'paused';
  return /* HTML */ `
    <div class="section-actions training-lifecycle">
      <span class="pill">${paused ? 'Пауза' : 'В работе'}</span>
      <button
        class="button secondary small"
        data-training-kind="${kind}"
        data-training-id="${esc(t.id)}"
        data-training-action="${paused ? 'resume' : 'pause'}"
      >
        ${paused ? 'Продолжить' : 'Приостановить'}
      </button>
      <button
        class="button ghost small"
        data-training-kind="${kind}"
        data-training-id="${esc(t.id)}"
        data-training-action="complete"
      >
        Завершить
      </button>
    </div>
  `;
}
function learningHistoryHTML(history) {
  if (!history.length) return '';
  return /* HTML */ `
    <details class="card learning-library">
      <summary>Завершённые учебные циклы · ${history.length}</summary>
      ${history
        .map(
          (c) => /* HTML */ `
            <article class="coach-pattern">
              <h3>${esc(focus[c.focus])} · ${esc(format[c.format])}</h3>
              <p class="subtle">
                ${formatDate(new Date(c.startedAt), 'ru-RU')} —
                ${formatDate(new Date(c.completedAt), 'ru-RU')}
              </p>
              <p>
                Упражнений: ${number(c.finalReport?.practice?.attempts)} ·
                самостоятельно: ${number(c.finalReport?.practice?.clean)}.
              </p>
              <p>
                Частота ошибок: ${rate(c.baseline)} →
                ${rate(c.finalReport?.progress)}.
              </p>
              <p class="method">
                ${c.finalReport?.ready ? 'Изменение: ' + number(c.finalReport.change, 1) + ' п. п.' : 'Для сравнения недостаточно данных.'}
              </p>
            </article>
          `,
        )
        .join('')}
    </details>
    <br />
  `;
}

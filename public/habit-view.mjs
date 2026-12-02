import { formatDate } from '../shared/date-format.mjs';
import { trainingControls } from './learning-view.mjs';
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  );
const number = (v) =>
  Number.isFinite(v)
    ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(v)
    : '—';
const formats = {
  rapid: 'Рапид',
  blitz: 'Блиц',
  bullet: 'Пуля',
  daily: 'Заочные',
};
const presets = { quick: 'быстрый', standard: 'стандартный', deep: 'глубокий' };
export function habitCardsHTML(report, limit = 3) {
  const priorities = report?.priorities ?? [];
  return priorities.length
    ? priorities
        .slice(0, limit)
        .map(
          (p) => /* HTML */ `
            <article class="coach-pattern habit-card">
              <h3>${esc(p.title)}</h3>
              <p class="subtle">
                ${esc({ humans: 'Люди', bots: 'Боты', all: 'Все' }[p.opponentType ?? 'humans'])}
                · ${esc(formats[p.format] ?? p.format)} ·
                ${esc(presets[p.preset] ?? p.preset)} анализ ·
                ${esc(p.confidence)}
              </p>
              <p>
                <strong>${p.errors} ошибок в ${p.affectedGames} партиях</strong>
                · ${number(p.rate)}% из ${p.evaluated} ${esc(p.unit)}.
              </p>
              <p>${esc(p.hypothesis)}</p>
              <p>
                <strong>Что делать:</strong>
                ${esc(p.action)}
              </p>
              <div class="section-actions">
                <button
                  class="button"
                  data-habit-key="${esc(p.key)}"
                >
                  Тренировать эту проблему
                </button>
              </div>
              <details>
                <summary>Разобрать примеры</summary>
                ${p.examples
                  .map(
                    (e) => /* HTML */ `
                      <p>
                        <a
                          href="#game/${encodeURIComponent(e.gameId)}/${e.ply}"
                        >
                          ${esc(e.opponent)} · ${esc(e.san)}
                        </a>
                        <br />
                        <small>${esc(e.evidence)}</small>
                      </p>
                    `,
                  )
                  .join('')}
              </details>
            </article>
          `,
        )
        .join('')
    : /* HTML */ `
        <p class="subtle">
          ${esc(
            report?.note?.startsWith('Для выводов')
              ? report.note
              : 'Пока повторяемость не подтверждена: нужны 3 ошибки в 3 разных партиях и не менее 30 подходящих ходов одного формата и режима анализа.',
          )}
        </p>
      `;
}
export function habitTrainingHTML(trainings) {
  const completed = (trainings ?? []).filter((t) => t.status === 'completed');
  trainings = (trainings ?? []).filter((t) => t.status !== 'completed');
  if (completed.length)
    return (
      habitTrainingHTML(trainings) +
      /* HTML */ `
        <details class="card learning-library">
          <summary>
            Завершённая работа над привычками · ${completed.length}
          </summary>
          ${completed
            .map(
              (t) => /* HTML */ `
                <article class="coach-pattern">
                  <h3>${esc(t.title)}</h3>
                  <p>
                    ${number(t.baseline.rate)}% →
                    ${number(t.progress.rate)}${t.progress.rate === null ? '' : '%'}.
                    ${t.ready ? 'Изменение: ' + number(t.change) + ' п. п.' : 'Для сравнения недостаточно данных.'}
                  </p>
                  <p class="subtle">
                    Завершено: ${formatDate(new Date(t.completedAt), 'ru-RU')}
                  </p>
                </article>
              `,
            )
            .join('')}
        </details>
        <br />
      `
    );
  if (!trainings?.length) return '';
  return /* HTML */ `
    <section class="card">
      <h2>Работа над привычками</h2>
      <div id="habit-generation"></div>
      ${trainings
        .map(
          (t) => /* HTML */ `
            <article class="coach-pattern">
              <h3>${esc(t.title)}</h3>
              ${trainingControls(t, 'habits')}
              <p class="subtle">
                ${esc({ humans: 'Люди', bots: 'Боты', all: 'Все' }[t.opponentType ?? 'humans'])}
                · ${esc(formats[t.format] ?? t.format)} ·
                ${esc(presets[t.preset] ?? t.preset)} анализ · с
                ${formatDate(new Date(t.startedAt), 'ru-RU')}
              </p>
              <p>
                До начала:
                <strong>${number(t.baseline.rate)}%</strong>
                (${t.baseline.errors} / ${t.baseline.evaluated}). В новых
                партиях:
                <strong>
                  ${number(t.progress.rate)}${t.progress.rate === null ? '' : '%'}
                </strong>
                (${t.progress.errors} / ${t.progress.evaluated}).
              </p>
              <p>
                ${t.ready ? `Изменение: ${t.change > 0 ? '+' : ''}${number(t.change)} п. п. Разница сама по себе не доказывает эффект занятий.` : `Для сравнения нужны 5 партий и 30 подходящих ходов в каждой группе. Новая группа: ${t.progress.games} партий, ${t.progress.evaluated} ходов.`}
              </p>
              <div class="section-actions">
                <button
                  class="button"
                  data-habit-session="${esc(t.id)}"
                  ${t.puzzles.length && t.status !== 'paused' ? '' : 'disabled'}
                >
                  Решать позиции · ${t.puzzles.length}
                </button>
                <button
                  class="button secondary"
                  data-habit-refill="${esc(t.id)}"
                  ${t.status === 'paused' ? 'disabled' : ''}
                >
                  Добавить до 5 позиций
                </button>
              </div>
            </article>
          `,
        )
        .join('')}
      <p class="method">
        Только партии, сыгранные после начала работы, с тем же форматом и
        режимом анализа. Решения задач не меняют исходную выборку или расписание
        учебного цикла.
      </p>
    </section>
    <br />
  `;
}

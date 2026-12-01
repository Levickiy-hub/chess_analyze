export const ANALYSIS_LABELS = {
  pending: 'Не анализировалась',
  queued: 'В очереди',
  running: 'Рассчитывается',
  quick: 'Быстрый',
  standard: 'Стандартный',
  deep: 'Глубокий',
};
const presets = new Set(['quick', 'standard', 'deep']);
const count = (n) => (Number.isInteger(n) && n >= 0 ? n : 0);
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  );

export function analysisQueue(jobs) {
  const result = new Map();
  for (const job of jobs) {
    if (
      job.kind !== 'analysis' ||
      !['running', 'queued'].includes(job.status) ||
      !Array.isArray(job.data?.gameIds)
    )
      continue;
    const d = job.data,
      index = count(d.index);
    for (const [offset, id] of d.gameIds.slice(index).entries()) {
      const running =
        job.status === 'running' && offset === 0 && d.currentGame === id;
      if (result.get(id)?.state === 'running') continue;
      result.set(id, {
        state: running ? 'running' : 'queued',
        preset: presets.has(d.preset) ? d.preset : null,
        progress: running
          ? {
              done: Math.min(count(d.ply), count(d.plies)),
              total: count(d.plies),
            }
          : null,
      });
    }
  }
  return result;
}
export function withAnalysisJob(saved, job) {
  const base = presets.has(saved?.savedPreset) ? saved.savedPreset : 'pending';
  return {
    ...saved,
    state: job?.state ?? base,
    preset: job?.preset ?? saved?.savedPreset ?? null,
    progress: job?.progress ?? null,
  };
}
export function analysisStatusHTML(info = {}, { compact = false } = {}) {
  const state = Object.hasOwn(ANALYSIS_LABELS, info.state)
      ? info.state
      : 'pending',
    label = ANALYSIS_LABELS[state];
  const title = [];
  if (compact) title.push(label);
  if (info.preset && presets.has(info.preset))
    title.push('Режим: ' + ANALYSIS_LABELS[info.preset]);
  if (info.depth)
    title.push(
      `Фактическая глубина сохранённого анализа: ${info.depth.min === info.depth.max ? info.depth.min : info.depth.min + '–' + info.depth.max} (${info.depth.positions} позиций)`,
    );
  else if (info.savedPreset) title.push('Фактическая глубина не сохранена');
  if (state === 'pending')
    title.push('Нет анализа текущего Stockfish с известным режимом');
  if (['queued', 'running'].includes(state) && info.savedPreset)
    title.push('Предыдущий анализ: ' + ANALYSIS_LABELS[info.savedPreset]);
  const progress =
    state === 'running' && info.progress?.total
      ? /* HTML */ `
          <span class="secondary-text">
            ${info.progress.done} / ${info.progress.total} позиций
          </span>
        `
      : '';
  const short = {
    pending: 'Нет анализа',
    queued: 'Очередь',
    running: 'Расчёт',
    quick: 'Быстр.',
    standard: 'Станд.',
    deep: 'Глубок.',
  };
  return /* HTML */ `
    <span
      class="pill ${presets.has(state) ? 'verified' : state}"
      title="${esc(title.join('. '))}"
    >
      ${compact ? short[state] : label}
    </span>
    ${progress}
  `;
}

import { ANALYSIS_LABELS } from '../shared/analysis-status.mjs';
export {
  ANALYSIS_LABELS,
  analysisQueue,
  withAnalysisJob,
} from '../shared/analysis-status.mjs';
const presets = new Set(['quick', 'standard', 'deep']);
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  );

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

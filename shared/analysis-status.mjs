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

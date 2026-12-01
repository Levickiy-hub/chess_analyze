export const trainingStatus = (data) => data.status ?? 'active';
export function duringTraining(data, time, now = Date.now()) {
  return (
    Number.isFinite(time) &&
    time >= Date.parse(data.startedAt) &&
    time <= now &&
    !(data.pauses ?? []).some(
      (p) =>
        time >= Date.parse(p.from) &&
        time < (p.to ? Date.parse(p.to) : now + 1),
    )
  );
}
export function transitionTraining(
  store,
  table,
  profile,
  id,
  action,
  report,
  now = Date.now(),
) {
  if (
    !['learning_cycles', 'habit_training'].includes(table) ||
    !['pause', 'resume', 'complete'].includes(action)
  )
    throw new Error('Неизвестное действие тренировки.');
  const row = store.db
    .prepare(`SELECT data,started_at FROM ${table} WHERE id=? AND profile=?`)
    .get(id, profile);
  if (!row) throw new Error('Тренировка не найдена.');
  const data = JSON.parse(row.data),
    status = trainingStatus(data),
    at = new Date(now).toISOString();
  if (status === 'completed') {
    if (action === 'complete') return { id, ...data };
    throw new Error(
      'Завершённая тренировка доступна в истории. Начните новую.',
    );
  }
  if (action === 'pause' && status === 'active') {
    data.pauses ??= [];
    data.pauses.push({ from: at });
    data.status = 'paused';
  }
  if (action === 'resume' && status === 'paused') {
    if (table === 'learning_cycles') {
      const other = store.db
        .prepare(
          'SELECT id,data FROM learning_cycles WHERE profile=? AND id<>?',
        )
        .all(profile, id)
        .find((r) => {
          const d = JSON.parse(r.data);
          return (
            trainingStatus(d) === 'active' &&
            (d.opponentType ?? 'all') === (data.opponentType ?? 'all')
          );
        });
      if (other)
        throw new Error('Сначала приостановите или завершите текущий цикл.');
    }
    data.pauses.at(-1).to = at;
    data.status = 'active';
  }
  if (action === 'complete') {
    data.finalReport = report;
    data.status = 'completed';
    data.completedAt = at;
  }
  store.db
    .prepare(`UPDATE ${table} SET data=? WHERE id=? AND profile=?`)
    .run(JSON.stringify(data), id, profile);
  return { id, startedAt: row.started_at, ...data };
}

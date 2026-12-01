import { studyLine } from './opening-study.mjs';
export function openingProgress(store, profile) {
  const sessions = store.db
    .prepare(
      'SELECT data FROM opening_progress WHERE profile=? ORDER BY updated_at DESC,rowid DESC',
    )
    .all(profile)
    .map((r) => JSON.parse(r.data));
  const attempts = store.db
    .prepare(
      'SELECT line_id,color,data FROM opening_attempts WHERE profile=? ORDER BY finished_at DESC,rowid DESC',
    )
    .all(profile);
  const summary = {};
  for (const a of attempts) {
    const d = JSON.parse(a.data),
      key = a.line_id + '|' + a.color;
    summarize(summary, key, d);
  }
  return { sessions, summary, last: sessions[0] ?? null };
}
function summarize(summary, key, d) {
  const s = (summary[key] ??= { attempts: 0, clean: 0, lastAt: d.updatedAt });
  s.attempts++;
  if (!d.assisted && !d.mistakes) s.clean++;
}
export function saveOpeningProgress(store, profile, input, now = Date.now()) {
  const { lineId, color, practice, ply, mistakes, assisted, attemptId } = input;
  if (
    typeof lineId !== 'string' ||
    !['w', 'b'].includes(color) ||
    typeof practice !== 'boolean' ||
    typeof assisted !== 'boolean' ||
    !Number.isInteger(mistakes) ||
    mistakes < 0 ||
    mistakes > 100000 ||
    typeof attemptId !== 'string' ||
    !/^[a-f0-9-]{36}$/i.test(attemptId)
  )
    throw new Error('Некорректный прогресс дебюта.');
  const line = studyLine(lineId),
    mode = practice ? 'practice' : 'browse';
  if (
    input.pgn !== line.pgn ||
    !Number.isInteger(ply) ||
    ply < 0 ||
    ply > line.moves.length ||
    (practice && ply < line.moves.length && line.moves[ply].color !== color)
  )
    throw new Error('Позиция не соответствует справочному варианту.');
  const oldRow = store.db
      .prepare(
        'SELECT data FROM opening_progress WHERE profile=? AND line_id=? AND color=? AND mode=?',
      )
      .get(profile, lineId, color, mode),
    old = oldRow ? JSON.parse(oldRow.data) : null;
  if (
    old?.attemptId === attemptId &&
    practice &&
    (ply < old.ply || mistakes < old.mistakes || (old.assisted && !assisted))
  )
    throw new Error('Прогресс повторения не может быть уменьшен.');
  const data = {
    lineId,
    color,
    practice,
    ply,
    mistakes,
    assisted,
    attemptId,
    pgn: line.pgn,
    correct: practice
      ? line.moves.slice(0, ply).filter((m) => m.color === color).length
      : 0,
    updatedAt: new Date(now).toISOString(),
  };
  store.transaction(() => {
    store.db
      .prepare(
        'INSERT INTO opening_progress VALUES(?,?,?,?,?,?) ON CONFLICT(profile,line_id,color,mode) DO UPDATE SET updated_at=excluded.updated_at,data=excluded.data',
      )
      .run(profile, lineId, color, mode, data.updatedAt, JSON.stringify(data));
    if (practice && data.correct > 0 && ply === line.moves.length)
      store.db
        .prepare('INSERT OR IGNORE INTO opening_attempts VALUES(?,?,?,?,?,?)')
        .run(
          attemptId,
          profile,
          lineId,
          color,
          data.updatedAt,
          JSON.stringify(data),
        );
  });
  return data;
}

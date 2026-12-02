import {
  NORMALIZATION_VERSION,
  upgradeSavedGame,
} from '../chess/game-normalization.mjs';

export function prepareGameDates(store) {
  store.transaction(() => {
    const columns = store.db.prepare('PRAGMA table_xinfo(games)').all();
    if (!columns.some((column) => column.name === 'normalization_version'))
      store.db.exec(`ALTER TABLE games ADD COLUMN normalization_version
        GENERATED ALWAYS AS (json_extract(data,'$.normalizationVersion')) VIRTUAL`);
    store.db
      .exec(`CREATE INDEX IF NOT EXISTS games_profile_normalization ON games(profile,normalization_version);
      CREATE INDEX IF NOT EXISTS games_profile_date ON games(profile,end_time,id)`);
  });
  normalizeGameDates(store);
}

export function normalizeGameDates(store, profile) {
  const where = `${profile === undefined ? '' : 'profile=? AND '}normalization_version IS NOT ?`,
    params = [
      ...(profile === undefined ? [] : [profile]),
      NORMALIZATION_VERSION,
    ];
  const pending = store.db
    .prepare(
      `SELECT 1 FROM games INDEXED BY games_profile_normalization WHERE ${where} LIMIT 1`,
    )
    .get(...params);
  if (!pending) return 0;
  const count = store.transaction(() => {
    // Read under the write lock so a concurrent import cannot be overwritten.
    const rows = store.db
      .prepare(
        `SELECT id,data FROM games INDEXED BY games_profile_normalization WHERE ${where}`,
      )
      .all(...params);
    const update = store.db.prepare(
      'UPDATE games SET end_time=?,data=? WHERE id=?',
    );
    for (const row of rows) {
      const game = upgradeSavedGame(JSON.parse(row.data));
      update.run(game.end, JSON.stringify(game), row.id);
    }
    return rows.length;
  });
  if (!count) return 0;
  for (const name of [
    'gameCache',
    'analysisCache',
    'analysisLoaded',
    'candidateCache',
    'sessionCache',
    'summaryCache',
  ])
    store[name].clear();
  store.revision++;
  return count;
}

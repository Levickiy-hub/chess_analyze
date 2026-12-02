import {
  SUMMARY_VERSION,
  analysisSummary,
  summaryGameKey,
} from '../analysis/analysis-summary.mjs';
import { upgradeSavedAnalysis } from '../analysis/analysis-result.mjs';
import { saveAnalysisHistory } from './history-index.mjs';

export function saveAnalysisSummary(
  store,
  analysis,
  game,
  summary = analysisSummary(analysis, game),
) {
  store.db
    .prepare(
      `INSERT OR REPLACE INTO analysis_summaries(analysis_id,version,game_key,data)
    VALUES(?,?,?,?)`,
    )
    .run(
      analysis.id,
      SUMMARY_VERSION,
      summaryGameKey(game),
      JSON.stringify(summary),
    );
  saveAnalysisHistory(store, summary, game);
  return summary;
}

export function loadAnalysisSummaries(store, profile, games) {
  store.refresh();
  const cache = store.summaryCache;
  const cacheKey = (id) => JSON.stringify([profile, id]);
  const missing = games.filter((game) => !cache.has(cacheKey(game.id)));
  // Bound memory while converting old analyses on their first use.
  for (let offset = 0; offset < missing.length; offset += 25) {
    const batch = missing.slice(offset, offset + 25),
      byId = new Map(batch.map((game) => [game.id, game])),
      keys = new Map(batch.map((game) => [game.id, summaryGameKey(game)]));
    const rows = store.db
      .prepare(
        `SELECT a.id AS source_id,a.game_id,s.data,s.game_key
      FROM games g JOIN analyses a ON a.rowid=(SELECT selected.rowid FROM analyses selected WHERE selected.game_id=g.id
        ORDER BY CASE selected.source WHEN 'verified' THEN 1 ELSE 0 END DESC,
          selected.created_at DESC,selected.rowid DESC LIMIT 1)
      LEFT JOIN analysis_summaries s ON s.analysis_id=a.id AND s.version=?
      WHERE g.profile=? AND g.id IN (SELECT value FROM json_each(?))`,
      )
      .all(
        SUMMARY_VERSION,
        profile,
        JSON.stringify(batch.map((game) => game.id)),
      );
    for (const row of rows) {
      const compact = row.data && row.game_key === keys.get(row.game_id);
      const data = compact
        ? row.data
        : store.db
            .prepare('SELECT data FROM analyses WHERE id=?')
            .get(row.source_id).data;
      const saved = JSON.parse(data),
        game = byId.get(row.game_id);
      saved.id ??= row.source_id;
      const summary = compact
        ? saved
        : saveAnalysisSummary(store, upgradeSavedAnalysis(saved, game), game);
      cache.set(cacheKey(row.game_id), summary);
    }
    for (const game of batch)
      if (!cache.has(cacheKey(game.id))) cache.set(cacheKey(game.id), null);
  }
  return new Map(
    games
      .filter((game) => cache.get(cacheKey(game.id)))
      .map((game) => [game.id, cache.get(cacheKey(game.id))]),
  );
}

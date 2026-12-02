import {
  SUMMARY_VERSION,
  summaryGameKey,
} from '../analysis/analysis-summary.mjs';
import { gameListRow } from '../games/game-list.mjs';

export const HISTORY_VERSION = `history-v1:${SUMMARY_VERSION}`;

export function prepareHistoryIndex(store) {
  store.db.exec(`
    CREATE TABLE IF NOT EXISTS game_history(
      game_id TEXT PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
      version TEXT NOT NULL,profile TEXT NOT NULL,end_time INTEGER,color TEXT,outcome TEXT,
      rating REAL,opponent_rating REAL,opponent TEXT,opponent_type TEXT,opening TEXT,opening_search TEXT,
      format TEXT,control TEXT,reason TEXT,rated INTEGER,plies INTEGER,phases TEXT NOT NULL,
      official_accuracy REAL,official_opponent_accuracy REAL,game_key TEXT NOT NULL,data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS game_history_profile_date ON game_history(profile,end_time,game_id);
    CREATE TABLE IF NOT EXISTS analysis_history(
      analysis_id TEXT PRIMARY KEY REFERENCES analyses(id) ON DELETE CASCADE,
      version TEXT NOT NULL,game_key TEXT NOT NULL,source TEXT,analysis_version TEXT,saved_preset TEXT,
      accuracy REAL,opponent_accuracy REAL,depth_min INTEGER,depth_max INTEGER,depth_count INTEGER,
      categories TEXT NOT NULL,motifs TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS invalidate_game_history AFTER UPDATE OF data ON games
      BEGIN DELETE FROM game_history WHERE game_id=NEW.id; END;
    CREATE TRIGGER IF NOT EXISTS invalidate_analysis_history AFTER UPDATE OF data,source,preset,created_at ON analyses
      BEGIN DELETE FROM analysis_history WHERE analysis_id=NEW.id; END;
  `);
}

export function saveGameHistory(store, game) {
  const row = gameListRow(game, null),
    finite = (value) => (Number.isFinite(value) ? value : null);
  const values = [
    game.id,
    HISTORY_VERSION,
    game.profile,
    finite(game.end),
    game.color,
    game.outcome,
    finite(game.rating),
    finite(game.opponentRating),
    game.opponent,
    game.opponentType ?? 'unknown',
    game.opening,
    game.opening + ' ' + game.eco,
    game.timeClass,
    game.timeControl,
    game.reason,
    game.rated === true ? 1 : 0,
    game.plies,
    JSON.stringify([
      ...new Set((game.moves ?? []).map((move) => move.features?.phase)),
    ]),
    row.chesscomAccuracy,
    row.opponentChesscomAccuracy,
    summaryGameKey(game),
    JSON.stringify(row),
  ];
  store.db
    .prepare(
      `INSERT OR REPLACE INTO game_history VALUES(${values.map(() => '?').join(',')})`,
    )
    .run(...values.map((value) => value ?? null));
}

export function saveAnalysisHistory(store, analysis, game) {
  const row = gameListRow(game, analysis),
    own = (analysis.moves ?? []).filter((move) => move.color === game.color),
    depth = row.analysisInfo.depth;
  const values = [
    analysis.id,
    HISTORY_VERSION,
    summaryGameKey(game),
    analysis.source,
    analysis.version,
    row.analysisInfo.savedPreset,
    row.accuracy,
    row.opponentAccuracy,
    depth?.min,
    depth?.max,
    depth?.positions,
    JSON.stringify([...new Set(own.map((move) => move.category))]),
    JSON.stringify([...new Set(own.flatMap((move) => move.motifs ?? []))]),
  ];
  store.db
    .prepare(
      `INSERT OR REPLACE INTO analysis_history VALUES(${values.map(() => '?').join(',')})`,
    )
    .run(...values.map((value) => value ?? null));
}

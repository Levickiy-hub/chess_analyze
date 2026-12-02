import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  normalizeGame,
  upgradeSavedGame,
} from '../chess/game-normalization.mjs';
import { upgradeSavedAnalysis } from '../analysis/analysis-result.mjs';
import { analysisSummary } from '../analysis/analysis-summary.mjs';
import { NORMALIZATION_VERSION } from '../chess/game-normalization.mjs';
import { opponentKind } from '../games/opponent-kind.mjs';
import { candidateGamesQuery } from './game-query.mjs';
import { prepareGameDates, normalizeGameDates } from './game-dates.mjs';
import { prepareHistoryIndex, saveGameHistory } from './history-index.mjs';
import {
  loadAnalysisSummaries,
  saveAnalysisSummary,
} from './analysis-summaries.mjs';

export const DEFAULT_SETTINGS = {
  timezone: 'Europe/Moscow',
  sessionGap: 45,
  minSample: 5,
  preset: 'quick',
  autoAnalyze: false,
  includeRecovered: true,
  hash: 32,
};

export class Store {
  constructor(filename) {
    this.revision = 0;
    this.gameCache = new Map();
    this.analysisCache = new Map();
    this.analysisLoaded = new Map();
    this.candidateCache = new Map();
    this.sessionCache = new Map();
    this.summaryCache = new Map();
    this.historyReady = new Map();
    this.jobListeners = new Set();
    if (filename !== ':memory:')
      fs.mkdirSync(path.dirname(filename), { recursive: true });
    this.db = new DatabaseSync(filename);
    this.db
      .exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS profiles(username TEXT PRIMARY KEY,data TEXT NOT NULL,last_sync TEXT);
      CREATE TABLE IF NOT EXISTS games(id TEXT PRIMARY KEY,profile TEXT NOT NULL REFERENCES profiles(username),external_id TEXT NOT NULL,end_time INTEGER,format TEXT,color TEXT,outcome TEXT,opening TEXT,rating INTEGER,opponent_rating INTEGER,pgn_hash TEXT,data TEXT NOT NULL, UNIQUE(profile,external_id));
      CREATE INDEX IF NOT EXISTS games_profile_time ON games(profile,end_time DESC);
      CREATE INDEX IF NOT EXISTS games_format_time ON games(profile,format,end_time);
      CREATE TABLE IF NOT EXISTS analyses(id TEXT PRIMARY KEY,game_id TEXT NOT NULL REFERENCES games(id),source TEXT NOT NULL,created_at TEXT NOT NULL,preset TEXT NOT NULL,data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS analyses_game ON analyses(game_id,created_at DESC);
      CREATE TABLE IF NOT EXISTS analysis_summaries(analysis_id TEXT PRIMARY KEY REFERENCES analyses(id) ON DELETE CASCADE,version TEXT NOT NULL,game_key TEXT NOT NULL,data TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS invalidate_analysis_summary AFTER UPDATE OF data,source,preset,created_at ON analyses
        BEGIN DELETE FROM analysis_summaries WHERE analysis_id=NEW.id; END;
      CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,kind TEXT NOT NULL,profile TEXT NOT NULL REFERENCES profiles(username),status TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS jobs_status ON jobs(status,created_at);
      CREATE TABLE IF NOT EXISTS http_cache(url TEXT PRIMARY KEY,etag TEXT,last_modified TEXT,fetched_at TEXT NOT NULL,data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS puzzles(id TEXT PRIMARY KEY,game_id TEXT NOT NULL REFERENCES games(id),profile TEXT NOT NULL,ply INTEGER NOT NULL,data TEXT NOT NULL,due_at TEXT NOT NULL,interval_days REAL NOT NULL DEFAULT 0, UNIQUE(game_id,ply));
      CREATE TABLE IF NOT EXISTS attempts(id TEXT PRIMARY KEY,puzzle_id TEXT NOT NULL REFERENCES puzzles(id),created_at TEXT NOT NULL,correct INTEGER NOT NULL,data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS practice_runs(id TEXT PRIMARY KEY,puzzle_id TEXT NOT NULL REFERENCES puzzles(id),started_at TEXT NOT NULL,finished_at TEXT,data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS practice_runs_puzzle ON practice_runs(puzzle_id,started_at);
      CREATE TABLE IF NOT EXISTS learning_cycles(id TEXT PRIMARY KEY,profile TEXT NOT NULL REFERENCES profiles(username),started_at TEXT NOT NULL,data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS learning_cycles_profile ON learning_cycles(profile,started_at);
      CREATE TABLE IF NOT EXISTS habit_training(id TEXT PRIMARY KEY,profile TEXT NOT NULL REFERENCES profiles(username),started_at TEXT NOT NULL,data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS habit_puzzles(training_id TEXT NOT NULL REFERENCES habit_training(id),puzzle_id TEXT NOT NULL REFERENCES puzzles(id),PRIMARY KEY(training_id,puzzle_id));
      CREATE TABLE IF NOT EXISTS opening_progress(profile TEXT NOT NULL REFERENCES profiles(username),line_id TEXT NOT NULL,color TEXT NOT NULL,mode TEXT NOT NULL,updated_at TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(profile,line_id,color,mode));
      CREATE TABLE IF NOT EXISTS opening_attempts(id TEXT NOT NULL,profile TEXT NOT NULL REFERENCES profiles(username),line_id TEXT NOT NULL,color TEXT NOT NULL,finished_at TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(profile,id));
      CREATE TABLE IF NOT EXISTS quarantine(id TEXT PRIMARY KEY,profile TEXT NOT NULL,error TEXT NOT NULL,data TEXT NOT NULL,created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS position_cache(key TEXT PRIMARY KEY,data TEXT NOT NULL,created_at TEXT NOT NULL);
      PRAGMA user_version=1;`);
    prepareHistoryIndex(this);
    prepareGameDates(this);
  }

  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  refresh() {
    const version = this.db.prepare('PRAGMA data_version').get().data_version;
    if (this.dataVersion !== undefined && version !== this.dataVersion) {
      this.gameCache.clear();
      this.analysisCache.clear();
      this.analysisLoaded.clear();
      this.candidateCache.clear();
      this.sessionCache.clear();
      this.summaryCache.clear();
      this.revision++;
    }
    this.dataVersion = version;
  }

  settings() {
    return {
      ...DEFAULT_SETTINGS,
      ...JSON.parse(
        this.db.prepare("SELECT value FROM metadata WHERE key='settings'").get()
          ?.value ?? '{}',
      ),
    };
  }

  setSettings(patch) {
    const settings = { ...this.settings(), ...patch };
    this.db
      .prepare("INSERT OR REPLACE INTO metadata VALUES('settings',?)")
      .run(JSON.stringify(settings));
    this.revision++;
    return settings;
  }

  profile(name) {
    const row = this.db
      .prepare('SELECT * FROM profiles WHERE username=?')
      .get(name);
    return row
      ? { username: name, ...JSON.parse(row.data), lastSync: row.last_sync }
      : null;
  }

  profiles() {
    return this.db
      .prepare('SELECT username FROM profiles ORDER BY username')
      .all()
      .map((r) => ({
        ...this.profile(r.username),
        games: this.db
          .prepare('SELECT count(*) n FROM games WHERE profile=?')
          .get(r.username).n,
      }));
  }

  saveProfile(name, data = {}) {
    const previous = this.profile(name) ?? {};
    this.db
      .prepare(
        'INSERT INTO profiles(username,data) VALUES(?,?) ON CONFLICT(username) DO UPDATE SET data=excluded.data',
      )
      .run(name, JSON.stringify({ ...previous, ...data, username: name }));
    return this.profile(name);
  }

  importGame(raw, name) {
    try {
      const game = normalizeGame(raw, name);
      game.externalId = game.id;
      game.id = name + ':' + game.id;
      const old = this.db
        .prepare('SELECT pgn_hash FROM games WHERE id=?')
        .get(game.id);
      // Import normalisation is deterministic; never overwrite saved analysis merely for a repeated HTTP snapshot.
      const hash = raw.pgn;
      this.transaction(() => {
        this.db
          .prepare(
            `INSERT INTO games(id,profile,external_id,end_time,format,color,outcome,opening,rating,opponent_rating,pgn_hash,data) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET end_time=excluded.end_time,format=excluded.format,color=excluded.color,outcome=excluded.outcome,opening=excluded.opening,rating=excluded.rating,opponent_rating=excluded.opponent_rating,pgn_hash=excluded.pgn_hash,data=excluded.data`,
          )
          .run(
            game.id,
            name,
            game.externalId,
            game.end,
            game.timeClass,
            game.color,
            game.outcome,
            game.opening,
            game.rating,
            game.opponentRating,
            hash,
            JSON.stringify(game),
          );
        if (old && old.pgn_hash !== hash)
          this.db.prepare('DELETE FROM analyses WHERE game_id=?').run(game.id);
        saveGameHistory(this, game);
      });
      this.gameCache.delete(name);
      this.analysisCache.delete(name);
      this.analysisLoaded.delete(name);
      this.candidateCache.clear();
      this.sessionCache.delete(name);
      this.summaryCache.clear();
      this.revision++;
      return { game, inserted: !old };
    } catch (error) {
      this.db
        .prepare('INSERT INTO quarantine VALUES(?,?,?,?,?)')
        .run(
          randomUUID(),
          name,
          error.message,
          JSON.stringify(raw),
          new Date().toISOString(),
        );
      return { error: error.message };
    }
  }

  game(id, withAnalysis = true) {
    const row = this.db.prepare('SELECT data FROM games WHERE id=?').get(id);
    if (!row) return null;
    const game = upgradeSavedGame(JSON.parse(row.data));
    if (withAnalysis) game.analysis = this.analysis(id);
    return game;
  }

  analysis(id, verifiedOnly = false) {
    const row = this.db
      .prepare(
        `SELECT data FROM analyses WHERE game_id=? ${verifiedOnly ? "AND source='verified'" : ''} ORDER BY CASE source WHEN 'verified' THEN 0 ELSE 1 END,created_at DESC,rowid DESC LIMIT 1`,
      )
      .get(id);
    return row
      ? upgradeSavedAnalysis(JSON.parse(row.data), this.game(id, false))
      : null;
  }

  putAnalysis(id, data) {
    data.id ??= randomUUID();
    const game = this.game(id, false),
      summarySource = game ? upgradeSavedAnalysis(data, game) : null,
      compact = summarySource ? analysisSummary(summarySource, game) : null;
    this.transaction(() => {
      this.db
        .prepare(
          'INSERT INTO analyses(id,game_id,source,created_at,preset,data) VALUES(?,?,?,?,?,?)',
        )
        .run(
          data.id,
          id,
          data.source,
          data.createdAt,
          data.preset,
          JSON.stringify(data),
        );
      if (summarySource)
        saveAnalysisSummary(this, summarySource, game, compact);
    });
    this.analysisCache.clear();
    this.analysisLoaded.clear();
    this.summaryCache.clear();
    this.revision++;
  }

  games(profile) {
    this.refresh();
    if (!this.gameCache.has(profile))
      this.gameCache.set(
        profile,
        this.db
          .prepare(
            'SELECT data FROM games WHERE profile=? ORDER BY end_time,id',
          )
          .all(profile)
          .map((r) => upgradeSavedGame(JSON.parse(r.data)))
          .sort(
            (a, b) =>
              (a.end ?? -Infinity) - (b.end ?? -Infinity) ||
              a.id.localeCompare(b.id),
          ),
      );
    return this.gameCache.get(profile);
  }

  candidateGames(profile, filter = {}) {
    this.refresh();
    normalizeGameDates(this, profile);
    const { sql, params } = candidateGamesQuery(profile, filter),
      key = JSON.stringify([sql, params]);
    if (!this.candidateCache.has(key)) {
      if (this.candidateCache.size >= 8) this.candidateCache.clear();
      this.candidateCache.set(
        key,
        this.db
          .prepare(sql)
          .all(...params)
          .map((row) => upgradeSavedGame(JSON.parse(row.data)))
          .sort(
            (a, b) =>
              (a.end ?? -Infinity) - (b.end ?? -Infinity) ||
              a.id.localeCompare(b.id),
          ),
      );
    }
    return this.candidateCache.get(key);
  }

  sessionGames(profile) {
    this.refresh();
    if (this.gameCache.has(profile)) return this.gameCache.get(profile);
    if (!this.sessionCache.has(profile)) {
      const rows = this.db
        .prepare(
          `SELECT id,end_time,format,color,outcome,rating,
        json_extract(data,'$.normalizationVersion','$.start','$.endPrecision','$.rated',
          '$.headers','$.raw.white','$.raw.black','$.url') AS summary
        FROM games WHERE profile=?`,
        )
        .all(profile);
      this.sessionCache.set(
        profile,
        rows.map((row) => {
          const [
            version,
            start,
            endPrecision,
            rated,
            headers,
            white,
            black,
            url,
          ] = JSON.parse(row.summary);
          if (version !== NORMALIZATION_VERSION)
            return this.game(row.id, false);
          const game = {
            id: row.id,
            end: row.end_time,
            timeClass: row.format,
            color: row.color,
            outcome: row.outcome,
            rating: row.rating,
            start,
            endPrecision,
            rated,
            headers,
            raw: { white, black },
            url,
          };
          return { ...game, opponentType: opponentKind(game).type };
        }),
      );
    }
    return this.sessionCache.get(profile);
  }

  analyses(profile, selectedGames) {
    this.refresh();
    const games = selectedGames ?? this.games(profile);
    if (!this.analysisCache.has(profile)) {
      this.analysisCache.set(profile, new Map());
      this.analysisLoaded.set(profile, new Set());
    }
    const cache = this.analysisCache.get(profile),
      loaded = this.analysisLoaded.get(profile),
      missing = games.filter((game) => !loaded.has(game.id));
    if (missing.length) {
      const rows = this.db
          .prepare(
            `SELECT a.game_id,a.data FROM games g JOIN analyses a ON a.rowid=(
              SELECT selected.rowid FROM analyses selected WHERE selected.game_id=g.id
              ORDER BY CASE selected.source WHEN 'verified' THEN 1 ELSE 0 END DESC,
                selected.created_at DESC,selected.rowid DESC LIMIT 1
            ) WHERE g.profile=? AND g.id IN (SELECT value FROM json_each(?))`,
          )
          .all(profile, JSON.stringify(missing.map((game) => game.id))),
        latest = new Map(rows.map((r) => [r.game_id, JSON.parse(r.data)])),
        byId = new Map(missing.map((game) => [game.id, game]));
      for (const [id, analysis] of latest)
        cache.set(id, upgradeSavedAnalysis(analysis, byId.get(id)));
      for (const game of missing) loaded.add(game.id);
    }
    return selectedGames === undefined
      ? cache
      : new Map(
          games
            .filter((game) => cache.has(game.id))
            .map((game) => [game.id, cache.get(game.id)]),
        );
  }

  analysisSummaries(profile, games) {
    return loadAnalysisSummaries(this, profile, games);
  }

  job(id) {
    const r = this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id);
    return r ? { ...r, data: JSON.parse(r.data) } : null;
  }

  jobs(profile) {
    return this.db
      .prepare(
        "SELECT id FROM jobs WHERE profile=? AND (status IN ('running','queued') OR id IN (SELECT id FROM jobs WHERE profile=? ORDER BY created_at DESC LIMIT 50)) ORDER BY created_at DESC",
      )
      .all(profile, profile)
      .map((r) => this.job(r.id));
  }

  createJob(kind, profile, data) {
    const id = randomUUID(),
      now = new Date().toISOString();
    this.db
      .prepare('INSERT INTO jobs VALUES(?,?,?,?,?,?,?)')
      .run(id, kind, profile, 'queued', now, now, JSON.stringify(data));
    const job = this.job(id);
    this.notifyJob(job, null);
    return job;
  }

  updateJob(id, status, data) {
    const previous = this.db
      .prepare('SELECT status FROM jobs WHERE id=?')
      .get(id);
    this.db
      .prepare('UPDATE jobs SET status=?,updated_at=?,data=? WHERE id=?')
      .run(status, new Date().toISOString(), JSON.stringify(data), id);
    const job = this.job(id);
    if (job) this.notifyJob(job, previous?.status);
    return job;
  }

  subscribeJobs(listener) {
    this.jobListeners.add(listener);
    return () => this.jobListeners.delete(listener);
  }

  notifyJob(job, previousStatus) {
    for (const listener of this.jobListeners) {
      try {
        listener({
          job,
          profile: job.profile,
          status: job.status,
          previousStatus,
        });
      } catch {}
    }
  }

  cache(key) {
    const row = this.db
      .prepare('SELECT data FROM position_cache WHERE key=?')
      .get(key);
    return row ? JSON.parse(row.data) : null;
  }

  cachePut(key, data) {
    this.db
      .prepare('INSERT OR REPLACE INTO position_cache VALUES(?,?,?)')
      .run(key, JSON.stringify(data), new Date().toISOString());
  }

  close() {
    this.jobListeners.clear();
    this.db.close();
  }
}

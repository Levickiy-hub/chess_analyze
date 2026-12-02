import {
  HISTORY_VERSION,
  saveGameHistory,
  saveAnalysisHistory,
} from './history-index.mjs';
import { normalizeGameDates } from './game-dates.mjs';
import { gameConditions } from './game-query.mjs';
import { localTime } from '../analytics/helpers.mjs';
import { opponentSelection } from '../games/opponent-kind.mjs';
import { GAME_SORT_KEYS, sortGameRows } from '../games/game-list.mjs';
import {
  analysisQueue,
  withAnalysisJob,
} from '../../shared/analysis-status.mjs';
import { getDateFormatter } from '../../shared/date-format.mjs';

const latest = `a.rowid=(SELECT selected.rowid FROM analyses selected WHERE selected.game_id=m.game_id
  ORDER BY CASE selected.source WHEN 'verified' THEN 1 ELSE 0 END DESC,selected.created_at DESC,selected.rowid DESC LIMIT 1)`;
const joins = `FROM game_history m LEFT JOIN analyses a ON ${latest}
  LEFT JOIN analysis_history h ON h.analysis_id=a.id AND h.version=? AND h.game_key=m.game_key`;
const functions = new WeakMap();

export function ensureHistoryIndex(store, profile) {
  store.refresh();
  normalizeGameDates(store, profile);
  if (store.historyReady.get(profile) === store.revision) return;
  const dirty = new Set(
    store.db
      .prepare(
        `SELECT g.id FROM games g LEFT JOIN game_history m ON m.game_id=g.id
    WHERE g.profile=? AND (m.game_id IS NULL OR m.version<>?)`,
      )
      .all(profile, HISTORY_VERSION)
      .map((row) => row.id),
  );
  const analyses = store.db
    .prepare(
      `SELECT m.game_id ${joins} WHERE m.profile=? AND a.id IS NOT NULL AND h.analysis_id IS NULL`,
    )
    .all(HISTORY_VERSION, profile);
  for (const row of analyses) dirty.add(row.game_id);
  const ids = [...dirty];
  for (let offset = 0; offset < ids.length; offset += 25) {
    const games = ids
        .slice(offset, offset + 25)
        .map((id) => store.game(id, false))
        .filter(Boolean),
      summaries = store.analysisSummaries(profile, games);
    store.transaction(() => {
      for (const game of games) {
        saveGameHistory(store, game);
        const analysis = summaries.get(game.id);
        if (analysis) saveAnalysisHistory(store, analysis, game);
      }
    });
  }
  store.historyReady.set(profile, store.revision);
}

function contextFor(db) {
  if (functions.has(db)) return functions.get(db);
  const context = { queue: new Map(), dates: new Map() };
  db.function(
    'history_state',
    (id, preset) => context.queue.get(id)?.state ?? preset ?? 'pending',
  );
  db.function('history_contains', (text, needle) =>
    String(text ?? '')
      .toLowerCase()
      .includes(String(needle).toLowerCase())
      ? 1
      : 0,
  );
  db.function('history_local', (field, seconds, zone) => {
    const key = JSON.stringify([seconds, zone]);
    if (!context.dates.has(key))
      context.dates.set(key, localTime(seconds, zone));
    return context.dates.get(key)?.[field] ?? null;
  });
  functions.set(db, context);
  return context;
}

function filters(profile, query, timezone) {
  const { where, params } = gameConditions(profile, query, 'm.');
  const add = (sql, ...values) => {
    where.push(sql);
    params.push(...values);
  };
  const opponents = opponentSelection(query.opponentType ?? 'all');
  if (opponents !== 'all')
    add(`m.opponent_type${opponents === 'bots' ? '=' : '<>'}?`, 'bot');
  for (const [key, column] of [
    ['reason', 'reason'],
    ['control', 'control'],
  ])
    if (query[key]) add(`m.${column}=?`, query[key]);
  if (query.opponent) add('history_contains(m.opponent,?)', query.opponent);
  if (query.opening) add('history_contains(m.opening_search,?)', query.opening);
  if (query.rated) add('m.rated=?', query.rated === 'true' ? 1 : 0);
  for (const [key, column, sign] of [
    ['minRating', 'm.rating', '>='],
    ['maxRating', 'm.rating', '<='],
    ['minOpponent', 'm.opponent_rating', '>='],
    ['maxOpponent', 'm.opponent_rating', '<='],
    ['minDifference', '(m.opponent_rating-m.rating)', '>='],
    ['maxDifference', '(m.opponent_rating-m.rating)', '<='],
  ])
    if (query[key] !== undefined && query[key] !== '') {
      add(`${column} IS NOT NULL`);
      const bound = Number(query[key]);
      if (Number.isNaN(bound)) continue;
      if (!Number.isFinite(bound)) {
        if (
          (sign === '>=' && bound === Infinity) ||
          (sign === '<=' && bound === -Infinity)
        )
          add('0');
      } else add(`${column}${sign}?`, bound);
    }
  for (const [key, sign] of [
    ['from', '>='],
    ['to', '<='],
  ])
    if (query[key])
      add(`history_local('date',m.end_time,?)${sign}?`, timezone, query[key]);
  for (const [key, field] of [
    ['hour', 'hour'],
    ['weekday', 'weekday'],
  ])
    if (query[key] !== undefined && query[key] !== '')
      add(
        `history_local('${field}',m.end_time,?)=?`,
        timezone,
        Number(query[key]),
      );
  if (query.hourFrom !== undefined && query.hourFrom !== '') {
    const hour = Number(query.hourFrom);
    if (Number.isNaN(hour)) add('m.end_time IS NOT NULL');
    else if (!Number.isFinite(hour)) add('0');
    else {
      add("history_local('hour',m.end_time,?)>=?", timezone, hour);
      add("history_local('hour',m.end_time,?)<?", timezone, hour + 3);
    }
  }
  if (
    ['pending', 'queued', 'running', 'quick', 'standard', 'deep'].includes(
      query.status,
    )
  )
    add('history_state(m.game_id,h.saved_preset)=?', query.status);
  else if (['verified', 'recovered'].includes(query.status))
    add('h.source=?', query.status);
  if (query.version) add('h.analysis_version=?', query.version);
  for (const [key, column] of [
    ['phase', 'm.phases'],
    ['category', 'h.categories'],
    ['motif', 'h.motifs'],
  ])
    if (query[key])
      add(
        `EXISTS(SELECT 1 FROM json_each(${column}) WHERE value=?)`,
        query[key],
      );
  return { where, params };
}

export function historyPage(store, profile, query) {
  ensureHistoryIndex(store, profile);
  const timezone = query.timezone ?? store.settings().timezone;
  getDateFormatter('en-CA', { timeZone: timezone });
  const context = contextFor(store.db);
  context.dates.clear();
  context.queue = analysisQueue(
    store.db
      .prepare(
        `SELECT id FROM jobs WHERE profile=? AND kind='analysis' AND status IN ('running','queued') ORDER BY created_at`,
      )
      .all(profile)
      .map((row) => store.job(row.id)),
  );
  const sort = GAME_SORT_KEYS.includes(query.sort) ? query.sort : 'date',
    direction = query.direction === 'asc' ? 'asc' : 'desc';
  const expressions = {
    date: 'm.end_time',
    opponent: 'm.opponent',
    color: 'm.color',
    rating: 'm.rating',
    result: 'm.outcome',
    format: 'm.format',
    accuracy: 'h.accuracy',
    opponentAccuracy: 'h.opponent_accuracy',
    chesscomAccuracy: 'm.official_accuracy',
    opponentChesscomAccuracy: 'm.official_opponent_accuracy',
    status: 'history_state(m.game_id,h.saved_preset)',
    moves: 'm.plies',
    opponentRating: 'm.opponent_rating',
    opening: 'm.opening',
  };
  const { where, params } = filters(profile, query, timezone);
  const candidates = store.db
    .prepare(
      `SELECT m.game_id id,m.end_time end,${expressions[sort]} value ${joins} WHERE ${where.join(' AND ')}`,
    )
    .all(HISTORY_VERSION, ...params);
  // Match the existing Russian/numeric collation, including stable ID ties.
  candidates.sort(
    (a, b) =>
      (a.end ?? -Infinity) - (b.end ?? -Infinity) || a.id.localeCompare(b.id),
  );
  const key = sort === 'date' ? 'end' : sort === 'moves' ? 'plies' : sort;
  const ordered = sortGameRows(
    candidates.map((row) => ({ id: row.id, end: row.end, [key]: row.value })),
    sort,
    direction,
  );
  const page = Math.max(1, Number(query.page) || 1),
    limit = Math.min(100, Math.max(10, Number(query.limit) || 25));
  const ids = ordered
    .slice((page - 1) * limit, (page - 1) * limit + limit)
    .map((row) => row.id);
  const found = ids.length
    ? store.db
        .prepare(
          `SELECT m.game_id,m.data,h.saved_preset,h.accuracy,h.opponent_accuracy,h.depth_min,h.depth_max,h.depth_count ${joins}
    WHERE m.profile=? AND m.game_id IN (SELECT value FROM json_each(?))`,
        )
        .all(HISTORY_VERSION, profile, JSON.stringify(ids))
    : [];
  const rows = new Map(
    found.map((saved) => {
      const row = JSON.parse(saved.data),
        info = withAnalysisJob(
          {
            savedPreset: saved.saved_preset,
            depth: saved.depth_count
              ? {
                  min: saved.depth_min,
                  max: saved.depth_max,
                  positions: saved.depth_count,
                }
              : null,
          },
          context.queue.get(saved.game_id),
        );
      Object.assign(row, {
        status: info.state,
        analysisInfo: info,
        accuracy: saved.accuracy,
        opponentAccuracy: saved.opponent_accuracy,
      });
      return [saved.game_id, row];
    }),
  );
  return {
    total: ordered.length,
    page,
    limit,
    sort,
    direction,
    games: ids.map((id) => rows.get(id)).filter(Boolean),
  };
}

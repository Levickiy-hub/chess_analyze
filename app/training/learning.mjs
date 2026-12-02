import { matchesOpponent, opponentSelection } from '../games/opponent-kind.mjs';
import { randomUUID } from 'node:crypto';
import { centipawnLoss } from '../analytics/skill-profile.mjs';
import { sustainedAdvantage } from '../chess/evaluation.mjs';
import {
  trainingStatus,
  duringTraining,
  transitionTraining,
} from './training-state.mjs';

const cp = (m) =>
  m.before?.kind === 'cp' && !m.before.bound
    ? m.before.value * (m.color === 'w' ? 1 : -1)
    : null;
const known = (g) => ['win', 'draw', 'loss'].includes(g.outcome);
export function learningSample(games, analyses) {
  let evaluated = 0,
    errors = 0,
    blunders = 0,
    own = 0,
    analysed = 0,
    reached = 0,
    wins = 0;
  for (const g of games) {
    own += g.moves.filter((m) => m.color === g.color).length;
    const a = analyses.get(g.id);
    if (a?.source !== 'verified') continue;
    analysed++;
    for (const m of a.moves) {
      if (m.color !== g.color) continue;
      const value = cp(m),
        loss = centipawnLoss(m);
      if (value === null || Math.abs(value) > 200 || loss === null) continue;
      evaluated++;
      errors += loss >= 150 ? 1 : 0;
      blunders += loss >= 300 ? 1 : 0;
    }
    if (known(g) && sustainedAdvantage(a.moves, g.color, 200)) {
      reached++;
      wins += g.outcome === 'win' ? 1 : 0;
    }
  }
  return {
    games: games.length,
    analysed,
    ownMoves: own,
    evaluated,
    errors,
    blunders,
    errorRate: evaluated ? (100 * errors) / evaluated : null,
    reached,
    wins,
    conversion: reached ? (100 * wins) / reached : null,
  };
}
export function currentCycle(store, profile, opponents = null) {
  migrateCycles(store, profile);
  if (opponents !== null) opponentSelection(opponents);
  const rows = store.db
    .prepare(
      'SELECT * FROM learning_cycles WHERE profile=? ORDER BY started_at DESC,rowid DESC',
    )
    .all(profile);
  const cycles = rows
    .map((row) => ({
      id: row.id,
      startedAt: row.started_at,
      ...JSON.parse(row.data),
    }))
    .filter(
      (d) =>
        trainingStatus(d) !== 'completed' &&
        (opponents === null || (d.opponentType ?? 'all') === opponents),
    );
  const cycle = cycles.find((d) => trainingStatus(d) === 'active') ?? cycles[0];
  return cycle
    ? {
        ...cycle,
        opponentType: cycle.opponentType ?? 'all',
        status: trainingStatus(cycle),
      }
    : null;
}
export function startLearning(store, profile, input = {}, now = Date.now()) {
  if (input.restart !== undefined && typeof input.restart !== 'boolean')
    throw new Error('Неверный параметр нового цикла.');
  const opponentType = opponentSelection(input.opponentType ?? 'all'),
    previous = currentCycle(store, profile, opponentType);
  if (previous && !input.restart) return previous;
  const all = store
      .games(profile)
      .filter((g) => matchesOpponent(g, opponentType)),
    formats = ['rapid', 'blitz', 'bullet', 'daily'],
    format =
      input.format ??
      (all.some((g) => g.timeClass === 'rapid')
        ? 'rapid'
        : (all.find((g) => formats.includes(g.timeClass))?.timeClass ??
          'rapid')),
    focus = input.focus ?? 'safety';
  if (!formats.includes(format) || !['safety', 'conversion'].includes(focus))
    throw new Error('Выберите формат и направление занятий.');
  if (previous) learningAction(store, profile, previous.id, 'complete', now);
  const games = all.filter((g) => g.timeClass === format).slice(-100),
    baseline = learningSample(games, store.analyses(profile));
  const id = randomUUID(),
    startedAt = new Date(now).toISOString(),
    data = {
      version: 'learning-v1',
      status: 'active',
      opponentType,
      format,
      focus,
      baseline,
      baselineGameIds: games.map((g) => g.id),
      dailyGoal: 3,
    };
  store.db
    .prepare('INSERT INTO learning_cycles VALUES(?,?,?,?)')
    .run(id, profile, startedAt, JSON.stringify(data));
  return { id, startedAt, ...data };
}
export function learningReport(
  store,
  profile,
  now = Date.now(),
  opponents = 'all',
) {
  migrateCycles(store, profile);
  const history = store.db
    .prepare(
      'SELECT * FROM learning_cycles WHERE profile=? ORDER BY started_at DESC,rowid DESC',
    )
    .all(profile)
    .map((r) => ({ id: r.id, startedAt: r.started_at, ...JSON.parse(r.data) }))
    .filter(
      (c) =>
        trainingStatus(c) === 'completed' &&
        (c.opponentType ?? 'all') === opponents,
    );
  const cycle = currentCycle(store, profile, opponents);
  if (!cycle) return { cycle: null, history };
  return { ...cycleReport(store, profile, cycle, now), history };
}
function migrateCycles(store, profile) {
  const rows = store.db
      .prepare(
        'SELECT * FROM learning_cycles WHERE profile=? ORDER BY started_at DESC,rowid DESC',
      )
      .all(profile),
    newer = new Map();
  for (const row of rows) {
    const data = JSON.parse(row.data),
      source = data.opponentType ?? 'all',
      next = newer.get(source);
    if (!data.status) {
      data.status = next ? 'completed' : 'active';
      if (next) {
        data.completedAt = next;
        const { cycle, ...report } = cycleReport(
          store,
          profile,
          {
            id: row.id,
            startedAt: row.started_at,
            ...data,
            opponentType: source,
          },
          Date.parse(next),
        );
        data.finalReport = report;
      }
      store.db
        .prepare('UPDATE learning_cycles SET data=? WHERE id=?')
        .run(JSON.stringify(data), row.id);
    }
    newer.set(source, row.started_at);
  }
}
function cycleReport(store, profile, cycle, now) {
  const all = store
      .games(profile)
      .filter(
        (g) =>
          g.timeClass === cycle.format &&
          matchesOpponent(g, cycle.opponentType),
      ),
    analyses = store.analyses(profile);
  const games = all.filter(
    (g) =>
      g.endPrecision !== 'day' &&
      duringTraining(cycle, g.end * 1000, now) &&
      !cycle.baselineGameIds.includes(g.id),
  );
  const progress = learningSample(games, analyses),
    baselineReady =
      cycle.baseline.analysed >= 20 && cycle.baseline.evaluated >= 100,
    ready =
      baselineReady && progress.analysed >= 20 && progress.evaluated >= 100;
  const runs = store.db
    .prepare(
      'SELECT r.data,r.finished_at FROM practice_runs r JOIN puzzles p ON p.id=r.puzzle_id WHERE p.profile=? AND r.finished_at IS NOT NULL',
    )
    .all(profile)
    .filter((r) => Date.parse(r.finished_at) <= now)
    .map((r) => JSON.parse(r.data))
    .filter((r) => r.cycleId === cycle.id);
  const practice = {
    attempts: runs.length,
    clean: runs.filter((r) => r.result?.clean).length,
  };
  return {
    cycle,
    progress,
    practice,
    ready,
    baselineReady,
    change: ready ? progress.errorRate - cycle.baseline.errorRate : null,
    neededGames: Math.max(0, 20 - progress.analysed),
    note: 'Сравниваются свои ходы в позициях от −2 до +2 пешек, серьёзная ошибка — потеря от 1,5 пешки. Только новый анализ Stockfish и один формат. Новые партии должны быть сыграны после начала цикла; периоды пауз исключены. Разница частот сама по себе не доказывает влияние занятий.',
  };
}
export function learningAction(store, profile, id, action, now = Date.now()) {
  const row = store.db
    .prepare('SELECT * FROM learning_cycles WHERE id=? AND profile=?')
    .get(id, profile);
  if (!row) throw new Error('Тренировка не найдена.');
  const cycle = { id, startedAt: row.started_at, ...JSON.parse(row.data) };
  cycle.opponentType ??= 'all';
  const { cycle: unused, ...report } = cycleReport(store, profile, cycle, now);
  return transitionTraining(
    store,
    'learning_cycles',
    profile,
    id,
    action,
    report,
    now,
  );
}
export function learningCandidates(store, profile, cycle) {
  const analyses = store.analyses(profile),
    candidates = [],
    seen = new Set();
  const games = store
    .games(profile)
    .filter(
      (g) =>
        (!cycle || g.timeClass === cycle.format) &&
        matchesOpponent(g, cycle?.opponentType ?? 'all'),
    )
    .slice(-100)
    .reverse();
  for (const game of games) {
    const a = analyses.get(game.id);
    if (a?.source !== 'verified') continue;
    for (const move of a.moves) {
      const value = cp(move),
        loss = centipawnLoss(move);
      if (
        move.color !== game.color ||
        value === null ||
        loss === null ||
        loss < 150 ||
        !(cycle?.focus === 'conversion'
          ? value >= 200 && value <= 500
          : Math.abs(value) <= 200)
      )
        continue;
      if (
        store.db
          .prepare('SELECT id FROM puzzles WHERE game_id=? AND ply=?')
          .get(game.id, move.ply)
      )
        continue;
      candidates.push({ game, move, loss });
    }
  }
  // Recent games first; one position per game in the first pass adds variety.
  const diverse = [],
    rest = [];
  for (const candidate of candidates) {
    if (seen.has(candidate.game.id)) rest.push(candidate);
    else {
      seen.add(candidate.game.id);
      diverse.push(candidate);
    }
  }
  return [...diverse, ...rest].slice(0, 30);
}

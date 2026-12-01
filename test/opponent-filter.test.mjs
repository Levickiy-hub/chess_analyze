import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { Store } from '../app/storage/database.mjs';
import { analytics } from '../app/analytics/analytics.mjs';
import { selectGames } from '../app/analytics/selection.mjs';
import { matchesOpponent } from '../app/games/opponent-kind.mjs';
import {
  startLearning,
  learningReport,
  learningCandidates,
} from '../app/training/learning.mjs';
import {
  practiceDashboard,
  randomPracticePuzzle,
  practiceAction,
} from '../app/training/practice.mjs';
import { randomPuzzleCandidates } from '../app/training/training.mjs';
import { createApplication } from '../app/server.mjs';

function seed(s) {
  s.saveProfile('tester');
  s.saveProfile('other');
  const result = [];
  for (const [i, bot] of [false, true, false].entries()) {
    const pgn = `[Event "${bot ? 'Play vs Coach' : 'Live Chess'}"]\n[White "tester"]\n[Black "${bot ? 'Coach-David' : 'person' + i}"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 1-0`;
    const { game } = s.importGame(
      {
        uuid: 'g' + i,
        pgn,
        time_class: 'rapid',
        rated: true,
        time_control: '600',
        end_time: 1782864000 + i * 60,
        white: { username: 'tester', rating: 1000 },
        black: {
          username: bot ? 'Coach-David' : 'person' + i,
          rating: bot ? 2000 : 1100 + i,
        },
      },
      'tester',
    );
    const cp = (value) => ({ kind: 'cp', value, pov: 'white' }),
      moves = game.moves.map((m) => ({
        ...m,
        motifs: [],
        before: cp(0),
        scoreAfter: cp(-200),
        isBest: false,
        loss: 200,
        accuracy: 30,
        category: 'mistake',
        clock: 100,
        spent: 5,
      }));
    s.putAnalysis(game.id, {
      version: 'fixture',
      source: 'verified',
      preset: 'quick',
      createdAt: new Date().toISOString(),
      moves,
      positions: [],
    });
    const p = {
      id: 'p' + i,
      gameId: game.id,
      ply: 1,
      fen: game.initialFen,
      color: 'w',
      format: 'rapid',
      focus: 'safety',
      pool: 'cycle',
      solution: ['e2e4', 'e7e5'],
      fullLine: ['e2e4', 'e7e5'],
    };
    s.db
      .prepare(
        'INSERT INTO puzzles(id,game_id,profile,ply,data,due_at) VALUES(?,?,?,?,?,?)',
      )
      .run(
        p.id,
        game.id,
        'tester',
        1,
        JSON.stringify(p),
        '2026-01-01T00:00:00Z',
      );
    result.push(game);
  }
  return result;
}

test('one source predicate drives all selected analytics and session context', () => {
  const s = new Store(':memory:');
  seed(s);
  try {
    assert.equal(
      matchesOpponent({ opponent: 'robot-lover', rated: false }, 'humans'),
      true,
    );
    assert.throws(
      () => selectGames(s, 'tester', { opponentType: 'invalid' }),
      /тип соперника/,
    );
    for (const [type, count] of [
      ['humans', 2],
      ['bots', 1],
      ['all', 3],
    ]) {
      const r = analytics(s, 'tester', { opponentType: type });
      assert.equal(r.sample, count);
      assert.equal(r.ratings[0].series.length, count);
      assert.equal(
        r.opponents.reduce((n, o) => n + o.games, 0),
        count,
      );
      assert.equal(r.sessions[0].totalGames, count);
      assert.equal(
        r.strongestOpponent.name === 'Coach-David',
        type !== 'humans',
      );
    }
  } finally {
    s.close();
  }
});

test('cycles freeze source-specific baselines and switching source restores the original cycle', () => {
  const s = new Store(':memory:');
  seed(s);
  try {
    const h = startLearning(s, 'tester', { opponentType: 'humans' }),
      b = startLearning(s, 'tester', { opponentType: 'bots' });
    assert.notEqual(h.id, b.id);
    assert.equal(h.baseline.games, 2);
    assert.equal(b.baseline.games, 1);
    assert.equal(
      learningReport(s, 'tester', Date.now(), 'humans').cycle.id,
      h.id,
    );
    assert.equal(
      learningReport(s, 'tester', Date.now(), 'bots').cycle.id,
      b.id,
    );
    assert.equal(
      startLearning(s, 'tester', { opponentType: 'humans' }).id,
      h.id,
    );
    assert.equal(
      learningCandidates(s, 'tester', h).every((e) =>
        matchesOpponent(e.game, 'humans'),
      ),
      true,
    );
  } finally {
    s.close();
  }
});

test('puzzle pools, solutions and completion counters follow the same source selection', () => {
  const s = new Store(':memory:');
  seed(s);
  try {
    const now = Date.now();
    for (const [type, count] of [
      ['humans', 2],
      ['bots', 1],
      ['all', 3],
    ]) {
      const p = practiceDashboard(s, 'tester', now, 100, type);
      assert.equal(p.random.total, count);
      assert.ok(p.random.puzzles.every((p) => !p.solution));
      const random = randomPracticePuzzle(s, 'tester', [], () => 0, type);
      assert.ok(p.random.puzzles.some((p) => p.id === random.puzzle.id));
    }
    const run = practiceAction(
      s,
      'tester',
      'p1',
      'start',
      { mode: 'random', opponentType: 'bots' },
      now,
    );
    practiceAction(s, 'tester', 'p1', 'solution', { runId: run.runId }, now);
    assert.equal(
      practiceDashboard(s, 'tester', now, 100, 'humans').random.attempts,
      0,
    );
    assert.equal(
      practiceDashboard(s, 'tester', now, 100, 'bots').random.attempts,
      1,
    );
    const candidates = randomPuzzleCandidates(s, 'tester', () => 0, 'humans');
    assert.ok(candidates.every((e) => matchesOpponent(e.game, 'humans')));
  } finally {
    s.close();
  }
});

test('HTTP source selection is shared by history, analytics, opening study, own position and practice', async () => {
  const app = createApplication({ filename: ':memory:', runJobs: false });
  seed(app.store);
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const root = 'http://127.0.0.1:' + app.server.address().port;
  const call = async (path, type, body) => {
    const r = await fetch(
      root + path + '?profile=tester&opponentType=' + type,
      {
        method: body ? 'POST' : 'GET',
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
      },
    );
    return { status: r.status, data: await r.json() };
  };
  try {
    for (const [type, count] of [
      ['humans', 2],
      ['bots', 1],
      ['all', 3],
    ]) {
      assert.equal((await call('/api/games', type)).data.total, count);
      assert.equal((await call('/api/analytics', type)).data.sample, count);
      assert.equal((await call('/api/opening-study', type)).data.games, count);
      assert.equal(
        (await call('/api/opening-position', type, { fen: new Chess().fen() }))
          .data.personal.games,
        count,
      );
      assert.equal((await call('/api/puzzles', type)).data.random.total, count);
      assert.equal((await call('/api/habits', type)).status, 200);
    }
    assert.equal(
      (await call('/api/puzzles/p1/start', 'humans', { mode: 'random' }))
        .status,
      400,
    );
    assert.equal(
      (await call('/api/puzzles/p1/start', 'bots', { mode: 'random' })).status,
      200,
    );
    const h = await call('/api/learning/start', 'humans', { format: 'rapid' }),
      b = await call('/api/learning/start', 'bots', { format: 'rapid' });
    assert.equal(h.data.cycle.baseline.games, 2);
    assert.equal(b.data.cycle.baseline.games, 1);
    assert.equal(h.data.job.data.opponentType, 'humans');
    assert.equal(b.data.job.data.opponentType, 'bots');
  } finally {
    await app.close();
  }
});

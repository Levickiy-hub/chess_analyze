import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../app/storage/database.mjs';
import { selectGames } from '../app/analytics/selection.mjs';
import { buildSessions } from '../app/analytics/sessions.mjs';
import { candidateGamesQuery } from '../app/storage/game-query.mjs';

function fixture() {
  const store = new Store(':memory:');
  store.saveProfile('tester');
  store.saveProfile('other');
  const times = [
    '2024-03-10T04:30:00Z',
    '2024-03-10T06:59:00Z',
    '2024-03-10T07:01:00Z',
    '2024-03-11T03:59:00Z',
    '2024-03-11T04:01:00Z',
  ];
  times.forEach((time, index) => {
    const color = index % 2 ? 'b' : 'w',
      profile = 'tester';
    const game = store.importGame(
      {
        uuid: String(index),
        end_time: Date.parse(time) / 1000,
        time_class: index === 4 ? 'blitz' : 'rapid',
        time_control: '300+2',
        rated: true,
        pgn: `[Event "${index === 2 ? 'Play vs Coach' : 'Live Chess'}"]\n[White "${color === 'w' ? profile : 'opponent'}"]\n[Black "${color === 'b' ? profile : 'opponent'}"]\n[WhiteElo "1100"]\n[BlackElo "1200"]\n[Result "${index % 2 ? '0-1' : '1-0'}"]\n\n1. e4 e5 2. Nf3 Nc6 ${index % 2 ? '0-1' : '1-0'}`,
      },
      profile,
    ).game;
    if (index !== 4)
      store.putAnalysis(game.id, {
        id: 'analysis-' + index,
        source: index === 3 ? 'recovered' : 'verified',
        version: 'fixture',
        preset: 'quick',
        createdAt: '2024-04-01',
        moves: game.moves.map((m) => ({
          ...m,
          category: 'good',
          motifs: [],
          accuracy: 100,
          loss: 0,
        })),
        positions: [],
      });
  });
  store.importGame(
    { uuid: 'other', pgn: '[White "other"]\n[Black "opponent"]\n\n1. d4 d5 *' },
    'other',
  );
  return store;
}

test('SQL candidate selection matches full-history filtering across local dates, ratings and analysis filters', () => {
  const store = fixture();
  try {
    const eager = {
      settings: () => store.settings(),
      candidateGames: (p) => store.games(p),
      analyses: (p) => store.analyses(p),
      jobs: (p) => store.jobs(p),
    };
    for (const timezone of [
      'UTC',
      'Europe/Moscow',
      'America/New_York',
      'Pacific/Kiritimati',
    ]) {
      for (const filter of [
        {},
        { from: '2024-03-10', to: '2024-03-10' },
        { color: 'b' },
        { format: 'blitz' },
        { result: 'win' },
        { minRating: '1150' },
        { maxRating: '1150' },
        { minOpponent: '1150' },
        { maxOpponent: '1150' },
        { minDifference: '0' },
        { opponentType: 'humans' },
        { opponentType: 'bots' },
        { status: 'pending' },
        { status: 'quick' },
        { status: 'recovered' },
        { version: 'fixture' },
        { category: 'good' },
        { phase: 'opening' },
        { hour: '3' },
        { weekday: '0' },
        { from: 'invalid' },
      ]) {
        const query = { timezone, ...filter },
          expected = selectGames(eager, 'tester', query),
          actual = selectGames(store, 'tester', query);
        assert.deepEqual(
          actual.games.map((g) => g.id),
          expected.games.map((g) => g.id),
          JSON.stringify(query),
        );
        for (const game of actual.games)
          assert.deepEqual(
            actual.analyses.get(game.id),
            expected.analyses.get(game.id),
          );
      }
    }
  } finally {
    store.close();
  }
});

test('filtered reads load only needed analyses, expand their cache, and invalidate after a new analysis', () => {
  const store = fixture();
  try {
    const first = selectGames(store, 'tester', { color: 'b' });
    assert.equal(first.games.length, 2);
    assert.equal(store.analysisLoaded.get('tester').size, 2);
    assert.equal(store.gameCache.has('tester'), false);
    const second = selectGames(store, 'tester', { color: 'w' });
    assert.equal(second.games.length, 3);
    assert.equal(store.analysisLoaded.get('tester').size, 5);
    assert.equal(store.analyses('tester').size, 4);
    const missing = second.games.find((g) => !second.analyses.has(g.id));
    store.putAnalysis(missing.id, {
      id: 'added',
      source: 'verified',
      preset: 'quick',
      version: 'fixture',
      createdAt: '2024-05-01',
      moves: [],
      positions: [],
    });
    assert.equal(
      selectGames(store, 'tester', { format: 'blitz' }).analyses.get(missing.id)
        .id,
      'added',
    );
    assert.equal(store.analysisLoaded.get('tester').size, 1);
  } finally {
    store.close();
  }
});

test('lightweight session history preserves session boundaries and positions outside the selected period', () => {
  const store = fixture();
  try {
    const games = store.candidateGames('tester', { color: 'b' }),
      lightweight = store.sessionGames('tester');
    assert.equal(store.gameCache.has('tester'), false);
    assert.ok(lightweight.every((g) => !('moves' in g) && !('pgn' in g)));
    const context = {
      games,
      filter: { opponentType: 'humans' },
      settings: store.settings(),
      byGame: new Map(),
    };
    assert.deepEqual(
      buildSessions({ ...context, allGames: lightweight }),
      buildSessions({ ...context, allGames: store.games('tester') }),
    );
  } finally {
    store.close();
  }
});

test('legacy saved dates are normalized before exact filtering, including when indexed dates are stale', () => {
  const store = fixture();
  try {
    assert.equal(
      selectGames(store, 'tester', {
        from: '2026-07-02',
        to: '2026-07-02',
        timezone: 'Europe/Moscow',
      }).games.length,
      0,
    );
    const row = store.db
        .prepare('SELECT id,data FROM games WHERE profile=? LIMIT 1')
        .get('tester'),
      game = JSON.parse(row.data);
    delete game.normalizationVersion;
    game.raw.end_time = Date.parse('2026-07-01T22:00:00Z') / 1000;
    store.db
      .prepare('UPDATE games SET data=?,end_time=? WHERE id=?')
      .run(JSON.stringify(game), 0, row.id);
    const result = selectGames(store, 'tester', {
      from: '2026-07-02',
      to: '2026-07-02',
      timezone: 'Europe/Moscow',
    });
    assert.deepEqual(
      result.games.map((g) => g.id),
      [row.id],
    );
    assert.equal(
      store.sessionGames('tester').find((g) => g.id === row.id).end,
      game.raw.end_time,
    );
    const saved = store.db
      .prepare(
        'SELECT data,end_time,normalization_version FROM games WHERE id=?',
      )
      .get(row.id);
    assert.equal(saved.normalization_version, 2);
    assert.equal(saved.end_time, game.raw.end_time);
    assert.equal(JSON.parse(saved.data).pgn, game.pgn);
  } finally {
    store.close();
  }
});

test('date selection uses the timestamp range index without sorting or JSON predicates', () => {
  const store = fixture();
  try {
    const { sql, params } = candidateGamesQuery('tester', {
      from: '2024-03-10',
      to: '2024-03-11',
    });
    const plan = store.db
      .prepare('EXPLAIN QUERY PLAN ' + sql)
      .all(...params)
      .map((row) => row.detail)
      .join('\n');
    assert.match(plan, /end_time>\?/);
    assert.match(plan, /end_time<\?/);
    assert.doesNotMatch(plan, /TEMP B-TREE/);
    assert.doesNotMatch(sql, /json_extract/);
  } finally {
    store.close();
  }
});

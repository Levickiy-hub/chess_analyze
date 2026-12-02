import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../app/storage/database.mjs';
import { selectGames } from '../app/analytics/selection.mjs';
import {
  gameListRow,
  sortGameRows,
  GAME_SORT_KEYS,
} from '../app/games/game-list.mjs';
import { analysisQueue } from '../shared/analysis-status.mjs';
import { historyPage } from '../app/services/games.mjs';

function seed(store, count = 35) {
  store.saveProfile('tester');
  store.saveProfile('other');
  for (let i = 0; i < count; i++) {
    const color = i % 2 ? 'b' : 'w',
      opponent = ['Игрок 2', 'Игрок 10', 'Еж', 'ёж', 'ALPHA', 'alpha'][i % 6];
    const result = i % 3 === 0 ? '1/2-1/2' : i % 3 === 1 ? '1-0' : '0-1';
    const game = store.importGame(
      {
        uuid: ['2', '02', '10', '1'][i] ?? 'id-' + i,
        pgn: `[Event "${i % 7 === 0 ? 'Play vs Coach' : 'Live Chess'}"]\n[White "${color === 'w' ? 'tester' : opponent}"]\n[Black "${color === 'b' ? 'tester' : opponent}"]\n[Result "${result}"]\n\n1. e4 e5 2. Nf3 Nc6 ${result}`,
        end_time: Date.parse('2024-03-10T04:30:00Z') / 1000 + i * 7200,
        time_class: i % 5 === 0 ? 'daily' : i % 2 ? 'rapid' : 'blitz',
        time_control: '300+2',
        rated: i % 3 === 0,
        white: {
          username: color === 'w' ? 'tester' : opponent,
          rating: 1000 + i,
        },
        black: {
          username: color === 'b' ? 'tester' : opponent,
          rating: i % 4 ? 1100 + i : undefined,
        },
        accuracies: i % 5 ? { white: i % 2 ? 0 : 81.25, black: 92 } : undefined,
      },
      'tester',
    ).game;
    if (i === count - 1) continue;
    store.putAnalysis(game.id, {
      id: 'analysis-' + i,
      version: 'fixture',
      specialVersion: 'special-v2',
      source: i % 4 === 0 ? 'recovered' : 'verified',
      preset: ['quick', 'standard', 'deep'][i % 3],
      createdAt: '2026-01-01',
      positions: [{ depth: 8 }, { depth: 12 }],
      moves: game.moves.map((move, index) => ({
        ...move,
        accuracy: i % 11 === 0 ? null : (i * 7 + index) % 101,
        category: ['good', 'blunder', 'inaccuracy'][i % 3],
        motifs: i % 2 ? ['check'] : ['fork-candidate'],
        depth: 12,
      })),
    });
  }
  store.importGame(
    { uuid: 'other', pgn: '[White "other"]\n[Black "opponent"]\n\n1. d4 d5 *' },
    'other',
  );
}

function previousHistory(store, query) {
  const { games, analyses } = selectGames(store, 'tester', query, {
    compact: true,
  });
  const sort = GAME_SORT_KEYS.includes(query.sort) ? query.sort : 'date',
    direction = query.direction === 'asc' ? 'asc' : 'desc';
  const queue = analysisQueue(
    store.db
      .prepare(
        "SELECT id FROM jobs WHERE profile=? AND kind='analysis' AND status IN ('running','queued') ORDER BY created_at",
      )
      .all('tester')
      .map((row) => store.job(row.id)),
  );
  const rows = sortGameRows(
    games.map((game) =>
      gameListRow(game, analyses.get(game.id), queue.get(game.id)),
    ),
    sort,
    direction,
  );
  const page = Math.max(1, Number(query.page) || 1),
    limit = Math.min(100, Math.max(10, Number(query.limit) || 25));
  return {
    total: rows.length,
    page,
    limit,
    sort,
    direction,
    games: rows.slice((page - 1) * limit, (page - 1) * limit + limit),
  };
}

test('lightweight history matches all sorts, pagination, missing values and natural ID ties', () => {
  const store = new Store(':memory:');
  try {
    seed(store);
    for (const sort of GAME_SORT_KEYS)
      for (const direction of ['asc', 'desc'])
        for (const page of [1, 2, 4]) {
          const query = { sort, direction, page, limit: 10 };
          assert.deepEqual(
            historyPage(store, 'tester', query),
            previousHistory(store, query),
            JSON.stringify(query),
          );
        }
    for (const query of [
      { page: 1.5, limit: 10.5 },
      { page: Infinity },
      { sort: 'invalid', direction: 'invalid' },
    ])
      assert.deepEqual(
        historyPage(store, 'tester', query),
        previousHistory(store, query),
      );
  } finally {
    store.close();
  }
});

test('lightweight history preserves every game and analysis filter and dynamic queue states', () => {
  const store = new Store(':memory:');
  try {
    seed(store);
    const filters = [
      {},
      { color: 'b' },
      { format: 'daily' },
      { result: 'draw' },
      { rated: 'true' },
      { rated: 'false' },
      { control: '300+2' },
      { opponent: 'игРОК' },
      { opponent: 'ёж' },
      { opening: 'ДЕБЮТ' },
      { reason: 'unknown' },
      { opponentType: 'humans' },
      { opponentType: 'bots' },
      { minRating: '1010' },
      { maxRating: '1010' },
      { minOpponent: '1110' },
      { maxOpponent: '1110' },
      { minDifference: '-90' },
      { maxDifference: '-90' },
      { minRating: 'bad' },
      { minRating: 'Infinity' },
      { maxRating: 'Infinity' },
      { from: '2024-03-10', to: '2024-03-10' },
      { from: 'bad' },
      { hour: '1' },
      { hourFrom: '1' },
      { hourFrom: 'bad' },
      { weekday: '0' },
      { status: 'quick' },
      { status: 'recovered' },
      { status: 'verified' },
      { status: 'pending' },
      { version: 'fixture' },
      { phase: 'opening' },
      { category: 'blunder' },
      { motif: 'fork-candidate' },
      { category: 'brilliant', motif: 'check' },
    ];
    for (const timezone of [
      'UTC',
      'Europe/Moscow',
      'America/New_York',
      'Pacific/Kiritimati',
    ])
      for (const filter of filters) {
        const query = { timezone, ...filter };
        assert.deepEqual(
          historyPage(store, 'tester', query),
          previousHistory(store, query),
          JSON.stringify(query),
        );
      }
    const ids = store
        .games('tester')
        .slice(0, 4)
        .map((game) => game.id),
      job = store.createJob('analysis', 'tester', {
        gameIds: ids,
        index: 0,
        currentGame: ids[0],
        preset: 'deep',
        ply: 2,
        plies: 10,
      });
    for (const status of ['queued', 'running', 'paused', 'completed']) {
      store.updateJob(job.id, status, job.data);
      for (const query of [
        { sort: 'status' },
        { status: 'queued' },
        { status: 'running' },
      ])
        assert.deepEqual(
          historyPage(store, 'tester', query),
          previousHistory(store, query),
        );
    }
    assert.equal(historyPage(store, 'other', {}).total, 1);
  } finally {
    store.close();
  }
});

test('ready history reads only small page rows and never loads game moves or analysis summaries', () => {
  const store = new Store(':memory:');
  try {
    seed(store);
    const expected = historyPage(store, 'tester', { limit: 10 });
    store.historyReady.clear();
    for (const name of [
      'candidateGames',
      'games',
      'analyses',
      'analysisSummaries',
    ])
      store[name] = () => {
        throw Error('Unexpected heavy read: ' + name);
      };
    const parse = JSON.parse;
    let bytes = 0;
    JSON.parse = (value, ...args) => {
      if (typeof value === 'string') bytes += Buffer.byteLength(value);
      return parse(value, ...args);
    };
    try {
      assert.deepEqual(historyPage(store, 'tester', { limit: 10 }), expected);
    } finally {
      JSON.parse = parse;
    }
    assert.ok(bytes < 15000, `Parsed ${bytes} bytes`);
    assert.equal(expected.games.length, 10);
  } finally {
    store.close();
  }
});

test('history persists, repairs missing indexes and follows external game and analysis changes', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'chess-history-')),
    filename = path.join(directory, 'test.sqlite');
  let store, other;
  try {
    store = new Store(filename);
    seed(store, 5);
    const expected = historyPage(store, 'tester', {});
    store.close();
    store = new Store(filename);
    assert.deepEqual(historyPage(store, 'tester', {}), expected);
    other = new Store(filename);
    const game = other.games('tester')[1];
    other.db.prepare('DELETE FROM game_history WHERE game_id=?').run(game.id);
    other.db
      .prepare('DELETE FROM analysis_history WHERE analysis_id=?')
      .run('analysis-1');
    assert.deepEqual(historyPage(store, 'tester', {}), expected);
    other.db
      .prepare(
        "UPDATE analyses SET data=json_set(data,'$.moves[0].accuracy',42) WHERE id=?",
      )
      .run('analysis-1');
    assert.deepEqual(
      historyPage(store, 'tester', { sort: 'accuracy' }),
      previousHistory(store, { sort: 'accuracy' }),
    );
    const raw = JSON.parse(
      other.db.prepare('SELECT data FROM games WHERE id=?').get(game.id).data,
    );
    raw.opponent = 'Changed';
    other.db
      .prepare('UPDATE games SET data=? WHERE id=?')
      .run(JSON.stringify(raw), game.id);
    assert.deepEqual(
      historyPage(store, 'tester', { opponent: 'Changed' }),
      previousHistory(store, { opponent: 'Changed' }),
    );
  } finally {
    store?.close();
    other?.close();
    const target = path.resolve(directory);
    assert.ok(
      target.startsWith(path.resolve(os.tmpdir()) + path.sep) &&
        path.basename(target).startsWith('chess-history-'),
    );
    fs.rmSync(target, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Chess } from 'chess.js';
import { Store } from '../app/storage/database.mjs';
import { analytics } from '../app/analytics/analytics.mjs';
import { historyPage } from '../app/services/games.mjs';
import { SUMMARY_VERSION } from '../app/analysis/analysis-summary.mjs';

function seed(store) {
  store.saveProfile('tester');
  const game = store.importGame(
    {
      uuid: 'game',
      end_time: 1790000000,
      time_class: 'rapid',
      time_control: '600',
      pgn: '[White "tester"]\n[Black "opponent"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 1-0',
    },
    'tester',
  ).game;
  const score = { kind: 'cp', value: 0 };
  const positions = [...game.moves.map((m) => m.fen), game.finalFen].map(
    (fen) => {
      const board = new Chess(fen),
        pv = [];
      for (let i = 0; i < 3; i++) {
        const move = board.moves({ verbose: true })[0];
        if (!move) break;
        pv.push(
          board.move({
            from: move.from,
            to: move.to,
            promotion: move.promotion,
          }).lan,
        );
      }
      return {
        score,
        depth: 12,
        bestMove: pv[0],
        lines: [{ score, depth: 12, pv }],
      };
    },
  );
  store.putAnalysis(game.id, {
    id: 'analysis',
    version: 'personal-v3',
    specialVersion: 'special-v2',
    source: 'verified',
    preset: 'quick',
    createdAt: '2026-01-01',
    positions,
    specialEvidence: { unused: 'large-detail'.repeat(5000) },
    moves: game.moves.map((m) => ({
      ...m,
      before: score,
      scoreAfter: score,
      accuracy: 100,
      loss: 0,
      probabilityLoss: 0,
      category: 'good',
      isBest: false,
      missedMate: false,
      motifs: [],
      depth: 12,
      pv: [{ pv: Array(2000).fill('e2e4') }],
    })),
  });
  return game;
}

test('compact analyses omit variations while preserving dashboard, history and full game review', () => {
  const store = new Store(':memory:');
  try {
    const game = seed(store),
      summary = store.analysisSummaries('tester', [game]).get(game.id),
      full = store.analysis(game.id);
    assert.equal(summary.summaryVersion, SUMMARY_VERSION);
    assert.equal('positions' in summary, false);
    assert.ok(
      summary.moves.every(
        (move) => !('pv' in move) && !('fen' in move) && !('after' in move),
      ),
    );
    assert.ok(JSON.stringify(summary).length < JSON.stringify(full).length / 2);
    const compactReport = analytics(store, 'tester'),
      compactHistory = historyPage(store, 'tester', {});
    store.analysisSummaries = store.analyses.bind(store);
    assert.deepEqual(analytics(store, 'tester'), compactReport);
    assert.deepEqual(historyPage(store, 'tester', {}), compactHistory);
    assert.deepEqual(store.game(game.id).analysis.positions, full.positions);
    assert.ok(store.game(game.id).analysis.moves[0].pv[0].pv.length === 2000);
  } finally {
    store.close();
  }
});

test('missing or obsolete summaries rebuild automatically and inherit an absent legacy analysis id', () => {
  const store = new Store(':memory:');
  try {
    const game = seed(store),
      expected = store.analysisSummaries('tester', [game]).get(game.id);
    store.db.prepare('UPDATE analysis_summaries SET version=?').run('obsolete');
    store.summaryCache.clear();
    assert.deepEqual(
      store.analysisSummaries('tester', [game]).get(game.id),
      expected,
    );
    store.db
      .prepare("UPDATE analyses SET data=json_remove(data,'$.id') WHERE id=?")
      .run('analysis');
    assert.equal(
      store.db.prepare('SELECT count(*) n FROM analysis_summaries').get().n,
      0,
    );
    store.summaryCache.clear();
    assert.deepEqual(
      store.analysisSummaries('tester', [game]).get(game.id),
      expected,
    );
    store.importGame(
      {
        uuid: 'game',
        pgn: game.pgn,
        time_class: 'rapid',
        time_control: '300',
        end_time: 1790000000,
      },
      'tester',
    );
    const changed = store.game(game.id, false);
    const previousKey = store.db
      .prepare('SELECT game_key FROM analysis_summaries')
      .get().game_key;
    store.analysisSummaries('tester', [changed]);
    assert.notEqual(
      store.db.prepare('SELECT game_key FROM analysis_summaries').get()
        .game_key,
      previousKey,
    );
  } finally {
    store.close();
  }
});

test('summaries survive restart, refresh after external changes, and cascade when the PGN changes', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'chess-summary-')),
    filename = path.join(directory, 'test.sqlite');
  let first, second;
  try {
    first = new Store(filename);
    const game = seed(first);
    first.close();
    first = null;
    first = new Store(filename);
    second = new Store(filename);
    assert.equal(
      first.analysisSummaries('tester', [game]).get(game.id).moves[0].accuracy,
      100,
    );
    second.db
      .prepare(
        "UPDATE analyses SET data=json_set(data,'$.moves[0].accuracy',42) WHERE id=?",
      )
      .run('analysis');
    assert.equal(
      first.analysisSummaries('tester', [game]).get(game.id).moves[0].accuracy,
      42,
    );
    assert.equal(
      first.db.prepare('SELECT count(*) n FROM analyses').get().n,
      1,
    );
    first.importGame(
      {
        uuid: 'game',
        pgn: '[White "tester"]\n[Black "opponent"]\n\n1. d4 d5 *',
      },
      'tester',
    );
    assert.equal(
      first.db.prepare('SELECT count(*) n FROM analysis_summaries').get().n,
      0,
    );
  } finally {
    first?.close();
    second?.close();
    const target = path.resolve(directory);
    assert.ok(
      target.startsWith(path.resolve(os.tmpdir()) + path.sep) &&
        path.basename(target).startsWith('chess-summary-'),
    );
    fs.rmSync(target, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  }
});

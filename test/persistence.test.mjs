import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../app/storage/database.mjs';
import { JobRunner } from '../app/runtime/jobs.mjs';
import {
  saveOpeningProgress,
  openingProgress,
} from '../app/openings/opening-progress.mjs';
import { studyLine } from '../app/openings/opening-study.mjs';
import { OpeningStudy } from '../public/opening-study.mjs';
import { Chess } from 'chess.js';

test('persistent jobs survive restart and cached reads see external SQLite commits', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chess-storage-')),
    file = path.join(dir, 'test.sqlite');
  let a, b;
  try {
    a = new Store(file);
    a.saveProfile('tester');
    assert.equal(a.games('tester').length, 0);
    assert.equal(a.candidateGames('tester', { color: 'w' }).length, 0);
    assert.equal(a.sessionGames('tester').length, 0);
    b = new Store(file);
    const study = new OpeningStudy(studyLine('1'), Chess, { practice: true });
    study.showHint();
    const move = study.line.moves[study.ply];
    study.attempt(move.from, move.to);
    saveOpeningProgress(a, 'tester', study.snapshot());
    const r = b.importGame(
      { pgn: '[White "tester"]\n[Black "other"]\n\n1. e4 e5 *' },
      'tester',
    );
    assert.ok(r.game);
    assert.equal(a.games('tester').length, 1);
    const selected = a.candidateGames('tester', { color: 'w' });
    assert.equal(selected.length, 1);
    assert.equal(a.sessionGames('tester').length, 1);
    assert.equal(a.analyses('tester', selected).size, 0);
    b.putAnalysis(r.game.id, {
      id: 'external-analysis',
      source: 'verified',
      preset: 'quick',
      version: 'fixture',
      createdAt: '2026-01-01',
      moves: [],
      positions: [],
    });
    assert.equal(
      a.analyses('tester', selected).get(r.game.id).id,
      'external-analysis',
    );
    const job = a.createJob('analysis', 'tester', {
      gameIds: [r.game.id],
      index: 0,
      done: 0,
      errors: [],
    });
    a.updateJob(job.id, 'running', job.data);
    a.close();
    a = null;
    b.close();
    b = null;
    a = new Store(file);
    const runner = new JobRunner(a);
    assert.equal(a.job(job.id).status, 'queued');
    assert.deepEqual(a.job(job.id).data.gameIds, [r.game.id]);
    await runner.stop();
    const restored = new OpeningStudy(studyLine('1'), Chess, {
      practice: true,
      saved: openingProgress(a, 'tester').last,
    });
    assert.equal(restored.ply, study.ply);
    assert.equal(restored.assisted, true);
    assert.equal(restored.attemptId, study.attemptId);
  } finally {
    a?.close();
    b?.close();
    const target = path.resolve(dir),
      temporaryRoot = path.resolve(os.tmpdir()) + path.sep;
    assert.ok(
      target.startsWith(temporaryRoot) &&
        path.basename(target).startsWith('chess-storage-'),
    );
    fs.rmSync(target, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  }
});

test('analysis snapshots select the latest verified record per game without losing stored history', () => {
  const store = new Store(':memory:');
  try {
    store.saveProfile('tester');
    store.saveProfile('other');
    const addGame = (profile, uuid) =>
      store.importGame(
        { uuid, pgn: `[White "${profile}"]\n[Black "opponent"]\n\n1. e4 e5 *` },
        profile,
      ).game;
    const a = addGame('tester', 'a'),
      b = addGame('tester', 'b'),
      empty = addGame('tester', 'empty'),
      other = addGame('other', 'other');
    const add = (game, id, source, createdAt) =>
      store.putAnalysis(game.id, {
        id,
        source,
        createdAt,
        version: 'fixture',
        moves: [],
        preset: 'quick',
      });
    add(a, 'a-old', 'verified', '2026-01-01');
    add(a, 'a-new', 'verified', '2026-02-01');
    add(a, 'a-recovered-newer', 'recovered', '2026-03-01');
    add(b, 'b-old', 'recovered', '2026-01-01');
    add(b, 'b-new', 'recovered', '2026-02-01');
    add(other, 'other-analysis', 'verified', '2026-02-01');
    let snapshots = store.analyses('tester');
    assert.equal(snapshots.size, 2);
    assert.equal(snapshots.get(a.id).id, 'a-new');
    assert.equal(snapshots.get(b.id).id, 'b-new');
    assert.ok(!snapshots.has(empty.id) && !snapshots.has(other.id));
    const previous = snapshots;
    add(a, 'a-same-date', 'verified', '2026-02-01');
    snapshots = store.analyses('tester');
    assert.notEqual(snapshots, previous);
    assert.equal(snapshots.get(a.id).id, 'a-same-date');
    assert.equal(
      store.db.prepare('SELECT count(*) n FROM analyses').get().n,
      7,
    );
    assert.equal(
      store.db.prepare('SELECT data FROM analyses WHERE id=?').get('a-old') !==
        undefined,
      true,
    );
    assert.equal(store.analyses('other').get(other.id).id, 'other-analysis');
  } finally {
    store.close();
  }
});

test('opening an old database upgrades indexed dates without changing PGNs or analysis history', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'chess-storage-')),
    filename = path.join(directory, 'old.sqlite');
  let store;
  try {
    store = new Store(filename);
    store.saveProfile('tester');
    const game = store.importGame(
      {
        uuid: 'legacy',
        pgn: '[White "tester"]\n[Black "opponent"]\n\n1. e4 e5 *',
        end_time: 1000,
      },
      'tester',
    ).game;
    store.putAnalysis(game.id, {
      id: 'kept',
      version: 'fixture',
      source: 'recovered',
      preset: 'unknown',
      createdAt: '2026-01-01',
      moves: [],
      positions: [],
    });
    const saved = store.db
        .prepare('SELECT data FROM games WHERE id=?')
        .get(game.id),
      old = JSON.parse(saved.data);
    delete old.normalizationVersion;
    old.raw.end_time = 2000;
    store.db.exec(
      'DROP INDEX games_profile_normalization; ALTER TABLE games DROP COLUMN normalization_version',
    );
    store.db
      .prepare('UPDATE games SET data=?,end_time=0 WHERE id=?')
      .run(JSON.stringify(old), game.id);
    store.close();
    store = new Store(filename);
    const current = store.db
      .prepare(
        'SELECT data,end_time,normalization_version FROM games WHERE id=?',
      )
      .get(game.id);
    assert.equal(current.end_time, 2000);
    assert.equal(current.normalization_version, 2);
    assert.equal(JSON.parse(current.data).pgn, game.pgn);
    assert.equal(
      store.db.prepare('SELECT count(*) n FROM analyses').get().n,
      1,
    );
    assert.equal(store.analysis(game.id).id, 'kept');
    const before = current.data;
    store.close();
    store = new Store(filename);
    assert.equal(
      store.db.prepare('SELECT data FROM games WHERE id=?').get(game.id).data,
      before,
    );
  } finally {
    store?.close();
    const target = path.resolve(directory);
    assert.ok(
      target.startsWith(path.resolve(os.tmpdir()) + path.sep) &&
        path.basename(target).startsWith('chess-storage-'),
    );
    fs.rmSync(target, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  }
});

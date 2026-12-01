import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analysisQueue,
  analysisStatusHTML,
  withAnalysisJob,
} from '../public/analysis-status.mjs';
import { gameListRow, sortGameRows } from '../app/games/game-list.mjs';
import { createApplication } from '../app/server.mjs';

const saved = {
  source: 'verified',
  preset: 'standard',
  positions: [{ depth: 0 }, { depth: 8 }, { depth: 13 }, { depth: null }],
  moves: [],
};
test('analysis column shows saved mode and actual depths rather than nominal preset limits', () => {
  const row = gameListRow({ id: 'a' }, saved);
  assert.equal(row.status, 'standard');
  assert.deepEqual(row.analysisInfo.depth, { min: 8, max: 13, positions: 2 });
  const html = analysisStatusHTML(row.analysisInfo);
  assert.match(html, /Стандартный/);
  assert.match(html, /8–13/);
  assert.doesNotMatch(html, /18|Историческ/);
  assert.match(
    analysisStatusHTML(gameListRow({ id: 'a' }, null).analysisInfo),
    /Не анализировалась/,
  );
  assert.equal(
    gameListRow(
      { id: 'a' },
      { ...saved, positions: [], moves: [{ depth: 7 }, { depth: 10 }] },
    ).analysisInfo.depth.max,
    10,
  );
});

test('only the current game is running, finished games and paused jobs are not queued', () => {
  const jobs = [
    {
      kind: 'analysis',
      status: 'running',
      data: {
        gameIds: ['done', 'current', 'next'],
        index: 1,
        currentGame: 'current',
        preset: 'deep',
        ply: 12,
        plies: 81,
      },
    },
    {
      kind: 'analysis',
      status: 'paused',
      data: { gameIds: ['paused'], index: 0, preset: 'quick' },
    },
  ];
  const queue = analysisQueue(jobs);
  assert.equal(queue.has('done'), false);
  assert.equal(queue.has('paused'), false);
  const row = gameListRow({ id: 'current' }, saved, queue.get('current'));
  assert.equal(row.status, 'running');
  assert.equal(row.analysisInfo.savedPreset, 'standard');
  assert.equal(row.analysisInfo.preset, 'deep');
  assert.match(analysisStatusHTML(row.analysisInfo), /12 \/ 81 позиций/);
  assert.equal(queue.get('next').state, 'queued');
  assert.equal(withAnalysisJob(row.analysisInfo, null).state, 'standard');
});

test('analysis sorting follows visible modes and queue labels', () => {
  const rows = [
    'standard',
    'running',
    'quick',
    'pending',
    'deep',
    'queued',
  ].map((status) => ({
    id: status,
    status,
  }));
  assert.deepEqual(
    sortGameRows(rows, 'status', 'asc').map((r) => r.status),
    ['quick', 'queued', 'deep', 'pending', 'running', 'standard'],
  );
});

test('HTTP game rows include older active jobs and remain profile-isolated', async () => {
  const app = createApplication({ filename: ':memory:', runJobs: false });
  app.store.saveProfile('tester');
  app.store.saveProfile('other');
  const make = (id) =>
    app.store.importGame(
      { uuid: id, pgn: '[White "tester"]\n[Black "rival"]\n\n1. e4 e5 *' },
      'tester',
    ).game;
  const a = make('a'),
    b = make('b'),
    job = app.store.createJob('analysis', 'tester', {
      gameIds: [a.id, b.id],
      index: 0,
      currentGame: a.id,
      preset: 'quick',
      ply: 1,
      plies: 3,
    });
  app.store.updateJob(job.id, 'running', job.data);
  for (let i = 0; i < 55; i++) {
    const old = app.store.createJob('sync', 'tester', {});
    app.store.updateJob(old.id, 'completed', old.data);
  }
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  try {
    const root = 'http://127.0.0.1:' + app.server.address().port;
    const rows = await (await fetch(root + '/api/games?profile=tester')).json();
    assert.equal(rows.games.find((g) => g.id === a.id).status, 'running');
    assert.equal(rows.games.find((g) => g.id === b.id).status, 'queued');
    assert.equal(
      (
        await (
          await fetch(root + '/api/games?profile=tester&status=running')
        ).json()
      ).total,
      1,
    );
    assert.equal(
      (
        await (
          await fetch(root + '/api/games?profile=tester&status=queued')
        ).json()
      ).total,
      1,
    );
    assert.equal(
      (
        await (
          await fetch(root + '/api/games?profile=tester&status=quick')
        ).json()
      ).total,
      0,
    );
    assert.ok(
      (await (await fetch(root + '/api/jobs?profile=tester')).json()).some(
        (j) => j.id === job.id,
      ),
    );
    assert.equal(
      (await (await fetch(root + '/api/games?profile=other')).json()).games
        .length,
      0,
    );
    app.store.updateJob(job.id, 'completed', job.data);
    app.store.putAnalysis(a.id, {
      source: 'verified',
      preset: 'quick',
      version: 'fixture',
      createdAt: new Date().toISOString(),
      moves: [],
      positions: [{ depth: 9 }],
    });
    assert.equal(
      (
        await (
          await fetch(root + '/api/games?profile=tester&status=quick')
        ).json()
      ).total,
      1,
    );
    assert.equal(
      (
        await (
          await fetch(root + '/api/games?profile=tester&status=pending')
        ).json()
      ).total,
      1,
    );
  } finally {
    await app.close();
  }
});

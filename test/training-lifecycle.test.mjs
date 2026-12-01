import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../app/storage/database.mjs';
import {
  startLearning,
  learningAction,
  learningReport,
  currentCycle,
} from '../app/training/learning.mjs';
import { JobRunner } from '../app/runtime/jobs.mjs';
import { OpeningStudy } from '../public/opening-study.mjs';
import { studyLine } from '../app/openings/opening-study.mjs';
import {
  openingProgress,
  saveOpeningProgress,
} from '../app/openings/opening-progress.mjs';
import { Chess } from 'chess.js';
import { createApplication } from '../app/server.mjs';

test('pause excludes intervening games; completing freezes results and restarting preserves history', () => {
  const s = new Store(':memory:');
  s.saveProfile('tester');
  s.saveProfile('other');
  const now = Date.parse('2026-10-01');
  try {
    const c = startLearning(s, 'tester', {}, now),
      runner = new JobRunner(s);
    runner.schedule = () => {};
    learningAction(s, 'tester', c.id, 'pause', now + 1000);
    assert.equal(currentCycle(s, 'tester').status, 'paused');
    assert.throws(() => runner.enqueuePuzzles('tester'), /Продолжите/);
    const games = [
      { id: 'a', end: (now + 500) / 1000 },
      { id: 'paused', end: (now + 2000) / 1000 },
      { id: 'b', end: (now + 4000) / 1000 },
    ].map((g) => ({
      ...g,
      color: 'w',
      timeClass: 'rapid',
      moves: [],
      outcome: 'win',
    }));
    s.games = () => games;
    assert.equal(learningReport(s, 'tester', now + 2500).progress.games, 1);
    learningAction(s, 'tester', c.id, 'resume', now + 3000);
    assert.equal(learningReport(s, 'tester', now + 5000).progress.games, 2);
    assert.throws(
      () => learningAction(s, 'other', c.id, 'complete', now + 6000),
      /не найдена/,
    );
    learningAction(s, 'tester', c.id, 'complete', now + 6000);
    const first = learningReport(s, 'tester', now + 7000);
    assert.equal(first.cycle, null);
    assert.equal(first.history[0].finalReport.progress.games, 2);
    s.games = () => [];
    assert.deepEqual(
      learningReport(s, 'tester', now + 8000).history,
      first.history,
    );
    assert.throws(
      () => learningAction(s, 'tester', c.id, 'resume'),
      /Завершённая/,
    );
    const n = startLearning(s, 'tester', {}, now + 9000);
    startLearning(s, 'tester', { restart: true }, now + 10000);
    assert.equal(learningReport(s, 'tester', now + 11000).history.length, 2);
    assert.ok(
      learningReport(s, 'tester', now + 11000).history.some(
        (h) => h.id === n.id,
      ),
    );
  } finally {
    s.close();
  }
});

test('older cycles migrate into history without becoming active after the latest completes', () => {
  const s = new Store(':memory:');
  s.saveProfile('tester');
  try {
    const c = startLearning(s, 'tester', {}, 100000),
      data = { ...c };
    delete data.status;
    delete data.id;
    delete data.startedAt;
    s.db
      .prepare('UPDATE learning_cycles SET data=? WHERE id=?')
      .run(JSON.stringify(data), c.id);
    s.db
      .prepare('INSERT INTO learning_cycles VALUES(?,?,?,?)')
      .run(
        'new',
        'tester',
        new Date(200000).toISOString(),
        JSON.stringify(data),
      );
    assert.equal(currentCycle(s, 'tester').id, 'new');
    learningAction(s, 'tester', 'new', 'complete', 300000);
    assert.equal(currentCycle(s, 'tester'), null);
    assert.equal(learningReport(s, 'tester').history.length, 2);
  } finally {
    s.close();
  }
});

test('opening progress restores both modes and colors and counts each completed attempt once', () => {
  const s = new Store(':memory:');
  s.saveProfile('tester');
  s.saveProfile('other');
  try {
    const line = studyLine('1'),
      browse = new OpeningStudy(line, Chess);
    browse.go(1);
    saveOpeningProgress(s, 'tester', browse.snapshot(), 1000);
    const practice = new OpeningStudy(line, Chess, { practice: true });
    practice.showHint();
    saveOpeningProgress(s, 'tester', practice.snapshot(), 2000);
    const restored = new OpeningStudy(line, Chess, {
      practice: true,
      saved: openingProgress(s, 'tester').last,
    });
    assert.equal(restored.assisted, true);
    assert.equal(restored.attemptId, practice.attemptId);
    while (!restored.complete) {
      const m = line.moves[restored.ply];
      restored.attempt(m.from, m.to, m.uci[4]);
    }
    saveOpeningProgress(s, 'tester', restored.snapshot(), 3000);
    saveOpeningProgress(s, 'tester', restored.snapshot(), 4000);
    assert.equal(openingProgress(s, 'tester').summary['1|w'].attempts, 1);
    assert.equal(openingProgress(s, 'tester').summary['1|w'].clean, 0);
    const clean = new OpeningStudy(line, Chess, { practice: true, color: 'b' });
    while (!clean.complete) {
      const m = line.moves[clean.ply];
      clean.attempt(m.from, m.to, m.uci[4]);
    }
    saveOpeningProgress(s, 'tester', clean.snapshot(), 5000);
    assert.equal(openingProgress(s, 'tester').summary['1|b'].clean, 1);
    assert.equal(openingProgress(s, 'tester').sessions.length, 3);
    assert.equal(openingProgress(s, 'other').last, null);
    assert.throws(
      () =>
        saveOpeningProgress(s, 'tester', {
          ...restored.snapshot(),
          assisted: false,
        }),
      /уменьшен/,
    );
    assert.throws(
      () =>
        saveOpeningProgress(s, 'tester', {
          ...restored.snapshot(),
          ply: 100000,
        }),
      /Позиция/,
    );
    assert.throws(
      () =>
        saveOpeningProgress(s, 'tester', {
          ...restored.snapshot(),
          pgn: 'different',
        }),
      /Позиция/,
    );
  } finally {
    s.close();
  }
});

test('HTTP actions preserve ownership and opening progress is independent of opponent filter', async () => {
  const app = createApplication({ filename: ':memory:', runJobs: false });
  app.store.saveProfile('tester');
  app.store.saveProfile('other');
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const root = 'http://127.0.0.1:' + app.server.address().port;
  const call = async (
    path,
    { method = 'GET', body, profile = 'tester', opponentType = 'humans' } = {},
  ) => {
    const r = await fetch(
      root + path + '?' + new URLSearchParams({ profile, opponentType }),
      {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      },
    );
    return { status: r.status, data: await r.json() };
  };
  try {
    const c = startLearning(app.store, 'tester', { opponentType: 'humans' });
    assert.equal(
      (
        await call('/api/learning/' + c.id + '/pause', {
          method: 'POST',
          body: {},
        })
      ).data.status,
      'paused',
    );
    assert.equal(
      (
        await call('/api/learning/' + c.id + '/resume', {
          method: 'POST',
          body: {},
          profile: 'other',
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call('/api/learning/' + c.id + '/complete', {
          method: 'POST',
          body: {},
        })
      ).status,
      200,
    );
    const study = new OpeningStudy(studyLine('0'), Chess);
    study.go(1);
    assert.equal(
      (
        await call('/api/opening-progress', {
          method: 'PUT',
          body: study.snapshot(),
        })
      ).status,
      200,
    );
    assert.equal(
      (await call('/api/opening-progress', { opponentType: 'bots' })).data.last
        .ply,
      1,
    );
    assert.equal(
      (await call('/api/opening-progress', { profile: 'other' })).data.last,
      null,
    );
  } finally {
    await app.close();
  }
});

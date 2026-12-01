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

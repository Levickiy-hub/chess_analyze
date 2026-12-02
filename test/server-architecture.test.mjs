import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Chess } from 'chess.js';
import { createApplication } from '../app/server.mjs';
import { createPositionAnalysis } from '../app/services/position-analysis.mjs';
import { createReports } from '../app/services/reports.mjs';

test('public and shared browser modules load without a profile and keep security boundaries', async () => {
  const app = createApplication({ filename: ':memory:', runJobs: false });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const root = 'http://127.0.0.1:' + app.server.address().port;
  try {
    for (const file of [
      '/',
      '/styles.css',
      '/app.js',
      '/page-transition.mjs',
      '/page-styles.mjs',
      '/styles/board.css',
      '/styles/coach.css',
      '/styles/position.css',
      '/styles/rating.css',
      '/styles/review.css',
      '/styles/settings.css',
      '/styles/skills.css',
      '/styles/study.css',
      '/styles/training.css',
      '/styles/tree.css',
      '/analysis-status.mjs',
      '/game-quality.mjs',
      '/table-sort.mjs',
      '/shared/analysis-status.mjs',
      '/shared/game-quality.mjs',
      '/shared/sort-values.mjs',
      '/shared/date-format.mjs',
      '/vendor/chess.js',
    ]) {
      const r = await fetch(root + file);
      assert.equal(r.status, 200, file);
      assert.ok(r.headers.get('content-security-policy'));
      assert.ok((await r.text()).length);
    }
    const head = await fetch(root + '/shared/game-quality.mjs', {
      method: 'HEAD',
    });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
    assert.equal(
      (await fetch(root + '/shared/%2e%2e%2fapp%2fserver.mjs')).status,
      403,
    );
    assert.equal((await fetch(root + '/app/server.mjs')).status, 404);
    assert.equal((await fetch(root + '/shared/anything.json')).status, 404);
    assert.equal(
      (
        await fetch(root + '/api/settings', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: '{',
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await fetch(root + '/api/profiles', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'https://evil.example',
          },
          body: '{}',
        })
      ).status,
      403,
    );
  } finally {
    await Promise.all([app.close(), app.close()]);
  }
});

class Response extends EventEmitter {
  writeHead(status, headers) {
    this.status = status;
    this.headers = headers;
    this.headersSent = true;
  }
  end(value) {
    this.value = JSON.parse(value);
    this.writableEnded = true;
  }
}
const store = { settings: () => ({ hash: 32 }) },
  input = { fen: new Chess().fen() };

test('position service reserves its slot while reading a request and releases it after errors', async () => {
  let read,
    created = 0,
    closed = 0;
  const service = createPositionAnalysis(store, {
    createEngine: () => {
      created++;
      return {
        analyze: async () => ({ score: { kind: 'cp', value: 10 } }),
        close: () => closed++,
      };
    },
  });
  const first = new Response(),
    second = new Response();
  const pending = service.respond(
    {},
    first,
    () => new Promise((resolve) => (read = resolve)),
  );
  await service.respond({}, second, () => {
    throw Error('must not read a second request');
  });
  assert.equal(second.status, 429);
  assert.equal(created, 0);
  read(input);
  await pending;
  assert.equal(first.status, 200);
  assert.equal(created, 1);
  assert.equal(closed, 1);
  await assert.rejects(
    service.respond({}, new Response(), async () => {
      throw Error('bad body');
    }),
    /bad body/,
  );
  const retry = new Response();
  await service.respond({}, retry, async () => input);
  assert.equal(retry.status, 200);
  service.close();
  const stopped = new Response();
  await service.respond({}, stopped, async () => input);
  assert.equal(stopped.status, 503);
});

test('disconnect and shutdown abort the active engine and release its listeners', async () => {
  for (const action of ['disconnect', 'shutdown']) {
    let started,
      closed = 0;
    const ready = new Promise((resolve) => (started = resolve));
    const service = createPositionAnalysis(store, {
      createEngine: () => ({
        analyze: async (fen, { signal }) => {
          started();
          await new Promise((resolve, reject) =>
            signal.addEventListener('abort', () => reject(Error('aborted')), {
              once: true,
            }),
          );
        },
        close: () => closed++,
      }),
    });
    const response = new Response(),
      pending = service.respond({}, response, async () => input);
    const rejected = assert.rejects(pending, /aborted/);
    await ready;
    if (action === 'disconnect') response.emit('close');
    else service.close();
    await rejected;
    assert.ok(closed >= 1);
    assert.equal(response.listenerCount('close'), 0);
    service.close();
  }
});

test('report cache belongs to one application and invalidates when stored data changes', () => {
  let revision = 0,
    calls = 0;
  const store = {
      refresh() {},
      get revision() {
        return revision;
      },
    },
    a = createReports(store),
    b = createReports(store),
    compute = () => ++calls;
  assert.equal(a.get('same', compute), 1);
  assert.equal(a.get('same', compute), 1);
  assert.equal(b.get('same', compute), 2);
  revision++;
  assert.equal(a.get('same', compute), 3);
  a.clear();
  assert.equal(a.get('same', compute), 4);
});

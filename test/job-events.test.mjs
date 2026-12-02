import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { Store } from '../app/storage/database.mjs';
import { createJobEvents } from '../app/services/job-events.mjs';
import { createApplication } from '../app/server.mjs';

class Response extends EventEmitter {
  frames = [];
  writableEnded = false;
  blocked = false;
  writeHead(status, headers) {
    this.status = status;
    this.headers = headers;
  }
  flushHeaders() {}
  write(frame) {
    this.frames.push(frame);
    return !this.blocked;
  }
  end() {
    this.writableEnded = true;
    this.emit('finish');
    this.emit('close');
  }
  destroy() {
    this.emit('close');
  }
  events() {
    return this.frames
      .filter((f) => f.includes('event: jobs'))
      .map((f) => JSON.parse(f.split('data: ')[1]));
  }
}

test('job events isolate profiles, coalesce progress and deliver terminal states immediately', async () => {
  const store = new Store(':memory:');
  store.saveProfile('alpha');
  store.saveProfile('beta');
  const events = createJobEvents(store, { throttleMs: 30 }),
    response = new Response();
  try {
    events.subscribe('alpha', response);
    assert.deepEqual(response.events(), [{ jobs: [], snapshot: true }]);
    store.createJob('sync', 'beta', {});
    assert.equal(response.events().length, 1);
    const job = store.createJob('sync', 'alpha', {});
    store.updateJob(job.id, 'running', { done: 0 });
    for (let done = 1; done <= 10; done++)
      store.updateJob(job.id, 'running', { done });
    assert.equal(response.events().length, 3);
    await delay(65);
    assert.equal(response.events().length, 4);
    assert.equal(response.events().at(-1).jobs[0].data.done, 10);
    store.updateJob(job.id, 'running', { done: 11 });
    store.updateJob(job.id, 'completed', { done: 12 });
    assert.equal(response.events().at(-1).jobs[0].status, 'completed');
    await delay(65);
    assert.equal(response.events().length, 5);
    response.end();
    const reconnected = new Response();
    events.subscribe('alpha', reconnected);
    assert.equal(reconnected.events()[0].jobs[0].status, 'completed');
    events.close();
    assert.ok(reconnected.writableEnded);
    assert.equal(store.jobListeners.size, 0);
  } finally {
    events.close();
    store.close();
  }
});

test('SSE heartbeats do not read the database and slow clients receive the latest state after drain', async () => {
  const store = new Store(':memory:');
  store.saveProfile('alpha');
  let reads = 0;
  const jobs = store.jobs.bind(store);
  store.jobs = (profile) => {
    reads++;
    return jobs(profile);
  };
  const events = createJobEvents(store, { heartbeatMs: 10 }),
    response = new Response();
  try {
    events.subscribe('alpha', response);
    await delay(45);
    assert.equal(reads, 1);
    assert.ok(response.frames.includes(': keep-alive\n\n'));
    response.blocked = true;
    const job = store.createJob('sync', 'alpha', {});
    store.updateJob(job.id, 'running', {});
    store.updateJob(job.id, 'completed', {});
    assert.equal(response.events().at(-1).jobs[0].status, 'queued');
    response.blocked = false;
    response.emit('drain');
    assert.equal(response.events().at(-1).jobs[0].status, 'completed');
    assert.equal(response.events().at(-1).snapshot, true);
    response.end();
    const count = response.frames.length;
    await delay(30);
    assert.equal(response.frames.length, count);
  } finally {
    events.close();
    store.close();
  }
});

test('SSE progress sends only changed jobs without rereading the full queue and preserves changes to multiple jobs', async () => {
  const store = new Store(':memory:');
  store.saveProfile('alpha');
  for (let index = 0; index < 48; index++) {
    const job = store.createJob('sync', 'alpha', { archive: index });
    store.updateJob(job.id, 'completed', job.data);
  }
  const a = store.createJob('analysis', 'alpha', { done: 0 });
  const b = store.createJob('sync', 'alpha', { done: 0 });
  store.updateJob(a.id, 'running', a.data);
  store.updateJob(b.id, 'running', b.data);
  let reads = 0;
  const jobs = store.jobs.bind(store);
  store.jobs = (profile) => {
    reads++;
    return jobs(profile);
  };
  const events = createJobEvents(store, { throttleMs: 30 }),
    response = new Response();
  try {
    events.subscribe('alpha', response);
    assert.equal(response.events()[0].jobs.length, 50);
    store.updateJob(a.id, 'running', { done: 1 });
    store.updateJob(a.id, 'running', { done: 2 });
    await delay(65);
    const patch = response.events().at(-1);
    assert.equal(patch.snapshot, false);
    assert.equal(patch.jobs.length, 1);
    assert.equal(patch.jobs[0].id, a.id);
    assert.equal(patch.jobs[0].data.done, 2);
    assert.ok(
      JSON.stringify(patch).length <
        JSON.stringify(response.events()[0]).length / 10,
    );
    store.updateJob(a.id, 'running', { done: 3 });
    store.updateJob(b.id, 'running', { done: 4 });
    store.updateJob(a.id, 'completed', { done: 5 });
    assert.deepEqual(
      response
        .events()
        .at(-1)
        .jobs.map((job) => [job.id, job.status, job.data.done]),
      [
        [a.id, 'completed', 5],
        [b.id, 'running', 4],
      ],
    );
    await delay(65);
    assert.equal(response.events().length, 3);
    assert.equal(reads, 1);
  } finally {
    events.close();
    store.close();
  }
});

test('HTTP SSE delivers initial state, validates profiles and closes cleanly during shutdown', async () => {
  const records = [],
    app = createApplication({
      filename: ':memory:',
      runJobs: false,
      logger: { write: (r) => records.push(r) },
    });
  app.store.saveProfile('alpha');
  const job = app.store.createJob('sync', 'alpha', {});
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const root = `http://127.0.0.1:${app.server.address().port}`;
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 5000);
  try {
    const invalid = await fetch(root + '/api/jobs/events?profile=missing');
    assert.equal(invalid.status, 400);
    await invalid.text();
    const disconnected = new AbortController();
    const first = await fetch(root + '/api/jobs/events?profile=alpha', {
      signal: disconnected.signal,
    });
    const firstReader = first.body.getReader();
    await firstReader.read();
    disconnected.abort();
    await firstReader.cancel().catch(() => {});
    for (
      let attempt = 0;
      attempt < 50 &&
      !records.some(
        (r) =>
          r.event === 'http.response' &&
          r.requestId === first.headers.get('x-request-id'),
      );
      attempt++
    )
      await delay(10);
    const closed = records.find(
      (r) =>
        r.event === 'http.response' &&
        r.requestId === first.headers.get('x-request-id'),
    );
    assert.equal(closed.outcome, 'closed');
    assert.equal(closed.level, 'info');
    const response = await fetch(root + '/api/jobs/events?profile=alpha', {
      signal: abort.signal,
    });
    assert.match(response.headers.get('content-type'), /text\/event-stream/);
    assert.equal(response.headers.get('x-accel-buffering'), 'no');
    const reader = response.body.getReader(),
      decoder = new TextDecoder();
    let body = '';
    while (!body.includes('event: jobs'))
      body += decoder.decode((await reader.read()).value);
    assert.ok(body.includes(job.id));
    await app.close();
    while (!(await reader.read()).done) {}
    const log = records.find(
      (r) =>
        r.event === 'http.response' &&
        r.requestId === response.headers.get('x-request-id'),
    );
    assert.equal(log.stream, 'sse');
    assert.equal(log.level, 'info');
  } finally {
    clearTimeout(timeout);
    abort.abort();
    await app.close();
  }
});

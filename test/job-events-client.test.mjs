import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setImmediate as tick } from 'node:timers/promises';
import { subscribeJobEvents } from '../public/job-events.mjs';

class Source extends EventEmitter {
  static instances = [];
  constructor(url) {
    super();
    this.url = url;
    Source.instances.push(this);
  }
  addEventListener(type, fn) {
    this.on(type, fn);
  }
  removeEventListener(type, fn) {
    this.off(type, fn);
  }
  close() {
    this.closed = true;
  }
  jobs(jobs, snapshot = true) {
    this.emit('jobs', { data: JSON.stringify({ jobs, snapshot }) });
  }
}

test('SSE client keeps native reconnects and ignores events after close', async () => {
  Source.instances = [];
  const received = [],
    errors = [];
  const subscription = subscribeJobEvents({
    url: '/api/jobs/events?profile=alpha',
    EventSourceClass: Source,
    onJobs: (jobs) => received.push(jobs),
    onError: (error) => errors.push(error),
  });
  const source = Source.instances[0];
  source.jobs([{ status: 'running' }]);
  source.emit('error', { type: 'error' });
  source.jobs([{ status: 'completed' }]);
  await tick();
  assert.equal(Source.instances.length, 1);
  assert.equal(errors.length, 1);
  assert.deepEqual(
    received.map((jobs) => jobs[0].status),
    ['running', 'completed'],
  );
  subscription.close();
  source.jobs([{ status: 'stale' }]);
  await tick();
  assert.equal(received.length, 2);
  assert.ok(source.closed);
});

test('job patches merge before asynchronous rendering and reconnect snapshots replace stale jobs', async () => {
  const received = [],
    errors = [];
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const subscription = subscribeJobEvents({
    url: '/',
    EventSourceClass: Source,
    onError: (error) => errors.push(error),
    onJobs: async (jobs) => {
      received.push(jobs);
      if (received.length === 1) await gate;
    },
  });
  const source = Source.instances.at(-1);
  const first = { id: 'a', created_at: '2026-01-01', status: 'running' };
  const second = { id: 'b', created_at: '2026-01-02', status: 'queued' };
  source.jobs([second, first]);
  source.jobs([{ ...first, data: { done: 3 } }], false);
  source.jobs([{ ...second, status: 'completed' }], false);
  release();
  await tick();
  assert.equal(received.length, 2);
  assert.deepEqual(
    received[1].map((job) => [job.id, job.status, job.data?.done]),
    [
      ['b', 'completed', undefined],
      ['a', 'running', 3],
    ],
  );
  source.emit('error', { type: 'error' });
  source.jobs([second]);
  await tick();
  assert.deepEqual(received.at(-1), [second]);
  assert.equal(errors.length, 1);
  subscription.close();
});

test('job patches retain active older jobs but remove them after completion outside the history window', async () => {
  const received = [];
  const subscription = subscribeJobEvents({
    url: '/',
    EventSourceClass: Source,
    onJobs: (jobs) => received.push(jobs),
  });
  const source = Source.instances.at(-1);
  const older = { id: 'older', created_at: '2025-01-01', status: 'running' };
  const history = Array.from({ length: 50 }, (_, index) => ({
    id: String(index),
    created_at: `2026-01-${String(index + 1).padStart(2, '0')}`,
    status: 'completed',
  }));
  source.jobs([...history, older]);
  source.jobs([{ ...older, data: { done: 4 } }], false);
  await tick();
  assert.equal(received.at(-1).length, 51);
  source.jobs([{ ...older, status: 'completed' }], false);
  await tick();
  assert.equal(received.at(-1).length, 50);
  assert.ok(!received.at(-1).some((job) => job.id === 'older'));
  subscription.close();
});

test('SSE client serializes asynchronous UI updates and retains the latest pending state', async () => {
  const received = [];
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const subscription = subscribeJobEvents({
    url: '/',
    EventSourceClass: Source,
    onJobs: async (jobs) => {
      received.push(jobs[0]);
      if (jobs[0] === 1) await gate;
    },
  });
  const source = Source.instances.at(-1);
  source.jobs([1]);
  source.jobs([2]);
  source.jobs([3]);
  assert.deepEqual(received, [1]);
  release();
  await tick();
  assert.deepEqual(received, [1, 3]);
  subscription.close();
});

test('invalid SSE messages and failed UI updates do not prevent subsequent updates', async () => {
  const received = [],
    errors = [];
  const subscription = subscribeJobEvents({
    url: '/',
    EventSourceClass: Source,
    onError: (error) => errors.push(error),
    onJobs: (jobs) => {
      if (jobs[0] === 1) throw Error('UI failed');
      received.push(jobs[0]);
    },
  });
  const source = Source.instances.at(-1);
  source.emit('jobs', { data: '{' });
  source.jobs([1]);
  source.jobs([2]);
  await tick();
  assert.equal(errors.length, 2);
  assert.deepEqual(received, [2]);
  subscription.close();
});

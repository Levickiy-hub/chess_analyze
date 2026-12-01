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
  jobs(jobs) {
    this.emit('jobs', { data: JSON.stringify({ jobs }) });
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

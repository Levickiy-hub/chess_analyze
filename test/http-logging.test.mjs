import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createApplication } from '../app/server.mjs';
import { createHttpLogger, logRequest } from '../app/http/logging.mjs';

test('HTTP logs pair requests and completed responses, including static files and validation errors', async () => {
  const records = [],
    app = createApplication({
      filename: ':memory:',
      runJobs: false,
      logger: { write: (record) => records.push(record) },
    });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const root = 'http://127.0.0.1:' + app.server.address().port;
  try {
    const response = await fetch(
      root + '/api/health?profile=tester&token=secret-token&note=private-note',
      { headers: { Authorization: 'Bearer secret-header' } },
    );
    await response.json();
    const id = response.headers.get('x-request-id');
    assert.ok(id);
    const pair = records.filter((r) => r.requestId === id);
    assert.deepEqual(
      pair.map((r) => r.event),
      ['http.request', 'http.response'],
    );
    assert.equal(pair[0].path, '/api/health');
    assert.deepEqual(pair[0].query, { profile: 'tester' });
    assert.equal(pair[1].status, 200);
    assert.equal(pair[1].outcome, 'finished');
    assert.ok(pair[1].durationMs >= 0);
    const invalid = await fetch(root + '/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: 'private-body-is-invalid-json',
    });
    await invalid.json();
    assert.equal(invalid.status, 400);
    const failed = records.find(
      (r) =>
        r.event === 'http.response' &&
        r.requestId === invalid.headers.get('x-request-id'),
    );
    assert.equal(failed.level, 'warn');
    assert.equal(failed.error.name, 'Error');
    for (const [url, status, method] of [
      ['/styles.css', 200, 'GET'],
      ['/styles.css', 200, 'HEAD'],
      ['/no-such-file.css', 404, 'GET'],
    ]) {
      const r = await fetch(root + url, { method });
      await r.text();
      assert.equal(r.status, status);
      const log = records.find(
        (entry) =>
          entry.event === 'http.response' &&
          entry.requestId === r.headers.get('x-request-id'),
      );
      assert.equal(log.status, status);
      assert.equal(log.method, method);
    }
    const serialized = JSON.stringify(records);
    for (const value of [
      'secret-token',
      'private-note',
      'secret-header',
      'private-body-is-invalid-json',
    ])
      assert.ok(!serialized.includes(value));
  } finally {
    await app.close();
  }
});

test('aborted responses are logged once without inventing a successful status or exposing error messages', () => {
  const records = [],
    response = new EventEmitter();
  response.setHeader = () => {};
  const log = logRequest({ url: '/api/position', method: 'POST' }, response, {
    write: (r) => records.push(r),
  });
  log.error(
    Object.assign(Error('private request contents'), { code: 'TEST_ERROR' }),
  );
  response.emit('close');
  response.emit('finish');
  response.emit('close');
  assert.equal(records.length, 2);
  assert.equal(records[1].status, null);
  assert.equal(records[1].outcome, 'aborted');
  assert.equal(records[1].level, 'warn');
  assert.equal(records[1].error.code, 'TEST_ERROR');
  assert.ok(!JSON.stringify(records).includes('private request contents'));
});

test('logger failures cannot turn a valid HTTP request into an error', async () => {
  const app = createApplication({
    filename: ':memory:',
    runJobs: false,
    logger: {
      write() {
        throw Error('logger failed');
      },
    },
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  try {
    const r = await fetch(
      'http://127.0.0.1:' + app.server.address().port + '/api/health',
    );
    assert.equal(r.status, 200);
    assert.equal((await r.json()).ok, true);
  } finally {
    await app.close();
  }
});

test('file logger preserves JSON-line order and flushes before close resolves', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'chess-http-log-')),
    output = [];
  const logger = createHttpLogger({
    directory,
    output: { write: (line) => output.push(line) },
  });
  const records = [
    { event: 'http.request', requestId: 'one' },
    { event: 'http.response', requestId: 'one', status: 200 },
  ];
  try {
    for (const record of records) logger.write(record);
    const closing = logger.close();
    assert.equal(logger.close(), closing);
    await closing;
    const files = fs.readdirSync(directory);
    assert.equal(files.length, 1);
    assert.match(files[0], /^http-\d{4}-\d{2}-\d{2}\.log$/);
    assert.deepEqual(
      fs
        .readFileSync(path.join(directory, files[0]), 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line)),
      records,
    );
    assert.equal(output.length, 2);
  } finally {
    await logger.close();
    const target = path.resolve(directory);
    assert.ok(
      target.startsWith(path.resolve(os.tmpdir()) + path.sep) &&
        path.basename(target).startsWith('chess-http-log-'),
    );
    fs.rmSync(target, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  }
});

function removeTestLogs(directory) {
  const target = path.resolve(directory);
  assert.ok(
    target.startsWith(path.resolve(os.tmpdir()) + path.sep) &&
      path.basename(target).startsWith('chess-http-log-'),
  );
  fs.rmSync(target, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}

test('log retention removes only expired daily logs at startup and keeps the 30-day boundary', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'chess-http-log-'));
  const files = [
    'http-2026-10-31.log',
    'http-2026-11-01.log',
    'http-2026-11-02.log',
    'http-2026-12-01.log',
    'http-2027-01-01.log',
    'http-2026-02-30.log',
    'http-2026-11-01.log.bak',
    'notes.log',
    'chess.sqlite',
  ];
  for (const file of files)
    fs.writeFileSync(path.join(directory, file), 'keep-or-remove');
  fs.mkdirSync(path.join(directory, 'http-2020-01-01.log'));
  fs.writeFileSync(
    path.join(directory, 'http-2020-01-01.log', 'nested.log'),
    'keep',
  );
  const logger = createHttpLogger({
    directory,
    now: () => new Date('2026-12-01T10:00:00Z'),
    output: { write() {} },
  });
  try {
    await logger.close();
    assert.deepEqual(
      fs.readdirSync(directory).sort(),
      [
        ...files.filter(
          (file) =>
            !['http-2026-10-31.log', 'http-2026-11-01.log'].includes(file),
        ),
        'http-2020-01-01.log',
      ].sort(),
    );
    assert.equal(
      fs.readFileSync(
        path.join(directory, 'http-2020-01-01.log', 'nested.log'),
        'utf8',
      ),
      'keep',
    );
  } finally {
    await logger.close();
    removeTestLogs(directory);
  }
});

test('log retention runs again after UTC date changes and flushes new records on shutdown', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'chess-http-log-'));
  let date = new Date('2026-12-01T23:59:59Z');
  fs.writeFileSync(path.join(directory, 'http-2026-11-30.log'), 'old\n');
  const logger = createHttpLogger({
    directory,
    retentionDays: 2,
    now: () => date,
    output: { write() {} },
  });
  try {
    logger.write({ day: 'first' });
    date = new Date('2026-12-02T00:00:00Z');
    logger.write({ day: 'second' });
    await logger.close();
    assert.deepEqual(fs.readdirSync(directory).sort(), [
      'http-2026-12-01.log',
      'http-2026-12-02.log',
    ]);
    assert.deepEqual(
      JSON.parse(
        fs.readFileSync(path.join(directory, 'http-2026-12-01.log'), 'utf8'),
      ),
      { day: 'first' },
    );
    assert.deepEqual(
      JSON.parse(
        fs.readFileSync(path.join(directory, 'http-2026-12-02.log'), 'utf8'),
      ),
      { day: 'second' },
    );
  } finally {
    await logger.close();
    removeTestLogs(directory);
  }
});

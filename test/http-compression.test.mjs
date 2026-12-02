import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { acceptsGzip, encodeResponse } from '../app/http/compression.mjs';
import { serveStatic } from '../app/http/static.mjs';
import { createApplication } from '../app/server.mjs';

function request(root, route, encoding, method = 'GET') {
  return new Promise((resolve, reject) => {
    http
      .request(
        root + route,
        { method, headers: { 'Accept-Encoding': encoding } },
        (res) => {
          const chunks = [];
          res.on('data', (chunk) => chunks.push(chunk));
          res.on('error', reject);
          res.on('end', () =>
            resolve({
              status: res.statusCode,
              headers: res.headers,
              body: Buffer.concat(chunks),
            }),
          );
        },
      )
      .on('error', reject)
      .end();
  });
}

test('gzip negotiation respects explicit refusal, wildcards and quality values', () => {
  for (const header of ['gzip', 'br, gzip, deflate', 'GZIP; q=0.5', '*;q=1'])
    assert.equal(acceptsGzip(header), true, header);
  for (const header of [
    undefined,
    '',
    'br',
    'gzip;q=0',
    'gzip;q=0, *;q=1',
    '*;q=0',
    'gzip;q=invalid',
  ])
    assert.equal(acceptsGzip(header), false, header);
});

test('compression preserves UTF-8 data and avoids overhead for small responses', () => {
  const body = JSON.stringify({ text: 'Шахматные варианты '.repeat(400) });
  const encoded = encodeResponse(body, 'gzip');
  assert.equal(gunzipSync(encoded.body).toString(), body);
  assert.equal(encoded.headers['Content-Length'], encoded.body.length);
  assert.ok(encoded.body.length < Buffer.byteLength(body) / 4);
  for (const [value, encoding] of [
    ['короткий ответ', 'gzip'],
    [body, 'identity'],
  ]) {
    const raw = encodeResponse(value, encoding);
    assert.equal(raw.body, value);
    assert.equal(raw.headers['Content-Encoding'], undefined);
    assert.equal(raw.headers.Vary, 'Accept-Encoding');
  }
});

test('static assets support compressed GET and HEAD and refresh after file changes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chess-http-css-'));
  fs.mkdirSync(path.join(dir, 'public'));
  const file = path.join(dir, 'public', 'test.css');
  let contents = '.square { color: white; }\n'.repeat(100);
  fs.writeFileSync(file, contents);
  const server = http.createServer((req, res) =>
    serveStatic({ req, res, route: req.url }, dir),
  );
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const root = `http://127.0.0.1:${server.address().port}`;
  try {
    const compressed = await request(root, '/test.css', 'gzip');
    assert.equal(compressed.status, 200);
    assert.equal(compressed.headers['content-encoding'], 'gzip');
    assert.equal(gunzipSync(compressed.body).toString(), contents);
    const head = await request(root, '/test.css', 'gzip', 'HEAD');
    assert.equal(head.body.length, 0);
    assert.equal(
      head.headers['content-length'],
      compressed.headers['content-length'],
    );
    const plain = await request(root, '/test.css', 'gzip;q=0');
    assert.equal(plain.headers['content-encoding'], undefined);
    assert.equal(plain.body.toString(), contents);
    contents += '.square.selected { outline: 3px solid lime; }';
    fs.writeFileSync(file, contents);
    const changed = await request(root, '/test.css', 'gzip');
    assert.equal(gunzipSync(changed.body).toString(), contents);
    assert.equal((await request(root, '/missing.css', 'gzip')).status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.unlinkSync(file);
    fs.rmdirSync(path.dirname(file));
    fs.rmdirSync(dir);
  }
});

test('tree API preserves all branches and filters while omitting unrelated analytics', async () => {
  const app = createApplication({ filename: ':memory:', runJobs: false });
  app.store.saveProfile('tester');
  for (const [i, moves] of [
    '1. e4 e5 2. Nf3 Nc6',
    '1. e4 c5 2. Nf3 d6',
    '1. d4 d5',
  ].entries())
    app.store.importGame(
      {
        uuid: 'game-' + i,
        pgn: '[White "tester"]\n[Black "other"]\n\n' + moves + ' *',
      },
      'tester',
    );
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const root = `http://127.0.0.1:${app.server.address().port}`;
  try {
    const full = await request(
      root,
      '/api/analytics?profile=tester&color=w',
      'identity',
    );
    const partial = await request(
      root,
      '/api/analytics?profile=tester&color=w&view=tree',
      'gzip',
    );
    assert.equal(partial.status, 200);
    assert.equal(partial.headers['content-encoding'], 'gzip');
    const report = JSON.parse(full.body),
      tree = JSON.parse(gunzipSync(partial.body));
    for (const key of [
      'tree',
      'coverage',
      'filter',
      'sample',
      'timezone',
      'profile',
    ])
      assert.deepEqual(tree[key], report[key], key);
    assert.equal(tree.opponents, undefined);
    assert.equal(tree.ratings, undefined);
    assert.equal(tree.filter.view, undefined);
    assert.ok(partial.body.length < full.body.length / 2);
    const staticFile = await request(root, '/app.js', 'gzip');
    assert.equal(staticFile.headers['content-encoding'], 'gzip');
    assert.ok(
      gunzipSync(staticFile.body).toString().includes('createPageStyles'),
    );
  } finally {
    await app.close();
  }
});

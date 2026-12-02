import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createPageStyles, stylesForPage } from '../public/page-styles.mjs';

function fixture() {
  const links = [];
  const document = {
    createElement: () => ({
      dataset: {},
      remove() {
        links.splice(links.indexOf(this), 1);
      },
    }),
    querySelectorAll: () => links,
    head: {
      insertBefore(link, next) {
        links.splice(next ? links.indexOf(next) : links.length, 0, link);
      },
    },
  };
  return { links, ensure: createPageStyles(document) };
}

test('direct routes load their dependencies while the dashboard needs only shared CSS', () => {
  assert.deepEqual(stylesForPage('dashboard'), []);
  assert.deepEqual(stylesForPage('constructor'), []);
  assert.deepEqual(stylesForPage('game'), ['review', 'board', 'study']);
  assert.deepEqual(stylesForPage('training'), ['training', 'review', 'board']);
  assert.deepEqual(stylesForPage('position'), [
    'review',
    'board',
    'study',
    'position',
  ]);
  assert.deepEqual(stylesForPage('tree'), ['tree', 'board']);
  assert.deepEqual(stylesForPage('recommendations'), stylesForPage('coach'));
  for (const view of [
    'skills',
    'rating',
    'game',
    'tree',
    'theory',
    'position',
    'training',
    'coach',
    'settings',
  ])
    for (const name of stylesForPage(view))
      assert.ok(
        fs.statSync(new URL(`../public/styles/${name}.css`, import.meta.url))
          .size,
      );
});

test('navigation waits for every stylesheet and concurrent requests share downloads', async () => {
  const f = fixture();
  let ready = false;
  const first = f.ensure('theory').then(() => {
    ready = true;
  });
  const second = f.ensure('game');
  assert.equal(f.links.length, 3);
  f.links[0].onload();
  f.links[1].onload();
  await Promise.resolve();
  assert.equal(ready, false);
  f.links[2].onload();
  await Promise.all([first, second]);
  assert.equal(ready, true);
  await f.ensure('theory');
  assert.equal(f.links.length, 3);
});

test('a failed stylesheet can be retried without replacing already loaded dependencies', async () => {
  const f = fixture();
  const failed = assert.rejects(f.ensure('tree'), /оформление раздела/);
  const board = f.links[1];
  board.onload();
  f.links[0].onerror();
  await failed;
  assert.deepEqual(f.links, [board]);
  const retry = f.ensure('tree');
  assert.equal(f.links.length, 2);
  assert.equal(f.links[1], board);
  f.links[0].onload();
  await retry;
});

test('stylesheet cascade order is the same regardless of navigation order', async () => {
  async function visit(views) {
    const f = fixture();
    for (const view of views) {
      const ready = f.ensure(view);
      f.links.forEach((link) => link.onload());
      await ready;
    }
    return f.links.map((link) => link.href);
  }
  assert.deepEqual(
    await visit(['tree', 'game', 'training', 'position']),
    await visit(['position', 'training', 'game', 'tree']),
  );
});

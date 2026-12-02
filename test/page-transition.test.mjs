import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPageTransition,
  replaceHTMLIfChanged,
} from '../public/page-transition.mjs';

function fixture() {
  const attributes = new Map(),
    content = {
      innerHTML: 'current screen',
      inert: false,
      setAttribute: (key, value) => attributes.set(key, value),
    },
    indicator = { hidden: true };
  let next = 0;
  const timers = new Map();
  const transition = createPageTransition({
    content,
    indicator,
    setTimer: (callback) => {
      timers.set(++next, callback);
      return next;
    },
    clearTimer: (id) => timers.delete(id),
  });
  const tick = () => {
    for (const [id, callback] of [...timers]) {
      timers.delete(id);
      callback();
    }
  };
  return { content, indicator, transition, timers, attributes, tick };
}

test('fast navigation keeps the current DOM and never shows an intermediate loader', () => {
  const f = fixture(),
    finish = f.transition.begin();
  assert.equal(f.content.innerHTML, 'current screen');
  assert.equal(f.content.inert, true);
  assert.equal(f.attributes.get('aria-busy'), 'true');
  finish();
  f.tick();
  assert.equal(f.indicator.hidden, true);
  assert.equal(f.content.inert, false);
  assert.equal(f.transition.pending, false);
  assert.equal(f.attributes.get('aria-busy'), 'false');
  assert.equal(f.timers.size, 0);
});

test('slow navigation shows an indicator without clearing the current screen', () => {
  const f = fixture(),
    finish = f.transition.begin();
  f.tick();
  assert.equal(f.indicator.hidden, false);
  assert.equal(f.content.innerHTML, 'current screen');
  f.content.innerHTML = 'ready screen';
  finish();
  assert.equal(f.content.innerHTML, 'ready screen');
  assert.equal(f.indicator.hidden, true);
});

test('stale completions and timer callbacks cannot unlock or replace the newest transition', () => {
  const f = fixture(),
    first = f.transition.begin(),
    oldTimer = [...f.timers.values()][0],
    second = f.transition.begin();
  oldTimer();
  first();
  assert.equal(f.content.inert, true);
  assert.equal(f.indicator.hidden, true);
  assert.equal(f.transition.pending, true);
  f.tick();
  assert.equal(f.indicator.hidden, false);
  const third = f.transition.begin();
  second();
  assert.equal(f.indicator.hidden, false);
  assert.equal(f.content.inert, true);
  third();
  assert.equal(f.indicator.hidden, true);
  assert.equal(f.content.inert, false);
});

test('static navigation nodes are retained unless markup or DOM actually changes', () => {
  let html = '',
    writes = 0;
  const element = {
    get innerHTML() {
      return html;
    },
    set innerHTML(value) {
      html = value.toUpperCase();
      writes++;
    },
  };
  assert.equal(replaceHTMLIfChanged(element, '<a>tab</a>'), true);
  assert.equal(replaceHTMLIfChanged(element, '<a>tab</a>'), false);
  assert.equal(writes, 1);
  html = 'changed elsewhere';
  assert.equal(replaceHTMLIfChanged(element, '<a>tab</a>'), true);
  assert.equal(replaceHTMLIfChanged(element, '<a>next</a>'), true);
  assert.equal(writes, 3);
});

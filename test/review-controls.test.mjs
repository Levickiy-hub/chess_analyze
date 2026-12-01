import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { ReviewTree } from '../public/review-tree.mjs';
import {
  reviewControlsHTML,
  reviewBranchesHTML,
} from '../public/review-controls.mjs';
const options = {
  branch: false,
  auto: true,
  busy: false,
  pending: false,
  terminal: false,
  gameId: 'tester:one',
  profile: 'tester',
  url: 'https://www.chess.com/game/live/1',
};

test('main toolbar keeps secondary actions in a closed menu behind a settings icon', () => {
  const html = reviewControlsHTML(options),
    toolbar = html.split('<details')[0];
  assert.match(toolbar, /data-review="prev"/);
  assert.match(toolbar, /data-review="next"/);
  assert.match(toolbar, /data-review="error"/);
  assert.match(toolbar, /data-review="flip"/);
  assert.match(toolbar, /data-review="start"/);
  assert.match(toolbar, /data-review="end"/);
  for (const action of [
    'auto',
    'branch',
    'position',
    'custom-position',
    'analyze',
  ]) {
    assert.doesNotMatch(toolbar, new RegExp('data-review="' + action + '"'));
    assert.match(html, new RegExp('data-review="' + action + '"'));
  }
  assert.doesNotMatch(html, /class="review-menu review-popover"\s+open/);
  assert.doesNotMatch(
    html,
    /data-review="reply"|data-review="return"|data-review="copy-variation"/,
  );
  assert.doesNotMatch(html, /review-help|Как разбирать|Ещё ⋯/);
  assert.match(html, /Настройки разбора/);
  assert.match(html, /PGN партии/);
  assert.match(html, /Chess.com/);
});

test('branch actions, search cancellation and disabled terminal actions remain available', () => {
  const html = reviewControlsHTML({
    ...options,
    branch: true,
    busy: true,
    terminal: true,
    menuOpen: true,
  });
  assert.match(html, /review-menu review-popover"\s+open/);
  assert.match(html, /Свой вариант/);
  assert.match(html, /data-review="reply"\s+disabled/);
  assert.match(html, /data-review="return"/);
  assert.match(html, /data-review="copy-variation"/);
  assert.match(html, /data-review="stop"/);
  assert.match(html, /data-review="position"\s+disabled/);
  assert.doesNotMatch(
    reviewControlsHTML({ ...options, url: 'javascript:alert(1)' }),
    /javascript:/,
  );
});

test('saved branches stay collapsed while the selected line and its continuations remain visible', () => {
  const tree = new ReviewTree(
    {
      initialFen: new Chess().fen(),
      moves: [{ uci: 'e2e4' }, { uci: 'e7e5' }],
    },
    Chess,
  );
  assert.equal(reviewBranchesHTML({ tree }), '');
  tree.goMain(1);
  tree.play('c7c5');
  const selected = tree.cursor;
  tree.play('g1f3');
  tree.goMain(1);
  tree.play('e7e6');
  tree.play('d2d4');
  tree.go(selected);
  const html = reviewBranchesHTML({ tree }),
    current = html.split('<details')[0];
  assert.match(current, /Текущий вариант/);
  assert.match(current, /c5/);
  assert.match(current, /Nf3/);
  assert.doesNotMatch(current, /d4/);
  assert.match(html, /Ваши варианты · 2/);
  assert.doesNotMatch(html, /review-branch-library"\s+open/);
  assert.match(
    reviewBranchesHTML({ tree }, { expanded: true }),
    /review-branch-library"\s+open/,
  );
  tree.goMain(1);
  assert.doesNotMatch(
    reviewBranchesHTML({ tree }).split('<details')[0],
    /review-branch-line/,
  );
});

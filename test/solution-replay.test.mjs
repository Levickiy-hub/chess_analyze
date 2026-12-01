import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { SolutionReplay } from '../public/solution-replay.mjs';

test('solution replay shows both sides and can return to the original position', () => {
  const fen = new Chess().fen(),
    r = new SolutionReplay(Chess, fen, ['e2e4', 'e7e5', 'g1f3']);
  assert.equal(r.board().fen(), fen);
  assert.equal(r.next, 'e2e4');
  r.go(1);
  assert.equal(r.board().get('e4').type, 'p');
  assert.deepEqual(r.last, ['e2', 'e4']);
  r.go(3);
  assert.equal(r.board().get('f3').type, 'n');
  assert.equal(r.next, null);
  assert.deepEqual(r.board().history(), ['e4', 'e5', 'Nf3']);
  r.go(0);
  assert.equal(r.board().fen(), fen);
});

test('autoplay stops on navigation and ignores a stale timer callback', () => {
  const timers = new Map();
  let id = 0;
  const r = new SolutionReplay(
    Chess,
    new Chess().fen(),
    ['e2e4', 'e7e5', 'g1f3'],
    {
      schedule: (fn) => {
        timers.set(++id, fn);
        return id;
      },
      cancel: (key) => timers.delete(key),
    },
  );
  r.play();
  assert.equal(r.index, 1);
  assert.equal(r.playing, true);
  const stale = [...timers.values()][0];
  r.go(0);
  assert.equal(timers.size, 0);
  stale();
  assert.equal(r.index, 0);
  r.play();
  while (timers.size) {
    const [key, fn] = timers.entries().next().value;
    timers.delete(key);
    fn();
  }
  assert.equal(r.index, 3);
  assert.equal(r.playing, false);
  r.play();
  assert.equal(r.index, 1);
  r.stop();
  assert.equal(timers.size, 0);
});

test('replay supports castling, en passant, promotion and black-to-move positions', () => {
  const r = new SolutionReplay(Chess, new Chess().fen(), [
    'e2e4',
    'e7e5',
    'g1f3',
    'b8c6',
    'f1c4',
    'f8c5',
    'e1g1',
  ]);
  r.go(7);
  assert.equal(r.board().get('g1').type, 'k');
  assert.equal(r.board().get('f1').type, 'r');
  const ep = new SolutionReplay(Chess, new Chess().fen(), [
    'e2e4',
    'a7a6',
    'e4e5',
    'd7d5',
    'e5d6',
  ]);
  ep.go(5);
  assert.equal(ep.board().get('d5'), undefined);
  assert.equal(ep.board().get('d6').color, 'w');
  const promotion = new SolutionReplay(Chess, '7k/P7/8/8/8/8/8/7K w - - 0 1', [
    'a7a8q',
    'h8g7',
  ]);
  promotion.go(2);
  assert.equal(promotion.board().get('a8').type, 'q');
  const b = new Chess();
  b.move('e4');
  const black = new SolutionReplay(Chess, b.fen(), ['e7e5', 'g1f3']);
  assert.equal(black.moves[0].color, 'b');
  assert.equal(black.moves[0].fullmove, 1);
});

test('invalid or missing solutions are never partially displayed', () => {
  assert.throws(
    () => new SolutionReplay(Chess, new Chess().fen(), ['e2e4', 'a1a8']),
  );
  assert.throws(() => new SolutionReplay(Chess, new Chess().fen(), []));
  assert.throws(() => new SolutionReplay(Chess, new Chess().fen(), ['<img>']));
});

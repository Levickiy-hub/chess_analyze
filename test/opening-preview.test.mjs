import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import {
  openingPreviewPosition,
  previewPlacement,
} from '../public/opening-preview.mjs';
function fixture(lines) {
  const root = { san: 'Начальная позиция', children: {} };
  for (const moves of lines) {
    const board = new Chess();
    let node = root;
    for (const san of moves) {
      const m = board.move(san);
      node.children[m.lan] ??= { san: m.san, children: {} };
      node = node.children[m.lan];
    }
  }
  return root;
}
test('hovered path resolves its own position and highlights the played move without changing the tree', () => {
  const root = fixture([
      ['e4', 'e5', 'Nf3'],
      ['e4', 'c5', 'Nf3'],
    ]),
    before = JSON.stringify(root);
  const e5 = openingPreviewPosition(root, 'e2e4 e7e5', Chess),
    c5 = openingPreviewPosition(root, ['e2e4', 'c7c5'], Chess);
  assert.equal(new Chess(e5.fen).get('e5').type, 'p');
  assert.equal(new Chess(c5.fen).get('c5').type, 'p');
  assert.equal(new Chess(c5.fen).get('e5'), undefined);
  assert.deepEqual(c5.last, ['c7', 'c5']);
  assert.equal(c5.label, '1… c5');
  assert.equal(JSON.stringify(root), before);
  assert.equal(openingPreviewPosition(root, 'e2e4 e7e6', Chess), null);
  assert.equal(openingPreviewPosition(root, '', Chess).fen, new Chess().fen());
  assert.equal(openingPreviewPosition(root, '', Chess).last, null);
});
test('preview respects castling and en passant while retaining the correct from and to squares', () => {
  for (const [sans, expected, last] of [
    [['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'O-O'], 'g1', ['e1', 'g1']],
    [['e4', 'a6', 'e5', 'd5', 'exd6'], 'd6', ['e5', 'd6']],
  ]) {
    const root = fixture([sans]),
      board = new Chess();
    for (const san of sans) board.move(san);
    const p = openingPreviewPosition(
      root,
      board.history({ verbose: true }).map((m) => m.lan),
      Chess,
    );
    assert.equal(p.fen, board.fen());
    assert.deepEqual(p.last, last);
    assert.ok(new Chess(p.fen).get(expected));
  }
});
test('floating preview flips sides and stays inside the viewport near its edges', () => {
  const viewport = { width: 800, height: 600 },
    a = previewPlacement(
      { left: 100, right: 264, top: 150, height: 100 },
      240,
      270,
      viewport,
    );
  assert.equal(a.left, 276);
  const b = previewPlacement(
    { left: 650, right: 790, top: 550, height: 100 },
    240,
    270,
    viewport,
  );
  assert.equal(b.left, 398);
  assert.ok(b.top + 270 <= 588);
  const c = previewPlacement(
    { left: 8, right: 172, top: 0, height: 100 },
    240,
    270,
    {
      width: 320,
      height: 400,
    },
  );
  assert.ok(c.left >= 12 && c.left + 240 <= 308);
  assert.ok(c.top >= 12);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  gameQuality,
  gameQualityHTML,
  chesscomAccuracy,
} from '../public/game-quality.mjs';
import { gameListRow } from '../app/games/game-list.mjs';
import { createApplication } from '../app/server.mjs';

test('quality separates both players and matches the history score for either player color', () => {
  const moves = [
      { color: 'w' },
      { color: 'b' },
      { color: 'w' },
      { color: 'b' },
    ],
    analysis = {
      moves: moves.map((m, i) => ({ ...m, accuracy: [100, 40, 80, 60][i] })),
    };
  for (const color of ['w', 'b']) {
    const game = { moves, analysis, color },
      q = gameQuality(game);
    assert.equal(q.player.value, color === 'w' ? 90 : 50);
    assert.equal(q.opponent.value, color === 'w' ? 50 : 90);
    assert.equal(q.player.evaluated, 2);
    assert.equal(q.opponent.total, 2);
    assert.equal(q.player.value, gameListRow(game, analysis).accuracy);
  }
});

test('Chess.com accuracy stays independent from local quality and preserves zero and missing sides', () => {
  assert.deepEqual(
    chesscomAccuracy({ raw: { accuracies: { white: 0, black: 99.1 } } }),
    {
      white: 0,
      black: 99.1,
    },
  );
  assert.deepEqual(
    chesscomAccuracy({ raw: { accuracies: { white: '90', black: 101 } } }),
    {
      white: null,
      black: null,
    },
  );
  const game = {
      color: 'b',
      moves: [],
      chesscomAccuracy: { white: 82.5, black: 94.2 },
    },
    html = gameQualityHTML(game);
  assert.ok(html.indexOf('94,2%') < html.indexOf('82,5%'));
  assert.equal(gameQuality(game).player.value, null);
});

test('game API exposes original Chess.com values without exposing raw data or requiring local analysis', async () => {
  const app = createApplication({ filename: ':memory:', runJobs: false });
  app.store.saveProfile('tester');
  const { game } = app.store.importGame(
    {
      uuid: 'accuracy',
      pgn: '[White "tester"]\n[Black "other"]\n\n1. e4 e5 *',
      accuracies: { white: 87.45, black: 91.23 },
    },
    'tester',
  );
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  try {
    const r = await fetch(
      'http://127.0.0.1:' +
        app.server.address().port +
        '/api/games/' +
        encodeURIComponent(game.id) +
        '?profile=tester',
    );
    assert.equal(r.status, 200);
    const data = await r.json();
    assert.deepEqual(data.chesscomAccuracy, { white: 87.45, black: 91.23 });
    assert.equal(data.raw, undefined);
    assert.equal(data.analysis, null);
    const list = await fetch(
      'http://127.0.0.1:' +
        app.server.address().port +
        '/api/games?profile=tester&sort=chesscomAccuracy',
    ).then((r) => r.json());
    assert.equal(list.games[0].chesscomAccuracy, 87.45);
    assert.equal(list.games[0].opponentChesscomAccuracy, 91.23);
  } finally {
    await app.close();
  }
});
test('unknown evaluations do not turn into zero and coverage is displayed for each side', () => {
  const game = {
    color: 'w',
    moves: [{ color: 'w' }, { color: 'b' }, { color: 'w' }, { color: 'b' }],
    analysis: {
      moves: [
        { color: 'w', accuracy: 0 },
        { color: 'w', accuracy: null },
        { color: 'b', accuracy: NaN },
        { color: 'b', accuracy: Infinity },
      ],
    },
  };
  const q = gameQuality(game);
  assert.equal(q.player.value, 0);
  assert.equal(q.player.evaluated, 1);
  assert.equal(q.opponent.value, null);
  const html = gameQualityHTML(game);
  assert.match(html, /1 \/ 2 ходов оценено/);
  assert.match(html, /0 \/ 2 ходов оценено/);
  assert.match(html, /Соперник · чёрные/);
  assert.equal(gameQuality({ ...game, analysis: null }).player.value, null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { outcomes, buildResults } from '../app/analytics/results.mjs';
import { quality, prepareMoves } from '../app/analytics/quality.mjs';
import { createGroupStats } from '../app/analytics/groups.mjs';
import { buildSessions } from '../app/analytics/sessions.mjs';

test('result calculations keep unknown outcomes out of win rate and imprecise dates out of streaks', () => {
  const results = ['win', 'win', 'win', 'win', 'draw', 'win', 'unknown'];
  const games = results.map((outcome, i) => ({
    id: String(i),
    outcome,
    end: 100 + i * 100,
    endPrecision: i === 2 ? 'day' : 'second',
    plies: 0,
    moves: [],
    timeClass: 'rapid',
    color: 'w',
  }));
  const before = JSON.stringify(games),
    q = buildResults({
      games,
      timezone: 'UTC',
      playerMoves: [],
      opponentMoves: [],
      groupStats: createGroupStats(new Map()),
    });
  assert.equal(q.summary.wins, 5);
  assert.equal(q.summary.draws, 1);
  assert.equal(q.summary.unknown, 1);
  assert.equal(q.summary.winRate, (100 * 5) / 6);
  assert.equal(q.summary.bestWinStreak, 2);
  assert.equal(q.summary.bestUnbeatenStreak, 3);
  assert.equal(q.summary.streakExcluded, 1);
  assert.equal(outcomes([]).winRate, null);
  assert.equal(outcomes([{ outcome: 'draw' }]).score, 50);
  assert.equal(JSON.stringify(games), before);
});

test('move preparation preserves full game context while filtering quality and historical sources', () => {
  const first = { id: 'a', color: 'w', timeClass: 'rapid', timeControl: '600' },
    second = { ...first, id: 'b' };
  const move = {
    color: 'w',
    features: { phase: 'opening' },
    motifs: [],
    accuracy: 100,
    loss: 0,
    isBest: true,
    category: 'best',
  };
  const analyses = new Map([
    [
      'a',
      {
        source: 'verified',
        moves: [
          move,
          {
            ...move,
            features: { phase: 'endgame' },
            accuracy: 20,
            loss: 300,
            category: 'blunder',
          },
        ],
      },
    ],
    ['b', { source: 'recovered', moves: [{ ...move, accuracy: 60 }] }],
  ]);
  const data = prepareMoves(
    { games: [first, second], analyses, settings: { includeRecovered: false } },
    { phase: 'opening' },
  );
  assert.equal(data.playerMoves.length, 1);
  assert.equal(data.wholeGame.get('a').length, 2);
  assert.equal(data.wholeGame.has('b'), false);
  assert.equal(data.verified, 1);
  assert.equal(data.recovered, 1);
  assert.equal(data.includeRecovered, false);
  const q = quality([
    ...data.playerMoves,
    { ...move, accuracy: null, loss: null },
  ]);
  assert.equal(q.accuracy, 100);
  assert.equal(q.evaluated, 1);
  assert.equal(q.moves, 2);
});

test('session calculation uses unfiltered human history for positions and previous results', () => {
  const make = (id, end, outcome, opponentType = 'unknown') => ({
    id,
    end,
    start: end - 10,
    outcome,
    timeClass: 'rapid',
    opponentType,
    opponent: 'person',
    moves: [],
  });
  const first = make('a', 100, 'loss'),
    second = make('b', 200, 'win'),
    third = make('c', 300, 'win'),
    bot = make('bot', 150, 'win', 'bot');
  const allGames = [third, first, bot, second],
    before = allGames.map((g) => g.id);
  const report = buildSessions({
    allGames,
    games: [second, third],
    filter: { opponentType: 'humans' },
    settings: { sessionGap: 45 },
    byGame: new Map(),
  });
  assert.equal(report.sessions.length, 1);
  assert.equal(report.sessions[0].totalGames, 3);
  assert.equal(report.sessions[0].games, 2);
  assert.deepEqual(
    report.sessionPosition.map((p) => p.games),
    [0, 1, 1],
  );
  assert.equal(report.afterResult.find((r) => r.after === 'loss').games, 1);
  assert.equal(report.afterResult.find((r) => r.after === 'win').games, 1);
  assert.deepEqual(
    allGames.map((g) => g.id),
    before,
  );
});

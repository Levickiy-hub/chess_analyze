import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RatingWindow,
  ratingSVG,
  ratingPeriodHTML,
  RATING_PERIODS,
} from '../public/rating-chart.mjs';
const t = (iso) => Date.parse(iso) / 1000;
const series = [
  { time: t('2026-01-01T12:00:00Z'), rating: 900, gameId: 'a' },
  { time: t('2026-01-02T12:00:00Z'), rating: 950, gameId: 'b' },
  { time: t('2026-02-01T12:00:00Z'), rating: 1000, gameId: 'c' },
  { time: t('2026-03-01T12:00:00Z'), rating: 970, gameId: 'd' },
];

test('period picker contains calendar, supported ranges and exactly one checked option', () => {
  const html = ratingPeriodHTML('90');
  assert.match(html, /rating-calendar/);
  assert.match(html, /data-rating-period-label>90 дней/);
  assert.equal((html.match(/aria-checked="true"/g) ?? []).length, 1);
  assert.match(html, /aria-checked="true"\s+data-rating-period="90"/);
  assert.deepEqual(
    RATING_PERIODS.map(([key]) => key),
    ['7', '30', '90', '365', 'all', 'custom'],
  );
  assert.match(html, /Свой диапазон/);
});

test('rating date selection updates visible metrics and month groups without changing source data', () => {
  const before = JSON.stringify(series),
    model = new RatingWindow(series);
  model.byDates('2026-01-01', '2026-01-31');
  assert.deepEqual(
    model.visible.map((p) => p.gameId),
    ['a', 'b'],
  );
  assert.deepEqual(model.summary(), {
    games: 2,
    last: 950,
    max: 950,
    change: 50,
  });
  assert.deepEqual(model.monthly(), [
    { month: '2026-01', games: 2, average: 925, change: 50 },
  ]);
  assert.equal(JSON.stringify(series), before);
  model.reset();
  assert.equal(model.visible.length, 4);
});

test('date boundaries use selected timezone and never leak a neighbouring day when zoom has a minimum span', () => {
  const data = [
      { time: t('2026-01-01T20:59:00Z'), rating: 800 },
      { time: t('2026-01-01T21:01:00Z'), rating: 900 },
      { time: t('2026-12-31T12:00:00Z'), rating: 1000 },
    ],
    model = new RatingWindow(data, 'Europe/Moscow');
  model.byDates('2026-01-02', '2026-01-02');
  assert.equal(model.visible.length, 1);
  assert.equal(model.visible[0].rating, 900);
  assert.equal(model.from, '2026-01-02');
  assert.equal(model.to, '2026-01-02');
  const restored = new RatingWindow(data, 'Europe/Moscow', model.snapshot());
  assert.equal(restored.visible.length, 1);
});

test('zoom is anchored to pointer time and panning is clamped within available data', () => {
  const model = new RatingWindow(series),
    span = model.end - model.start,
    anchor = model.start + span * 0.25;
  model.zoom(0.5, 0.25);
  assert.ok(Math.abs(model.end - model.start - span / 2) < 0.001);
  assert.ok(
    Math.abs(model.start + (model.end - model.start) * 0.25 - anchor) < 0.001,
  );
  model.pan(-100);
  assert.equal(model.start, model.domain[0]);
  model.pan(100);
  assert.equal(model.end, model.domain[1]);
  for (let i = 0; i < 40; i++) model.zoom(0.1);
  assert.ok(model.end > model.start);
  assert.ok(model.start >= model.domain[0]);
  assert.ok(model.end <= model.domain[1] + 0.001);
  model.zoom(1e10);
  assert.deepEqual([model.start, model.end], model.domain);
});

test('drag range selection works in either direction and presets are relative to last available game', () => {
  const a = new RatingWindow(series),
    b = new RatingWindow(series);
  a.select(0.2, 0.7);
  b.select(0.7, 0.2);
  assert.deepEqual(a.snapshot(), b.snapshot());
  a.latest(30);
  assert.equal(a.end, a.domain[1]);
  assert.ok(Math.abs(a.start - (a.end - 30 * 86400)) < 0.001);
  assert.deepEqual(
    a.visible.map((p) => p.gameId),
    ['c', 'd'],
  );
});

test('invalid and empty date selections are explicit, resettable and preserve prior valid state on error', () => {
  const model = new RatingWindow(series),
    before = model.snapshot();
  assert.throws(() => model.byDates('2026-03-01', '2026-01-01'));
  assert.deepEqual(model.snapshot(), before);
  assert.throws(() => model.byDates('2026-02-31', '2026-03-01'));
  model.byDates('2027-01-01', '2027-02-01');
  assert.equal(model.visible.length, 0);
  assert.equal(model.summary().last, null);
  assert.match(ratingSVG(model), /нет рейтинговых партий/);
  model.byDates('', '');
  assert.equal(model.visible.length, 4);
});

test('SVG uses real time spacing, preserves game links and handles single points and empty samples', () => {
  const m = new RatingWindow(
      [
        { time: 0, rating: 900, gameId: '<script>' },
        { time: 10, rating: 1000 },
        { time: 100, rating: 1100 },
      ],
      'UTC',
    ),
    html = ratingSVG(m);
  const xs = [...html.matchAll(/<circle[^>]*cx="([^"]+)"/g)].map((x) =>
    Number(x[1]),
  );
  assert.ok(Math.abs((xs[1] - xs[0]) / (xs[2] - xs[0]) - 0.1) < 0.00001);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /NaN|Infinity/);
  for (const s of [
    [],
    [{ time: 1, rating: 0 }],
    [
      { time: 1, rating: 900 },
      { time: 1, rating: 1000 },
    ],
  ]) {
    const model = new RatingWindow(s);
    model.zoom(0.5);
    model.pan(0.5);
    assert.doesNotMatch(ratingSVG(model), /NaN|Infinity/);
  }
});

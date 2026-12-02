import test from 'node:test';
import assert from 'node:assert/strict';
import { localTime } from '../app/analytics/helpers.mjs';

test('cached date formatting preserves zone boundaries, leap days and daylight saving transitions', () => {
  for (const [iso, zone, expected] of [
    [
      '2026-07-01T22:00:00Z',
      'Europe/Moscow',
      { date: '2026-07-02', hour: 1, weekday: 4 },
    ],
    [
      '2026-07-01T22:00:00Z',
      'UTC',
      { date: '2026-07-01', hour: 22, weekday: 3 },
    ],
    [
      '2024-02-29T23:30:00Z',
      'Europe/Moscow',
      { date: '2024-03-01', hour: 2, weekday: 5 },
    ],
    [
      '2024-03-10T06:59:00Z',
      'America/New_York',
      { date: '2024-03-10', hour: 1, weekday: 0 },
    ],
    [
      '2024-03-10T07:00:00Z',
      'America/New_York',
      { date: '2024-03-10', hour: 3, weekday: 0 },
    ],
  ]) {
    for (let repeat = 0; repeat < 3; repeat++)
      assert.deepEqual(localTime(Date.parse(iso) / 1000, zone), expected);
  }
  assert.equal(localTime(null, 'UTC'), null);
  assert.equal(localTime(NaN, 'UTC'), null);
  assert.throws(() => localTime(0, 'invalid/zone'), RangeError);
});

test('implicit system time zone still follows Node TZ changes', () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = 'UTC';
    assert.equal(localTime(0).hour, 0);
    process.env.TZ = 'Europe/Moscow';
    assert.equal(localTime(0).hour, 3);
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

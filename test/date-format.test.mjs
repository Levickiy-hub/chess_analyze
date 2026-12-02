import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getDateFormatter,
  formatDate,
  formatDateTime,
} from '../shared/date-format.mjs';

test('date formatter cache shares equivalent options and separates locale, zone and format', () => {
  const first = getDateFormatter('ru-RU', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'short',
  });
  assert.equal(
    first,
    getDateFormatter(['ru-RU'], {
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
      day: undefined,
    }),
  );
  assert.notEqual(
    first,
    getDateFormatter('en-US', {
      timeZone: 'UTC',
      year: 'numeric',
      month: 'short',
    }),
  );
  assert.notEqual(
    first,
    getDateFormatter('ru-RU', {
      timeZone: 'Europe/Moscow',
      year: 'numeric',
      month: 'short',
    }),
  );
  assert.notEqual(
    first,
    getDateFormatter('ru-RU', {
      timeZone: 'UTC',
      year: 'numeric',
      month: 'long',
    }),
  );
  assert.throws(
    () => getDateFormatter('ru-RU', { timeZone: 'invalid/zone' }),
    RangeError,
  );
});

test('shared formatting preserves native date and date-time display', () => {
  for (const locale of ['ru-RU', 'en-US']) {
    for (const date of [
      new Date('2026-07-01T22:03:04Z'),
      new Date('2024-02-29T23:59:59Z'),
      new Date(NaN),
    ]) {
      assert.equal(formatDate(date, locale), date.toLocaleDateString(locale));
      assert.equal(formatDateTime(date, locale), date.toLocaleString(locale));
      for (const timeZone of ['UTC', 'Europe/Moscow', 'America/New_York']) {
        assert.equal(
          formatDateTime(date, locale, { timeZone }),
          date.toLocaleString(locale, { timeZone }),
        );
      }
    }
  }
});

test('shared date formatter cache reuses constructors and evicts old combinations at its limit', async () => {
  const { getDateFormatter: isolated } =
    await import('../shared/date-format.mjs?cache-test');
  const original = Intl.DateTimeFormat;
  let creations = 0;
  Intl.DateTimeFormat = new Proxy(original, {
    construct(target, args) {
      creations++;
      return new target(...args);
    },
  });
  try {
    const options = { timeZone: 'Europe/Moscow', year: 'numeric' };
    for (let i = 0; i < 100; i++) isolated('ru-RU', options);
    assert.equal(creations, 1);
    const old = isolated('ru-RU', options);
    for (const timeZone of Intl.supportedValuesOf('timeZone').slice(0, 64))
      isolated('en-CA', { timeZone });
    assert.notEqual(isolated('ru-RU', options), old);
    assert.equal(creations, 66);
  } finally {
    Intl.DateTimeFormat = original;
  }
});

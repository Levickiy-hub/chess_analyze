import test from 'node:test';
import assert from 'node:assert/strict';
import { StudySave } from '../public/study-save.mjs';
const storage = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k), setItem: (k, v) => m.set(k, v) };
};
const snapshot = (ply) => ({ lineId: '1', color: 'w', practice: false, ply });
test('study writes are ordered and keep the profile captured before navigation', async () => {
  const calls = [],
    s = new StudySave(async (route, input) => {
      calls.push(input);
      return input.body;
    }, storage());
  await Promise.all([
    s.save('first', snapshot(1)),
    s.save('second', snapshot(2)),
  ]);
  assert.deepEqual(
    calls.map((c) => [c.profile, c.body.ply, c.keepalive]),
    [
      ['first', 1, true],
      ['second', 2, true],
    ],
  );
  assert.deepEqual(s.pending('first'), {});
  assert.deepEqual(s.pending('second'), {});
});
test('failed writes survive a reload and are sent before restoring a server snapshot', async () => {
  const disk = storage(),
    s = new StudySave(async () => {
      throw Error('offline');
    }, disk);
  await assert.rejects(s.save('tester', snapshot(2)), /offline/);
  const calls = [],
    reloaded = new StudySave(async (route, input) => {
      calls.push(input);
      return input.body;
    }, disk);
  await reloaded.flush('tester');
  assert.equal(calls[0].body.ply, 2);
  assert.deepEqual(reloaded.pending('tester'), {});
});
test('saving an earlier snapshot never removes a newer pending position', async () => {
  let release;
  const gate = new Promise((r) => (release = r)),
    disk = storage(),
    s = new StudySave(async () => {
      await gate;
      return {};
    }, disk);
  const first = s.save('tester', snapshot(1));
  await Promise.resolve();
  s.remember('tester', snapshot(3));
  release();
  await first;
  assert.equal(Object.values(s.pending('tester'))[0].ply, 3);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { canPushOverRemote } from '../src/engine/state.ts';

const base = { h: 'synced', c: 'links', ts: 10 };
const pending = { h: 'local', c: 'links', ts: 30, deleted: false };

test('opening an old copy without sync history does not overwrite the cloud', () => {
  assert.equal(canPushOverRemote(undefined, pending, base, false), false);
});

test('an offline edit can upload if the cloud still matches the synced version', () => {
  assert.equal(canPushOverRemote(base, pending, { ...base, ts: 20 }, false), true);
});

test('a later detection time does not win over changed cloud content or links', () => {
  assert.equal(canPushOverRemote(base, pending, { ...base, h: 'cloud', ts: 20 }, false), false);
  assert.equal(canPushOverRemote(base, pending, { ...base, c: 'new-links', ts: 20 }, false), false);
  assert.equal(canPushOverRemote(base, { ...pending, deleted: true }, { ...base, h: 'cloud' }, false), false);
});

test('the first sync can replace a new default settings row, but not a configured one', () => {
  assert.equal(canPushOverRemote(undefined, pending, base, true), true);
  assert.equal(canPushOverRemote(undefined, pending, base, false), false);
});

test('an older write is not submitted even when its base matches', () => {
  assert.equal(canPushOverRemote(base, pending, { ...base, ts: 40 }, false), false);
});

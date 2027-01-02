import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDateTime, formatRelativeTime } from './utils';

test('formatDateTime returns a dash for empty or invalid timestamps', () => {
  assert.equal(formatDateTime(''), '—');
  assert.equal(formatDateTime('not-a-date'), '—');
});

test('formatRelativeTime returns a dash for empty timestamps', () => {
  assert.equal(formatRelativeTime(''), '—');
});

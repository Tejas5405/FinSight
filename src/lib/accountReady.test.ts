import test from 'node:test';
import assert from 'node:assert/strict';
import { isAccountScopePending } from './accountReady';

test('live workspace waits while account id is still empty', () => {
  assert.equal(isAccountScopePending(''), true);
  assert.equal(isAccountScopePending('sandbox-default'), false);
});

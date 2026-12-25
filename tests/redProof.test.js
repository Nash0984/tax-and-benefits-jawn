import assert from 'node:assert/strict';
import { test } from 'node:test';

test('throwaway: this failing test must turn the pull request red', () => {
  assert.equal(1, 2);
});

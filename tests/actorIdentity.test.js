import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actorIdentifier } from '../src/audit/actorIdentity.js';

test('audit identity keeps platform owners distinct from agency staff', () => {
  assert.equal(actorIdentifier({ id: 17 }), 'staff:17');
  assert.equal(actorIdentifier({
    id: 'ca3e7225-8b84-4dcf-9372-77c9701d08be',
    isPlatformOwner: true,
  }), 'platform-owner:ca3e7225-8b84-4dcf-9372-77c9701d08be');
  assert.throws(() => actorIdentifier({ id: 'ca3e7225-8b84-4dcf-9372-77c9701d08be' }), TypeError);
  assert.throws(() => actorIdentifier({ id: 'user_ClerkIdentity', isPlatformOwner: true }), TypeError);
});

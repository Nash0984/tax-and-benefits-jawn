import assert from 'node:assert/strict';
import { test } from 'node:test';
import { helpContactText } from '../public/shared.js';

test('missing and placeholder support numbers do not produce a fake call instruction', () => {
  for (const phone of [undefined, null, '', '  ', '[PHONE NUMBER]', 'not configured', '123']) {
    assert.match(helpContactText(phone), /No agency support phone is configured/);
    assert.doesNotMatch(helpContactText(phone), /Call|\[PHONE NUMBER\]/);
  }
});

test('configured support numbers retain their agency-specific formatting', () => {
  assert.equal(helpContactText('  +1 (555) 123-4567 ext. 2 '), 'Need help? Call +1 (555) 123-4567 ext. 2.');
  assert.equal(helpContactText('555-0100'), 'Need help? Call 555-0100.');
});

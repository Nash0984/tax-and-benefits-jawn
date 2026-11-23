import assert from 'node:assert/strict';
import test from 'node:test';
import { getHomeBrandTitle } from '../public/homeBranding.js';

test('uses the default public-service name when no agency is selected', () => {
  assert.equal(getHomeBrandTitle(null, ''), 'Benefits and Services');
});

test('does not repeat the default name when it is also the agency name', () => {
  assert.equal(getHomeBrandTitle(null, 'Benefits and Services'), 'Benefits and Services');
  assert.equal(getHomeBrandTitle(null, 'Benefits & Services'), 'Benefits & Services');
});

test('combines a distinct agency name with the product name', () => {
  assert.equal(getHomeBrandTitle(null, 'Example Agency'), 'Example Agency · Benefits and Services');
});

test('uses an explicit agency brand title', () => {
  assert.equal(getHomeBrandTitle({ brandTitle: 'Community Connect' }, 'Example Agency'), 'Community Connect');
});

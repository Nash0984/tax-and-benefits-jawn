import test from 'node:test';
import assert from 'node:assert/strict';
import { safeReturnPath } from '../public/safeReturnPath.js';

test('allows only a plain same-origin page path for sign-in return', () => {
  assert.equal(safeReturnPath('/caseworker.html'), '/caseworker.html');
  assert.equal(safeReturnPath('/staff-management.html'), '/staff-management.html');
  assert.equal(safeReturnPath('/'), '/');
});

test('rejects external, nested, encoded, and active-content destinations', () => {
  const fallback = '/caseworker.html';
  for (const candidate of [
    null,
    '',
    '//evil.example',
    'https://evil.example',
    'javascript:alert(1)',
    '/\\evil.example',
    '/agency/staff',
    '/signin.html',
  ]) {
    assert.equal(safeReturnPath(candidate), fallback, `candidate: ${candidate}`);
  }

  const encodedExternalPath = new URLSearchParams('next=%2F%2Fevil.example').get('next');
  assert.equal(safeReturnPath(encodedExternalPath), fallback);
});

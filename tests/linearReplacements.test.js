import assert from 'node:assert/strict';
import test from 'node:test';
import { unsatProofBody } from '../scripts/portfolio/cpcCertificate.js';
import { isPlainEmail } from '../src/server/plainEmail.js';
import { trimSlashes } from '../src/server/trimTrailingSlashes.js';

const OLD_TRIM = /^\/+|\/+$/g;
const OLD_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OLD_UNSAT = /^unsat\s*\(\s*([\s\S]*?)\s*\)\s*$/;

test('trimSlashes matches the old regular expression', () => {
  for (const sample of ['', '/', '///', 'a', '/a', 'a/', '/a/', '//a//b//', 'agencies', '/a b/']) {
    assert.equal(trimSlashes(sample), sample.replace(OLD_TRIM, ''), JSON.stringify(sample));
  }
  assert.equal(trimSlashes(null), '');
});

test('isPlainEmail matches the old regular expression', () => {
  const samples = [
    'a@b.c', 'a@b.co', 'a.b@c.d.e', 'a@b', 'a@.b', 'a@b.', 'a@b..', 'a@..x', '@b.c', 'a@@b.c', 'a@b@c.d',
    'a b@c.d', 'a@b .c', ' a@b.c', 'a@b.c ', '', 'plain', 'a@b.c\n', 'a\t@b.c', 'user+tag@example.org',
  ];
  for (const sample of samples) {
    assert.equal(isPlainEmail(sample), OLD_EMAIL.test(sample), JSON.stringify(sample));
  }
  assert.equal(isPlainEmail(undefined), false);
  assert.equal(isPlainEmail(42), false);
});

test('isPlainEmail stays fast on hostile input', () => {
  const hostile = `a@${'a.'.repeat(50000)}`;
  const started = process.hrtime.bigint();
  isPlainEmail(hostile);
  assert.ok(Number(process.hrtime.bigint() - started) / 1e6 < 500);
});

test('unsatProofBody matches the old regular expression', () => {
  const samples = [
    'unsat\n(proof body)\n', 'unsat (x)', 'unsat()', 'unsat ( )', 'unsat(  a  b  )  ', 'sat', 'unsat', 'unsat x(y)',
    'unsatx(y)', '(unsat (x))', 'unsat (a\n(b)\nc)', '  unsat (x)', 'unsat (x', '', 'unsat\t(\n x \n)\n',
  ];
  for (const sample of samples) {
    const expected = OLD_UNSAT.exec(sample)?.[1];
    // The old caller treated an empty body like a missing one, so compare both ways.
    assert.equal(Boolean(unsatProofBody(sample)), Boolean(expected), JSON.stringify(sample));
    if (expected) assert.equal(unsatProofBody(sample), expected, JSON.stringify(sample));
  }
});

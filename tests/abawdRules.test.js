import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkAbawdRules } from '../src/partners/abawdRules.js';

const rules = JSON.parse(readFileSync(new URL('../rules/abawd/abawd-pl119-21.json', import.meta.url), 'utf8'));

test('the ABAWD rule file passes its own validator', () => {
  assert.equal(checkAbawdRules(rules), rules);
});

test('every exemption, activity and removed exemption names a law section', () => {
  for (const item of [...rules.hourActivities, ...rules.exemptions]) {
    assert.match(item.citation, /U\.S\.C\.|CFR/, `${item.code} needs a statute or regulation citation`);
    assert.equal(typeof item.verified, 'boolean', `${item.code} needs a verified flag`);
  }
  for (const item of rules.removedExemptions) {
    assert.match(item.removedBy, /sec\. 10102/, `${item.code} should name the section that removed it`);
  }
});

test('a rule marked verified names a primary source and open items stay listed', () => {
  for (const [name, entry] of Object.entries(rules.citations)) {
    assert.equal(typeof entry.verified, 'boolean', `${name} needs a verified flag`);
    assert.ok(entry.citation.length > 0, `${name} needs a citation`);
  }
  assert.ok(rules.verification.openItems.length > 0, 'unresolved items must stay listed until they are settled');
  assert.equal(rules.citations.ageRange.verified, false, 'the age maximum conflict is still open');
});

test('the effective date is the enactment date, not a state implementation date', () => {
  assert.equal(rules.effective.from, '2025-07-04');
});

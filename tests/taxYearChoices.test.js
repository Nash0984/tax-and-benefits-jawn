import assert from 'node:assert/strict';
import test from 'node:test';
import { taxYearChoices } from '../frontend/taxYearChoices.js';

test('the tax year list starts with the last year that has ended', () => {
  assert.deepEqual(taxYearChoices(new Date(2027, 0, 1)), [2026, 2025, 2024, 2023]);
  assert.deepEqual(taxYearChoices(new Date(2026, 11, 31)), [2025, 2024, 2023, 2022]);
});

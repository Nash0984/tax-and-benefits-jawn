import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  contrastRatio, lowestPageContrast, MINIMUM_TEXT_CONTRAST, PAGE_SHADES, primaryColorProblem, primaryTint,
} from '../public/agencyColorContrast.js';
import { createAgencyProfile } from '../src/eligibility/agencyProfile.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const styles = read('../public/styles.css');
const shade = (name) => PAGE_SHADES.find((item) => item.name === name).color.toLowerCase();
const cssColor = (name) => new RegExp(`^\\s*--${name}: (#[\\da-f]{6});`, 'm').exec(styles)?.[1];

test('contrast is measured the way WCAG defines it', () => {
  assert.equal(contrastRatio('#000000', '#FFFFFF'), 21);
  assert.equal(contrastRatio('#FFFFFF', '#000000'), 21);
  assert.equal(contrastRatio('#767676', '#FFFFFF').toFixed(2), '4.54');
});

test('the page shades checked are the ones the app paints', () => {
  for (const [name, variable] of [
    ['the panels', 'paper'], ['the gray page', 'ground'], ['the soft gray panels', 'surface-soft'],
    ['the warm panels', 'surface-warm'], ['the success messages', 'success-tint'],
    ['the warning messages', 'warning-tint'], ['the error messages', 'error-tint'],
  ]) assert.equal(cssColor(variable), shade(name), `--${variable}`);

  // The top corner of every page is the gray page under a green wash.
  const [, red, green, blue, alpha] = /radial-gradient\([^;]*?rgba\((\d+), (\d+), (\d+), (\.\d+)\), transparent/.exec(styles);
  const ground = shade('the gray page').slice(1).match(/../g).map((part) => Number.parseInt(part, 16));
  const corner = [red, green, blue].map((value, index) =>
    Math.round(Number(value) * Number(alpha) + ground.at(index) * (1 - Number(alpha))).toString(16).padStart(2, '0'));
  assert.equal(`#${corner.join('')}`, shade('the darkest part of the gray page'));
  assert.match(read('../public/shared.js'), /value \* 0\.08 \+ 255 \* 0\.92/);
  assert.equal(primaryTint('#005EA8'), '#ebf2f8');
});

test('a color that reads on white but not on the gray pages is refused in plain words', () => {
  for (const color of ['#767676', '#0076D6']) {
    assert.ok(contrastRatio(color, '#FFFFFF') >= MINIMUM_TEXT_CONTRAST, `${color} reads on white`);
    assert.match(primaryColorProblem(color), /too faint to read on the darkest part of the gray page/);
  }
  assert.equal(primaryColorProblem('#767676'),
    'This color is too faint to read on the darkest part of the gray page. Its contrast there is 3.7:1, and text needs at least 4.5:1. Choose a darker color.');
});

test('every agency color the app ships with still reads on every page shade', () => {
  const profiles = JSON.parse(read('../config/iee-agency-profiles.json'));
  const colors = JSON.stringify(profiles).match(/"primaryColor":"#[\dA-Fa-f]{6}"/g).map((item) => item.slice(-8, -1));
  assert.ok(colors.length >= 10);
  for (const color of [...colors, '#276253']) {
    assert.equal(primaryColorProblem(color), null, color);
    assert.ok(lowestPageContrast(color).ratio >= MINIMUM_TEXT_CONTRAST);
  }
});

test('an agency profile with a color too faint for the gray pages is refused', () => {
  const profile = {
    agencyId: 'river-county', displayName: 'River County Services', stateCode: null, environment: 'synthetic',
    hostnames: ['river.example.gov'], branding: { primaryColor: '#005EA8', accentColor: '#FFBE2E' },
    programs: {
      SNAP: { enabled: false, ieeAdapterId: null, ruleSetId: null },
      MEDICAID: { enabled: false, ieeAdapterId: null, ruleSetId: null },
    },
  };
  assert.equal(createAgencyProfile(profile).branding.primaryColor, '#005EA8');
  assert.throws(() => createAgencyProfile({ ...profile, branding: { ...profile.branding, primaryColor: '#767676' } }),
    { code: 'invalid_agency_profile', message: /^branding\.primaryColor: This color is too faint/ });
});

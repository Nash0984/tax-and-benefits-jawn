import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { chromiumPath } from '../../scripts/browser/chromiumPath.js';

const scenarios = [
  ['agency colors', 'agency-colors.js'],
  ['AI provider settings', 'ai-provider-settings.js'],
  ['applicant consent on mobile', 'applicant-consent-mobile.js'],
  ['code delivery', 'code-delivery.js'],
  ['design system', 'design-system.js'],
  ['income evidence', 'income-evidence.js'],
  ['notices and appeals', 'notices-and-appeals.js'],
  ['partner evaluations', 'partner-evaluations.js'],
  ['platform owner', 'platform-owner.js'],
  ['program cases', 'program-cases.js'],
  ['program directory', 'program-directory.js'],
  ['program policy', 'program-policy.js'],
  ['public application', 'public-application.js'],
  ['staff management', 'staff-management.js'],
  ['support contact center', 'support-contact-center.js'],
  ['VITA practice', 'vita-practice.js'],
];
const browser = spawnSync(chromiumPath(), ['--version'], {
  encoding: 'utf8',
  timeout: 10_000,
});
const browserAvailable = browser.status === 0;
const skipReason = 'Chromium is unavailable; set CHROMIUM_PATH or install Chromium.';

if (!browserAvailable && process.env.REQUIRE_BROWSER_TESTS === '1') {
  throw new Error(`${skipReason} The browser suite was required for this run.`);
}

const childEnvironment = Object.fromEntries(
  ['PATH', 'HOME', 'LANG', 'LC_ALL', 'TMPDIR', 'TEST_DATABASE_URL', 'CHROMIUM_PATH']
    .filter((key) => process.env[key] !== undefined)
    .map((key) => [key, process.env[key]]),
);

for (const [name, file] of scenarios) {
  test(`browser workflow: ${name}`, {
    skip: browserAvailable ? false : skipReason,
    timeout: 300_000,
  }, () => {
    const scenario = resolve('tests/browser/scenarios', file);
    const result = spawnSync(process.execPath, [scenario], {
      cwd: process.cwd(),
      env: childEnvironment,
      encoding: 'utf8',
      timeout: 240_000,
      maxBuffer: 8 * 1024 * 1024,
    });
    const output = [result.stdout, result.stderr].filter(Boolean).join('\n').trim();
    if (result.error) throw new Error(`${name} browser workflow failed: ${result.error.message}\n${output}`);
    assert.equal(result.status, 0, `${name} browser workflow failed.\n${output}`);
  });
}

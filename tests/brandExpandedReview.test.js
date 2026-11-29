import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { browserDriver } from '../scripts/browser/driver.js';

const root = resolve(import.meta.dirname, '..');
const outputPath = resolve(root, 'generated-artifacts/jawn-brand-comparison/review.html');

const releasePath = resolve(root, 'generated-artifacts/jawn-brand-kit/release-manifest.json');
const readRelease = () => (existsSync(releasePath) ? readFileSync(releasePath, 'utf8') : null);

test('expanded brand review preserves every source direction without creating a release', async () => {
  const releaseBefore = readRelease();
  execFileSync(process.execPath, ['scripts/brand/build-review.mjs'], {
    cwd: root,
    stdio: 'pipe',
  });
  const html = readFileSync(outputPath, 'utf8');
  const directions = JSON.parse(
    html.match(/<script type="application\/json" id="identity-data">([\s\S]*?)<\/script>/)[1],
  ).directions;
  const source = JSON.parse(readFileSync(resolve(root, 'docs/brand/expanded-directions.json'), 'utf8'));
  const identity = JSON.parse(readFileSync(resolve(root, 'docs/brand/identity.json'), 'utf8'));
  const distribution = JSON.parse(readFileSync(resolve(root, 'docs/brand/distribution-record.json'), 'utf8'));
  // The review build must neither create nor change a release package. A fresh clone has none.
  const releaseAfter = readRelease();
  assert.equal(releaseAfter, releaseBefore, 'the review build must not create or change a release manifest');
  assert.equal(source.additionalDirections.length, 14);
  assert.equal(directions.length, 17);
  assert.equal(directions.filter((item) => item.reviewCategory === 'treatment-reference').length, 5);
  assert.equal(source.civicTechEvidence.length, 10);
  assert.ok(source.civicTechEvidence.every((item) => item.url.startsWith('https://')));
  assert.deepEqual(directions.slice(0, 3).map((item) => item.id),
    ['uswds-reference', 'jawn-common', 'civic-infrastructure']);
  assert.equal(new Set(directions.map((item) => item.id)).size, 17);
  assert.ok(directions.every((item) => item.reviewEvidence.length > 0), 'every choice must point to an inspected source');
  assert.ok(directions.every((item) => item.fontNote || ['Merriweather', 'Public Sans', 'Source Sans Pro'].includes(item.headingFont)));
  assert.ok(directions.every((item) => item.fontNote || ['Merriweather', 'Public Sans', 'Source Sans Pro'].includes(item.bodyFont)));
  const contrast = JSON.parse(
    html.match(/<script type="application\/json" id="contrast-data">([\s\S]*?)<\/script>/)[1],
  );
  assert.equal(contrast.reports.length, 17);
  assert.ok(contrast.reports.every((report) => report.pairs.length === 7 && report.pairs.every((pair) => pair.pass)));
  assert.equal(identity.status, 'proposed');
  assert.equal(identity.applicationChangesAuthorized, false);
  assert.equal(distribution.status, 'proposed');
  assert.equal(distribution.applicationApplied, false);
  if (releaseAfter) {
    const release = JSON.parse(releaseAfter);
    assert.equal(release.status, 'proposed');
    assert.equal(release.approved, false);
    assert.equal(release.applicationApplied, false);
  }
  assert.match(html, /not a brand release/i);
  assert.match(html, /existing JAWN Design folder in Google Drive is the proposed final package home/i);
  assert.match(html, /Twelve visual directions and five treatment references/);
  assert.match(html, /JAWN Common opens only as the earlier reference, not an owner selection/);
  assert.match(html, /Treatment reference — not a brand choice/);
  assert.match(html, /Recent civic-tech design-system work/);
  assert.match(html, /November 14, 2026/);
  assert.match(html, /Work in progress, not a released v2/);
  assert.match(html, /Exploration, not a general launch/);
  assert.match(html, /JAWN-historical-design-reference\.html/);
  assert.doesNotMatch(html, /__DIRECTION_CARDS__|__EVIDENCE_MAP__|__KIT_JSON__/);

  const browser = await browserDriver();
  try {
    await browser.navigate(pathToFileURL(outputPath).href);
    await browser.wait("document.querySelectorAll('.jawn-picker .option[data-option]').length === 17");
      assert.equal(await browser.evaluate(
        "document.querySelectorAll('.jawn-picker .option[data-category=\"treatment-reference\"]').length",
      ), 5, 'surface-specific options must be visibly separated from brand choices');
      assert.equal(await browser.evaluate(
        "document.querySelectorAll('.civic-tech-card a[href^=\"https://\"]').length",
      ), 10, 'each civic-tech example must link to its official source');
    await browser.evaluate('document.fonts.ready.then(()=>true)');
    const ids = await browser.evaluate(
      "[...document.querySelectorAll('.jawn-picker .option')].map((button)=>button.dataset.option)",
    );
    assert.deepEqual(ids, directions.map((item) => item.id));
    assert.equal(await browser.evaluate("[...document.querySelectorAll('.jawn-picker .option[aria-pressed=true]')].length"), 1,
      'only the current visual preview is marked pressed');
    assert.equal(await browser.evaluate("document.querySelector('.jawn-picker .option[data-option=\"jawn-common\"]').textContent.includes('Earlier recommendation · not a selection')"), true,
      'the earlier recommendation must not be framed as an owner decision');
    await browser.evaluate("document.querySelector('.jawn-picker .option').focus()");
    await browser.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown', key: 'Enter', code: 'Enter',
      windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13,
    });
    await browser.send('Input.dispatchKeyEvent', {
      type: 'char', key: 'Enter', code: 'Enter', text: '\r',
      windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13,
    });
    await browser.send('Input.dispatchKeyEvent', {
      type: 'keyUp', key: 'Enter', code: 'Enter',
      windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13,
    });
    assert.equal(await browser.evaluate('document.documentElement.dataset.direction'), ids[0]);

    for (const direction of directions) {
      await browser.evaluate(`document.querySelector('.jawn-picker [data-option="${direction.id}"]').click()`);
      assert.equal(await browser.evaluate('document.documentElement.dataset.direction'), direction.id);
      assert.equal(await browser.evaluate(
        "[...document.querySelectorAll('.jawn-picker .option[aria-pressed=true]')].map((button)=>button.dataset.option)[0]",
      ), direction.id);
      assert.match(await browser.evaluate('document.getElementById("option-rationale").textContent'), /\S/);
      assert.equal(await browser.evaluate("document.querySelectorAll('#swatches .swatch').length"), 7);
      for (const width of [320, 390, 768, 1280]) {
        await browser.send('Emulation.setDeviceMetricsOverride', {
          width, height: 900, deviceScaleFactor: 1, mobile: width < 500,
        });
        assert.equal(await browser.evaluate(
          `document.documentElement.scrollWidth <= ${width + 1} && innerWidth <= ${width + 1}`,
        ), true, `${direction.id} horizontal overflow at ${width}px`);
      }
    }
    await browser.evaluate("document.querySelector('[data-mode=\"white\"]').click()");
    assert.equal(await browser.evaluate("[...document.querySelectorAll('[data-specimen]')].some((item)=>/JAWN/.test(item.textContent))"), false,
      'white-label specimens must remain free of JAWN');
    await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
    assert.equal(await browser.evaluate('matchMedia("(forced-colors: active)").matches'), true);
    await browser.evaluate("document.querySelector('.jawn-picker .option').focus()");
    assert.notEqual(await browser.evaluate('getComputedStyle(document.activeElement).outlineStyle'), 'none');
    assert.equal(await browser.evaluate("performance.getEntriesByType('resource').filter((item)=>/^https?:/.test(item.name)).length"), 0,
      'local review preview should not fetch third-party resources');
    assert.deepEqual(browser.exceptions, []);
  } finally {
    await browser.close();
  }
});

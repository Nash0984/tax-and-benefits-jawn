// Read-only live auth inspection plus isolated synthetic role screens.
// Does not create live users, change agency data, or replace application auth.
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { startTestServer } from '../tests/helpers/startTestServer.js';
import { browserDriver } from './browser/driver.js';
import { inspectDesign } from './browser/designAssertions.js';

const manifest = JSON.parse(await readFile(new URL('../config/ui-screens.json', import.meta.url)));
const authArg = process.argv.indexOf('--auth-origin');
assert.ok(authArg > 0 && process.argv[authArg + 1], 'Supply --auth-origin with the running application URL');
const authOrigin = new URL(process.argv[authArg + 1]).origin;
assert.match(authOrigin, /^https?:\/\//, 'Auth origin must use HTTP(S)');
const app = await startTestServer();
const signed = await app.signIn('tester');
const browser = await browserDriver();
const results = [];
const failures = [];
try {
  for (const screen of manifest.screens) {
    await browser.send('Network.clearBrowserCookies');
    if (screen.audience === 'staff') {
      const split = signed.cookie.indexOf('=');
      await browser.send('Network.setCookie', {
        name: signed.cookie.slice(0, split), value: signed.cookie.slice(split + 1),
        url: app.baseUrl, httpOnly: true, sameSite: 'Lax',
      });
    }
    const origin = screen.server === 'auth' ? authOrigin : app.baseUrl;
    try {
      await browser.navigate(origin + screen.path);
      await browser.wait("document.querySelector('main') && document.querySelector('h1')");
      if (screen.id === 'agency-entry') {
        await browser.wait("document.querySelector('#workspace-agency') || document.querySelector('[role=alert]')");
      }
      await delay(500);
      await browser.evaluate('document.fonts.ready.then(() => true)');
      await browser.evaluate(`(async () => {
        const frame = document.createElement('iframe');
        frame.id = 'design-reference';
        frame.setAttribute('aria-hidden', 'true');
        frame.setAttribute('sandbox', 'allow-same-origin');
        frame.tabIndex = -1;
        frame.style.cssText = 'position:fixed;left:-20000px;top:0;width:100vw;height:900px;visibility:hidden;border:0';
        const loaded = new Promise(resolve => frame.onload = resolve);
        frame.srcdoc = '<!doctype html><link rel="stylesheet" href="/styles.css"><header class="banner"><div class="banner-inner"><span class="banner-title">Reference</span></div></header><main><h1>Reference</h1></main>';
        document.body.append(frame);
        await loaded;
        const source = getComputedStyle(document.querySelector('.banner') || document.body);
        for (const name of ['--primary', '--primary-dark', '--agency-primary', '--agency-primary-dark', '--agency-accent']) {
          frame.contentDocument.documentElement.style.setProperty(name, source.getPropertyValue(name));
        }
      })()`);
      for (const width of manifest.widths) {
        await browser.send('Emulation.setDeviceMetricsOverride', {
          width, height: 900, deviceScaleFactor: 1, mobile: width < 500,
        });
        await delay(80);
        const result = await browser.evaluate(`(${inspectDesign.toString()})(${width})`);
        results.push({ screen: screen.id, path: screen.path, width, ...result });
        if (result.errors.length) failures.push(`${screen.id} ${width}px: ${result.errors.join('; ')}`);
        await browser.evaluate('window.scrollTo(0, 0)');
        await browser.screenshot(`design-${screen.id}-${width}`);
        if (width === 1280) {
          await browser.evaluate('window.scrollTo(0, document.body.scrollHeight)');
          await browser.screenshot(`design-${screen.id}-bottom`);
        }
      }
    } catch (error) {
      failures.push(`${screen.id}: ${error.message}`);
    }
  }
  await mkdir('generated-artifacts', { recursive: true });
  await writeFile('generated-artifacts/design-screen-review.json', JSON.stringify({
    schemaVersion: 1, screenCount: manifest.screens.length, results, failures,
    limitations: [
      'Live auth pages are viewed anonymously; no real sign-in, signup or recovery messages are submitted.',
      'Protected role data comes from isolated synthetic stores; owner full-console behavior is checked separately.',
      'Initial-view and bottom screenshots plus explicit workflow scripts are not every possible runtime state.',
    ],
  }, null, 2));
  assert.deepEqual(failures, [], 'All declared screens must pass visual-structure checks');
  console.log(`Design review passed: ${manifest.screens.length} screen variants at ${manifest.widths.join('/')}px.`);
} finally {
  await browser.close();
  await app.close();
}

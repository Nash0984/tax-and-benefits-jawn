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
      const navigation = await browser.evaluate(`(() => {
        const disclosure = document.querySelector('.workspace-navigation');
        const summary = disclosure?.querySelector('summary');
        if (!disclosure || !summary) return { present: false };
        return { present: true, closed: !disclosure.open, summary: summary.textContent.trim() };
      })()`);
      if (navigation.present) {
        assert.equal(navigation.closed, true, `${screen.id}: navigation starts collapsed`);
        assert.equal(navigation.summary, 'Navigate', `${screen.id}: navigation has a clear control name`);
        await browser.evaluate("document.querySelector('.workspace-navigation > summary').focus()");
        await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13 });
        await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
        await browser.wait("document.querySelector('.workspace-navigation')?.open === true");
        assert.equal(await browser.evaluate("document.querySelector('.workspace-navigation').open"), true,
          `${screen.id}: keyboard opens navigation`);
        await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await browser.wait("document.querySelector('.workspace-navigation')?.open === false");
        assert.deepEqual(await browser.evaluate(`(() => ({
          closed: !document.querySelector('.workspace-navigation').open,
          focusReturned: document.activeElement === document.querySelector('.workspace-navigation > summary')
        }))()`), { closed: true, focusReturned: true }, `${screen.id}: Escape closes navigation and restores focus`);
      }
      for (const width of manifest.widths) {
        await browser.send('Emulation.setDeviceMetricsOverride', {
          width, height: 900, deviceScaleFactor: 1, mobile: width < 500,
        });
        await browser.wait("!document.querySelector('.workspace-home[aria-busy=\"true\"]')");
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

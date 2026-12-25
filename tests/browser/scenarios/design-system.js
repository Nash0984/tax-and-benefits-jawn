// Isolated browser design checks; external identity-provider pages are skipped.
// Does not create live users, change agency data, or replace application auth.
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { startTestServer } from '../../helpers/startTestServer.js';
import { browserDriver } from '../../../scripts/browser/driver.js';
import { inspectDesign } from '../../../scripts/browser/designAssertions.js';

const manifest = JSON.parse(await readFile(new URL('../../../config/ui-screens.json', import.meta.url)));
const app = await startTestServer();
const signed = await app.signIn('tester');
const browser = await browserDriver();
const results = [];
const failures = [];
try {
  for (const screen of manifest.screens) {
    if (screen.server === 'auth') {
      results.push({ screen: screen.id, skipped: 'external identity pages are not part of the isolated browser suite' });
      continue;
    }
    if (screen.id === 'pa-agency-service') {
      const service = await app.call('/api/agency-services/pa-dhs', { anonymous: true });
      if (service.status !== 200) {
        results.push({ screen: screen.id, skipped: `agency service is not available in the isolated test runtime (${service.status})` });
        continue;
      }
    }
    await browser.send('Network.clearBrowserCookies');
    if (screen.audience === 'staff') {
      const split = signed.cookie.indexOf('=');
      await browser.send('Network.setCookie', {
        name: signed.cookie.slice(0, split), value: signed.cookie.slice(split + 1),
        url: app.baseUrl, httpOnly: true, sameSite: 'Lax',
      });
    }
    const origin = app.baseUrl;
    try {
      await browser.navigate(origin + screen.path);
      // Staff pages stay hidden until their first request returns, so wait until both are visible.
      await browser.wait("['main', 'h1'].every((name) => [...document.querySelectorAll(name)].some((element) => element.getClientRects().length))");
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
      'External identity-provider pages are excluded; this suite does not verify live sign-in, signup, or recovery.',
      'Protected role data comes from isolated test stores; owner full-console behavior is checked separately.',
      'Initial-view and bottom screenshots plus explicit workflow scripts are not every possible runtime state.',
    ],
  }, null, 2));
  assert.deepEqual(failures, [], 'All declared screens must pass visual-structure checks');
  console.log(`Design review passed: ${manifest.screens.length} screen variants at ${manifest.widths.join('/')}px.`);
} finally {
  await browser.close();
  await app.close();
}

// Isolated browser design checks of every declared screen: signed out for the sign-in pages, and signed in as the
// screen's own audience for staff, agency administrator and resident pages.
// Does not create live users, change agency data, or replace application auth.
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { startTestServer } from '../../helpers/startTestServer.js';
import { createPostgresPlatformFixture } from '../../helpers/postgresPlatformFixture.js';
import { createOidcGateway } from '../../../src/server/oidcGateway.js';
import { sealCookieValue } from '../../../src/server/oidcTokenVerifier.js';
import { browserDriver } from '../../../scripts/browser/driver.js';
import { inspectDesign } from '../../../scripts/browser/designAssertions.js';

const manifest = JSON.parse(await readFile(new URL('../../../config/ui-screens.json', import.meta.url)));
const app = await startTestServer();
const signed = await app.signIn('tester');
// The sign-in pages and the recorded agency pages need the sign-in gateway and the platform store.
const platformStore = await createPostgresPlatformFixture();
const signInApp = await startTestServer({
  signedIn: false, multiAgency: true, neutralEntry: true, staffAuthMode: 'clerk', platformOwner: platformStore.platform,
});
const sessionSecret = randomBytes(32).toString('hex');
const gateway = createOidcGateway({
  oidcConfig: { sessionSecret },
  router: signInApp.server, tenants: signInApp.tenants, neutralHostnames: signInApp.neutralHostnames,
  publicDirectory: 'public', logger: { info() {}, warn() {}, error() {} },
});
await new Promise((resolve) => gateway.listen(0, '127.0.0.1', resolve));
const signInOrigin = `http://127.0.0.1:${gateway.address().port}`;
// Resident pages belong to one agency, so they open at that agency's own address.
const residentOrigin = `http://california-demo.localhost:${gateway.address().port}`;
const residentSession = sealCookieValue({ sub: 'user_DesignResident', name: 'Resident', exp: Math.floor(Date.now() / 1000) + 3600 }, sessionSecret);
const residentScreens = ['resident-workspace', 'resident-account'];
const browser = await browserDriver();
const results = [];
// Page titles hold line breaks and nested tags, so compare them with the spaces a reader sees.
const SHOWN_TITLE = `[...document.querySelectorAll('h1')].find((title) => title.getClientRects().length)
  ?.innerText.replace(/\\s+/g, ' ').trim()`;
const failures = [];
try {
  for (const screen of manifest.screens) {
    await browser.send('Network.clearBrowserCookies');
    if (['staff', 'agency-admin'].includes(screen.audience)) {
      const split = signed.cookie.indexOf('=');
      await browser.send('Network.setCookie', {
        name: signed.cookie.slice(0, split), value: signed.cookie.slice(split + 1),
        url: app.baseUrl, httpOnly: true, sameSite: 'Lax',
      });
    }
    const resident = residentScreens.includes(screen.id);
    const origin = resident ? residentOrigin : screen.server === 'synthetic' ? app.baseUrl : signInOrigin;
    try {
      if (resident) {
        await browser.send('Network.setCookie', {
          name: 'jawn_oidc_session', value: residentSession, url: residentOrigin, httpOnly: true, sameSite: 'Lax',
        });
        await browser.navigate(`${residentOrigin}/home.html`);
        assert.equal(await browser.evaluate(`fetch('/api/resident/account', {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
        }).then((response) => response.ok)`), true, 'the resident account opens');
      }
      await browser.navigate(origin + screen.path);
      // Staff pages stay hidden until their first request returns, so wait until both are visible.
      await browser.wait("['main', 'h1'].every((name) => [...document.querySelectorAll(name)].some((element) => element.getClientRects().length))");
      if (screen.id === 'agency-entry') {
        await browser.wait("document.querySelector('#workspace-agency') || document.querySelector('[role=alert]')");
      }
      // A sign-in page or an error page can look tidy too, so the review counts only when the declared page is showing.
      await browser.wait(`${SHOWN_TITLE} === ${JSON.stringify(screen.heading)}`).catch(() => {});
      await delay(500);
      await browser.evaluate('document.fonts.ready.then(() => true)');
      assert.equal(await browser.evaluate(SHOWN_TITLE), screen.heading, 'the declared page is showing');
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
      // WCAG 1.4.10: the page also fits a 320 pixel window without scrolling sideways.
      await browser.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 900, deviceScaleFactor: 1, mobile: true });
      await delay(80);
      if (!await browser.evaluate('document.documentElement.scrollWidth <= 321 && innerWidth <= 321')) {
        failures.push(`${screen.id} 320px: Page overflows the configured viewport`);
      }
    } catch (error) {
      failures.push(`${screen.id}: ${error.message}`);
    }
  }
  await mkdir('generated-artifacts', { recursive: true });
  await writeFile('generated-artifacts/design-screen-review.json', JSON.stringify({
    schemaVersion: 1, screenCount: manifest.screens.length, results, failures,
    limitations: [
      'Sign-in pages are reviewed signed out, and resident pages with a test identity; this suite does not verify a live identity provider, sign-up, or recovery.',
      'Protected role data comes from isolated test stores; owner full-console behavior is checked separately.',
      'Initial-view and bottom screenshots plus explicit workflow scripts are not every possible runtime state.',
    ],
  }, null, 2));
  assert.deepEqual(failures, [], 'All declared screens must pass visual-structure checks');
  assert.deepEqual([...new Set(results.map(({ screen }) => screen))], manifest.screens.map(({ id }) => id),
    'Every declared screen is reviewed and none is skipped');
  console.log(`Design review passed: ${manifest.screens.length} screen variants at ${manifest.widths.join('/')}px.`);
} finally {
  await browser.close();
  await app.close();
  await new Promise((resolve) => gateway.close(resolve));
  await signInApp.close();
  await platformStore.close();
}

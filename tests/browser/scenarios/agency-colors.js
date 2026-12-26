// Browser workflow scenario; run through npm run test:browser.
// An administrator is told that a color is too faint while choosing it, and cannot save it.
import assert from 'node:assert/strict';
import { startTestServer } from '../../helpers/startTestServer.js';
import { browserDriver } from '../../../scripts/browser/driver.js';

const app = await startTestServer({ clock: () => new Date() });
const browser = await browserDriver();
const { send, evaluate, wait, navigate, responsive } = browser;
const setColor = (value) => evaluate(`(() => {const input=document.getElementById('ab-primary-color');
  input.focus();input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
const save = () => evaluate(`[...document.querySelectorAll('button')].find((item) => item.textContent.trim() === 'Save public identity').click()`);
const saved = async () => (await app.call('/api/admin/agency-branding')).json;
try {
  const { cookie } = await app.signIn('tester');
  await send('Network.setCookie', { name: 'ivs_session', value: cookie.split('=').slice(1).join('='), url: app.baseUrl,
    httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
  const before = await saved();
  await navigate(`${app.baseUrl}/agency-branding.html`);
  await wait("document.querySelector('#ab-primary-color')");
  assert.equal(await evaluate("document.querySelector('#ab-primary-color-problem')"), null);

  await setColor('#767676');
  await wait("document.querySelector('#ab-primary-color-problem')");
  assert.match(await evaluate("document.querySelector('#ab-primary-color-problem').textContent"),
    /too faint to read on the darkest part of the gray page.*3\.7:1.*at least 4\.5:1.*Choose a darker color/);
  assert.equal(await evaluate("document.querySelector('#ab-primary-color').getAttribute('aria-invalid')"), 'true');
  assert.match(await evaluate("document.querySelector('#ab-primary-color').getAttribute('aria-describedby')"), /ab-primary-color-problem/);
  await save();
  await wait("document.querySelector('.ab-notice [role=alert]')?.textContent.includes('Choose a darker primary color')");
  assert.equal((await saved()).version, before.version, 'the faint color is not saved');
  await responsive('Agency color that is too faint');
  await browser.screenshot('agency-color-too-faint');

  await setColor('#1a4480');
  await wait("!document.querySelector('#ab-primary-color-problem')");
  await save();
  await wait("document.querySelector('.ab-notice')?.textContent.includes('Public identity saved')");
  assert.equal((await saved()).primaryColor, '#1A4480');
  assert.deepEqual(browser.exceptions, []);
} finally {
  await browser.close(); await app.close();
}

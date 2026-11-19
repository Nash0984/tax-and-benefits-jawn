// Optional browser regression: node scripts/check-agency-branding-browser.js
// Runs against isolated in-memory agencies and a synthetic local admin session.
// This verifies the real page and APIs, not Clerk sign-in or production identities.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { browserDriver } from './browser/driver.js';
import { startTestServer, TEST_PASSWORD } from '../tests/helpers/startTestServer.js';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jzZsAAAAASUVORK5CYII=',
  'base64',
);

const app = await startTestServer({ signedIn: false, multiAgency: true });
app.staff.assignOwner('tester', 'synthetic branding browser fixture');
const signedIn = await app.signIn('tester', TEST_PASSWORD);
const token = signedIn.cookie.split('=')[1];
const tempDir = await mkdtemp(join(tmpdir(), 'agency-branding-browser-'));
const logoPath = join(tempDir, 'agency-logo.png');
await writeFile(logoPath, PNG);
const browser = await browserDriver();

try {
  await browser.send('Network.enable');
  await browser.send('Network.setCookie', {
    url: app.baseUrl,
    name: 'ivs_session',
    value: token,
    httpOnly: true,
    secure: true,
    sameSite: 'Strict',
    path: '/',
  });
  await browser.navigate(`${app.baseUrl}/agency-branding.html`);
  await browser.wait("document.querySelector('#ab-mode-white') && document.querySelector('.ab-preview-title') && !document.querySelector('#agency-branding-page').hidden");
  assert.equal(await browser.evaluate("document.querySelector('#ab-mode-white').checked"), true);
  assert.equal(await browser.evaluate("[...document.querySelectorAll('.ab-preview-surface-controls button')].map(button=>button.textContent.trim()).join('|')"), 'Public page|Resident page|Partner page|Staff page');
  const startingBrandTitle = await browser.evaluate("fetch('/api/session').then(response=>response.json()).then(session=>session.branding.brandTitle)");
  await browser.evaluate(`
    window.__previewRequests = [];
    window.__previewOriginalFetch = window.fetch;
    window.fetch = (...args) => {
      window.__previewRequests.push(args[0]);
      return window.__previewOriginalFetch(...args);
    };
  `);
  await browser.evaluate("document.querySelector('#ab-preview-surface-resident').focus()");
  await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  await browser.wait("document.querySelector('.ab-preview-page')?.dataset.previewSurface==='resident'");
  assert.equal(await browser.evaluate("document.querySelector('#ab-preview-surface-resident').getAttribute('aria-pressed')"), 'true');
  for (const size of ['phone', 'tablet', 'desktop']) {
    await browser.evaluate(`(() => { const select=document.querySelector('#ab-preview-size'); select.value='${size}'; select.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await browser.wait(`document.querySelector('.ab-preview-page')?.dataset.previewSize==='${size}'`);
  }
  for (const surface of ['public', 'resident', 'partner', 'staff']) {
    await browser.evaluate(`document.querySelector('#ab-preview-surface-${surface}').click()`);
    await browser.wait(`document.querySelector('.ab-preview-page')?.dataset.previewSurface==='${surface}'`);
  }
  for (const [size, expectedWidth, expectedColumns] of [
    ['phone', 360, 1], ['tablet', 768, 2], ['desktop', 1024, 2],
  ]) {
    await browser.evaluate(`(() => { const select=document.querySelector('#ab-preview-size'); select.value='${size}'; select.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await browser.wait(`document.querySelector('.ab-preview-page')?.dataset.previewSize==='${size}'`);
    assert.equal(await browser.evaluate(`document.querySelector('.ab-preview-page').getAttribute('style').startsWith('width:${expectedWidth}px;')`), true);
    const columns = await browser.evaluate("getComputedStyle(document.querySelector('.ab-preview-staff-layout')).gridTemplateColumns.split(' ').length");
    assert.equal(columns, expectedColumns, `${size} staff preview layout`);
  }
  assert.deepEqual(await browser.evaluate('window.__previewRequests'), []);
  await browser.evaluate('window.fetch = window.__previewOriginalFetch');
  assert.equal(await browser.evaluate("fetch('/api/session').then(response=>response.json()).then(session=>session.branding.brandTitle)"), startingBrandTitle);
  assert.equal(await browser.evaluate("document.querySelector('.ab-preview-footnote').textContent.includes('does not submit, save, or change agency data, permissions, program identifiers, or rules')"), true);

  await browser.responsive('Agency branding editor');
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await browser.screenshot('agency-branding-desktop');
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await browser.screenshot('agency-branding-phone');
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await browser.send('DOM.enable');
  const documentNode = await browser.send('DOM.getDocument');
  const inputNode = await browser.send('DOM.querySelector', { nodeId: documentNode.root.nodeId, selector: '#ab-logo-file' });
  await browser.send('DOM.setFileInputFiles', { nodeId: inputNode.nodeId, files: [logoPath] });
  await browser.evaluate("document.querySelector('#ab-logo-file').dispatchEvent(new Event('change',{bubbles:true}))");
  await browser.wait("document.querySelector('.ab-logo-preview img')?.src.startsWith('data:image/png;base64,')");
  assert.equal(await browser.evaluate("document.querySelector('.ab-action-copy').textContent.includes('Unsaved changes')"), true);

  await browser.evaluate(`
    const agency = document.querySelector('#ab-agency-name');
    agency.value = 'Browser Test Agency';
    agency.dispatchEvent(new Event('input', { bubbles: true }));
    const product = document.querySelector('#ab-product-name');
    product.value = 'Local Benefits';
    product.dispatchEvent(new Event('input', { bubbles: true }));
    const primary = document.querySelector('#ab-primary-color');
    primary.value = '#123456';
    primary.dispatchEvent(new Event('input', { bubbles: true }));
  `);
  await browser.wait("document.querySelector('.ab-preview-title')?.textContent==='Browser Test Agency · Local Benefits'");
  assert.equal(await browser.evaluate("document.querySelector('.ab-preview-unsaved')?.textContent"), 'Draft · not active');
  assert.equal(await browser.evaluate("document.querySelector('.ab-preview-page').getAttribute('style').includes('--ab-preview-primary:#123456')"), true);
  assert.equal(await browser.evaluate("document.querySelector('.ab-preview-logo')?.src.startsWith('data:image/png;base64,')"), true);
  const save = "Array.from(document.querySelectorAll('button')).find(button=>button.textContent.trim()==='Save public identity')";
  await browser.evaluate(`${save}.click()`);
  await browser.wait("document.querySelector('.message-success')?.textContent.includes('Public identity saved')");
  let session = await browser.evaluate("fetch('/api/session').then(response=>response.json())");
  assert.equal(session.branding.mode, 'white');
  assert.equal(session.branding.brandTitle, 'Browser Test Agency · Local Benefits');
  assert.ok(session.branding.logoUrl.startsWith('data:image/png;base64,'));

  await browser.evaluate("document.querySelector('#ab-mode-cobrand').click()");
  await browser.wait("document.querySelector('#ab-attribution') && !document.querySelector('#ab-attribution').disabled");
  await browser.evaluate("document.querySelector('#ab-attribution').click()");
  assert.equal(await browser.evaluate("document.querySelector('.ab-preview-attribution')?.textContent"), 'Powered by JAWN');
  await browser.evaluate(`${save}.click()`);
  await browser.wait("document.querySelector('.message-success')?.textContent.includes('Public identity saved')");
  session = await browser.evaluate("fetch('/api/session').then(response=>response.json())");
  assert.equal(session.branding.mode, 'cobrand');
  assert.equal(session.branding.attributionText, 'Powered by JAWN');

  await browser.evaluate("document.querySelector('#ab-mode-jawn').click()");
  await browser.wait("document.querySelector('.ab-preview-title')?.textContent.startsWith('JAWN ·')");
  await browser.evaluate(`${save}.click()`);
  await browser.wait("document.querySelector('.message-success')?.textContent.includes('Public identity saved')");
  session = await browser.evaluate("fetch('/api/session').then(response=>response.json())");
  assert.equal(session.branding.mode, 'jawn');
  assert.equal(session.branding.brandTitle, 'JAWN · Local Benefits');

  await browser.evaluate("document.querySelector('#ab-mode-white').click()");
  await browser.wait("document.querySelector('#ab-attribution').disabled === true");
  await browser.evaluate(`${save}.click()`);
  await browser.wait("document.querySelector('.message-success')?.textContent.includes('Public identity saved')");

  await browser.navigate(`${app.baseUrl}/home.html`);
  await browser.wait("document.querySelector('#home-brand-name')?.textContent==='Browser Test Agency · Local Benefits'");
  assert.equal(await browser.evaluate("document.title.includes('JAWN') || document.body.textContent.includes('JAWN')"), false);
  assert.equal(await browser.evaluate("document.querySelector('.home-page .agency-brand-logo')?.src.startsWith('data:image/png;base64,')"), true);
  await browser.navigate(`${app.baseUrl}/caseworker.html`);
  await browser.wait("document.querySelector('.banner-title')?.textContent.includes('Browser Test Agency · Local Benefits')");
  assert.equal(await browser.evaluate("document.title.includes('JAWN') || document.querySelector('.banner-title').textContent.includes('JAWN')"), false);
  await browser.navigate(`${app.baseUrl}/partner.html`);
  await browser.wait("document.querySelector('.banner-title')?.textContent.includes('Browser Test Agency · Local Benefits')");
  assert.equal(await browser.evaluate("document.title.includes('JAWN') || document.querySelector('.banner-title').textContent.includes('JAWN')"), false);
  assert.deepEqual(browser.exceptions, []);
  console.log('Agency branding browser checks passed: white-label, co-brand and JAWN modes; save, PNG logo, staff/partner identity; accessible 390/768/1280px layouts.');
} finally {
  await browser.close();
  await app.close();
  await rm(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

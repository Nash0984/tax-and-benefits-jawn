// Exercises the portable proposal, not authenticated application workflows.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { browserDriver } from '../browser/driver.js';

const root = resolve(import.meta.dirname,'../..');
const kit = JSON.parse(readFileSync(resolve(root,'docs/brand/identity.json'),'utf8'));
const file = resolve(root,'generated-artifacts/jawn-brand-kit/review.html');
const browser = await browserDriver();
const results = [];
try {
  await browser.navigate(pathToFileURL(file).href);
  await browser.wait("document.querySelectorAll('[data-mode]').length === 3 && document.querySelectorAll('.swatch').length === 7");
  await browser.evaluate('document.fonts.ready.then(()=>true)');
  for (const direction of kit.directions) {
    await browser.evaluate(`document.querySelector('[data-option="${direction.id}"]').click()`);
    assert.equal(await browser.evaluate('document.documentElement.dataset.direction'),direction.id);
    const heading = direction.previewHeadingFont || direction.headingFont;
    assert.ok((await browser.evaluate("getComputedStyle(document.querySelector('.type-display')).fontFamily")).includes(heading),'heading must match selected typography');
    for (const mode of kit.brandModes) {
      await browser.evaluate(`document.querySelector('[data-mode="${mode.id}"]').click()`);
      assert.equal(await browser.evaluate("document.querySelectorAll('[data-mode][aria-pressed=true]').length"),1);
      const labels = await browser.evaluate("[...document.querySelectorAll('[data-role]')].map(el=>el.textContent)");
      assert.match(labels[2],/Platform owner.*all agencies/);
      if (mode.id==='white') {
        assert.equal(await browser.evaluate("[...document.querySelectorAll('[data-specimen]')].some(el=>/JAWN/.test(el.textContent))"),false);
        assert.match(await browser.evaluate("document.querySelectorAll('[data-specimen]')[1].textContent"),/Quality Review/);
      }
      for (const width of [320,390,768,1280]) {
        await browser.send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<500});
        // Force layout after every option/mode switch; catch overflow masked by mobile auto-scaling.
        assert.equal(await browser.evaluate(`document.documentElement.scrollWidth <= ${width+1} && innerWidth <= ${width+1}`),true,`${direction.id}/${mode.id} overflow at ${width}`);
      }
      results.push({direction:direction.id,mode:mode.id,widths:[320,390,768,1280]});
    }
  }
  await browser.evaluate("document.querySelector('[data-mode=\"white\"]').click();document.querySelector('[data-option=\"uswds-reference\"]').click()");
  assert.match(await browser.evaluate("getComputedStyle(document.querySelector('.usa-button')).fontFamily"),/Source Sans Pro Web/);
  assert.equal(await browser.evaluate("document.fonts.check('16px \"Source Sans Pro Web\"')"),true);
  await browser.evaluate("document.getElementById('email-copy').value='<img src=x onerror=alert(1)>';document.getElementById('email-copy').dispatchEvent(new Event('input'))");
  assert.equal(await browser.evaluate("document.getElementById('email-preview').querySelector('img')"),null);
  assert.match(await browser.evaluate("document.getElementById('email-preview').textContent"),/<img/);
  await browser.evaluate("document.querySelector('[data-demo-action]').click()");
  assert.match(await browser.evaluate("document.querySelector('[data-demo-action]').closest('[data-specimen]').querySelector('.demo-status').textContent"),/no information is saved or sent/i);
  await browser.evaluate("document.querySelector('[data-sample-action]').click()");
  assert.match(await browser.evaluate("document.getElementById('sample-action-status').textContent"),/no application action/i);
  await browser.evaluate("document.documentElement.style.fontSize='200%'");
  await browser.send('Emulation.setDeviceMetricsOverride',{width:390,height:900,deviceScaleFactor:1,mobile:true});
  assert.equal(await browser.evaluate('document.documentElement.scrollWidth <= 391 && innerWidth <= 391'),true,'200% text overflow');
  await browser.evaluate("document.documentElement.style.fontSize=''");
  await browser.navigate(pathToFileURL(file).href);
  await browser.wait("document.querySelectorAll('[data-mode]').length === 3");
  await browser.responsive('Brand review');
  assert.equal(await browser.evaluate("[...document.querySelectorAll('button')].every(el=>el.getBoundingClientRect().height>=44)"),true,'44px buttons');
  assert.equal(await browser.evaluate("performance.getEntriesByType('resource').filter(x=>/^https?:/.test(x.name)).length"),0,'review must work offline');
  assert.deepEqual(browser.exceptions,[]);
  console.log(JSON.stringify({status:'passed',scope:'Static kit only; application untouched',matrix:results,checks:['fonts','escaped editable copy','honest specimen actions','200% text','labels','keyboard focus','touch targets','offline resources','runtime exceptions']},null,2));
} finally {
  await browser.close();
}

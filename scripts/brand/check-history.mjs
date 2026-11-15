// Check the historical reference viewer, not authenticated application screens.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { browserDriver } from '../browser/driver.js';

const out=resolve(import.meta.dirname,'../../generated-artifacts/jawn-brand-kit');
const browser=await browserDriver();
try {
  await browser.navigate(pathToFileURL(resolve(out,'history.html')).href);
  await browser.wait("document.querySelectorAll('iframe').length===25");
  const frames=await browser.evaluate("[...document.querySelectorAll('iframe')].map(f=>({title:f.title,sandbox:f.getAttribute('sandbox'),source:f.srcdoc}))");
  assert.equal(new Set(frames.map(f=>f.title)).size,25);
  for(const frame of frames){
    assert.equal(frame.sandbox,'');
    assert.match(frame.source,/default-src 'none'/);
  }
  await browser.responsive('Historical design gallery');
  for(const width of [320,390,768,1280]){
    await browser.send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<768});
    await browser.evaluate("document.querySelector('details').open=true");
    await browser.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    assert.equal(await browser.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),true,`expanded gallery overflow ${width}`);
  }
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  const captures=[];
  for(const frame of frames.filter(f=>/components 1$/.test(f.title))){
    // Render each actual source separately: a long page's off-screen embedded
    // surfaces can be absent from compositor clips even after a parent reflow.
    await browser.send('Emulation.setDeviceMetricsOverride',{width:1280,height:720,deviceScaleFactor:1,mobile:false});
    await browser.navigate(`data:text/html;base64,${Buffer.from(frame.source).toString('base64')}`);
    await browser.wait("document.body&&document.readyState==='complete'");
    await browser.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    const shot=await browser.send('Page.captureScreenshot',{format:'jpeg',quality:75});
    const name=`history-${captures.length+1}.jpg`;
    writeFileSync(resolve(out,name),Buffer.from(shot.data,'base64'));
    captures.push({title:frame.title,file:name});
  }
  assert.equal(captures.length,12);
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1350,deviceScaleFactor:1,mobile:false});
  for(let start=0;start<12;start+=6){
    const cards=captures.slice(start,start+6).map(c=>`<article><h2>${c.title}</h2><img src="data:image/jpeg;base64,${readFileSync(resolve(out,c.file)).toString('base64')}"></article>`).join('');
    const html=`<style>body{font:20px system-ui;margin:16px;background:#eee;display:grid;grid-template-columns:1fr 1fr;gap:16px}article{background:white;padding:8px}h2{font-size:20px;margin:0 0 8px}img{width:100%}</style>${cards}`;
    await browser.navigate('about:blank');
    await browser.evaluate(`document.write(${JSON.stringify(html)});document.close()`);
    await browser.wait("[...document.images].every(x=>x.complete)");
    const shot=await browser.send('Page.captureScreenshot',{format:'jpeg',quality:85});
    writeFileSync(resolve(out,`history-contact-${start/6+1}.jpg`),Buffer.from(shot.data,'base64'));
  }
  assert.deepEqual(browser.exceptions,[]);
  console.log(JSON.stringify({status:'passed',scope:'Historical draft viewer only; original font fallbacks explicitly labelled',sourceDocuments:25,families:12,widths:[320,390,768,1280],checks:['expanded reflow','named sandboxed source frames','blocked remote resources and scripts','labels and keyboard focus','runtime exceptions'],captures},null,2));
} finally {
  await browser.close();
}

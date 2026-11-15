// Isolated interaction tests for the real owner component, not an alternate app view.
// Authentication/issuance is covered separately by API tests and real Clerk checks.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { browserDriver } from './browser/driver.js';

const bundle = await build({
  stdin: { contents: `
    import React from 'react'; import {createRoot} from 'react-dom/client';
    import Panel from './frontend/OwnerDevelopmentAccounts.jsx';
    window.calls=[]; let loads=0, issued=0;
    window.fetch=async(path,options={})=>{
      window.calls.push(path);
      if(path.endsWith('/accounts')){
        if(loads++===0)return {ok:false,json:async()=>({message:'Test temporary failure'})};
        return {ok:true,json:async()=>({codeLifetimeSeconds:300,agencies:[
          {agencyId:'california-demo',displayName:'California test agency',accounts:[{kind:'caseworker',label:'Caseworker',username:'synthetic.caseworker'}]},
          {agencyId:'oregon-demo',displayName:'Oregon test agency',accounts:[{kind:'administrator',label:'Administrator',username:'synthetic.admin'}]}
        ]})};
      }
      if(path.endsWith('/sign-in')){
        const input=JSON.parse(options.body);window.lastRequest=input;
        return {ok:true,json:async()=>({code:'unit-ui-nonsecret-'+(++issued),expiresAt:new Date(Date.now()+300000).toISOString(),agencyName:input.agencyId,roleLabel:input.kind})};
      }
      if(path==='/api/entry/signout')return {ok:true,json:async()=>({})};
      throw new Error('Unexpected test request');
    };
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw new Error('Test clipboard denial')}}});
    createRoot(document.querySelector('main')).render(<Panel/>);`,
    resolveDir: process.cwd(), loader: 'jsx' },
  bundle: true, write: false, format: 'iife',
  plugins: [{ name: 'isolated-clerk-hook', setup(builder) {
    builder.onResolve({ filter: /^@clerk\/react$/ }, () => ({ path: 'clerk-test-hook', namespace: 'test' }));
    builder.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
      contents: 'export const useClerk=()=>({signOut:async(options)=>{window.calls.push("clerk-signout");window.signOutOptions=options;}});',
    }));
  } }],
});
const styles = readFileSync('public/styles.css', 'utf8') + readFileSync('frontend/staffAuth.css', 'utf8');
const server = createServer((request, response) => {
  if (request.url === '/component.js') { response.setHeader('content-type', 'text/javascript'); response.end(bundle.outputFiles[0].text); }
  else if (request.url === '/style.css') { response.setHeader('content-type', 'text/css'); response.end(styles); }
  else { response.setHeader('content-type', 'text/html'); response.end('<!doctype html><html lang="en"><title>Isolated component interaction check</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><main></main><script src="/component.js"></script></html>'); }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const browser = await browserDriver();
const { evaluate, navigate, wait, responsive } = browser;
const click = (text) => evaluate(`[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===${JSON.stringify(text)}).click()`);
const select = (id, value) => evaluate(`(()=>{const el=document.getElementById(${JSON.stringify(id)});el.value=${JSON.stringify(value)};el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
try {
  await navigate(`http://127.0.0.1:${server.address().port}`);
  await wait('document.body.textContent.includes("Test temporary failure")');
  await click('Try again');
  await wait('document.querySelector("#development-agency option[value=california-demo]")');
  await select('development-agency', 'california-demo');
  await select('development-role', 'caseworker');
  await click('Generate sign-in code');
  await wait('document.querySelector("#generated-development-code")');
  assert.equal(await evaluate('document.querySelector("#generated-development-code").type'), 'password');
  assert.deepEqual(await evaluate('window.lastRequest'), { agencyId: 'california-demo', kind: 'caseworker' });
  await responsive('Owner development-account controls');
  await select('development-agency', 'oregon-demo');
  await wait('!document.querySelector("#generated-development-code")');
  await select('development-role', 'administrator');
  await click('Generate sign-in code');
  await wait('document.querySelector("#generated-development-code")');
  await evaluate('(()=>{const original=Date.now;Date.now=()=>original()+600000;})()');
  await wait('!document.querySelector("#generated-development-code") && document.body.textContent.includes("expired")');
  await click('Generate sign-in code');
  await wait('document.querySelector("#generated-development-code")');
  await click('Copy code');
  await wait('document.body.textContent.includes("Clipboard access is unavailable")');
  await click('I copied it; sign out');
  await wait('window.signOutOptions');
  assert.equal(await evaluate('window.signOutOptions.redirectUrl'), '/sign-in');
  assert.deepEqual(await evaluate('window.calls.slice(-2)'), ['/api/entry/signout', 'clerk-signout']);
  assert.equal(browser.exceptions.length, 0);
  console.log('PASS: owner panel retry, masked code, agency-change cleanup, expiry/regeneration, clipboard-denied recovery, sign-out ordering; 390/768/1280px.');
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}

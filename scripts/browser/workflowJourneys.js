import assert from 'node:assert/strict';

// These checks run against provisioned development identities and the real
// application/database. They do not substitute sessions or render fixture views.
export async function checkStaffDestinations(browser, origin, admin = false) {
  const paths = ['/caseworker.html', '/program-cases.html', '/review.html', '/support.html',
    ...(admin ? ['/staff-management.html', '/policy-admin.html', '/program-policy.html', '/ai-provider-settings.html'] : [])];
  for (const path of paths) {
    await browser.navigate(`${origin}${path}`);
    await browser.wait('document.querySelector(".workspace-destinations") && document.querySelector("main")');
    assert.equal(await browser.evaluate(`Boolean(document.querySelector('.workspace-destinations a[aria-current="page"]'))`), true, path);
    await browser.responsive(`Live ${admin ? 'administrator' : 'caseworker'} ${path}`);
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await browser.evaluate(`(() => { const menu=document.querySelector('.banner-menu-toggle');menu?.focus();menu?.click(); })()`);
    assert.equal(await browser.evaluate(`document.querySelector('.banner-menu-toggle')?.getAttribute('aria-expanded')`), 'true', path);
    await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
    assert.equal(await browser.evaluate(`document.querySelector('.banner-menu-toggle')?.getAttribute('aria-expanded')`), 'false', path);
    await browser.evaluate(`document.querySelector('.banner-menu-toggle').click()`);
    await browser.evaluate(`(() => { const link=document.querySelector('.workspace-destinations a');link.focus();
      link.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); })()`);
    assert.equal(await browser.evaluate(`document.querySelector('.banner-menu-toggle')?.getAttribute('aria-expanded')`), 'false', path);
    await browser.screenshot(`live-navigation-${admin ? 'admin' : 'worker'}-${path.slice(1, -5)}-390`);
  }
}

export async function openInformationJourney(browser, origin, api) {
  const catalog = (await api('/api/program-cases/catalog')).value;
  const pkg = catalog.packages.find((item) => item.programCode === 'ca_medicaid');
  assert.ok(pkg, 'California source package is present');
  const created = await api('/api/program-cases', { packageId: pkg.id, policyDate: '2026-11-17' });
  assert.equal(created.status, 201);
  const id = created.value.id;
  await browser.navigate(`${origin}/program-cases.html?case=${encodeURIComponent(id)}`);
  await browser.wait('document.querySelector("#requested-items")');
  await browser.evaluate(`(() => {
    const input=document.querySelector('#requested-items');
    input.closest('details').open=true;input.value='Confirm the current income reporting period.';
    document.querySelector('#request-due').value='2026-12-01';
    input.closest('form').requestSubmit();
  })()`);
  await browser.wait('document.querySelector(".pc-pill")?.textContent === "awaiting information"');
  await browser.responsive('Live program information request');
  await browser.screenshot('live-program-information-request');
  const access = await api(`/api/program-cases/${id}/access-code`, {});
  assert.equal(access.status, 201);
  return { id, personId: access.value.personId, code: access.value.code };
}

export async function respondToInformationJourney(browser, origin, access) {
  await browser.navigate(`${origin}/program-cases.html?applicant=1&case=${encodeURIComponent(access.id)}`);
  await browser.wait('document.querySelector("#person-code")');
  await browser.evaluate(`(() => {
    document.querySelector('#person-id').value=${JSON.stringify(access.personId)};
    const input=document.querySelector('#person-code');input.value=${JSON.stringify(access.code)};
    input.closest('form').requestSubmit();
  })()`);
  await browser.wait('document.querySelector("textarea[id^=response-]")');
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await browser.wait('document.querySelector("#case-rail")?.hidden === true');
  assert.ok(await browser.evaluate(`document.querySelector('.queue-toggle')?.textContent.includes('program case queue')`));
  await browser.evaluate(`(() => {
    const input=document.querySelector('textarea[id^=response-]');
    input.value='The current reporting period has been confirmed for staff review.';
    input.closest('form').requestSubmit();
  })()`);
  await browser.wait('document.querySelector(".pc-pill")?.textContent === "ready for review"');
  assert.ok(await browser.evaluate('document.body.textContent.includes("Information response received")'));
  await browser.responsive('Live applicant information response');
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await browser.screenshot('live-program-applicant-response');
}

export async function checkDirectoryWayfinding(browser, origin) {
  await browser.navigate(`${origin}/programs/`);
  await browser.wait('document.querySelector("#program-list")?.getAttribute("aria-busy")==="false"');
  await browser.evaluate(`(() => {
    const jurisdiction=document.querySelector('#jurisdiction-filter');
    jurisdiction.value='CA';jurisdiction.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  assert.equal(await browser.evaluate(`new URLSearchParams(location.search).get('jurisdiction')`), 'CA');
  await browser.navigate(await browser.evaluate('location.href'));
  await browser.wait('document.querySelector("#program-list")?.getAttribute("aria-busy")==="false"');
  assert.equal(await browser.evaluate('document.querySelector("#jurisdiction-filter").value'), 'CA');
  await browser.evaluate(`(() => { const select=document.querySelector('#jurisdiction-filter');
    select.value='';select.dispatchEvent(new Event('change',{bubbles:true})); })()`);
  await browser.evaluate('history.back()');
  await browser.wait('document.querySelector("#jurisdiction-filter")?.value==="CA"');
  await browser.evaluate('history.forward()');
  await browser.wait('document.querySelector("#jurisdiction-filter")?.value===""');
  await browser.responsive('Live directory URL state');
  await browser.screenshot('live-directory-wayfinding');
}

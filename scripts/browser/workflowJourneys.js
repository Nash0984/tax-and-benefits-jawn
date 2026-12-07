import assert from 'node:assert/strict';

// These checks run against provisioned development identities and the real
// application/database. They do not substitute sessions or render fixture views.
export async function checkStaffDestinations(browser, origin, admin = false) {
  const paths = ['/caseworker.html', '/program-cases.html', '/review.html', '/support.html',
    ...(admin ? ['/staff-management.html', '/policy-admin.html', '/program-policy.html', '/ai-provider-settings.html'] : [])];
  for (const path of paths) {
    await browser.navigate(`${origin}${path}`);
    await browser.wait('document.querySelector(".workspace-destinations") && document.querySelector("main")');
    // Wait for this destination's hydrated navigation, not a previous page's
    // marker or the public navigation installed before the staff session loads.
    const currentLink = `.workspace-destinations a[href="${path}"][aria-current="page"]`;
    await browser.wait(`location.pathname === ${JSON.stringify(path)} && document.querySelector(${JSON.stringify(currentLink)})`);
    assert.deepEqual(await browser.evaluate(`Array.from(document.querySelectorAll('.workspace-destinations a[aria-current="page"]'), link => link.getAttribute('href'))`),
      [path], `Exactly one current navigation destination for ${path}`);
    await browser.responsive(`Live ${admin ? 'administrator' : 'caseworker'} ${path}`);
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await browser.wait('matchMedia("(max-width: 760px)").matches && document.querySelector(".workspace-navigation > summary")');
    await browser.evaluate(`document.querySelector('.workspace-navigation > summary').focus()`);
    await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13 });
    await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await browser.wait('document.querySelector(".workspace-navigation")?.open === true');
    assert.equal(await browser.evaluate(`document.querySelector('.workspace-navigation').open`), true, path);
    await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await browser.wait('document.querySelector(".workspace-navigation")?.open === false');
    assert.equal(await browser.evaluate(`!document.querySelector('.workspace-navigation').open`), true, path);
    assert.equal(await browser.evaluate(`document.activeElement === document.querySelector('.workspace-navigation > summary')`), true,
      `${path}: Escape returns focus`);
    await browser.screenshot(`live-navigation-${admin ? 'admin' : 'worker'}-${path.slice(1, -5)}-390`);
  }
}

export async function openInformationJourney(browser, origin, api, { id }) {
  const current = await api(`/api/program-cases/${id}`);
  assert.equal(current.status, 200, 'Registered browser case belongs to the authenticated agency');
  await browser.navigate(`${origin}/program-cases.html?case=${encodeURIComponent(id)}`);
  if (!current.value.informationRequests.some((item) => item.status === 'open')) {
    await browser.wait('document.querySelector("#requested-items")');
    await browser.evaluate(`(() => {
      const input=document.querySelector('#requested-items');
      input.closest('details').open=true;input.value='Confirm the current income reporting period.';
      document.querySelector('#request-due').value='2026-12-01';
      input.closest('form').requestSubmit();
    })()`);
  }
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

export async function verifyRenewalChangeJourney(browser, origin, access) {
  await browser.navigate(`${origin}/program-cases.html?applicant=1&case=${encodeURIComponent(access.id)}`);
  await browser.wait('document.querySelector(".pc-renewal-start button")');
  await browser.responsive('Live applicant renewal and change entry');

  if (!await browser.evaluate(`[...document.querySelectorAll('.pc-renewal-card')].some(card=>card.textContent.includes('PROGRAM RENEWAL'))`)) {
    await browser.evaluate(`[...document.querySelectorAll('.pc-renewal-start button')].find(button=>button.textContent.trim()==='Start a renewal').click()`);
  }
  await browser.wait(`[...document.querySelectorAll('.pc-renewal-card')].some(card=>card.textContent.includes('PROGRAM RENEWAL') && card.querySelector('.pc-renewal-form'))`);
  await browser.responsive('Live renewal draft editor');
  await browser.evaluate(`(() => {
    const card=[...document.querySelectorAll('.pc-renewal-card')].find(item=>item.textContent.includes('PROGRAM RENEWAL'));
    card.querySelector('textarea').value='Synthetic renewal details saved from the resident workspace.';
    card.querySelector('button[type=submit]').click();
  })()`);
  await browser.wait(`[...document.querySelectorAll('.pc-renewal-card')].find(item=>item.textContent.includes('PROGRAM RENEWAL'))?.querySelector('textarea')?.value.includes('Synthetic renewal details saved')`);
  await browser.navigate(`${origin}/program-cases.html?applicant=1&case=${encodeURIComponent(access.id)}`);
  await browser.wait(`[...document.querySelectorAll('.pc-renewal-card')].find(item=>item.textContent.includes('PROGRAM RENEWAL'))?.querySelector('textarea')?.value.includes('Synthetic renewal details saved')`);

  if (!await browser.evaluate(`[...document.querySelectorAll('.pc-renewal-card')].some(card=>card.textContent.includes('PROGRAM CHANGE REPORT'))`)) {
    await browser.evaluate(`[...document.querySelectorAll('.pc-renewal-start button')].find(button=>button.textContent.trim()==='Report a change').click()`);
  }
  await browser.wait(`document.querySelectorAll('.pc-renewal-card').length===2`);
  const changeDraft = await browser.evaluate(`Boolean([...document.querySelectorAll('.pc-renewal-card')].find(item=>item.textContent.includes('PROGRAM CHANGE REPORT'))?.querySelector('.pc-renewal-form'))`);
  if (changeDraft) {
    await browser.evaluate(`(() => {
      const card=[...document.querySelectorAll('.pc-renewal-card')].find(item=>item.textContent.includes('PROGRAM CHANGE REPORT'));
      card.querySelector('input[type=date]').value='2026-11-01';
      card.querySelector('select').value='income';
      card.querySelector('textarea').value='Reported income changed on the date shown.';
    })()`);
    await browser.responsive('Live change report draft editor');
    await captureRenewalViewports(browser, 'live-program-renewal-change-draft');
    await browser.evaluate(`(() => {
      const card=[...document.querySelectorAll('.pc-renewal-card')].find(item=>item.textContent.includes('PROGRAM CHANGE REPORT'));
      [...card.querySelectorAll('button')].find(button=>button.textContent.trim()==='Submit for staff review').click();
    })()`);
    await browser.wait(`([...document.querySelectorAll('.pc-renewal-card')].find(item=>item.textContent.includes('PROGRAM CHANGE REPORT'))?.textContent.includes('submitted'))`);
  }
  await browser.responsive('Live submitted change report');
  await browser.screenshot('live-program-renewal-change-applicant');

  await browser.navigate(`${origin}/program-cases.html?case=${encodeURIComponent(access.id)}`);
  await browser.wait(`([...document.querySelectorAll('.pc-renewal-card')].find(item=>item.textContent.includes('PROGRAM CHANGE REPORT'))?.textContent.includes('in review')) || ([...document.querySelectorAll('.pc-renewal-card')].find(item=>item.textContent.includes('PROGRAM CHANGE REPORT'))?.querySelector('button')?.textContent.trim()==='Start staff review')`);
  await browser.responsive('Live staff renewal and change review');
  await browser.evaluate(`(() => {
    const card=[...document.querySelectorAll('.pc-renewal-card')].find(item=>item.textContent.includes('PROGRAM CHANGE REPORT'));
    if (card.textContent.includes('in review')) return;
    const note=card.querySelector('textarea');
    note.value='Staff confirmed the reported change and opened review.';
    [...card.querySelectorAll('button')].find(button=>button.textContent.trim()==='Start staff review').click();
  })()`);
  await browser.wait(`([...document.querySelectorAll('.pc-renewal-card')].find(item=>item.textContent.includes('PROGRAM CHANGE REPORT'))?.textContent.includes('in review'))`);
  await browser.responsive('Live staff change report in review');
  await captureRenewalViewports(browser, 'live-program-renewal-change-staff');
}

async function captureRenewalViewports(browser, prefix) {
  for (const width of [390, 768, 1280]) {
    await browser.send('Emulation.setDeviceMetricsOverride', {
      width, height: 900, deviceScaleFactor: 1, mobile: width < 500,
    });
    await browser.evaluate(`document.querySelector('.pc-renewals')?.scrollIntoView({block:'start'})`);
    await browser.screenshot(`${prefix}-${width}`);
  }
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

import assert from 'node:assert/strict';

const noticeTitle = 'Synthetic notice publication check';
const noticeText = 'This fictional notice verifies the resident account publication flow.';

async function currentCase(api, id) {
  const result = await api(`/api/program-cases/${encodeURIComponent(id)}`);
  assert.equal(result.status, 200, 'The authenticated agency can read its notice test case');
  return result.value;
}

export async function prepareNoticeJourney(browser, origin, api, { id }) {
  let view = await currentCase(api, id);
  if (!view.decision) {
    const facts = await api(`/api/program-cases/${id}/facts`, {
      version: view.version,
      facts: { magiIncome: 200000, federalPovertyLevel: 100000 },
    }, 'PUT');
    assert.equal(facts.status, 200, 'Synthetic source-typed facts are saved through the authenticated API');
    const evaluated = await api(`/api/program-cases/${id}/evaluate`, { version: facts.value.version });
    assert.equal(evaluated.status, 200, 'The actual policy and solver path completes');
    const outcome = evaluated.value.history?.[0]?.solver?.model?.outcome_code;
    assert.ok(outcome === 0 || outcome === 1, 'The solver returns a reproducible encoded outcome');
    const decision = await api(`/api/program-cases/${id}/decision`, {
      version: evaluated.value.version,
      decision: outcome === 0 ? 'approve' : 'deny',
      note: 'Synthetic browser check: staff reviewed the current policy result.',
      manualRulesReviewed: true,
    });
    assert.equal(decision.status, 200, 'An authenticated staff member records the human decision');
    view = decision.value;
  }

  let notice = view.notices?.[0];
  if (!notice) {
    await browser.navigate(`${origin}/program-cases.html?case=${encodeURIComponent(id)}`);
    await browser.wait('document.querySelector(".pc-notices details.disclosure")');
    await browser.evaluate(`(() => {
      const details=document.querySelector('.pc-notices details.disclosure');
      details.open=true;
      if (!details.textContent.includes('If approved, it appears automatically in the linked resident account.')
        || details.textContent.includes('not sent to anyone')) throw new Error('Notice draft guidance is inaccurate.');
      document.querySelector('#notice-title-new').value=${JSON.stringify(noticeTitle)};
      document.querySelector('#notice-body-new').value=${JSON.stringify(noticeText)};
      details.querySelector('form').requestSubmit();
    })()`);
    await browser.wait(`document.querySelector('.pc-notice-card')?.textContent.includes(${JSON.stringify(noticeTitle)})`);
    view = await currentCase(api, id);
    notice = view.notices?.[0];
  }

  assert.ok(notice?.id, 'The case has a persisted versioned notice');
  const revision = notice.revisions?.[0];
  assert.ok(revision, 'The notice has a persisted revision');
  if (revision.status === 'draft') {
    await browser.navigate(`${origin}/program-cases.html?case=${encodeURIComponent(id)}`);
    await browser.wait(`document.querySelector('.pc-notice-card')?.textContent.includes(${JSON.stringify(noticeTitle)})`);
    await browser.evaluate(`([...document.querySelectorAll('.pc-notice-card button')].find(
      button=>button.textContent.trim()==='Submit for independent review')).click()`);
    await browser.wait(`document.querySelector('.pc-notice-card')?.textContent.includes('in review')`);
    view = await currentCase(api, id);
    notice = view.notices?.find((item) => item.id === notice.id);
  }

  assert.ok(['in_review', 'approved'].includes(notice?.revisions?.[0]?.status),
    'The notice is awaiting independent review or already approved');
  await browser.responsive('Authenticated staff notice draft and review status');
  return { id, noticeId: notice.id };
}

export async function approveNoticeJourney(browser, origin, api, { id, noticeId }) {
  let view = await currentCase(api, id);
  let notice = view.notices.find((item) => item.id === noticeId);
  assert.ok(notice, 'The reviewer sees the same agency notice');
  if (notice.revisions[0].status === 'in_review') {
    assert.equal(notice.revisions[0].canReview, true, 'A different authorized staff identity can review the draft');
    await browser.navigate(`${origin}/program-cases.html?case=${encodeURIComponent(id)}`);
    await browser.wait(`document.querySelector('.pc-notice-card')?.textContent.includes(${JSON.stringify(noticeTitle)})`);
    await browser.evaluate(`(() => {
      const card=[...document.querySelectorAll('.pc-notice-card')].find(item=>item.textContent.includes(${JSON.stringify(noticeTitle)}));
      const note=card.querySelector('textarea[id^="notice-review-"]');
      note.value='Independent staff review of this synthetic notice is complete.';
      const parts=[...card.querySelectorAll('.pc-choice-fields input[type="checkbox"]')];
      if (!parts.length) throw new Error('The reviewer needs the required parts of the notice.');
      parts.forEach(box=>box.click());
      [...card.querySelectorAll('button')].find(button=>button.textContent.trim()==='Approve for resident history').click();
    })()`);
    await browser.wait(`document.querySelector('.pc-notice-card')?.textContent.includes('Automatically available in the resident account since')`);
    view = await currentCase(api, id);
    notice = view.notices.find((item) => item.id === noticeId);
  }

  assert.equal(notice.revisions[0].status, 'approved');
  assert.equal(notice.revisions[0].delivery?.channel, 'resident_account');
  const access = await api(`/api/program-cases/${id}/access-code`, {});
  assert.equal(access.status, 201, 'The linked synthetic resident receives a real access code');
  await browser.responsive('Authenticated staff confirms resident account publication');
  return { id, personId: access.value.personId, code: access.value.code, noticeId };
}

export async function readNoticeAsResident(browser, origin, api, { id, personId, code, noticeId }) {
  await browser.navigate(`${origin}/program-cases.html?applicant=1&case=${encodeURIComponent(id)}`);
  await browser.wait('document.readyState === "complete"');
  const entry = await browser.evaluate(`({
    hasAccessCodeForm: Boolean(document.querySelector('#person-code')),
    hasNotice: Boolean(document.querySelector('.pc-notice-revision')),
    message: document.body.innerText.slice(0, 240),
  })`);
  if (entry.hasAccessCodeForm) {
    await browser.evaluate(`(() => {
      document.querySelector('#person-id').value=${JSON.stringify(personId)};
      document.querySelector('#person-code').value=${JSON.stringify(code)};
      document.querySelector('#person-code').closest('form').requestSubmit();
    })()`);
  } else {
    assert.ok(entry.hasNotice, `Resident notice page should show an access form or the authorized notice; got: ${entry.message}`);
  }
  await browser.wait(`document.querySelector('.pc-notice-revision')?.textContent.includes(${JSON.stringify(noticeTitle)})`);
  assert.equal(await browser.evaluate(`document.body.textContent.includes('Made available in your account')`), true);
  await browser.responsive('Authenticated resident reads approved notice');
  for (const width of [390, 768, 1280]) {
    await browser.send('Emulation.setDeviceMetricsOverride', {
      width, height: 900, deviceScaleFactor: 1, mobile: width < 500,
    });
    await browser.screenshot(`live-resident-approved-notice-${width}`);
  }
  const unread = await api('/api/person/program-cases');
  assert.equal(unread.status, 200);
  const unreadCount = unread.value.cases.find((item) => item.id === id)?.noticeSummary?.unreadCount ?? 0;
  const current = await api(`/api/person/program-cases/${id}`);
  assert.equal(current.status, 200);
  const currentNotice = current.value.notices.find((item) => item.id === noticeId);
  assert.ok(currentNotice, 'The resident sees the same approved notice');
  if (!currentNotice.localReceiptAt) {
    assert.ok(unreadCount > 0, 'The newly published notice is unread in the resident account');
    await browser.evaluate(`([...document.querySelectorAll('.pc-notice-revision button')].find(
      button=>button.textContent.trim()==='Mark this notice as viewed')).click()`);
  }
  await browser.wait(`document.querySelector('.pc-notice-revision')?.textContent.includes('You marked this notice viewed in your account')`);
  const viewed = await api(`/api/person/program-cases/${id}`);
  assert.equal(viewed.status, 200);
  assert.ok(viewed.value.notices[0].localReceiptAt, 'The resident view receipt is stored separately');
  assert.equal(viewed.value.notices[0].revisions[0].delivery?.channel, 'resident_account',
    'In-app reading remains distinct from external delivery');
}

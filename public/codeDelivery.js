import { ApiError, api, formatDateTime, h } from './shared.js';

const CONSENT_VERSION = 'synthetic-v1';
const pendingSends = new Map();
const CHANNELS = ['email', 'sms'];
const ROLES = ['caseworker', 'admin'];
const DELIVERY_STATES = {
  simulated_delivered: 'Simulated delivered',
  failed: 'Failed',
  unknown: 'Unknown — check status before taking action',
  pending: 'Pending',
  cancelled: 'Cancelled',
};
const CREDENTIAL_STATES = {
  active: 'Active',
  revoked: 'Revoked',
  used: 'Used',
  expired: 'Expired',
};
const REASONS = {
  rate_limit: 'A sending limit was reached. Wait for the limit window to pass.',
  cooldown: 'A recent send is still within the cooldown period.',
  destination_not_verified: 'This contact has not been verified and consented to.',
  case_limit: 'The case sending limit was reached.',
  staff_limit: 'The staff sending limit was reached.',
  agency_limit: 'The agency sending limit was reached.',
  delivery_failed: 'The simulated dispatch failed. No message was sent.',
  timeout: 'The simulated result timed out. Its status is unknown; it was not retried.',
  withdrawn: 'The contact was withdrawn.',
  simulation_complete: 'The synthetic provider completed the simulation. No real message was sent.',
  simulated_rejection: 'The synthetic provider rejected this attempt. The code was revoked.',
  simulated_timeout: 'The synthetic provider timed out. The result is unknown; no automatic retry occurred.',
  provider_outcome_unknown: 'The result could not be confirmed. No automatic retry occurred.',
  access_revoked: 'Applicant access was revoked.',
  access_or_destination_changed: 'Access, consent, destination, expiry, or policy changed during this operation.',
  destination_expired: 'The synthetic contact expired.',
};

const safeDate = (value) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? formatDateTime(date.toISOString()) : 'Not recorded';
};

const normalizeReason = (reason) => {
  if (!reason) return 'No additional reason recorded.';
  const key = String(reason).toLowerCase().replace(/[\s-]+/g, '_');
  return REASONS[key] ?? 'The request could not be completed under the current policy.';
};

function pathFor(caseId, suffix = '') {
  return `/api/cases/${encodeURIComponent(caseId)}/code-delivery${suffix}`;
}

function statusChip(label, tone = '') {
  return h('span', { class: `cd-chip ${tone}`.trim() }, label);
}

function buildSectionContents(section, caseId, data, load) {
  const policy = data.policy ?? {};
  const refreshButton = h('button', { type: 'button', class: 'button button-secondary', onclick: () => load() }, 'Refresh statuses');
  const liveNotice = h(
    'div',
    { class: 'cd-banner', role: 'status' },
    h('strong', {}, 'Synthetic only — no messages leave this app'),
    h('span', {}, 'Live messaging is disabled. This increment does not include broader email, chat, voice, mail, or contact-center functionality.'),
  );
  const header = h(
    'div',
    { class: 'cd-heading-row' },
    h('div', {}, h('h2', { id: `code-delivery-${caseId}-heading` }, 'Applicant code delivery'), h('p', { class: 'section-note' }, 'Manage synthetic contacts and simulate a code dispatch. No plaintext code is returned by this feature.')),
    refreshButton,
  );
  const sectionBody = [header, liveNotice];

  if (data.mode !== 'synthetic' || data.liveEnabled !== false) {
    sectionBody.push(h('div', { class: 'message message-warning', role: 'alert' }, h('strong', {}, 'Delivery is unavailable'), h('p', {}, 'The service did not confirm synthetic-only mode. No delivery controls are available.')));
    section.replaceChildren(...sectionBody);
    return;
  }

  const policyRows = h('div', { class: 'cd-policy-facts' },
    h('span', {}, `Policy revision ${policy.revision ?? 'unavailable'}`),
    h('span', {}, `Agency sender label: ${policy.senderLabel ?? 'not set'}`),
    h('span', {}, `Code lifetime ${policy.codeLifetimeMinutes ?? '—'} minutes`),
    h('span', {}, `Synthetic contact lifetime ${policy.retentionDays ?? '—'} days`),
    h('span', {}, `Cooldown ${policy.cooldownSeconds ?? '—'} seconds`),
    h('span', {}, `Limits per 15 minutes: ${policy.caseLimit ?? '—'} per case · ${policy.staffLimit ?? '—'} per staff · ${policy.agencyLimit ?? '—'} per agency`),
  );
  sectionBody.push(policyRows);

  const addForm = h('form', { class: 'cd-card cd-form' });
  const channel = h('select', { class: 'input', id: `cd-channel-${caseId}`, name: 'channel', required: true },
    h('option', { value: 'email' }, 'Email'),
    h('option', { value: 'sms' }, 'SMS'),
  );
  const destination = h('input', { class: 'input input-wide', id: `cd-destination-${caseId}`, name: 'destination', required: true, autocomplete: 'off', maxlength: '64', 'aria-describedby': `cd-destination-help-${caseId}` });
  const destinationHint = h('span', { class: 'hint', id: `cd-destination-help-${caseId}` }, 'Synthetic addresses only: email synthetic-[a-z0-9-]{1,32}@example.invalid or SMS +15005550001 through +15005550009.');
  const addError = h('p', { class: 'cd-inline-error', role: 'alert', hidden: true });
  const addStatus = h('p', { class: 'cd-inline-status', role: 'status', 'aria-live': 'polite' });
  addForm.append(
    h('h3', {}, 'Add a synthetic contact'),
    h('div', { class: 'cd-form-grid' },
      h('div', { class: 'field' }, h('label', { for: channel.id }, 'Contact method'), channel),
      h('div', { class: 'field' }, h('label', { for: destination.id }, 'Synthetic destination'), destination, destinationHint),
    ),
    h('p', { class: 'section-note' }, 'A newly added contact is pending. Verify identity, the destination, and consent before it can be used. Replacing a contact means withdrawing it, then adding a new one; destinations cannot be edited.'),
    addError,
    h('div', { class: 'button-row' }, h('button', { class: 'button button-secondary', type: 'submit' }, 'Add pending contact')),
    addStatus,
  );
  addForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    addError.hidden = true;
    const chosenChannel = channel.value;
    const rawDestination = destination.value.trim();
    const valid = chosenChannel === 'email'
      ? /^synthetic-[a-z0-9-]{1,32}@example\.invalid$/.test(rawDestination)
      : /^\+1500555000[1-9]$/.test(rawDestination);
    if (!valid) {
      addError.textContent = chosenChannel === 'email'
        ? 'Use exactly this synthetic email format: synthetic-[a-z0-9-]{1,32}@example.invalid.'
        : 'Use one of the synthetic SMS numbers +15005550001 through +15005550009.';
      addError.hidden = false;
      destination.focus();
      return;
    }
    const submit = addForm.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await api(pathFor(caseId, '/destinations'), { method: 'POST', body: { channel: chosenChannel, destination: rawDestination, syntheticConfirmed: true } });
      destination.value = '';
      addStatus.textContent = 'Synthetic contact added as pending. No message was sent.';
      await load();
    } catch (error) {
      addError.textContent = apiMessage(error);
      addError.hidden = false;
      submit.disabled = false;
    }
  });
  sectionBody.push(addForm);

  const destinationsHeading = h('h3', {}, 'Saved contacts');
  const destinationList = h('div', { class: 'cd-record-list', 'aria-label': 'Saved synthetic contacts' });
  if (!Array.isArray(data.destinations) || data.destinations.length === 0) {
    destinationList.append(h('div', { class: 'cd-empty' }, h('strong', {}, 'No synthetic contacts yet'), h('span', {}, 'Add a constrained synthetic email or SMS destination above.')));
  } else {
    for (const item of data.destinations) destinationList.append(destinationCard(item));
  }
  sectionBody.push(destinationsHeading, destinationList);

  const sendCard = buildSendCard(data, caseId, load);
  sectionBody.push(sendCard);

  const historyHeading = h('h3', {}, 'Delivery history');
  const history = h('div', { class: 'cd-history', 'aria-label': 'Synthetic delivery history' });
  if (!Array.isArray(data.deliveries) || data.deliveries.length === 0) {
    history.append(h('div', { class: 'cd-empty' }, h('strong', {}, 'No simulated sends'), h('span', {}, 'Confirmed simulations will appear here with masked destinations and credential status.')));
  } else {
    for (const delivery of data.deliveries) history.append(deliveryCard(delivery));
  }
  sectionBody.push(historyHeading, history);

  if (data.canConfigure) sectionBody.push(policyEditor(policy, load, caseId));
  section.replaceChildren(...sectionBody);

  function destinationCard(item) {
    const statusText = item.status ?? 'unknown';
    const statusTone = statusText === 'verified' ? 'cd-chip-good' : statusText === 'pending' ? 'cd-chip-pending' : 'cd-chip-muted';
    const card = h('article', { class: 'cd-record' },
      h('div', { class: 'cd-record-main' },
        h('div', { class: 'cd-record-title' }, h('strong', {}, item.maskedDestination ?? 'Masked destination unavailable'), statusChip(statusText, statusTone)),
        h('p', { class: 'section-note' }, `${String(item.channel ?? 'contact').toUpperCase()} · Added contact`),
        h('p', { class: 'cd-meta' }, `Verified ${safeDate(item.verifiedAt)} · Consent ${safeDate(item.consentAt)}`),
      ),
    );
    if (statusText === 'pending') {
      const verify = verifyForm(item.id);
      card.append(verify);
    }
    if (statusText === 'verified' || statusText === 'pending') {
      const withdrawCheckId = `cd-withdraw-check-${caseId}-${item.id}`;
      const withdrawCheck = h('input', { type: 'checkbox', id: withdrawCheckId });
      const withdrawMessage = h('p', { class: 'cd-inline-status', role: 'status', 'aria-live': 'polite' });
      const withdrawError = h('p', { class: 'cd-inline-error', role: 'alert', hidden: true });
      const withdrawButton = h('button', { type: 'button', class: 'button button-secondary', disabled: true, onclick: async () => {
        withdrawButton.disabled = true;
        withdrawError.hidden = true;
        try {
          await api(pathFor(caseId, `/destinations/${encodeURIComponent(item.id)}/withdraw`), { method: 'POST', body: {} });
          withdrawMessage.textContent = 'Contact withdrawn. Relevant access has been revoked.';
          await load();
        } catch (error) {
          withdrawError.textContent = apiMessage(error);
          withdrawError.hidden = false;
          withdrawButton.disabled = !withdrawCheck.checked;
        }
      } }, 'Withdraw contact and revoke access');
      withdrawCheck.addEventListener('change', () => { withdrawButton.disabled = !withdrawCheck.checked; });
      card.append(
        h('div', { class: 'cd-verify' },
          h('label', { class: 'check', for: withdrawCheckId }, withdrawCheck, statusText === 'verified' ? 'I understand withdrawing this contact also revokes its relevant access.' : 'I understand this pending contact will be removed from future code delivery.'),
          h('div', { class: 'button-row' }, withdrawButton),
          withdrawError, withdrawMessage,
        ),
      );
    }
    return card;
  }

  function verifyForm(destinationId) {
    const form = h('form', { class: 'cd-verify' });
    const prefix = `cd-verify-${caseId}-${destinationId}`;
    const identity = h('input', { type: 'checkbox', id: `${prefix}-identity`, required: true });
    const verifiedDestination = h('input', { type: 'checkbox', id: `${prefix}-destination`, required: true });
    const consent = h('input', { type: 'checkbox', id: `${prefix}-consent`, required: true });
    const error = h('p', { class: 'cd-inline-error', role: 'alert', hidden: true });
    form.append(
      h('p', { class: 'cd-verify-title' }, 'Verify before use'),
      h('label', { class: 'check', for: identity.id }, identity, 'I verified the applicant’s identity using the agency process.'),
      h('label', { class: 'check', for: verifiedDestination.id }, verifiedDestination, 'I verified that the applicant controls this destination.'),
      h('label', { class: 'check', for: consent.id }, consent, 'The applicant gave consent to use this contact for code delivery.'),
      error,
      h('div', { class: 'button-row' }, h('button', { class: 'button button-secondary', type: 'submit' }, 'Verify contact')),
    );
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      error.hidden = true;
      const submit = form.querySelector('[type="submit"]');
      submit.disabled = true;
      try {
        await api(pathFor(caseId, `/destinations/${encodeURIComponent(destinationId)}/verify`), {
          method: 'POST',
          body: { identityVerified: identity.checked, destinationVerified: verifiedDestination.checked, consentGranted: consent.checked, consentVersion: CONSENT_VERSION },
        });
        await load();
      } catch (requestError) {
        error.textContent = apiMessage(requestError);
        error.hidden = false;
        submit.disabled = false;
      }
    });
    return form;
  }
}

function buildSendCard(data, caseId, load) {
  const verified = (data.destinations ?? []).filter((item) => item.status === 'verified');
  const card = h('section', { class: 'cd-card cd-send', 'aria-labelledby': `cd-send-title-${caseId}` },
    h('h3', { id: `cd-send-title-${caseId}` }, 'Simulate code delivery'),
    h('p', { class: 'section-note' }, `A send issues a new ${data.policy?.codeLifetimeMinutes ?? '—'}-minute code and records a synthetic dispatch result. Earlier codes and applicant sessions are cancelled. The response never contains the plaintext code; no message is sent.`),
  );
  const unresolved = pendingSends.get(String(caseId));
  if (!data.canSend && unresolved) {
    const message = h('p', { class: 'cd-inline-error', role: 'alert' }, 'A previous operation has an unknown network outcome. Retry this same request only to retrieve its status; a new send is unavailable until the operation is resolved.');
    const result = h('p', { class: 'cd-inline-status', role: 'status', 'aria-live': 'polite' });
    const retry = h('button', { type: 'button', class: 'button button-secondary', onclick: async () => {
      retry.disabled = true;
      try {
        const response = await api(pathFor(caseId, '/send'), { method: 'POST', body: unresolved });
        pendingSends.delete(String(caseId));
        result.textContent = `${DELIVERY_STATES[response?.status] ?? 'Simulation recorded'}. Credential status: ${CREDENTIAL_STATES[response?.credentialStatus] ?? 'Not available'}.`;
        await load();
      } catch (error) {
        if (!uncertainError(error)) pendingSends.delete(String(caseId));
        message.textContent = uncertainError(error)
          ? 'Connection is still unavailable. Retry will use the same operation key and payload.'
          : `${apiMessage(error)} The server returned a definitive response; review status before another send.`;
        retry.disabled = false;
      }
    } }, 'Retry original operation safely');
    card.append(message, h('div', { class: 'button-row' }, retry), result);
    return card;
  }
  if (!data.canSend) {
    card.append(h('div', { class: 'message message-info' }, h('strong', {}, 'Sending is not available for this account'), h('p', {}, 'Your current role or policy does not allow this action.')));
    return card;
  }
  if (verified.length === 0) {
    card.append(h('div', { class: 'cd-empty' }, h('strong', {}, 'Verify a contact first'), h('span', {}, 'Only verified, consented synthetic contacts can be selected.')));
    return card;
  }
  const select = h('select', { class: 'input input-wide', id: `cd-send-destination-${caseId}`, required: true },
    ...verified.map((item) => h('option', { value: item.id }, `${item.maskedDestination ?? 'Masked destination'} · ${String(item.channel ?? '').toUpperCase()}`)),
  );
  const scenario = h('select', { class: 'input input-wide', id: `cd-send-scenario-${caseId}`, required: true },
    h('option', { value: 'delivered' }, 'Simulate delivered'),
    h('option', { value: 'failure' }, 'Simulate failure'),
    h('option', { value: 'timeout' }, 'Simulate timeout / unknown'),
  );
  const confirmId = `cd-send-confirm-${caseId}`;
  const confirm = h('input', { type: 'checkbox', id: confirmId, required: true });
  const sendError = h('p', { class: 'cd-inline-error', role: 'alert', hidden: true });
  const sendStatus = h('p', { class: 'cd-inline-status', role: 'status', 'aria-live': 'polite' });
  const retryButton = h('button', { type: 'button', class: 'button button-secondary', hidden: true });
  const sendButton = h('button', { type: 'submit', class: 'button' }, 'Send synthetic code');
  const form = h('form', { class: 'cd-form' },
    h('div', { class: 'cd-form-grid' },
      h('div', { class: 'field' }, h('label', { for: select.id }, 'Verified destination'), select),
      h('div', { class: 'field' }, h('label', { for: scenario.id }, 'Simulation result'), scenario),
    ),
    h('label', { class: 'check', for: confirmId }, confirm, 'I verified the synthetic applicant’s identity and confirm the selected verified destination and code-delivery consent. No real message will be sent.'),
    h('p', { class: 'cd-policy-note' }, `Current revision: ${data.policy?.revision ?? 'unavailable'}. Confirm a fresh send after any policy change or refresh.`),
    sendError,
    h('div', { class: 'button-row' }, sendButton, retryButton),
    sendStatus,
  );
  let retryPayload = pendingSends.get(String(caseId)) ?? null;
  let busy = false;
  const setBusy = (value) => {
    busy = value;
    sendButton.disabled = value;
    retryButton.disabled = value;
  };
  const execute = async (payload, isRetry) => {
    if (busy) return;
    setBusy(true);
    sendError.hidden = true;
    sendStatus.textContent = isRetry ? 'Checking the original operation using the same request key…' : 'Submitting the synthetic simulation…';
    try {
      const result = await api(pathFor(caseId, '/send'), { method: 'POST', body: payload });
      pendingSends.delete(String(caseId));
      retryPayload = null;
      retryButton.hidden = true;
      confirm.checked = false;
      sendStatus.textContent = `${DELIVERY_STATES[result?.status] ?? 'Simulation recorded'}. Credential status: ${CREDENTIAL_STATES[result?.credentialStatus] ?? 'Not available'}. Refreshing delivery history.`;
      await load();
    } catch (error) {
      if (uncertainError(error)) {
        pendingSends.set(String(caseId), payload);
        retryPayload = payload;
        sendError.textContent = 'The connection was interrupted. The outcome may already exist. Do not start a new send; retry only to retrieve this operation’s status with its original key and payload.';
        sendError.hidden = false;
        retryButton.textContent = 'Retry original operation safely';
        retryButton.hidden = false;
        sendStatus.textContent = 'Outcome not confirmed.';
      } else {
        pendingSends.delete(String(caseId));
        retryPayload = null;
        retryButton.hidden = true;
        sendError.textContent = apiMessage(error);
        sendError.hidden = false;
        sendStatus.textContent = 'The server returned a definitive response. Review status and limits before starting another send.';
      }
    } finally {
      setBusy(false);
      sendButton.disabled = !confirm.checked;
      if (retryButton.hidden) retryButton.disabled = true;
    }
  };
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!confirm.checked) return;
    if (retryPayload) {
      sendError.textContent = 'An earlier operation has an unknown network outcome. Use the safe retry to retrieve its status before starting anything new.';
      sendError.hidden = false;
      return;
    }
    const payload = {
      destinationId: select.value,
      idempotencyKey: crypto.randomUUID(),
      confirmed: true,
      scenario: scenario.value,
      policyRevision: data.policy?.revision,
    };
    pendingSends.set(String(caseId), payload);
    retryPayload = payload;
    execute(payload, false);
  });
  confirm.addEventListener('change', () => { if (!retryPayload) sendButton.disabled = !confirm.checked; });
  retryButton.addEventListener('click', () => {
    if (retryPayload) execute(retryPayload, true);
  });
  if (retryPayload) {
    sendButton.disabled = true;
    retryButton.textContent = 'Retry original operation safely';
    retryButton.hidden = false;
    sendError.textContent = 'A previous send operation has not been confirmed. Safely retry the same operation to retrieve its status; do not make a new request.';
    sendError.hidden = false;
    sendStatus.textContent = 'Outcome not confirmed.';
  } else {
    sendButton.disabled = true;
    retryButton.disabled = true;
  }
  card.append(form);
  return card;
}

function deliveryCard(item) {
  const deliveryStatus = DELIVERY_STATES[item.status] ?? 'Status unavailable';
  const credentialStatus = CREDENTIAL_STATES[item.credentialStatus] ?? 'Status unavailable';
  return h('article', { class: 'cd-history-row' },
    h('div', { class: 'cd-record-title' }, h('strong', {}, item.maskedDestination ?? 'Masked destination unavailable'), statusChip(deliveryStatus, item.status === 'simulated_delivered' ? 'cd-chip-good' : item.status === 'unknown' ? 'cd-chip-pending' : 'cd-chip-muted')),
    h('div', { class: 'cd-history-meta' },
      h('span', {}, `${String(item.channel ?? 'contact').toUpperCase()} · ${safeDate(item.createdAt)}`),
      h('span', {}, `Code: ${credentialStatus}${item.expiresAt ? ` · Expires ${safeDate(item.expiresAt)}` : ''}`),
      h('span', {}, `Policy revision ${item.policyRevision ?? 'unavailable'}`),
    ),
    item.reason ? h('p', { class: 'cd-reason' }, normalizeReason(item.reason)) : null,
    item.status === 'unknown' ? h('p', { class: 'cd-reason' }, 'Unknown is not retried automatically. Refresh status. If the credential needs replacement, use an explicit new send only after reviewing policy limits; withdrawing the contact also revokes relevant access.') : null,
  );
}

function policyEditor(policy, load, caseId) {
  const allowedChannels = (policy.channels ?? []).filter((item) => CHANNELS.includes(item));
  const allowedRoles = (policy.allowedRoles ?? []).filter((item) => ROLES.includes(item));
  const form = h('form', { class: 'cd-card cd-policy-form' }, h('h3', {}, 'Synthetic delivery policy'), h('p', { class: 'section-note' }, 'Administrator settings affect future actions. After saving, refresh statuses and review the new policy revision before confirming another send.'));
  const inputField = (key, label, min, max, type = 'number') => {
    const input = h('input', { class: 'input', type, id: `cd-policy-${key}-${caseId}`, name: key, value: policy[key] ?? '', min: type === 'number' ? min : undefined, max: type === 'number' ? max : undefined, required: true, ...(type === 'number' ? { step: '1' } : { maxlength: '80' }) });
    return h('div', { class: 'field' }, h('label', { for: input.id }, label), input);
  };
  const enabled = h('input', { type: 'checkbox', id: `cd-policy-enabled-${caseId}`, name: 'enabled', checked: Boolean(policy.enabled) });
  const channelChecks = CHANNELS.map((value) => {
    const id = `cd-policy-channel-${value}-${caseId}`;
    return h('label', { class: 'check', for: id }, h('input', { type: 'checkbox', id, name: 'channels', value, checked: allowedChannels.includes(value) }), value.toUpperCase());
  });
  const roleChecks = ROLES.map((value) => {
    const id = `cd-policy-role-${value}-${caseId}`;
    return h('label', { class: 'check', for: id }, h('input', { type: 'checkbox', id, name: 'allowedRoles', value, checked: allowedRoles.includes(value) }), value);
  });
  const error = h('p', { class: 'cd-inline-error', role: 'alert', hidden: true });
  const status = h('p', { class: 'cd-inline-status', role: 'status', 'aria-live': 'polite' });
  form.append(
    h('label', { class: 'check', for: enabled.id }, enabled, 'Enable synthetic delivery'),
    inputField('senderLabel', 'Sender label', null, null, 'text'),
    h('fieldset', { class: 'cd-option-set' }, h('legend', {}, 'Allowed channels'), ...channelChecks),
    h('fieldset', { class: 'cd-option-set' }, h('legend', {}, 'Allowed roles'), ...roleChecks),
    h('div', { class: 'cd-form-grid' },
      inputField('cooldownSeconds', 'Cooldown (1–3600 seconds)', 1, 3600),
      inputField('caseLimit', 'Case limit (1–10 per 15 minutes)', 1, 10),
      inputField('staffLimit', 'Staff limit (1–100 per 15 minutes)', 1, 100),
      inputField('agencyLimit', 'Agency limit (1–500 per 15 minutes)', 1, 500),
      inputField('retentionDays', 'Synthetic contact lifetime (1–30 days)', 1, 30),
      inputField('codeLifetimeMinutes', 'Code lifetime (1–10 minutes)', 1, 10),
    ),
    error,
    h('div', { class: 'button-row' }, h('button', { type: 'submit', class: 'button button-secondary' }, 'Save policy')),
    status,
  );
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.hidden = true;
    const formData = new FormData(form);
    const limits = { cooldownSeconds: [1, 3600], caseLimit: [1, 10], staffLimit: [1, 100], agencyLimit: [1, 500], retentionDays: [1, 30], codeLifetimeMinutes: [1, 10] };
    const patch = { enabled: enabled.checked, senderLabel: String(formData.get('senderLabel') ?? '').trim(), channels: formData.getAll('channels'), allowedRoles: formData.getAll('allowedRoles') };
    for (const [key, [min, max]] of Object.entries(limits)) {
      const value = Number(formData.get(key));
      if (!Number.isInteger(value) || value < min || value > max) {
        error.textContent = `${key} must be a whole number from ${min} to ${max}.`;
        error.hidden = false;
        form.querySelector(`[name="${key}"]`).focus();
        return;
      }
      patch[key] = value;
    }
    if (!patch.senderLabel || patch.channels.some((item) => !CHANNELS.includes(item)) || patch.allowedRoles.some((item) => !ROLES.includes(item))) {
      error.textContent = 'Enter a sender label and choose only supported channels and roles.';
      error.hidden = false;
      return;
    }
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await api('/api/code-delivery/policy', { method: 'PUT', body: patch });
      status.textContent = 'Policy saved. Refreshing current settings. Review the new revision and make a fresh send confirmation.';
      await load();
    } catch (requestError) {
      error.textContent = apiMessage(requestError);
      error.hidden = false;
      submit.disabled = false;
    }
  });
  return form;
}

function apiMessage(error) {
  if (error instanceof ApiError) return error.message;
  return 'The request could not be completed. Refresh statuses before trying again.';
}

function uncertainError(error) {
  return !(error instanceof ApiError) || error.status === 0 || error.status >= 500;
}

export function codeDeliverySection(caseId) {
  const section = h('section', { class: 'section code-delivery', 'aria-labelledby': `code-delivery-${caseId}-heading` });
  const loading = h('div', { class: 'cd-loading', role: 'status', 'aria-live': 'polite' },
    h('span', { class: 'cd-skeleton cd-skeleton-heading', 'aria-hidden': 'true' }),
    h('span', { class: 'cd-skeleton', 'aria-hidden': 'true' }),
    h('span', { class: 'cd-skeleton cd-skeleton-short', 'aria-hidden': 'true' }),
    h('span', {}, 'Loading synthetic delivery settings…'),
  );
  section.append(loading);
  load();

  async function load() {
    section.setAttribute('aria-busy', 'true');
    try {
      const data = await api(pathFor(caseId));
      buildSectionContents(section, caseId, data ?? {}, load);
    } catch (error) {
      const retry = h('button', { type: 'button', class: 'button button-secondary', onclick: () => load() }, 'Retry loading');
      section.replaceChildren(
        h('h2', { id: `code-delivery-${caseId}-heading` }, 'Applicant code delivery'),
        h('div', { class: 'message message-error', role: 'alert' }, h('strong', {}, 'Could not load delivery settings'), h('p', {}, apiMessage(error))),
        retry,
      );
    } finally {
      section.removeAttribute('aria-busy');
    }
  }

  return section;
}

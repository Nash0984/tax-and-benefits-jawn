// The consent screen. A person signs in with an access code a staff member gave them, then chooses which organizations may
// send the state their hours or an exemption, and for how long. They can stop sharing at any time.
import { h, api, applyAgencyBranding, helpContactText } from './shared.js';

const app = document.getElementById('app');
const signOutButton = document.getElementById('sign-out');
const MONTHS_CHOICES = [['3', '3 months'], ['6', '6 months'], ['12', '1 year']];

const field = (id, label, input, hint) => h('div', { class: 'field' }, h('label', { for: id }, label), input, hint ? h('span', { class: 'hint' }, hint) : null);
const note = (kind, title, text) => h('div', { class: `message message-${kind}`, role: kind === 'error' ? 'alert' : 'status' }, h('strong', {}, title), text ? h('p', {}, text) : null);
const day = (iso) => new Date(`${String(iso).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

// Three and six months are worked out here. One year is the longest allowed, so the server picks that date itself.
function endDateFor(months) {
  if (months === '12') return undefined;
  const date = new Date();
  date.setUTCMonth(date.getUTCMonth() + Number(months));
  return date.toISOString().slice(0, 10);
}

function signInView() {
  signOutButton.hidden = true;
  const out = h('div', { 'aria-live': 'polite' });
  const personId = h('input', { class: 'input input-wide', id: 'person-id', type: 'text', autocomplete: 'off', required: true });
  const code = h('input', { class: 'input input-wide', id: 'code', type: 'text', autocomplete: 'one-time-code', autocapitalize: 'characters', required: true, placeholder: 'ABCD-EFGH-JKLM' });
  const form = h('form', {}, field('person-id', 'Your person ID', personId, 'The ID on your notice from the agency.'),
    field('code', 'Your access code', code, 'A staff member gives you this code. It works once and ends after 24 hours.'),
    h('div', { class: 'button-row' }, h('button', { class: 'button', type: 'submit' }, 'Continue')), out);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      await api('/api/person/signin', { method: 'POST', body: { personId: personId.value, code: code.value } });
      await showConsents();
    } catch (error) {
      code.value = '';
      out.replaceChildren(note('error', 'Could not sign in', error.message));
    }
  });
  app.replaceChildren(h('h1', {}, 'Who can send your information'),
    h('p', { class: 'section-note' }, 'Sign in to choose which organizations may send the state your work hours or an exemption. Nobody can send anything about you until you say yes here.'),
    form);
}

function consentRow(consent, refresh) {
  const out = h('div', { 'aria-live': 'polite' });
  const status = new Map([['active', ['chip-done', 'Sharing']], ['ending_soon', ['chip-check', 'Ends soon']], ['expired', ['chip-hold', 'Ended']], ['revoked', ['chip-hold', 'Stopped']]]).get(consent.status);
  const live = consent.status === 'active' || consent.status === 'ending_soon';
  const action = h('button', { type: 'button', class: live ? 'button button-secondary' : 'button button-link' }, live ? 'Stop sharing' : 'Share again');
  action.addEventListener('click', async () => {
    try {
      if (live) await api('/api/person/consents/revoke', { method: 'POST', body: { partnerId: consent.partnerId } });
      else await api('/api/person/consents', { method: 'POST', body: { partnerId: consent.partnerId } });
      await refresh();
    } catch (error) {
      out.replaceChildren(note('error', 'Not saved', error.message));
    }
  });
  const referenceStatus = h('span', { class: 'section-note', role: 'status', 'aria-live': 'polite' });
  const handoffOutput = h('div', { 'aria-live': 'polite' });
  const copyReference = h('button', { type: 'button', class: 'button button-secondary' }, 'Copy consent reference');
  copyReference.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(consent.consentReference);
      referenceStatus.textContent = 'Reference copied. Share it with this organization once; connected submissions can reuse it.';
    } catch {
      referenceStatus.textContent = `Copy is unavailable. Your consent reference is ${consent.consentReference}.`;
    }
  });
  const copyHandoff = h('button', { type: 'button', class: 'button button-secondary' }, 'Copy state ID handoff for partner');
  copyHandoff.addEventListener('click', async () => {
    copyHandoff.disabled = true;
    try {
      const packet = await api(`/api/person/consents/${encodeURIComponent(consent.partnerId)}/handoff`);
      const packetJson = JSON.stringify(packet, null, 2);
      const copied = await navigator.clipboard?.writeText(packetJson).then(() => true, () => false);
      handoffOutput.replaceChildren(
        h('p', { class: 'hint', role: 'status' }, copied
          ? 'Handoff packet copied. Share it with this organization so they can enter your state ID and consent reference.'
          : 'Copy is unavailable. Share the handoff packet below with this organization.'),
        h('pre', { class: 'code-block' }, packetJson),
      );
    } catch (error) {
      handoffOutput.replaceChildren(note('error', 'Could not create handoff packet', error.message));
    } finally {
      copyHandoff.disabled = false;
    }
  });
  const reference = live ? h('div', { class: 'field' },
    h('strong', {}, 'Consent reference'),
    h('code', {}, consent.consentReference),
    h('p', { class: 'hint' }, 'This identifies your active grant. It does not authorize a partner on its own; the partner must still be approved and sign each submission.'),
    h('div', { class: 'button-row' }, copyReference, copyHandoff), referenceStatus, handoffOutput) : null;
  return h('li', {}, h('span', {}, h('strong', {}, consent.partnerName), ' ', h('span', { class: `chip ${status[0]}` }, status[1]),
    h('br'), h('span', { class: 'section-note' }, consent.status === 'revoked' ? `You stopped sharing on ${day(consent.revokedAt)}.` : live ? `Until ${day(consent.expiresAt)}.` : `Ended ${day(consent.expiresAt)}.`)),
    reference, action, out);
}

function shareForm(partners, consents, refresh) {
  const sharing = new Set(consents.filter((c) => c.status === 'active' || c.status === 'ending_soon').map((c) => c.partnerId));
  const choices = partners.filter((partner) => !sharing.has(partner.id));
  if (choices.length === 0) return h('p', { class: 'section-note' }, 'There is no other organization to choose.');
  const out = h('div', { 'aria-live': 'polite' });
  const partner = h('select', { class: 'input input-wide', id: 'partner' }, choices.map((p) => {
    const contactDetail = [p.address, p.pointOfContact?.phone, p.pointOfContact?.email].filter(Boolean).join(', ');
    return h('option', { value: p.id }, contactDetail ? `${p.name} (${contactDetail})` : p.name);
  }));
  const length = h('select', { class: 'input', id: 'length' }, MONTHS_CHOICES.map(([value, label]) => h('option', { value: value, selected: value === '6' }, label)));
  const form = h('form', {}, field('partner', 'Organization', partner), field('length', 'For how long', length, 'You can stop sooner at any time.'),
    h('div', { class: 'button-row' }, h('button', { class: 'button', type: 'submit' }, 'Yes, let them send my information')), out);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      await api('/api/person/consents', { method: 'POST', body: { partnerId: partner.value, expiresOn: endDateFor(length.value) } });
      await refresh();
    } catch (error) {
      out.replaceChildren(note('error', 'Not saved', error.message));
    }
  });
  return form;
}

async function showConsents() {
  signOutButton.hidden = false;
  const view = await api('/api/person/consents');
  const refresh = showConsents;
  app.replaceChildren(h('h1', {}, 'Who can send your information'),
    h('p', { class: 'section-note' }, `Person ID ${view.personId}.`),
    note('info', 'What an organization can send', 'The agency decides what each organization may submit under its program and jurisdiction rules. Agency staff review submissions before they can affect a case; the organization does not decide eligibility. You can stop sharing at any time.'),
    h('h2', {}, 'Your choices'),
    view.consents.length === 0 ? h('p', { class: 'section-note' }, 'You have not said yes to any organization yet.') : h('ul', { class: 'file-list' }, view.consents.map((consent) => consentRow(consent, refresh))),
    h('h2', {}, 'Share with another organization'),
    shareForm(view.partners, view.consents, refresh),
    h('p', { class: 'footnote' }, 'For your safety this page signs you out after 15 minutes without a click.'));
}

signOutButton.addEventListener('click', async () => {
  try {
    await api('/api/person/signout', { method: 'POST', body: {} });
  } catch (error) {
    app.replaceChildren(h('h1', {}, 'Sign-out could not be confirmed'),
      note('error', 'Keep this device private', `${error.message} Retry Sign out before giving the device to another person.`));
    return;
  }
  signInView();
});

async function start() {
try {
const session = await api('/api/person/session');
applyAgencyBranding(session, { pageLabel: 'Consent' });
document.getElementById('help-line').textContent = helpContactText(session.helpPhone);
if (session.person) await showConsents().catch(() => signInView());
else signInView();
} catch (error) {
  app.replaceChildren(h('h1', {}, 'Consent choices unavailable'), note('error', 'Could not load this agency', error.message),
    h('button', { type: 'button', class: 'button button-secondary', onclick: start }, 'Retry'),
    h('p', {}, h('a', { href: '/' }, 'Choose an agency or ask for a new access code')));
}
}
start();

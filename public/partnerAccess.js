import { api, h, formatDateTime } from './shared.js';
import { partnerMemberManagement } from './partnerMembers.js';
import { partnerKeyManagement } from './partnerKeys.js';

const field = (id, label, control, hint) => h('div', { class: 'field' },
  h('label', { for: id }, label), control, hint ? h('span', { class: 'hint' }, hint) : null);

export function consentAccessEntry() {
  const output = h('div', { role: 'status', 'aria-live': 'polite' });
  const person = h('input', { id: 'consent-access-person', class: 'input', required: true,
    pattern: '[A-Za-z0-9-]{3,64}', maxlength: '64', autocomplete: 'off' });
  const verified = h('input', { id: 'consent-access-verified', type: 'checkbox', required: true });
  const submit = h('button', { type: 'submit', class: 'button' }, 'Issue private consent code');
  const form = h('form', { onsubmit: async (event) => {
    event.preventDefault();
    submit.disabled = true;
    output.textContent = 'Issuing a new one-time code…';
    try {
      const result = await api(`/api/admin/people/${encodeURIComponent(person.value)}/access-code`, { method: 'POST', body: {} });
      verified.checked = false;
      output.replaceChildren(h('p', {}, `Person ${result.personId} · code `, h('strong', { id: 'new-consent-code' }, result.code)),
        h('p', {}, `Expires ${formatDateTime(result.expiresAt)}. Replaces earlier unused codes. Give it privately to the verified person, who chooses whether to share.`),
        h('a', { href: '/consent.html' }, 'Open the person’s consent sign-in'),
        h('button', { type: 'button', class: 'button button-secondary', onclick: () => output.replaceChildren() }, 'Dismiss private code'));
    } catch (error) {
      output.replaceChildren(h('p', { role: 'alert' }, error.message));
    } finally { submit.disabled = false; }
  } },
  field('consent-access-person', 'Person ID for consent access', person, 'Use the agency’s verified person ID, not an application number or diagnosis.'),
  h('label', { class: 'check', for: 'consent-access-verified' }, verified, 'I verified this person’s identity under the agency’s process.'),
  submit, output);
  return h('details', { class: 'disclosure' }, h('summary', {}, 'Help a person manage partner consent'),
    h('div', { class: 'disclosure-body' },
      h('p', {}, 'Start here before a partner sends evidence. A code grants access to consent choices; it does not grant consent or decide benefits.'),
      form));
}

export function partnerAdministration() {
  const content = h('div', { class: 'disclosure-body' });
  const root = h('details', { class: 'disclosure', id: 'partner-administration' },
    h('summary', {}, 'Register or suspend community partners'), content);
  let loaded = false;
  root.addEventListener('toggle', () => { if (root.open && !loaded) load(); });

  async function load() {
    content.setAttribute('aria-busy', 'true');
    content.replaceChildren(h('p', { role: 'status' }, 'Loading partner access…'));
    try {
      const data = await api('/api/admin/partners');
      const status = h('div', { role: 'status', 'aria-live': 'polite' });
      const id = h('input', { class: 'input', id: 'register-partner-id', required: true, pattern: '[A-Za-z0-9-]{3,64}', maxlength: '64' });
      const name = h('input', { class: 'input', id: 'register-partner-name', required: true, maxlength: '200' });
      const type = h('select', { class: 'input', id: 'register-partner-type', required: true },
        h('option', { value: '' }, 'Choose verified organization type'),
        ...data.partnerTypes.map((value) => h('option', { value }, value.replaceAll('_', ' '))));
      const key = h('textarea', { class: 'input input-wide', id: 'register-partner-key', required: true, maxlength: '10000', rows: '4', spellcheck: 'false' });
      const address = h('input', { class: 'input input-wide', id: 'partner-address', maxlength: '300', autocomplete: 'street-address' });
      const contactName = h('input', { class: 'input', id: 'partner-contact-name', maxlength: '120', autocomplete: 'name' });
      const contactEmail = h('input', { class: 'input', id: 'partner-contact-email', type: 'email', maxlength: '200', autocomplete: 'email' });
      const contactPhone = h('input', { class: 'input', id: 'partner-contact-phone', type: 'tel', maxlength: '32', autocomplete: 'tel' });
      const attested = h('input', { type: 'checkbox', id: 'register-partner-verified', required: true });
      const save = h('button', { type: 'submit', class: 'button' }, 'Register verified partner');
      const form = h('form', { onsubmit: async (event) => {
        event.preventDefault();
        if (key.value.includes('PRIVATE KEY')) {
          status.replaceChildren(h('p', { role: 'alert' }, 'Do not send a private key. Use only the organization’s public PEM key.'));
          key.value = ''; key.focus(); return;
        }
        save.disabled = true;
        status.textContent = 'Registering partner…';
        try {
          await api('/api/admin/partners', {
            method: 'POST',
            body: {
              id: id.value,
              name: name.value,
              partnerType: type.value,
              publicKeyPem: key.value,
              address: address.value,
              contactName: contactName.value,
              contactEmail: contactEmail.value,
              contactPhone: contactPhone.value,
            },
          });
          form.reset();
          await load();
          content.prepend(h('p', { role: 'status', class: 'message message-success' }, 'Partner registered. The person must give consent before evidence can be submitted. Staff review is still required.'));
        } catch (error) { status.replaceChildren(h('p', { role: 'alert' }, error.message)); }
        finally { save.disabled = false; }
      } }, h('h3', {}, 'Register an organization'),
      field('register-partner-id', 'Partner ID', id), field('register-partner-name', 'Organization name', name),
      field('register-partner-type', 'Verified partner type', type),
      field('partner-address', 'Street address (optional)', address, 'Supports CMS 91 FR 33400 organization confirmation.'),
      field('partner-contact-name', 'Point of contact name (optional)', contactName),
      field('partner-contact-email', 'Point of contact email (optional)', contactEmail),
      field('partner-contact-phone', 'Point of contact phone (optional)', contactPhone),
      field('register-partner-key', 'Ed25519 public key in PEM format', key, 'Ask the organization for its public key. Its private signing key must stay with the organization.'),
      h('label', { class: 'check', for: 'register-partner-verified' }, attested, 'I verified this organization’s identity, authority and public-key ownership under agency procedures.'),
      save, status);
      const list = h('ul', { class: 'file-list' });
      for (const partner of data.partners) {
        const output = h('span', { role: 'status' });
        const change = h('button', { type: 'button', class: 'button button-secondary', onclick: async () => {
          const next = partner.status === 'approved' ? 'suspended' : 'approved';
          if (!window.confirm(`${next === 'suspended' ? 'Suspend' : 'Restore'} ${partner.name}? Signed records and consent will be rechecked under current partner status.`)) return;
          change.disabled = true;
          try {
            await api(`/api/admin/partners/${partner.id}/status`, { method: 'POST', body: { status: next } });
            await load();
          } catch (error) { output.textContent = error.message; change.disabled = false; }
        } }, partner.status === 'approved' ? 'Suspend partner' : 'Restore partner');
        const poc = partner.pointOfContact;
        const contactSummary = [
          partner.address ? `Address: ${partner.address}` : null,
          poc ? `Contact: ${[poc.name, poc.email, poc.phone].filter(Boolean).join(', ')}` : null,
        ].filter(Boolean).join(' · ');
        const editAddress = h('input', { class: 'input input-wide', id: `contact-address-${partner.id}`, maxlength: '300', value: partner.address ?? '' });
        const editName = h('input', { class: 'input', id: `contact-name-${partner.id}`, maxlength: '120', value: poc?.name ?? '' });
        const editEmail = h('input', { class: 'input', id: `contact-email-${partner.id}`, type: 'email', maxlength: '200', value: poc?.email ?? '' });
        const editPhone = h('input', { class: 'input', id: `contact-phone-${partner.id}`, type: 'tel', maxlength: '32', value: poc?.phone ?? '' });
        const editStatus = h('div', { role: 'status', 'aria-live': 'polite' });
        const editSave = h('button', { type: 'submit', class: 'button button-secondary' }, 'Save address and contact');
        const contactEditor = h('details', { class: 'disclosure' },
          h('summary', {}, 'Address and contact'),
          h('form', { class: 'disclosure-body', onsubmit: async (event) => {
            event.preventDefault();
            editSave.disabled = true;
            editStatus.textContent = 'Saving contact details…';
            try {
              await api(`/api/admin/partners/${partner.id}/contact`, {
                method: 'PUT',
                body: {
                  address: editAddress.value,
                  contactName: editName.value,
                  contactEmail: editEmail.value,
                  contactPhone: editPhone.value,
                },
              });
              await load();
            } catch (error) {
              editStatus.replaceChildren(h('p', { role: 'alert' }, error.message));
              editSave.disabled = false;
            }
          } },
          field(`contact-address-${partner.id}`, 'Street address', editAddress),
          field(`contact-name-${partner.id}`, 'Point of contact name', editName),
          field(`contact-email-${partner.id}`, 'Point of contact email', editEmail),
          field(`contact-phone-${partner.id}`, 'Point of contact phone', editPhone),
          editSave, editStatus));
        const members = partnerMemberManagement(partner, data.agencyId);
        const partnerKeys = partnerKeyManagement(partner);
        list.append(h('li', {}, h('span', {}, h('strong', {}, partner.name),
          ` · ${partner.id} · ${partner.partnerType.replaceAll('_', ' ')} · ${partner.status}`,
          contactSummary ? h('br') : null,
          contactSummary ? h('span', { class: 'section-note' }, contactSummary) : null),
        change, output, contactEditor, members, partnerKeys));
      }
      content.replaceChildren(h('p', {}, 'Administrator-only agency access. Organization registration is not individual consent, staff approval of evidence, or a benefit determination.'),
        data.partners.length ? list : h('p', { role: 'status' }, 'No partners registered. Verify an organization and register its public key below.'),
        form, h('button', { type: 'button', class: 'button button-secondary', onclick: load }, 'Refresh partner access'));
      loaded = true;
    } catch (error) {
      content.replaceChildren(h('p', { role: 'alert' }, error.message),
        h('button', { type: 'button', class: 'button button-secondary', onclick: load }, 'Retry partner access'));
    } finally { content.setAttribute('aria-busy', 'false'); }
  }
  return root;
}

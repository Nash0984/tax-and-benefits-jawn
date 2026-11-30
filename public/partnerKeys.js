import { api, formatDateTime, h } from './shared.js';

// Staff screen for one partner's signing keys: see them by fingerprint, add a new one before the old one
// is revoked, and revoke a key at once. A revoked key stops signing from that moment and cannot come back.
export function partnerKeyManagement(partner) {
  const content = h('div', { class: 'disclosure-body' });
  const root = h('details', { class: 'disclosure' }, h('summary', {}, `Signing keys for ${partner.name}`), content);
  let loaded = false;
  root.addEventListener('toggle', () => { if (root.open && !loaded) load(); });

  async function load(message = '') {
    content.setAttribute('aria-busy', 'true');
    content.replaceChildren(h('p', { role: 'status' }, 'Loading signing keys…'));
    try {
      const data = await api(`/api/admin/partners/${encodeURIComponent(partner.id)}/keys`);
      const status = h('div', { role: 'status', 'aria-live': 'polite' });
      const list = data.keys.length ? h('ul', { class: 'file-list' }, ...data.keys.map((key) => {
        const output = h('span', { role: 'status' });
        const detail = key.status === 'revoked'
          ? `revoked ${formatDateTime(key.revokedAt)} by ${key.revokedBy}: ${key.revokedReason}`
          : `added ${formatDateTime(key.addedAt)} by ${key.addedBy}`;
        const revoke = key.status === 'active' ? h('button', { type: 'button', class: 'button button-secondary', onclick: async () => {
          const reason = window.prompt(`Why revoke this key for ${partner.name}? The partner cannot sign records with it after this, and it cannot be added back.`);
          if (reason === null) return;
          revoke.disabled = true;
          try {
            await api(`/api/admin/partners/${encodeURIComponent(partner.id)}/keys/${key.id}/revoke`, { method: 'POST', body: { reason } });
            await load('Key revoked.');
          } catch (error) { output.textContent = error.message; revoke.disabled = false; }
        } }, 'Revoke key') : null;
        return h('li', {}, h('span', {}, h('strong', {}, `Key ${key.id} · ${key.status}`), ` · fingerprint ${key.fingerprint.slice(0, 16)}… · ${detail}`), revoke, output);
      })) : h('p', { role: 'status' }, 'This partner has no keys on record. Add one so it can sign records.');

      const pem = h('textarea', { class: 'input input-wide', id: `add-key-${partner.id}`, required: true, maxlength: '10000', rows: '4', spellcheck: 'false' });
      const add = h('button', { type: 'submit', class: 'button' }, 'Add signing key');
      const form = h('form', { onsubmit: async (event) => {
        event.preventDefault();
        if (pem.value.includes('PRIVATE KEY')) {
          status.replaceChildren(h('p', { role: 'alert' }, 'Do not send a private key. Use only the organization’s public PEM key.'));
          pem.value = ''; pem.focus(); return;
        }
        add.disabled = true;
        status.textContent = 'Adding the key…';
        try {
          await api(`/api/admin/partners/${encodeURIComponent(partner.id)}/keys`, { method: 'POST', body: { publicKeyPem: pem.value } });
          await load('Key added. The old key still works until you revoke it.');
        } catch (error) { status.replaceChildren(h('p', { role: 'alert' }, error.message)); add.disabled = false; }
      } },
      h('div', { class: 'field' }, h('label', { for: `add-key-${partner.id}` }, 'New Ed25519 public key in PEM format'), pem,
        h('span', { class: 'hint' }, 'Add the new key first, wait until the partner signs with it, then revoke the old key.')),
      add, status);

      content.replaceChildren(
        message ? h('p', { role: 'status', class: 'message message-success' }, message) : null,
        list, form);
      loaded = true;
    } catch (error) {
      content.replaceChildren(h('p', { role: 'alert' }, error.message),
        h('button', { type: 'button', class: 'button button-secondary', onclick: () => load() }, 'Retry signing keys'));
    } finally { content.setAttribute('aria-busy', 'false'); }
  }
  return root;
}

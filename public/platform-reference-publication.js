import { api, h, wireSignOut } from './shared.js';
import { mountReferencePublication } from './program-reference-publication.js';
import { mountReferencePublishers } from './program-reference-publishers.js';
import { mountReferenceSuggestionQueue } from './program-reference-suggestions.js';

const endpoint = '/api/platform/reviewed-references';
const publication = document.querySelector('#shared-publication');
const signOut = document.querySelector('#sign-out');

async function load() {
  try {
    const session = await api('/api/platform/session');
    if (!session.clerkSignedIn) {
      publication.replaceChildren(h('a', { class: 'button', href: '/sign-in' }, 'Sign in to continue'));
      return;
    }
    signOut.hidden = false;
    const { canManagePublishers } = await api(`${endpoint}/access`);
    mountReferencePublication(publication, endpoint);
    document.querySelector('#shared-review').hidden = false;
    mountReferenceSuggestionQueue(document.querySelector('#shared-review-content'), {
      path: `${endpoint}/suggestions`, title: 'Corrections awaiting platform review',
    });
    if (canManagePublishers) {
      document.querySelector('#shared-publishers').hidden = false;
      mountReferencePublishers(document.querySelector('#shared-publishers-content'), endpoint, true);
    }
  } catch (error) {
    publication.replaceChildren(h('p', { role: 'alert' }, error.message),
      h('button', { type: 'button', class: 'button button-secondary', onclick: load }, 'Retry access check'));
  }
}

wireSignOut(signOut);
load();

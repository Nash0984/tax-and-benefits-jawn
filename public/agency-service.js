import { api, h } from '/shared.js';

const app = document.querySelector('#agency-service-app');
const SERVICE_KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function safeSource(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function sourceLink(value) {
  const href = safeSource(value);
  return href
    ? h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, 'Open official source')
    : h('span', {}, 'No verified source link');
}

function evidenceDates(record) {
  const effective = record.effectiveFrom || record.effectiveTo
    ? `Effective ${record.effectiveFrom || 'date not stated'} to ${record.effectiveTo || 'no end date stated'}`
    : 'Effective dates not stated in the source';
  return h('p', { class: 'agency-service-dates' },
    `${effective} · Source checked ${record.sourceCheckedOn}`);
}

function scopeCard(scope) {
  return h('li', { class: 'agency-service-scope' },
    h('h3', {}, scope.programCode || 'Agency-wide scope'),
    h('p', {}, `${scope.scope} · ${scope.jurisdictionCode}`),
    evidenceDates(scope),
    h('p', {}, scope.citation),
    h('blockquote', {}, scope.sourceQuote),
    sourceLink(scope.sourceUrl));
}

function programCard(program) {
  return h('li', { class: 'agency-service-scope' },
    h('h3', {}, program.programCode),
    h('p', {}, `${program.agencyRole.replaceAll('_', ' ')} · ${program.jurisdictionCode}`),
    evidenceDates(program),
    h('p', {}, program.citation),
    h('blockquote', {}, program.sourceQuote),
    sourceLink(program.sourceUrl));
}

function render(service) {
  document.title = `${service.agencyName} · Agency service information`;
  app.replaceChildren(
    h('section', { class: 'owner-intro' },
      h('div', { class: 'owner-intro-copy' },
        h('span', { class: 'owner-kicker' }, 'PENNSYLVANIA AGENCY SERVICE'),
        h('h1', {}, service.agencyName),
        h('p', {}, service.serviceName),
        h('p', { class: 'agency-service-legal-name' }, service.legalName))),
    h('section', { class: 'owner-card agency-service-card', 'aria-labelledby': 'agency-service-scopes-title' },
      h('div', { class: 'owner-card-content' },
        h('h2', { id: 'agency-service-scopes-title' }, 'Verified geographic scope'),
        h('ul', { class: 'agency-service-scope-list' }, ...service.authorityScopes.map(scopeCard)))),
    h('section', { class: 'owner-card agency-service-card', 'aria-labelledby': 'agency-service-programs-title' },
      h('div', { class: 'owner-card-content' },
        h('h2', { id: 'agency-service-programs-title' }, 'Recorded program roles'),
        h('ul', { class: 'agency-service-scope-list' }, ...service.programs.map(programCard)))),
    h('aside', { class: 'agency-service-notice', role: 'note' },
      h('strong', {}, 'Information only'),
      h('p', {}, 'This local service displays agency roles and source evidence. It does not accept applications, create cases, or transmit personal information. Use the official source links for agency services.')),
    h('p', { class: 'agency-service-home' }, h('a', { href: '/' }, 'Return to public entry')),
  );
}

async function load() {
  const serviceKey = window.location.pathname.split('/').filter(Boolean).at(-1)?.toLowerCase() || '';
  if (!SERVICE_KEY.test(serviceKey)) {
    app.replaceChildren(h('section', { class: 'owner-card agency-service-error' },
      h('h1', {}, 'Agency service unavailable'),
      h('p', {}, 'This service path is not configured.'),
      h('a', { href: '/' }, 'Return to public entry')));
    return;
  }
  try {
    const service = await api(`/api/agency-services/${encodeURIComponent(serviceKey)}`);
    if (!Array.isArray(service.authorityScopes) || !service.authorityScopes.length
      || !Array.isArray(service.programs) || !service.programs.length) {
      throw new Error('This agency service has no active verified program and jurisdiction scope.');
    }
    render(service);
  } catch {
    app.replaceChildren(h('section', { class: 'owner-card agency-service-error' },
      h('h1', {}, 'Agency service unavailable'),
      h('p', {}, 'The service is not available for an active configured authority scope.'),
      h('a', { href: '/' }, 'Return to public entry')));
  }
}

load();

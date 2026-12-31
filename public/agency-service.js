import { programName } from './program-names.js';
import { api, h } from '/shared.js';
import { installWorkspaceDestinations } from '/workspaceNavigation.js';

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
    h('h3', {}, scope.programCode ? programName(scope.programCode) : 'Whole agency'),
    h('p', {}, `${roleName(scope.scope)} · ${scope.jurisdictionCode.toUpperCase()}`),
    evidenceDates(scope),
    h('p', {}, scope.citation),
    h('blockquote', {}, scope.sourceQuote),
    sourceLink(scope.sourceUrl));
}

function roleName(role) {
  const words = String(role).replaceAll(/[-_]+/g, ' ');
  if (words === 'program administrator') return 'Runs the program';
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function programCard(program) {
  const workflowLink = program.workflowEligible && program.interviewRoute
    ? h('p', { class: 'agency-service-workflow' },
      h('a', { href: program.interviewRoute }, `Start the ${programName(program.programCode)} interview`))
    : null;
  return h('li', { class: 'agency-service-scope' },
    h('h3', {}, programName(program.programCode)),
    h('p', {}, `${roleName(program.agencyRole)} · ${program.jurisdictionCode.toUpperCase()}`),
    evidenceDates(program),
    h('p', {}, program.citation),
    h('blockquote', {}, program.sourceQuote),
    sourceLink(program.sourceUrl),
    ...(workflowLink ? [workflowLink] : []));
}

function unresolvedCard(scope) {
  return h('li', { class: 'agency-service-scope' },
    h('h3', {}, programName(scope.programCode)),
    h('p', {}, `Authority review open · ${scope.jurisdictionCode.toUpperCase()} (not available here yet)`),
    h('p', {}, scope.reason),
    h('p', {}, scope.citation),
    sourceLink(scope.sourceUrl));
}

function render(service) {
  document.title = `${service.agencyName} · Agency service information`;
  const unresolvedSection = Array.isArray(service.unresolvedPrograms) && service.unresolvedPrograms.length
    ? [h('section', { class: 'owner-card agency-service-card', 'aria-labelledby': 'agency-service-unresolved-title' },
      h('div', { class: 'owner-card-content' },
        h('h2', { id: 'agency-service-unresolved-title' }, 'Programs awaiting authority confirmation'),
        h('p', {}, 'These programs do not have an active workflow connected here until agency authority is confirmed.'),
        h('ul', { class: 'agency-service-scope-list' }, ...service.unresolvedPrograms.map(unresolvedCard))))]
    : [];
  app.replaceChildren(
    h('section', { class: 'owner-intro' },
      h('div', { class: 'owner-intro-copy' },
        h('span', { class: 'owner-kicker' }, 'AGENCY SERVICE'),
        h('h1', {}, service.agencyName),
        h('p', {}, service.serviceName),
        h('p', { class: 'agency-service-legal-name' }, service.legalName),
        ...(service.unifiedInterviewRoute
          ? [h('p', {}, h('a', { href: service.unifiedInterviewRoute }, 'Open unified benefits & tax interview'))]
          : []))),
    h('section', { class: 'owner-card agency-service-card', 'aria-labelledby': 'agency-service-scopes-title' },
      h('div', { class: 'owner-card-content' },
        h('h2', { id: 'agency-service-scopes-title' }, 'Verified geographic scope'),
        h('ul', { class: 'agency-service-scope-list' }, ...service.authorityScopes.map(scopeCard)))),
    h('section', { class: 'owner-card agency-service-card', 'aria-labelledby': 'agency-service-programs-title' },
      h('div', { class: 'owner-card-content' },
        h('h2', { id: 'agency-service-programs-title' }, 'Programs this agency serves'),
        h('ul', { class: 'agency-service-scope-list' }, ...service.programs.map(programCard)))),
    ...unresolvedSection,
    h('aside', { class: 'agency-service-notice', role: 'note' },
      h('strong', {}, 'Authority-scoped preparation'),
      h('p', {}, 'Interviews are offered only for programs this agency is confirmed to run. They prepare information for review. They do not submit an application or decide eligibility.')),
    h('p', { class: 'agency-service-home' }, h('a', { href: '/' }, 'Return to public entry')),
  );
}

async function load() {
  api('/api/session').catch(() => ({})).then((session) => {
    installWorkspaceDestinations(document.querySelector('.banner-tools'), session || {});
  });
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

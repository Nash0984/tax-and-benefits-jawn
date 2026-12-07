import { entryExperience } from './entryExperience.js';
import { DESTINATIONS } from './navigationDestinations.js';

const ALLOWED_HREFS = new Set(DESTINATIONS.map(({ href }) => href));

const PUBLIC_SESSION_MESSAGE =
  'We could not check for current application sessions. Public listings and the account-free application remain available below.';

function internalHref(value) {
  return typeof value === 'string' && ALLOWED_HREFS.has(value) ? value : null;
}

function roleContinuation(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  const experience = entryExperience(entry);
  const destination = experience.primaryDestination;
  const href = internalHref(destination?.href);
  if (!href || experience.kind === 'visitor' || experience.kind === 'unlinked') return null;
  return {
    audience: experience.title,
    title: destination.title,
    href,
    description: experience.description,
  };
}

function hasApplicantSession(applicantSession) {
  return Boolean(
    applicantSession && typeof applicantSession === 'object'
      && !Array.isArray(applicantSession) && Object.hasOwn(applicantSession, 'application')
      && applicantSession.application && typeof applicantSession.application === 'object'
      && !Array.isArray(applicantSession.application),
  );
}

export function buildContinuationItems(entry, applicantSession, applicationStatus) {
  const items = [];
  const roleItem = roleContinuation(entry);
  if (roleItem) items.push(roleItem);

  if (hasApplicantSession(applicantSession)) {
    items.push({
      audience: 'SNAP application',
      title: 'Continue requested SNAP information',
      href: '/apply.html',
      description: 'Continue the information request for your SNAP application.',
    });
  }
  const validStatus = applicationStatus && typeof applicationStatus === 'object' && !Array.isArray(applicationStatus)
    && typeof applicationStatus.hasSavedDraft === 'boolean'
    && typeof applicationStatus.hasReceipt === 'boolean'
    && !(applicationStatus.hasSavedDraft && applicationStatus.hasReceipt);
  if (validStatus) {
    if (applicationStatus.hasReceipt) {
      items.push({
        audience: 'Account-free application',
        title: 'View your local application receipt',
        href: '/application.html',
        description: 'See the receipt saved in this browser. It does not show receipt by a government agency.',
      });
    } else if (applicationStatus.hasSavedDraft) {
      items.push({
        audience: 'Account-free application',
        title: 'Resume your application',
        href: '/application.html',
        description: 'Continue the application saved in this browser.',
      });
    }
  }
  return items;
}

async function getJson(path) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { accept: 'application/json' },
  });
  if (!response.ok) throw new Error('Session check unavailable');
  return response.json();
}

function validApplicantSession(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value)
    && Object.hasOwn(value, 'application')
    && (value.application === null || (typeof value.application === 'object' && !Array.isArray(value.application))));
}

function validApplicationStatus(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value)
    && typeof value.hasSavedDraft === 'boolean'
    && typeof value.hasReceipt === 'boolean'
    && !(value.hasSavedDraft && value.hasReceipt));
}

function addContinuationItem(list, item) {
  const row = document.createElement('li');
  row.className = 'entry-continuation-item';
  const audience = document.createElement('p');
  audience.textContent = item.audience;
  const link = document.createElement('a');
  link.href = item.href;
  link.textContent = item.title;
  const arrow = document.createElement('span');
  arrow.setAttribute('aria-hidden', 'true');
  arrow.textContent = '→';
  link.append(arrow);
  const detail = document.createElement('span');
  detail.className = 'usa-sr-only';
  detail.textContent = ` ${item.description}`;
  link.append(detail);
  row.append(audience, link);
  list.append(row);
}

export async function initializeEntryContinuation(entry) {
  const section = document.getElementById('entry-continuation');
  const list = document.getElementById('entry-continuation-list');
  const status = document.getElementById('entry-continuation-status');
  if (!section || !list || !status) return;

  let applicantSession = null;
  let applicationStatus = null;
  let sessionFailed = false;
  const canCheckBrowserSessions = typeof entry?.currentAgencyId === 'string'
    && entry.currentAgencyId.length > 0 && entry.clerkSignedIn !== true;
  if (canCheckBrowserSessions) {
    const [applicantResult, applicationResult] = await Promise.allSettled([
      getJson('/api/applicant/session'),
      getJson('/api/public-applications/status'),
    ]);
    if (applicantResult.status === 'fulfilled' && validApplicantSession(applicantResult.value)) {
      applicantSession = applicantResult.value;
    } else {
      sessionFailed = true;
    }
    if (applicationResult.status === 'fulfilled' && validApplicationStatus(applicationResult.value)) {
      applicationStatus = applicationResult.value;
    } else {
      sessionFailed = true;
    }
  }

  let items = [];
  try {
    items = buildContinuationItems(entry, applicantSession, applicationStatus);
  } catch {
    sessionFailed = true;
  }
  if (items.length) {
    list.replaceChildren();
    for (const item of items) addContinuationItem(list, item);
    section.hidden = false;
  }
  if (sessionFailed) {
    status.textContent = PUBLIC_SESSION_MESSAGE;
    status.hidden = false;
  }
}

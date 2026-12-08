import { getHomeBrandTitle } from './homeBranding.js';
import { safeAgencyDestination } from './navigationDestinations.js';
import { initializeEntryContinuation } from './entryContinuation.js';

const form = document.getElementById('agency-route-form');
const agencyChoice = document.getElementById('agency-choice');
const destinationChoice = document.getElementById('agency-destination');
const continueButton = document.getElementById('agency-continue');
const routeStatus = document.getElementById('agency-route-status');
const routeGuidance = document.getElementById('agency-route-guidance');
const jurisdictionContext = document.getElementById('jurisdiction-context');
const brandName = document.getElementById('home-brand-name');
const heroEyebrow = document.getElementById('hero-eyebrow');
const heroTitle = document.getElementById('hero-title');
const heroLede = document.getElementById('hero-lede');
const residentSectionHeading = document.getElementById('resident-section-heading');
const agencyRouteTitle = document.getElementById('agency-route-title');
let entryData = null;

async function getJson(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { accept: 'application/json', ...(options.body ? { 'content-type': 'application/json' } : {}) },
    ...options,
  });
  let data = {};
  try { data = await response.json(); } catch { /* Show the public, non-sensitive fallback below. */ }
  if (!response.ok) throw new Error('Agency options are temporarily unavailable.');
  return data;
}

function setAgencyTheme(session) {
  const branding = session?.branding;
  const agencyName = typeof branding?.agencyDisplayName === 'string' ? branding.agencyDisplayName.trim().slice(0, 100)
    : typeof session?.agencyName === 'string' ? session.agencyName.trim().slice(0, 100) : '';
  const brandTitle = getHomeBrandTitle(branding, agencyName);
  if (brandTitle) {
    brandName.textContent = brandTitle;
    document.title = `${brandTitle} · Public information and services`;
    const favicon = document.querySelector('link[rel="icon"]');
    const logoUrl = branding?.logoUrl;
    favicon?.setAttribute('href', session?.agencyId && typeof logoUrl === 'string'
      && (logoUrl === '/logo.svg' || /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(logoUrl)) ? logoUrl : 'data:,');
    document.querySelectorAll('.home-page .brand').forEach((link) => {
      const existingMark = link.querySelector('.brand-mark');
      if (session?.agencyId && !logoUrl) existingMark?.remove();
      let image = link.querySelector('.agency-brand-logo');
      if (session?.agencyId && typeof logoUrl === 'string'
        && (logoUrl === '/logo.svg' || /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(logoUrl))) {
        if (!image) {
          image = document.createElement('img');
          image.className = 'agency-brand-logo';
          image.alt = '';
          image.setAttribute('aria-hidden', 'true');
          link.prepend(image);
        }
        image.src = logoUrl;
      } else {
        image?.remove();
      }
      const label = link.querySelector('#home-brand-name')
        || link.querySelector(':scope > span:not(.brand-mark)');
      if (label) label.textContent = brandTitle;
      link.setAttribute('aria-label', `${brandTitle} home`);
      let attribution = link.querySelector('.home-brand-attribution');
      if (branding?.attributionText) {
        if (!attribution) {
          attribution = document.createElement('span');
          attribution.className = 'home-brand-attribution';
          link.append(attribution);
        }
        attribution.textContent = branding.attributionText;
      } else {
        attribution?.remove();
      }
    });
  }

  const primary = branding?.primaryColor;
  const accent = branding?.accentColor;
  if (!/^#[\da-f]{6}$/i.test(primary ?? '') || !/^#[\da-f]{6}$/i.test(accent ?? '')) return;
  const channels = primary.slice(1).match(/../g).map((part) => Number.parseInt(part, 16));
  const hex = (values) => `#${values.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`;
  const dark = hex(channels.map((value) => value * 0.78));
  const tint = hex(channels.map((value) => value * 0.08 + 255 * 0.92));
  const root = document.documentElement.style;
  root.setProperty('--agency-primary', primary);
  root.setProperty('--agency-primary-dark', dark);
  root.setProperty('--agency-primary-tint', tint);
  root.setProperty('--agency-accent', accent);
  root.setProperty('--primary', primary);
  root.setProperty('--primary-dark', dark);
  root.setProperty('--primary-tint', tint);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = primary;
}

function option(label, value, disabled = false) {
  const item = document.createElement('option');
  item.value = value;
  item.textContent = label;
  item.disabled = disabled;
  return item;
}

function supportedAgencyUrl(value) {
  if (typeof value !== 'string' || !value.endsWith('/')) return null;
  try {
    const parsed = new URL(value);
    if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password
      || parsed.pathname !== '/' || parsed.search || parsed.hash) return null;
    return parsed;
  } catch {
    return null;
  }
}

function selectedAgency() {
  return entryData?.agencies?.find((agency) => agency.agencyId === agencyChoice.value) ?? null;
}

function canOpen(agency) {
  return Boolean(agency && supportedAgencyUrl(agency.url));
}

function updateAgencyControls() {
  const agency = selectedAgency();
  continueButton.disabled = !canOpen(agency);
}

function updateRouteGuidance() {
  if (!entryData?.agencies?.some(canOpenForEntry)) {
    routeGuidance.textContent = entryData?.agencies?.length
      ? 'Agency workspaces exist, but none have an available website from this address.'
      : 'Browse the public directory; no agency workspace is configured.';
    return;
  }
  const guidance = {
    '/partner.html': 'Choose the agency that invited you. Sign in with your individual partner account, then enter the organization’s one-time invitation code.',
    '/program-cases.html?applicant=1': 'Choose the agency named in your message. Have your person ID and one-time case access code ready.',
    '/application.html': 'Choose the agency for the programs you want to apply for. No account or email address is required.',
    '/apply.html': 'Choose the agency handling your SNAP application. Have the application number and access code it provided ready.',
    '/resident': 'Choose the agency where your account and applications are held.',
    '/resident/account': 'Choose the agency where you want to update your account details.',
    '/signin.html': 'Choose your agency, then sign in with your staff account.',
    '/staff-auth.html': 'Choose your agency, then sign in with your staff account.',
  };
  routeGuidance.textContent = guidance[destinationChoice.value]
    ?? 'Choose an agency or service area to open its public website.';
}

function renderAgencies(entry) {
  entryData = entry;
  const agencies = Array.isArray(entry.agencies) ? entry.agencies : [];
  const available = agencies.filter((agency) =>
    typeof agency.agencyId === 'string' && /^[a-z0-9][a-z0-9-]{1,62}$/.test(agency.agencyId)
    && canOpenForEntry(agency));
  agencyChoice.replaceChildren(option('Select an agency or service area', ''));
  for (const agency of agencies) {
    const availableAgency = available.includes(agency);
    const displayName = typeof agency.displayName === 'string' ? agency.displayName.trim().slice(0, 100) : '';
    const stateCode = typeof agency.stateCode === 'string' && /^[A-Z]{2}$/.test(agency.stateCode) ? agency.stateCode : '';
    const label = [displayName || 'Agency', stateCode, availableAgency ? '' : 'website not available'].filter(Boolean).join(' · ');
    agencyChoice.append(option(label, agency.agencyId, !availableAgency));
  }
  if (typeof entry.currentAgencyId === 'string') agencyChoice.value = entry.currentAgencyId;
  updateAgencyControls();
  const hasAvailableAgency = available.length > 0;
  document.querySelectorAll('[data-requires-agency]').forEach((element) => {
    element.hidden = !hasAvailableAgency;
  });
  if (!available.length) {
    const agencyUnavailableCopy = agencies.length
      ? 'Agency-specific services are not available from this address.'
      : 'Agency-specific services are not available because no agency is configured.';
    heroEyebrow.textContent = 'Public program directory';
    heroTitle.querySelector('em').textContent = 'Explore programs.';
    heroLede.textContent = `Browse public program listings and local service information. ${agencyUnavailableCopy}`;
    residentSectionHeading.querySelector('h2').textContent = 'Browse programs and local services.';
    residentSectionHeading.querySelector('p:last-child').textContent = `The public directory is available. ${agencyUnavailableCopy}`;
    agencyRouteTitle.textContent = entry.agencies?.length
      ? 'No agency website is available here.'
      : 'No agency workspace is configured.';
    routeStatus.textContent = entry.agencies?.length
      ? 'Configured agencies do not have an available website from this address. You can still browse public program listings.'
      : 'No agency workspace is configured. You can still browse public program listings.';
    document.querySelector('meta[name="description"]')?.setAttribute(
      'content',
      'Browse public benefits and local service information. Agency-specific services are not available from this address.',
    );
  } else {
    routeStatus.textContent = 'Choose the agency that provided your access details. Its website opens in this tab.';
  }
}

function canOpenForEntry(agency) {
  return Boolean(supportedAgencyUrl(agency.url));
}

async function openAgency(event) {
  event.preventDefault();
  const agency = selectedAgency();
  const destination = safeAgencyDestination(destinationChoice.value);
  if (!canOpen(agency) || !destination) {
    routeStatus.textContent = 'Choose an available agency and a destination to continue.';
    return;
  }

  continueButton.disabled = true;
  routeStatus.textContent = 'Opening the selected agency…';
  try {
    const base = supportedAgencyUrl(agency.url);
    if (!base) throw new Error('That agency website is not available.');
    const target = new URL(destination, base.origin);
    window.location.assign(target.href);
  } catch {
    routeStatus.textContent = 'The agency could not be opened. Try again, or browse the public program directory.';
    updateAgencyControls();
  }
}

async function initialize() {
  try {
    const [entry, session] = await Promise.all([
      getJson('/api/entry'),
      getJson('/api/session'),
    ]);
    setAgencyTheme(session);
    const staffRoute = session.staffAuthProvider === 'local' ? '/signin.html' : '/staff-auth.html';
    document.querySelectorAll('[data-staff-sign-in]').forEach((link) => { link.href = staffRoute; });
    destinationChoice.querySelectorAll('[data-auth-provider]').forEach((item) => {
      item.disabled = item.value !== staffRoute;
      item.hidden = item.disabled;
    });
    const current = Array.isArray(entry.agencies)
      ? entry.agencies.find((agency) => agency.agencyId === entry.currentAgencyId) : null;
    if (current?.stateCode && /^[A-Z]{2}$/.test(current.stateCode)) {
      jurisdictionContext.textContent = `Agency context: ${current.stateCode}. Browse all jurisdictions or select a location in the public directory.`;
    }
    renderAgencies(entry);
    void initializeEntryContinuation(entry).catch(() => {
      const status = document.getElementById('entry-continuation-status');
      if (status) {
        status.textContent = 'We could not check for current application sessions. Public listings and the account-free application remain available below.';
        status.hidden = false;
      }
    });
  } catch {
    agencyChoice.replaceChildren(option('Agency options unavailable', '', true));
    continueButton.disabled = true;
    routeStatus.textContent = 'Agency options could not be loaded. The public program directory remains available.';
  }

  const requestedNext = safeAgencyDestination(new URLSearchParams(location.search).get('next'));
  if (requestedNext) {
    const staffRoute = document.querySelector('[data-auth-provider]:not([disabled])')?.value;
    destinationChoice.value = ['/signin.html', '/staff-auth.html'].includes(requestedNext)
      ? (staffRoute || requestedNext) : requestedNext;
  }
  updateRouteGuidance();
  agencyChoice.addEventListener('change', updateAgencyControls);
  destinationChoice.addEventListener('change', updateRouteGuidance);
  form.addEventListener('submit', openAgency);

  if (new URLSearchParams(location.search).get('entry') === 'choose-agency') {
    requestAnimationFrame(() => agencyChoice.focus());
  }
}

initialize();

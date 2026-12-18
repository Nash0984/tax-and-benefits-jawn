// Small helpers shared by both pages. Text is always added as text, never as HTML.
import { agencyDemoNotice } from './agencyDemo.js';
import { installQueueNavigation, installWorkspaceDestinations } from './workspaceNavigation.js';

const BRAND_MODE = /^(jawn|cobrand|white)$/;

export function helpContactText(phone) {
  const value = typeof phone === 'string' ? phone.trim() : '';
  if ((value.match(/\d/g) ?? []).length < 7) {
    return 'No agency support phone is configured. Ask the person who gave you your access code for assistance.';
  }
  return `Need help? Call ${value}.`;
}

export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  const classes = String(props.class ?? '').split(/\s+/);
  const standardAction = !props.class || classes.some((name) =>
    ['button', 'support-button', 'support-button-secondary', 'support-link-button', 'banner-button'].includes(name));
  const uswdsClasses = {
    button: standardAction ? ['usa-button'] : [],
    input: /^(checkbox|radio|file|hidden|range|color|submit|button|reset)$/.test(props.type ?? '') ? [] : ['usa-input'],
    select: ['usa-select'],
    textarea: ['usa-textarea'],
    label: ['usa-label'],
  };
  const semanticClasses = uswdsClasses[tag] ?? [];
  if (classes.includes('button')) semanticClasses.push('usa-button');
  if (props.class?.split(/\s+/).includes('button-secondary')) semanticClasses.push('usa-button--outline');
  if (props.class?.split(/\s+/).includes('button-link')) semanticClasses.push('usa-button--unstyled');
  if (props.class?.split(/\s+/).includes('support-button-secondary')) semanticClasses.push('usa-button--outline');
  if (props.class?.split(/\s+/).includes('support-link-button')) semanticClasses.push('usa-button--unstyled');
  if (props.class?.split(/\s+/).includes('banner-button')) semanticClasses.push('usa-button--outline', 'usa-button--inverse');
  if (props.class?.split(/\s+/).includes('hint')) semanticClasses.push('usa-hint');
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (name === 'class') element.className = [...new Set([...String(value).split(/\s+/), ...semanticClasses])].filter(Boolean).join(' ');
    else if (name.startsWith('on') && typeof value === 'function') element.addEventListener(name.slice(2).toLowerCase(), value);
    else if (value === true) element.setAttribute(name, '');
    else element.setAttribute(name, String(value));
  }
  if (!Object.hasOwn(props, 'class') && semanticClasses.length) element.className = [...new Set(semanticClasses)].join(' ');
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    element.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return element;
}

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function safeSameOriginApiPath(path) {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) {
    throw new ApiError(400, 'invalid_request_path', 'Only same-origin application paths are allowed.');
  }
  const target = new URL(path, window.location.origin);
  if (target.origin !== window.location.origin) {
    throw new ApiError(400, 'invalid_request_path', 'Cross-origin API requests are not allowed.');
  }
  return `${target.pathname}${target.search}`;
}

export async function api(path, { method = 'GET', body, headers = {}, rawBody } = {}) {
  const safePath = safeSameOriginApiPath(path);
  const init = { method, headers: { ...headers } };
  if (rawBody !== undefined) {
    init.body = rawBody;
  } else if (body !== undefined) {
    init.headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(safePath, init);
  } catch {
    throw new ApiError(0, 'network', 'Could not reach the tool. Check that it is still running, then try again.');
  }
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (response.status === 401 && data?.error === 'sign_in_required') {
    redirectToSignIn();
  }
  if (response.status === 403 && data?.error === 'staff_access_required') window.location.href = '/staff-access';
  if ((response.status === 409 && data?.error === 'agency_context_required')
    || (response.status === 403 && data?.error === 'platform_owner_agency_context_required')) {
    window.location.href = '/platform-owner.html#agencies';
  }
  if (response.status === 403 && data?.error === 'agency_scope_required') window.location.href = '/?entry=choose-agency';
  if (!response.ok) {
    throw new ApiError(response.status, data?.error ?? 'error', data?.message ?? 'Something went wrong. Try again.', data?.details);
  }
  return data;
}

export function redirectToSignIn() {
  window.location.href = `/signin.html?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
}

function darkenHex(color, factor = 0.78) {
  if (typeof color !== 'string' || !/^#[\da-f]{6}$/i.test(color)) return null;
  const channels = [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16));
  return `#${channels.map((channel) => Math.round(channel * factor).toString(16).padStart(2, '0')).join('')}`;
}

function safeAgencyLogo(value) {
  if (value === '/logo.svg') return value;
  if (typeof value !== 'string' || value.length > 44000
    || !/^data:image\/png;base64,(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) return null;
  return value;
}

export function agencyBrandTitle(session) {
  return typeof session?.branding?.brandTitle === 'string' && session.branding.brandTitle.trim()
    ? session.branding.brandTitle
    : typeof session?.agencyName === 'string' && session.agencyName.trim()
      ? session.agencyName
      : 'Benefits and Services';
}

export function applyAgencyBranding(session, { pageLabel: requestedPageLabel } = {}) {
  const branding = session?.branding;
  const brandTitle = agencyBrandTitle(session);
  if (brandTitle) {
    const currentTitle = document.title;
    const pageTitle = (requestedPageLabel ?? currentTitle)
      .replace(/^JAWN\s*·\s*/, '')
      .replace(new RegExp(`^${String(session.agencyName ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*·\\s*`), '')
      .trim();
    document.title = `${brandTitle}${pageTitle && pageTitle !== brandTitle ? ` · ${pageTitle}` : ''}`;
    const title = document.querySelector('.banner-title:not(.owner-brand)');
    if (title) {
      const rawPageLabel = requestedPageLabel ?? title.dataset.brandPageLabel ?? title.textContent.trim();
      const pageLabel = rawPageLabel
        .replace(/^JAWN\s*·\s*/, '')
        .replace(new RegExp(`^${String(session.agencyName ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*·\\s*`), '')
        .trim();
      title.dataset.brandPageLabel = pageLabel;
      const logoUrl = safeAgencyLogo(branding?.logoUrl);
      const logo = logoUrl ? h('img', { class: 'agency-brand-logo', src: logoUrl, alt: '', 'aria-hidden': 'true' }) : null;
      title.replaceChildren(...[
        logo,
        h('span', { class: 'agency-brand-title' }, brandTitle),
        pageLabel && pageLabel !== brandTitle ? h('span', { class: 'agency-brand-page-label' }, ` · ${pageLabel}`) : null,
        branding?.attributionText ? h('span', { class: 'agency-brand-attribution' }, branding.attributionText) : null,
      ].filter(Boolean));
    }
  }
  const favicon = document.querySelector('link[rel="icon"]');
  if (favicon) favicon.href = safeAgencyLogo(branding?.logoUrl) ?? 'data:,';
  const header = document.querySelector('.banner-tools, #owner-header-tools');
  installWorkspaceDestinations(header, session);
  installQueueNavigation();
  installQueueNavigation({ listId: 'case-rail', detailId: 'case-content', rowSelector: '.pc-case-item', label: 'program case queue' });
  const demoText = agencyDemoNotice(session);
  let demoNotice = document.getElementById('agency-demo-notice');
  if (demoText) {
    if (!demoNotice) {
      demoNotice = h('p', { id: 'agency-demo-notice', class: 'agency-demo-notice', role: 'note' });
      document.querySelector('header.banner')?.after(demoNotice);
    }
    demoNotice.textContent = demoText;
    if (session.jurisdictionIncomeRulesAvailable) demoNotice.append(' ', h('a', { href: '/jurisdiction-rules.html' }, 'View jurisdiction rules.'));
  } else {
    demoNotice?.remove();
  }
  const primary = branding?.primaryColor;
  const accent = branding?.accentColor;
  const colorPattern = /^#[0-9a-fA-F]{6}$/;
  if (!colorPattern.test(primary ?? '') || !colorPattern.test(accent ?? '')) return;
  let theme = document.querySelector('meta[name="theme-color"]');
  if (!theme) {
    theme = h('meta', { name: 'theme-color' });
    document.head.append(theme);
  }
  theme.content = primary;

  const channels = primary.slice(1).match(/../g).map((value) => Number.parseInt(value, 16));
  const color = (values) => `#${values.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`;
  const root = document.documentElement;
  root.style.setProperty('--agency-primary', primary);
  root.style.setProperty('--agency-primary-dark', color(channels.map((value) => value * 0.78)));
  root.style.setProperty('--agency-primary-tint', color(channels.map((value) => value * 0.08 + 255 * 0.92)));
  root.style.setProperty('--agency-accent', accent);
  root.style.setProperty('--primary', primary);
  root.style.setProperty('--primary-dark', color(channels.map((value) => value * 0.78)));
  root.style.setProperty('--primary-tint', color(channels.map((value) => value * 0.08 + 255 * 0.92)));
  if (/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(session.agencyId ?? '')) {
    root.dataset.agencyId = session.agencyId;
  }
  if (BRAND_MODE.test(branding?.mode ?? '')) root.dataset.brandMode = branding.mode;
}

// Staff pages call this first. A visitor who is not signed in, or who must still pick a new password, goes to the sign-in page.
export async function requireStaff() {
  const initial = await api('/api/session');
  if (initial.staffAuthProvider === 'clerk') {
    try {
      const client = await import('/auth-build/staff-auth.js');
      await client.waitForStaffAuth();
    } catch {
      const main = document.querySelector('main') ?? h('main');
      main.hidden = false;
      main.className = 'applicant';
      main.replaceChildren(h('h1', {}, 'Staff sign-in unavailable'),
        h('p', { role: 'alert' }, 'Secure sign-in could not load. Refresh this page, or open the app in a separate browser tab.'),
        h('a', { class: 'button', href: '/' }, 'Return home'));
      if (!main.isConnected) document.body.append(main);
      for (const status of document.querySelectorAll('body > [role="status"]')) status.hidden = true;
      return new Promise(() => {});
    }
  }
  const session = await api('/api/session');
  if (!session.user && session.isPlatformOwner) {
    window.location.href = '/platform-owner.html';
    return new Promise(() => {});
  }
  if (session.staffAuthProvider === 'clerk' && !session.user && session.clerkSignedIn) {
    window.location.href = '/staff-access';
    return new Promise(() => {});
  }
  if (!session.user || session.user.mustChangePassword) {
    redirectToSignIn();
    return new Promise(() => {}); // the page is leaving, so nothing after this runs
  }
  if (session.platformAgencyContext && !document.getElementById('platform-agency-context-banner')) {
    const context = session.platformAgencyContext;
    const status = h('span', { role: 'status' });
    const returnToConsole = h('button', { type: 'button', class: 'button button-secondary', onclick: async () => {
      returnToConsole.disabled = true;
      try {
        await api('/api/platform/agency-context', { method: 'DELETE' });
        window.location.href = '/platform-owner.html';
      } catch (error) {
        status.textContent = error.message;
        returnToConsole.disabled = false;
      }
    } }, 'Return to platform console');
    document.body.prepend(h('aside', {
      id: 'platform-agency-context-banner',
      class: 'message message-warning',
      'aria-label': 'Platform owner agency context',
    },
      h('strong', {}, `Platform owner · ${context.agencyName}`),
      h('p', {}, 'Casework is recorded under your platform-owner identity. Agency staff accounts and permissions remain unchanged.'),
      returnToConsole, status));
  }
  return session;
}

export function wireSignOut(button) {
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
    const session = await api('/api/session');
    if (session.staffAuthProvider === 'clerk') {
      const client = await import('/auth-build/staff-auth.js');
      try {
        if (session.isPlatformOwner) await api('/api/platform/agency-context', { method: 'DELETE' });
      } finally {
        await client.signOutStaff();
      }
      return;
    }
    await api('/api/entry/signout', { method: 'POST', body: {} });
    window.location.href = '/';
    } catch (error) {
      let feedback = document.getElementById('signout-error');
      if (!feedback) {
        feedback = h('p', { id: 'signout-error', class: 'message message-error', role: 'alert' });
        button.closest('header, aside')?.after(feedback);
      }
      feedback.textContent = `Sign-out did not finish. ${error.message} Do not hand this device to another person yet. Retry Sign out.`;
      button.disabled = false;
    }
  });
}

// A restored browser snapshot must not display a previous account's case page.
if (typeof window !== 'undefined') window.addEventListener('pageshow', (event) => { if (event.persisted) window.location.reload(); });

export const dollars = (amount) => `$${Number(amount).toLocaleString('en-US')}`;

export function formatDate(isoDate) {
  return new Date(`${isoDate}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export function formatDateTime(isoTimestamp) {
  return new Date(isoTimestamp).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function chevron() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'step-chevron');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M3 6l5 5 5-5');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', '#565c65');
  path.setAttribute('stroke-width', '2');
  svg.append(path);
  return svg;
}

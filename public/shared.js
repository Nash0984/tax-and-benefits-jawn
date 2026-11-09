// Small helpers shared by both pages. Text is always added as text, never as HTML.

export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (name === 'class') element.className = value;
    else if (name.startsWith('on') && typeof value === 'function') element.addEventListener(name.slice(2).toLowerCase(), value);
    else if (value === true) element.setAttribute(name, '');
    else element.setAttribute(name, String(value));
  }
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

export async function api(path, { method = 'GET', body, headers = {}, rawBody } = {}) {
  const init = { method, headers: { ...headers } };
  if (rawBody !== undefined) {
    init.body = rawBody;
  } else if (body !== undefined) {
    init.headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(path, init);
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
  if (!response.ok) {
    throw new ApiError(response.status, data?.error ?? 'error', data?.message ?? 'Something went wrong. Try again.', data?.details);
  }
  return data;
}

export function redirectToSignIn() {
  window.location.href = `/signin.html?next=${encodeURIComponent(window.location.pathname)}`;
}

// Staff pages call this first. A visitor who is not signed in, or who must still pick a new password, goes to the sign-in page.
export async function requireStaff() {
  const session = await api('/api/session');
  if (!session.user || session.user.mustChangePassword) {
    redirectToSignIn();
    return new Promise(() => {}); // the page is leaving, so nothing after this runs
  }
  return session;
}

export function wireSignOut(button) {
  button.addEventListener('click', async () => {
    try {
      await api('/api/auth/signout', { method: 'POST', body: {} });
    } catch {
      // the session may already have ended; go to the sign-in page either way
    }
    window.location.href = '/signin.html';
  });
}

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

import React, { useEffect, useState, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { ClerkProvider, SignIn, SignUp, useAuth, useClerk } from '@clerk/react';
import { publishableKeyFromHost } from '@clerk/react/internal';
import { shadcn } from '@clerk/themes';
import { Switch, Route, useLocation, Router as WouterRouter } from 'wouter';
import './staffAuth.css';
import { agencyDemoNotice } from '../public/agencyDemo.js';
import WorkspaceEntry from './WorkspaceEntry.jsx';
import DevelopmentSignIn from './DevelopmentSignIn.jsx';
import ResidentWorkspace from './ResidentWorkspace.jsx';
import VitaPractice from './vita/VitaPractice.jsx';
import PartnerAccess from './PartnerAccess.jsx';

const clerkPubKey = publishableKeyFromHost(
  window.location.hostname,
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;
const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
function stripBase(path) {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || "/"
    : path;
}
if (!clerkPubKey) throw new Error('Clerk has not been configured.');
function agencyTheme(session) {
  const primary = session?.branding?.primaryColor;
  const accent = session?.branding?.accentColor;
  if (!/^#[\da-f]{6}$/i.test(primary ?? '') || !/^#[\da-f]{6}$/i.test(accent ?? '')) return undefined;
  const channels = primary.slice(1).match(/../g).map((value) => Number.parseInt(value, 16));
  const toHex = (values) => `#${values.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`;
  const dark = toHex(channels.map((value) => value * .78));
  const tint = toHex(channels.map((value) => value * .08 + 255 * .92));
  return {
    '--agency-primary': primary,
    '--agency-primary-dark': dark,
    '--agency-primary-tint': tint,
    '--agency-accent': accent,
    '--primary': primary,
    '--primary-dark': dark,
    '--primary-tint': tint,
  };
}

let clerkClient;
let resolveReady;
const ready = new Promise((resolve) => { resolveReady = resolve; });
export async function waitForStaffAuth() {
  let timer;
  try {
    await Promise.race([ready, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Secure staff sign-in could not load. Refresh the page to try again.')), 25000);
    })]);
  } finally { clearTimeout(timer); }
}
export async function signOutStaff() {
  await waitForStaffAuth();
  await api('/api/entry/signout', { method: 'POST', body: {} });
  await clerkClient.signOut({ redirectUrl: basePath || '/' });
}
function SessionBridge() {
  const clerk = useClerk();
  const { isLoaded, userId } = useAuth();
  const previous = useRef(undefined);
  useEffect(() => {
    if (isLoaded) {
      clerkClient = clerk;
      resolveReady();
      if (previous.current !== undefined && previous.current !== userId) {
        const destination = userId ? '/' : '/sign-in';
        // Do not leave the previous person's case data on a mounted staff page.
        const header = Object.assign(document.createElement('header'), { className: 'banner' });
        const headerInner = Object.assign(document.createElement('div'), { className: 'banner-inner' });
        headerInner.append(Object.assign(document.createElement('div'), { className: 'banner-title', textContent: 'Benefits and services' }));
        header.append(headerInner);
        const main = Object.assign(document.createElement('main'), { className: 'applicant' });
        main.append(
          Object.assign(document.createElement('h1'), { textContent: 'Account changed' }),
          Object.assign(document.createElement('p'), { className: 'message message-info',
            textContent: userId ? 'Returning to agency selection…' : 'Returning to secure sign-in…' }),
          Object.assign(document.createElement('a'), { className: 'button', href: destination,
            textContent: userId ? 'Continue to agency selection' : 'Continue to sign in' }),
        );
        main.setAttribute('aria-live', 'polite');
        document.body.replaceChildren(header, main);
        api('/api/entry/signout', {}).finally(() => window.location.replace(destination));
      }
      previous.current = userId;
    }
  }, [clerk, isLoaded, userId]);
  return null;
}
async function api(path, body) {
  const response = await fetch(path, body === undefined ? {} : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message || 'Could not complete this request.');
  return result;
}

function Access({ setup = false }) {
  const { isLoaded, isSignedIn } = useAuth();
  const [session, setSession] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (isLoaded && isSignedIn) api('/api/session').then(setSession).catch((error) => setError(error.message));
  }, [isLoaded, isSignedIn]);
  if (!isLoaded) return <p className="message message-info auth-state" role="status">Loading secure staff access…</p>;
  if (!isSignedIn) return <><h1>{setup ? 'Set up the agency owner' : 'Staff access'}</h1>
    <p>Sign in to use your agency invitation. Creating an account does not grant staff or owner access.</p>
     <a className="usa-button button" href="/sign-in">Sign in</a><p><a href="/sign-up">Create an account</a></p></>;
  if (session?.isPlatformOwner) return <section className="workspace-entry box">
    <p className="workspace-entry-label">Platform owner</p>
    <h1>Your owner console is ready</h1>
    <p>Manage agencies, communication defaults, policy sources and access history. You do not need an agency staff invitation.</p>
    <a className="usa-button button" href="/platform-owner.html">Open owner console</a>
    <p className="footnote">To work inside an agency, choose it in the console and record a reason for access.</p>
  </section>;
  if (session && !session.agencyId) return <><h1>Choose your agency first</h1>
    <p>Agency owners and staff belong to a specific agency. No agency has been selected on this site.</p>
     <a className="usa-button button" href="/">Choose an agency</a>
    <p><a href="/platform-owner.html">Open the independent platform-owner console</a></p></>;
  async function submit(event, owner) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true); setError('');
    try {
      await api(owner ? '/api/staff/claim-owner' : '/api/staff/link', owner
        ? { code: fields.get('code'), username: fields.get('username'), displayName: fields.get('displayName') }
        : { code: fields.get('code') });
      form.reset();
      await api('/api/workspace/selection', { agencyId: session.agencyId });
      window.location.replace('/caseworker.html');
    } catch (error) { setError(error.message); } finally { setBusy(false); }
  }
  return <>
    <h1>{setup ? 'Establish the agency owner' : 'Connect your staff account'}</h1>
    <p>Agency: <strong>{session?.agencyName || 'Checking agency…'}</strong>. Your agency administrator manages staff access.</p>
    <p><a href="/">Choose a different agency or account</a></p>
    <p>Setting up or operating the whole platform? <a href="/platform-owner.html">Open platform-owner setup and console</a>.</p>
    {error && <div className="message message-error" role="alert">{error} <button type="button" className="usa-button usa-button--outline button button-secondary" onClick={() => { setError(''); api('/api/session').then(setSession).catch((e) => setError(e.message)); }}>Retry access check</button></div>}
    {!session && !error && <p className="message message-info auth-state" role="status">Checking agency access…</p>}
    {session?.isPlatformOwner && <p><a className="usa-button button" href="/platform-owner.html">Continue to platform console</a>. Agency access requires an explicit reason and expires after 15 minutes.</p>}
    {session?.user && <div><p>Your agency account is connected{session.user.isOwner ? ' as owner' : ''}.</p>
      <button className="usa-button button" disabled={busy} onClick={async () => {
        setBusy(true); setError('');
        try { await api('/api/workspace/selection', { agencyId: session.agencyId }); window.location.assign('/caseworker.html'); }
        catch (e) { setError(e.message); setBusy(false); }
      }}>Open agency staff tools</button></div>}
    {session && !session.user && <>
      <section className="section">
        <h2>Already have an agency staff account?</h2>
         <p>Enter the one-time invitation code sent to your work email. Sign in using that same verified email address to connect your existing agency role and case history.</p>
        <form onSubmit={(event) => submit(event, false)}>
          <div className="field"><label className="usa-label" htmlFor="staff-link-code">Staff account link code</label><input className="usa-input input input-wide" id="staff-link-code" name="code" type="password" autoComplete="off" required maxLength={43} /></div>
          <button className="usa-button" disabled={busy}>Connect staff account</button>
        </form>
      </section>
       {session.ownerSetupRequired ? <section className="section">
        <h2>Create the first owner for this agency</h2>
        <p>Use a private Shell code to authorize this account. The owner is an administrator of this agency only.</p>
        <details><summary>Get the private setup code</summary><p>In your private project Shell, run:</p><p><code>node scripts/staff-admin.js setup-owner --agency {session.agencyId}</code></p><p>Codes work once, expire after 30 minutes, and are never placed in a URL.</p></details>
        <form onSubmit={(event) => submit(event, true)}>
          <div className="field"><label className="usa-label" htmlFor="owner-code">Owner setup code</label><input className="usa-input input input-wide" id="owner-code" name="code" type="password" autoComplete="off" required maxLength={43} /></div>
          <div className="field"><label className="usa-label" htmlFor="owner-username">Agency username</label><input className="usa-input input input-wide" id="owner-username" name="username" required pattern="[a-z0-9][a-z0-9._-]{2,31}" maxLength={32} autoCapitalize="none" aria-describedby="username-hint" /><span className="usa-hint hint" id="username-hint">3–32 lowercase letters, numbers, dots, dashes, or underscores.</span></div>
          <div className="field"><label className="usa-label" htmlFor="owner-display-name">Agency display name</label><input className="usa-input input input-wide" id="owner-display-name" name="displayName" required maxLength={100} /></div>
          <button className="usa-button" disabled={busy}>Establish owner access</button>
        </form>
       </section> : <p>Owner setup is closed. Ask an agency administrator to send a new invitation to your verified work email.</p>}
    </>}
    <p><button className="usa-button usa-button--outline button button-secondary" onClick={() => signOutStaff().catch((e) => setError(e.message))}>Sign out</button></p>
  </>;
}

function SignOutPage() {
  const { signOut } = useClerk();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function signOutEverywhere() {
    setBusy(true);
    setError('');
    try {
      await api('/api/entry/signout', { method: 'POST', body: {} });
      await signOut({ redirectUrl: `${basePath}/` });
    } catch (requestError) {
      setError(requestError.message || 'Sign out could not be completed. Try again.');
      setBusy(false);
    }
  }

  return <section className="workspace-entry box" aria-busy={busy}>
    <p className="workspace-entry-label">Account access</p>
    <h1>Sign out</h1>
    <p>End your account session and clear this browser’s agency access.</p>
    {error && <p className="message message-error" role="alert">{error}</p>}
    <button className="usa-button" type="button" onClick={signOutEverywhere} disabled={busy}>
      {busy ? 'Signing out…' : 'Sign out'}
    </button>
    <p><a href={`${basePath}/partner.html`}>Return to the partner portal</a></p>
  </section>;
}

function ClerkProviderWithRoutes({ renderPages }) {
  const [authPath, setLocation] = useLocation();
  const [agency, setAgency] = useState(null);
  const brandTitle = agency?.branding?.brandTitle || agency?.agencyName || 'Benefits and services';
  const requestedRedirect = new URLSearchParams(window.location.search).get('redirect_url');
  let authFallback = `${basePath}/`;
  if (requestedRedirect) {
    try {
      const candidate = new URL(requestedRedirect, window.location.origin);
      const agencyId = candidate.searchParams.get('agency');
      const sameOrigin = candidate.origin === window.location.origin;
      if (sameOrigin && candidate.pathname === `${basePath}/partner.html`
        && [...candidate.searchParams.keys()].length === 0) {
        authFallback = `${basePath}/partner.html`;
      } else if (sameOrigin
        && candidate.pathname === `${basePath}/partner-access`
        && [...candidate.searchParams.keys()].length === 1
        && agencyId && /^[a-z0-9][a-z0-9-]{1,63}$/.test(agencyId)) {
        authFallback = `${basePath}/partner-access?agency=${encodeURIComponent(agencyId)}`;
      }
    } catch { /* ignore untrusted redirect values */ }
  }
  const rawLogo = agency?.branding?.logoUrl;
  const logoImageUrl = rawLogo === '/logo.svg' ? `${window.location.origin}/logo.svg`
    : typeof rawLogo === 'string' && /^data:image\/png;base64,(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(rawLogo)
      ? rawLogo : null;
  useEffect(() => {
    let active = true;
    api('/api/session').then((current) => {
      if (!active) return;
      setAgency(current);
      const favicon = document.querySelector('link[rel="icon"]');
      if (favicon) {
        const logo = current?.branding?.logoUrl;
        const safeLogo = logo === '/logo.svg'
          || (typeof logo === 'string' && /^data:image\/png;base64,(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(logo))
          ? logo : 'data:,';
        favicon.setAttribute('href', safeLogo);
      }
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  useEffect(() => {
    const purpose = authPath.startsWith('/sign-up') ? 'Create identity'
      : authPath.startsWith('/sign-in') ? 'Sign in' : 'Benefits and services';
    document.title = `${brandTitle} · ${purpose}`;
  }, [brandTitle, authPath]);
  const sharedTheme = getComputedStyle(document.documentElement);
  const token = (name, fallback) => sharedTheme.getPropertyValue(name).trim() || fallback;
  const ink = token('--ink', '#253630');
  const muted = token('--ink-soft', '#586c63');
  const authPrimary = agency?.branding?.primaryColor || token('--primary', '#276253');
  const appearance = {
    theme: shadcn,
    options: { logoPlacement: 'inside', logoLinkUrl: basePath || '/', ...(logoImageUrl ? { logoImageUrl } : {}) },
    variables: {
      colorPrimary: authPrimary, colorForeground: ink, colorMutedForeground: muted,
      colorDanger: token('--error', '#963f36'), colorBackground: token('--paper', '#fbfcf8'),
      colorInput: token('--paper', '#fbfcf8'), colorInputForeground: ink, colorNeutral: ink,
      fontFamily: token('--font', 'system-ui, sans-serif'), borderRadius: token('--radius-control', '7px'),
    },
    elements: {
      rootBox: { width: '100%', display: 'flex', justifyContent: 'center' },
      cardBox: { width: '440px', maxWidth: '100%', background: token('--paper', '#fbfcf8'),
        borderRadius: token('--radius-card', '9px'), boxShadow: token('--shadow-card', 'none'),
        border: `1px solid ${token('--line', '#d5dfd9')}`, overflow: 'hidden' },
      card: { boxShadow: 'none', border: 'none', background: 'transparent' }, footer: { background: 'transparent' },
      headerTitle: { color: ink, fontFamily: token('--font-display', 'Georgia, serif'),
        fontSize: token('--page-title', '40px'), fontWeight: 500, lineHeight: 1.15, letterSpacing: '-.035em' },
      headerSubtitle: { color: muted }, socialButtonsBlockButtonText: { color: ink },
      formFieldLabel: { color: ink }, footerActionLink: { color: authPrimary }, footerActionText: { color: muted },
      dividerText: { color: muted }, identityPreviewEditButton: { color: authPrimary }, formFieldSuccessText: { color: '#286247' },
      alertText: { color: token('--error', '#963f36') },
      formFieldInput: { color: ink, background: token('--paper', '#fbfcf8'), minHeight: '44px',
        border: `1px solid ${token('--line-strong', '#758a7e')}` },
      socialButtonsBlockButton: { minHeight: '44px' },
      formButtonPrimary: { minHeight: '44px', color: '#FFFFFF' },
      logoBox: { height: '48px', ...(!logoImageUrl ? { display: 'none' } : {}) },
      logoImage: { height: '48px', width: '160px', maxHeight: '48px', objectFit: 'contain' },
    },
  };
  return <ClerkProvider
    publishableKey={clerkPubKey}
    proxyUrl={clerkProxyUrl}
    appearance={appearance}
    telemetry={{ disabled: true }}
    signInUrl={`${basePath}/sign-in`}
    signUpUrl={`${basePath}/sign-up`}
      signInFallbackRedirectUrl={authFallback}
    signUpFallbackRedirectUrl={authFallback}
    localization={{
      signIn: { start: { title: 'Sign in to your account', subtitle: 'For residents, agency staff and platform administrators' } },
      signUp: { start: { title: 'Create your account', subtitle: 'View your applications or accept an agency invitation' } },
    }}
    routerPush={(to) => setLocation(stripBase(to))}
    routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
  >
    <SessionBridge />
    {renderPages && <div className="applicant-shell" style={agencyTheme(agency)}>
      <header className="banner"><div className="banner-inner"><div className="banner-title">
        {logoImageUrl && <img className="agency-brand-logo" src={logoImageUrl} alt="" aria-hidden="true" />}
        <span className="agency-brand-title">{brandTitle}</span>
        {agency?.branding?.attributionText && <span className="agency-brand-attribution">{agency.branding.attributionText}</span>}
      </div></div></header>
      {agencyDemoNotice(agency) && <p className="agency-demo-notice" role="note">{agencyDemoNotice(agency)} {agency?.jurisdictionIncomeRulesAvailable && <a href="/jurisdiction-rules.html">View jurisdiction rules.</a>}</p>}
      <main className="applicant auth-main content-shell">
        <Switch>
          <Route path="/sign-in/*?"><SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} /><DevelopmentSignIn /></Route>
          <Route path="/sign-up/*?"><SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} /></Route>
          <Route path="/resident/account" component={ResidentWorkspace} />
          <Route path="/resident" component={ResidentWorkspace} />
          <Route path="/vita-practice" component={VitaPractice} />
          <Route path="/setup.html"><Access setup /></Route>
          <Route path="/staff-access"><Access /></Route>
          <Route path="/partner-access"><PartnerAccess /></Route>
          <Route path="/sign-out"><SignOutPage /></Route>
          <Route path="/staff-auth.html" component={WorkspaceEntry} />
          <Route path="/" component={WorkspaceEntry} />
          <Route><h1>Page not found</h1><a href="/">Return home</a></Route>
        </Switch>
      </main>
      <footer className="footer"><div className="footer-inner">Secure account access · Role-based permissions · Development environment: use fictional information only.</div></footer>
    </div>}
  </ClerkProvider>;
}

let root = document.getElementById('staff-auth-root');
const renderPages = Boolean(root);
if (!root) { root = document.createElement('div'); root.hidden = true; document.body.append(root); }
createRoot(root).render(<WouterRouter base={basePath}><ClerkProviderWithRoutes renderPages={renderPages} /></WouterRouter>);

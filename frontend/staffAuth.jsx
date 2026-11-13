import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ClerkProvider, SignIn, SignUp, Show, useAuth, useClerk } from '@clerk/react';
import { publishableKeyFromHost } from '@clerk/react/internal';
import { shadcn } from '@clerk/themes';
import { Switch, Route, Redirect, useLocation, Router as WouterRouter } from 'wouter';
import './staffAuth.css';
import { agencyDemoNotice } from '../public/agencyDemo.js';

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
  await clerkClient.signOut({ redirectUrl: basePath || '/' });
}
function SessionBridge() {
  const clerk = useClerk();
  const { isLoaded } = useAuth();
  useEffect(() => {
    if (isLoaded) { clerkClient = clerk; resolveReady(); }
  }, [clerk, isLoaded]);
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

function Home() {
  return <div className="workspace-home">
    <Show when="signed-in"><Redirect to="/staff-access" /></Show>
    <Show when="signed-out">
      <div className="workspace-intro">
        <p className="workspace-eyebrow">JAWN · Benefits operations</p>
        <h1>One shared workspace. Clear next steps.</h1>
        <p className="workspace-lead">See how a white-label benefits network presents sample records loaded into separate agency databases. Each jurisdiction keeps its own branding, access, program rules, evidence, and decisions.</p>
      </div>
      <p className="workspace-notice" role="note"><strong>Test environment · synthetic records only</strong><span>Use fictional information. SNAP and Medicaid workflows remain separate.</span></p>
      <div className="workspace-entry-grid" aria-label="Choose a workspace">
        <section className="workspace-entry">
          <p className="workspace-entry-label">For applicants</p>
          <h2>Income review</h2>
          <p>Provide income evidence and follow its progress with your agency.</p>
          <a className="button" href="/apply.html">Continue to income review</a>
        </section>
        <section className="workspace-entry">
          <p className="workspace-entry-label">For agency teams</p>
          <h2>Case review</h2>
          <p>Review evidence, apply cited program rules, and record staff decisions.</p>
          <a className="button button-secondary" href="/sign-in">Sign in to your agency</a>
        </section>
        <section className="workspace-entry">
          <p className="workspace-entry-label">For community partners</p>
          <h2>Partner evidence</h2>
          <p>Submit consented work or exemption evidence for agency review.</p>
          <a className="button button-secondary" href="/partner.html">Open partner workspace</a>
        </section>
      </div>
      <div className="workspace-setup-links">
        <p>Setting up an agency? <a href="/setup.html">Establish its owner account</a>. A private setup code is required.</p>
        <p>Operating the full platform? <a href="/platform-owner.html">Open platform-owner setup and console</a>. A separate private setup code is required.</p>
      </div>
    </Show>
  </div>;
}
function Access({ setup = false }) {
  const { isLoaded, isSignedIn } = useAuth();
  const { signOut } = useClerk();
  const [session, setSession] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (isLoaded && isSignedIn) api('/api/session').then(setSession).catch((error) => setError(error.message));
  }, [isLoaded, isSignedIn]);
  useEffect(() => {
    if (!setup && session?.isPlatformOwner) window.location.replace('/platform-owner.html');
    else if (!setup && session?.user) window.location.replace('/caseworker.html');
  }, [setup, session]);
  if (!isLoaded) return <p role="status">Loading secure staff access…</p>;
  if (!isSignedIn) return <><h1>{setup ? 'Set up the agency owner' : 'Staff access'}</h1>
    <p>First sign in or create your Clerk account. Signing up alone does not grant staff or owner permissions.</p>
    <a className="button" href="/sign-in">Sign in with Clerk</a><p><a href="/sign-up">Create a Clerk account</a></p></>;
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
      window.location.replace('/caseworker.html');
    } catch (error) { setError(error.message); } finally { setBusy(false); }
  }
  return <>
    <h1>{setup ? 'Establish the agency owner' : 'Connect your staff account'}</h1>
    <p>You are signed in with Clerk. Access to this agency still requires approval; public signup never grants ownership.</p>
    <p>Setting up or operating the whole platform? <a href="/platform-owner.html">Open platform-owner setup and console</a>.</p>
    {error && <div className="message message-error" role="alert">{error}</div>}
    {!session && !error && <p role="status">Checking agency access…</p>}
    {session?.user && <p>Your agency account is connected{session.user.isOwner ? ' as owner' : ''}. <a href="/caseworker.html">Open the workspace</a>.</p>}
    {session && !session.user && <>
      <section className="section">
        <h2>Already have an agency staff account?</h2>
         <p>A trusted administrator sends a one-time code to your verified work email. Sign in with the Clerk account that uses that same verified email; your agency role, ownership, and case history stay with the account.</p>
        <form onSubmit={(event) => submit(event, false)}>
          <div className="field"><label htmlFor="staff-link-code">Staff account link code</label><input className="input input-wide" id="staff-link-code" name="code" type="password" autoComplete="off" required maxLength={43} /></div>
          <button className="button" disabled={busy}>Connect staff account</button>
        </form>
      </section>
       {session.ownerSetupRequired ? <section className="section">
        <h2>Create the first owner for this agency</h2>
        <p>Use a private Shell code to authorize this account. The owner is an administrator of this agency only.</p>
        <details><summary>Get the private setup code</summary><p>In your private project Shell, run:</p><p><code>node scripts/staff-admin.js setup-owner --agency {session.agencyId}</code></p><p>Codes work once, expire after 30 minutes, and are never placed in a URL.</p></details>
        <form onSubmit={(event) => submit(event, true)}>
          <div className="field"><label htmlFor="owner-code">Owner setup code</label><input className="input input-wide" id="owner-code" name="code" type="password" autoComplete="off" required maxLength={43} /></div>
          <div className="field"><label htmlFor="owner-username">Agency username</label><input className="input input-wide" id="owner-username" name="username" required pattern="[a-z0-9][a-z0-9._-]{2,31}" maxLength={32} autoCapitalize="none" aria-describedby="username-hint" /><span className="hint" id="username-hint">3–32 lowercase letters, numbers, dots, dashes, or underscores.</span></div>
          <div className="field"><label htmlFor="owner-display-name">Agency display name</label><input className="input input-wide" id="owner-display-name" name="displayName" required maxLength={100} /></div>
          <button className="button" disabled={busy}>Establish owner access</button>
        </form>
       </section> : <p>Owner setup is closed. Ask an agency administrator to send a new invitation to your verified work email.</p>}
    </>}
    <p><button className="button button-secondary" onClick={() => signOut({ redirectUrl: basePath || '/' })}>Sign out of Clerk</button></p>
  </>;
}
function ClerkProviderWithRoutes({ renderPages }) {
  const [, setLocation] = useLocation();
  const [agency, setAgency] = useState(null);
  useEffect(() => { api('/api/session').then(setAgency).catch(() => {}); }, []);
  const ink = '#20352f';
  const muted = '#526760';
  const authPrimary = agency?.branding?.primaryColor || '#276253';
  const appearance = {
    theme: shadcn,
    options: { logoPlacement: 'inside', logoLinkUrl: basePath || '/', logoImageUrl: `${window.location.origin}${basePath}/logo.svg` },
    variables: {
      colorPrimary: authPrimary, colorForeground: ink, colorMutedForeground: muted,
      colorDanger: '#963F36', colorBackground: '#FBFCF8', colorInput: '#FFFFFF', colorInputForeground: ink, colorNeutral: ink,
      fontFamily: '"Segoe UI", system-ui, -apple-system, sans-serif', borderRadius: '6px',
    },
    elements: {
      rootBox: { width: '100%', display: 'flex', justifyContent: 'center' },
      cardBox: { width: '440px', maxWidth: '100%', background: '#fff', borderRadius: '8px', overflow: 'hidden' },
      card: { boxShadow: 'none', border: 'none', background: 'transparent' }, footer: { background: 'transparent' },
      headerTitle: { color: ink }, headerSubtitle: { color: muted }, socialButtonsBlockButtonText: { color: ink },
      formFieldLabel: { color: ink }, footerActionLink: { color: authPrimary }, footerActionText: { color: muted },
      dividerText: { color: muted }, identityPreviewEditButton: { color: authPrimary }, formFieldSuccessText: { color: '#286247' },
      alertText: { color: '#963F36' }, formFieldInput: { color: ink, background: '#fff' },
      formButtonPrimary: { minHeight: '44px', color: '#FFFFFF' },
      logoBox: { height: '48px' }, logoImage: { height: '48px', width: '160px', maxHeight: '48px', objectFit: 'contain' },
    },
  };
  return <ClerkProvider
    publishableKey={clerkPubKey}
    proxyUrl={clerkProxyUrl}
    appearance={appearance}
    telemetry={{ disabled: true }}
    signInUrl={`${basePath}/sign-in`}
    signUpUrl={`${basePath}/sign-up`}
    signInFallbackRedirectUrl={`${basePath}/staff-access`}
    signUpFallbackRedirectUrl={`${basePath}/staff-access`}
    localization={{
      signIn: { start: { title: 'Agency staff sign-in', subtitle: 'Sign in securely to request agency access' } },
      signUp: { start: { title: 'Create your staff identity', subtitle: 'Agency approval is required before case access' } },
    }}
    routerPush={(to) => setLocation(stripBase(to))}
    routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
  >
    <SessionBridge />
    {renderPages && <div className="applicant-shell" style={agencyTheme(agency)}>
      <header className="banner"><div className="banner-inner"><div className="banner-title">{agency?.agencyName || 'JAWN'} · Benefits workspace</div></div></header>
      {agencyDemoNotice(agency) && <p className="agency-demo-notice" role="note">{agencyDemoNotice(agency)} {agency?.jurisdictionIncomeRulesAvailable && <a href="/jurisdiction-rules.html">Inspect jurisdiction rules and the ten-agency demo network.</a>}</p>}
      <main className="applicant auth-main">
        <Switch>
          <Route path="/sign-in/*?"><SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} /></Route>
          <Route path="/sign-up/*?"><SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} /></Route>
          <Route path="/setup.html"><Access setup /></Route>
          <Route path="/staff-access"><Access /></Route>
          <Route path="/" component={Home} />
          <Route><h1>Page not found</h1><a href="/">Return home</a></Route>
        </Switch>
      </main>
      <footer className="footer"><div className="footer-inner">Staff identity is managed by Clerk. Agency authorization is enforced separately. Synthetic records only.</div></footer>
    </div>}
  </ClerkProvider>;
}

let root = document.getElementById('staff-auth-root');
const renderPages = Boolean(root);
if (!root) { root = document.createElement('div'); root.hidden = true; document.body.append(root); }
createRoot(root).render(<WouterRouter base={basePath}><ClerkProviderWithRoutes renderPages={renderPages} /></WouterRouter>);

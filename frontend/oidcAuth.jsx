import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Switch, Route, Router as WouterRouter } from 'wouter';
import './staffAuth.css';
import { agencyDemoNotice } from '../public/agencyDemo.js';
import { AuthProvider, performSignOut, useAuth, useUser } from './authContext.jsx';
import WorkspaceEntry from './WorkspaceEntry.jsx';
import ResidentWorkspace from './ResidentWorkspace.jsx';
import VitaPractice from './vita/VitaPractice.jsx';
import PartnerAccess from './PartnerAccess.jsx';

async function api(path, body) {
  const response = await fetch(path, body === undefined ? { credentials: 'same-origin' } : {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message || 'Could not complete this request.');
  return result;
}

export async function waitForStaffAuth() {
  return undefined;
}

export async function signOutStaff() {
  await performSignOut({ redirectUrl: '/' });
}

function useOidcSession() {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const { user } = useUser();
  return {
    isLoaded,
    isSignedIn,
    userId,
    email: user?.primaryEmailAddress?.emailAddress ?? null,
    name: user?.fullName ?? null,
  };
}

function SignInCard({ mode = 'signin' }) {
  const auth = useOidcSession();
  const params = new URLSearchParams(window.location.search);
  const returnTo = params.get('next') || params.get('returnTo') || '/';
  const loginHref = `/auth/oidc/login?returnTo=${encodeURIComponent(returnTo)}`;

  if (!auth.isLoaded) return <p className="message message-info auth-state" role="status">Checking sign-in status…</p>;
  if (auth.isSignedIn) {
    return (
      <section className="workspace-entry box">
        <p className="workspace-entry-label">Signed in</p>
        <h1>You are already signed in</h1>
        <p>{auth.email || auth.name || 'Your OpenID Connect session is active.'}</p>
        <div className="actions">
          <a className="usa-button button" href="/">Continue</a>
          <button type="button" className="usa-button usa-button--outline button button-secondary" onClick={() => void signOutStaff()}>
            Sign out
          </button>
        </div>
      </section>
    );
  }
  return (
    <section className="workspace-entry box">
      <p className="workspace-entry-label">OpenID Connect sign-in</p>
      <h1>{mode === 'signup' ? 'Create or connect your account' : 'Sign in with your identity provider'}</h1>
      <p>Sign in using your organization’s OpenID Connect identity provider. Signing in alone does not grant staff or owner access.</p>
      <a className="usa-button button" href={loginHref}>Continue to sign in →</a>
      <p className="footnote"><a href="/">Return to the public home page</a></p>
    </section>
  );
}

function StaffAccess({ setup = false }) {
  const auth = useOidcSession();
  const [session, setSession] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (auth.isLoaded && auth.isSignedIn) {
      api('/api/session').then(setSession).catch((err) => setError(err.message));
    }
  }, [auth.isLoaded, auth.isSignedIn]);

  if (!auth.isLoaded) return <p className="message message-info auth-state" role="status">Loading secure staff access…</p>;
  if (setup) {
    return (
      <>
        <h1>Agency owner setup is unavailable</h1>
        <p>This deployment has no configured agency service or supported owner-provisioning workflow. Staff access cannot be enabled here.</p>
        <a className="usa-button button" href="/platform-owner.html">Open the platform-owner console</a>
      </>
    );
  }
  if (!auth.isSignedIn) return <SignInCard />;
  if (session?.isPlatformOwner) {
    return (
      <section className="workspace-entry box">
        <p className="workspace-entry-label">Platform owner</p>
        <h1>Your owner console is ready</h1>
        <p>Manage agencies, communication defaults, policy sources, and access history.</p>
        <a className="usa-button button" href="/platform-owner.html">Open owner console</a>
      </section>
    );
  }
  if (session && !session.agencyId) {
    return (
      <>
        <h1>Choose your agency first</h1>
        <p>Agency owners and staff belong to a specific agency. No agency has been selected on this site.</p>
        <a className="usa-button button" href="/">Choose an agency</a>
        <p><a href="/platform-owner.html">Open the independent platform-owner console</a></p>
      </>
    );
  }

  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      await api('/api/staff/link', { code: fields.get('code') });
      await api('/api/workspace/selection', { agencyId: session.agencyId });
      window.location.replace('/');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>Connect your staff account</h1>
      <p>Agency: <strong>{session?.agencyName || 'Checking agency…'}</strong>. Enter the one-time access code provided by your administrator.</p>
      {error && <div className="message message-error" role="alert">{error}</div>}
      <form onSubmit={submit} className="staff-link-form">
        <label htmlFor="staff-link-code">One-time access code</label>
        <input id="staff-link-code" name="code" className="usa-input" required autoComplete="one-time-code" />
        <button type="submit" className="usa-button button" disabled={busy}>{busy ? 'Connecting…' : 'Connect staff account'}</button>
      </form>
    </>
  );
}

function OidcApp() {
  const auth = useOidcSession();
  const [session, setSession] = useState(null);
  useEffect(() => {
    api('/api/session').then(setSession).catch(() => {});
  }, []);
  const demo = agencyDemoNotice(session);

  return (
    <div className="auth-shell">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <header className="banner">
        <div className="banner-inner">
          <a className="banner-title" href="/">{session?.agencyName || 'Benefits and Services'}</a>
        </div>
      </header>
      {demo && <div className="demo-banner" role="note">{demo.text}</div>}
      <main id="main-content" className="applicant" tabIndex={-1}>
        <WouterRouter>
          <Switch>
            <Route path="/sign-in">{() => <SignInCard mode="signin" />}</Route>
            <Route path="/sign-up">{() => <SignInCard mode="signup" />}</Route>
            <Route path="/setup.html">{() => <StaffAccess setup />}</Route>
            <Route path="/staff-access">{() => <StaffAccess />}</Route>
            <Route path="/partner-access">{() => <PartnerAccess isLoaded={auth.isLoaded} isSignedIn={auth.isSignedIn} onSignOut={signOutStaff} />}</Route>
            <Route path="/resident">{() => <ResidentWorkspace isLoaded={auth.isLoaded} isSignedIn={auth.isSignedIn} onSignOut={signOutStaff} />}</Route>
            <Route path="/resident/account">{() => <ResidentWorkspace accountView isLoaded={auth.isLoaded} isSignedIn={auth.isSignedIn} onSignOut={signOutStaff} />}</Route>
            <Route path="/vita-practice">{() => <VitaPractice isLoaded={auth.isLoaded} isSignedIn={auth.isSignedIn} onSignOut={signOutStaff} />}</Route>
            <Route>{() => <WorkspaceEntry isLoaded={auth.isLoaded} isSignedIn={auth.isSignedIn} onSignOut={signOutStaff} />}</Route>
          </Switch>
        </WouterRouter>
      </main>
    </div>
  );
}

const rootEl = document.getElementById('staff-auth-root');
if (rootEl) {
  createRoot(rootEl).render(<AuthProvider><OidcApp /></AuthProvider>);
}

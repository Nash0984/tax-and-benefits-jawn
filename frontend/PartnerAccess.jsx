import React, { useState } from 'react';
import { useAuth } from './authContext.jsx';

const AGENCY_ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,63}$/;

async function requestPartnerAccess(body) {
  const response = await fetch('/api/partner/invitations/claim', {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  let result = {};
  try { result = await response.json(); } catch { /* show a useful generic error below */ }
  if (!response.ok) throw new Error(result.message || 'The partner invitation could not be accepted.');
  return result;
}

function accountLink(path, agencyId) {
  const returnTo = agencyId ? `/partner-access?agency=${encodeURIComponent(agencyId)}` : '/partner-access';
  return `${path}?redirect_url=${encodeURIComponent(returnTo)}`;
}

export default function PartnerAccess() {
  const { isLoaded, isSignedIn } = useAuth();
  const agencyId = new URLSearchParams(window.location.search).get('agency') ?? '';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  if (!isLoaded) return <p className="message message-info auth-state" role="status">Checking your sign-in…</p>;

  if (!isSignedIn) {
    return <section className="workspace-entry box">
      <p className="workspace-entry-label">Community partner access</p>
      <h1>Sign in to accept your invitation</h1>
      <p>Use the account with the same verified work email that received the invitation. After signing in, return here and enter the one-time code.</p>
      <div className="button-row">
        <a className="usa-button button" href={accountLink('/sign-in', agencyId)}>Sign in</a>
        <a className="usa-button usa-button--outline button button-secondary" href={accountLink('/sign-up', agencyId)}>Create an account</a>
      </div>
    </section>;
  }

  if (!AGENCY_ID_PATTERN.test(agencyId)) {
    return <section className="workspace-entry box">
      <p className="workspace-entry-label">Community partner access</p>
      <h1>Open your agency’s invitation link</h1>
      <p>The invitation is tied to the agency that issued it. Ask that agency to send you its partner access link.</p>
    </section>;
  }

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const result = await requestPartnerAccess({
        agencyId,
        code: fields.get('code'),
        displayName: fields.get('displayName'),
      });
      setSuccess(`Your partner access for ${result.partnerName} is ready.`);
      form.reset();
    } catch (requestError) {
      setError(requestError.message || 'The partner invitation could not be accepted.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="workspace-entry box">
    <p className="workspace-entry-label">Community partner access</p>
    <h1>Accept your partner invitation</h1>
    <p>Your account is linked to the partner organization that invited you. The organization’s signing key separately verifies evidence sent through the portal.</p>
    {error && <p className="message message-error" role="alert">{error}</p>}
    {success ? <div className="message message-success" role="status">
      <p>{success}</p>
      <a className="usa-button button" href="/partner.html">Open partner portal</a>
    </div> : <form onSubmit={submit}>
      <div className="field">
        <label className="usa-label" htmlFor="partner-access-name">Your name</label>
        <input className="usa-input input input-wide" id="partner-access-name" name="displayName" autoComplete="name" required maxLength={100} />
        <span className="usa-hint hint">This name appears in your partner organization’s access list.</span>
      </div>
      <div className="field">
        <label className="usa-label" htmlFor="partner-access-code">One-time invitation code</label>
        <input className="usa-input input input-wide" id="partner-access-code" name="code" type="password" autoComplete="off" inputMode="text" required maxLength={43} pattern="[A-Za-z0-9_-]{43}" />
        <span className="usa-hint hint">The code expires after 30 minutes and works once. It must match the verified email on your account.</span>
      </div>
      <button className="usa-button" type="submit" disabled={busy}>
        {busy ? 'Checking invitation…' : 'Accept invitation'}
      </button>
    </form>}
  </section>;
}

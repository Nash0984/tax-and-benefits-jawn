import React, { useEffect, useState } from 'react';
import { useAuth, useClerk, useUser } from '@clerk/react';
import OwnerAgencyAccess from './OwnerAgencyAccess.jsx';
import OwnerDevelopmentAccounts from './OwnerDevelopmentAccounts.jsx';

const ROLE_LINKS = [
  {
    label: 'Support staff',
    title: 'Open agency support',
    description: 'Manage support requests, appointments and referrals.',
    href: '/support.html',
  },
  {
    label: 'Applicant income',
    title: 'Submit income information',
    description: 'Provide income details and follow the agency’s review.',
    href: '/apply.html',
  },
  {
    label: 'Applicant consent',
    title: 'Review or update consent',
    description: 'Manage consent for sharing eligible evidence with a partner.',
    href: '/consent.html',
  },
  {
    label: 'Community partner',
    title: 'Submit partner evidence',
    description: 'Send consented work or exemption evidence for agency review.',
    href: '/partner.html',
  },
  {
    label: 'Agency team',
    title: 'Request or open staff access',
    description: 'Open your staff workspace or accept an invitation from your agency.',
    href: '/staff-access',
    staff: true,
  },
  {
    label: 'Reviewer',
    title: 'Review program evidence',
    description: 'Review evidence and record decisions under the agency’s program rules.',
    href: '/review.html',
  },
  {
    label: 'Agency administrator',
    title: 'Manage agency staff',
    description: 'Invite staff and manage their roles within this agency.',
    href: '/staff-management.html',
  },
  {
    label: 'Agency owner',
    title: 'Set up agency ownership',
    description: 'Use an authorized setup code to establish this agency’s first administrator.',
    href: '/setup.html',
  },
];

function displayIdentity(user) {
  return user?.fullName
    || user?.primaryEmailAddress?.emailAddress
    || user?.emailAddresses?.[0]?.emailAddress
    || 'Signed-in account';
}

function supportedUrl(value) {
  if (typeof value !== 'string' || !value) return null;
  try {
    const parsed = new URL(value);
    if (!['https:', 'http:'].includes(parsed.protocol) || !parsed.origin || !value.endsWith('/')) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

async function entryRequest(path, body) {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'include',
    cache: 'no-store',
    headers: body === undefined ? { accept: 'application/json' } : {
      accept: 'application/json',
      'content-type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let result = {};
  try {
    result = await response.json();
  } catch {
    // Keep a useful generic message when an endpoint returns no JSON body.
  }
  if (!response.ok) {
    const error = new Error(result.message || 'The request could not be completed.');
    error.status = response.status;
    throw error;
  }
  return result;
}

export default function WorkspaceEntry() {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const { user } = useUser();
  const { signOut } = useClerk();
  const [entry, setEntry] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [agencyChoice, setAgencyChoice] = useState('');
  const [busy, setBusy] = useState('');
  const [actionMessage, setActionMessage] = useState('');

  useEffect(() => {
    if (!isLoaded) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setEntry(null);
    setAgencyChoice('');
    fetch('/api/entry', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: { accept: 'application/json' },
      signal: controller.signal,
    }).then(async (response) => {
      let result = {};
      try { result = await response.json(); } catch { /* handled below */ }
      if (!response.ok) throw new Error(result.message || 'Workspace options could not be loaded.');
      return result;
    }).then((result) => {
      if (!controller.signal.aborted) setEntry(result);
    }).catch((requestError) => {
      if (!controller.signal.aborted) setError(requestError.message || 'Workspace options could not be loaded.');
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [isLoaded, isSignedIn, userId, retry]);

  const agencies = Array.isArray(entry?.agencies)
    ? [...entry.agencies].sort((a, b) => String(a.displayName).localeCompare(String(b.displayName))) : [];
  const selectedAgency = agencies.find((agency) => String(agency.agencyId) === agencyChoice);

  async function switchAccount() {
    setBusy('signout');
    setActionMessage('');
    try {
      await entryRequest('/api/entry/signout', {});
      await signOut({ redirectUrl: '/' });
    } catch (requestError) {
      setBusy('');
      setActionMessage(requestError.message || 'The account could not be signed out. Please try again.');
    }
  }

  async function openSelectedAgency() {
    if (selectedAgency?.previewEntry) {
      setBusy('agency');
      setActionMessage('');
      try {
        await entryRequest('/api/development/agency', { agencyId: selectedAgency.agencyId });
        window.location.assign('/');
      } catch (error) {
        setActionMessage(error.message || 'The agency could not be opened. Try again.');
        setBusy('');
      }
      return;
    }
    const target = supportedUrl(selectedAgency?.url);
    if (target) window.location.assign(target);
  }

  function openResume() {
    const target = supportedUrl(entry?.resume?.url);
    if (target) window.location.assign(target);
  }

  async function openStaffWorkspace() {
    if (!entry?.currentAgencyId) return;
    setBusy('staff');
    setActionMessage('');
    try {
      await entryRequest('/api/workspace/selection', { agencyId: entry.currentAgencyId });
    } catch (error) {
      if (![401, 403].includes(error.status)) {
        setActionMessage(`Could not save your workspace preference. ${error.message}`);
        setBusy('');
        return;
      }
      // Missing grants are handled by staff access's invitation path.
    }
      window.location.assign('/staff-access');
  }

  if (!isLoaded || loading) {
    return (
      <div className="workspace-home" aria-busy="true">
        <div className="workspace-intro">
          <p className="workspace-eyebrow">Benefits and services</p>
          <h1>Loading your workspace</h1>
          <p className="workspace-lead">Checking your account and available agencies.</p>
        </div>
        <p className="message message-info" role="status">Loading workspace options…</p>
      </div>
    );
  }

  return (
    <div className="workspace-home">
      <header className="workspace-intro">
        <p className="workspace-eyebrow">{entry?.isPlatformOwner ? 'Platform administration' : 'Benefits and services'}</p>
        <h1>{entry?.isPlatformOwner ? 'Welcome back' : 'Choose your workspace'}</h1>
        <p className="workspace-lead">
          {entry?.isPlatformOwner
            ? 'Open an agency workspace or manage platform settings in your owner console.'
            : 'Choose an agency to apply for services, submit evidence or open your staff workspace.'}
        </p>
        {entry?.sharedPreview && !entry?.currentAgencyId && <p className="section-note">
          Shared development preview: agencies use this address with separate accounts and records.
          Your agency role does not give access to other agencies. Only platform owners can request cross-agency access.
        </p>}
      </header>

      {entry?.isPlatformOwner && <OwnerAgencyAccess publicAgencies={agencies} />}

      {entry?.isPlatformOwner && (
        <section className="workspace-entry workspace-owner-start box" aria-labelledby="owner-start-heading">
          <p className="workspace-entry-label">Platform owner</p>
          <h2 id="owner-start-heading">Manage the platform</h2>
          <p>Open an agency with recorded, time-limited access, manage communication defaults or review policy sources and access history.</p>
          <a className="usa-button button" href="/platform-owner.html">Open owner console</a>
        </section>
      )}

      {entry?.isPlatformOwner && entry?.sharedPreview && <OwnerDevelopmentAccounts />}

      {isSignedIn ? <section className="workspace-entry workspace-account box" aria-labelledby="identity-heading">
        <p className="workspace-entry-label">Signed in as</p>
        <h2 id="identity-heading">{displayIdentity(user)}</h2>
        {isSignedIn && (
          <div className="button-row">
            <button className="usa-button usa-button--outline button button-secondary" type="button" onClick={switchAccount} disabled={busy === 'signout'}>
              {busy === 'signout' ? 'Signing out…' : 'Switch account'}
            </button>
          </div>
        )}
        {isSignedIn && <p className="footnote">On a shared device, sign out when you finish.</p>}
        {actionMessage && <p className="message message-warning" role="status">{actionMessage}</p>}
      </section> : <p className="workspace-setup-links">
        <strong id="identity-heading">Signed out</strong>
        <span>Agency staff or platform administrator? <a href="/sign-in">Sign in</a>.</span>
      </p>}

      {error ? (
        <section className="message message-error" role="alert" aria-live="assertive">
          <strong>Workspace options unavailable</strong>
          <p>{error}</p>
          <div className="button-row">
            <button className="usa-button usa-button--outline button button-secondary" type="button" onClick={() => setRetry((value) => value + 1)}>
              Try again
            </button>
          </div>
        </section>
      ) : (
        <>
          {entry?.resume && (
            <section className="workspace-entry box" aria-labelledby="resume-heading">
              <p className="workspace-entry-label">Returning staff</p>
              <h2 id="resume-heading">Resume {entry.resume.displayName}</h2>
              <p>Return to your last workspace. Your agency access is checked when you open it.</p>
              {supportedUrl(entry.resume.url) ? (
                <button className="usa-button button" type="button" onClick={openResume}>Resume this workspace</button>
              ) : (
                <p className="message message-warning" role="note">This workspace has no supported destination right now. Contact the agency for another route.</p>
              )}
            </section>
          )}

          {!entry?.isPlatformOwner && agencies.length > 0 && (
            <section className="workspace-entry box" aria-labelledby="agency-heading">
              <p className="workspace-entry-label">Choose an agency</p>
              <h2 id="agency-heading">Find your agency</h2>
              {new URLSearchParams(window.location.search).get('entry') === 'choose-agency' &&
                <p className="message message-info" role="status">Select the agency that provides the service you need.</p>}
              <p>Agency staff access requires an invitation. Applicants and community partners can use the agency’s public services.</p>
              <div className="field">
                <label className="usa-label" htmlFor="workspace-agency">Agency workspace</label>
                <select
                  className="usa-select input input-wide"
                  id="workspace-agency"
                  value={agencyChoice}
                  onChange={(event) => setAgencyChoice(event.target.value)}
                >
                  <option value="">Choose an agency…</option>
                  {agencies.map((agency) => (
                    <option key={agency.agencyId} value={String(agency.agencyId)}>
                      {agency.displayName}{agency.stateCode ? ` · ${agency.stateCode}` : ''}
                    </option>
                  ))}
                </select>
              </div>
              {selectedAgency && (selectedAgency.previewEntry || supportedUrl(selectedAgency.url) ? (
                <button className="usa-button button" type="button" onClick={openSelectedAgency} disabled={busy === 'agency'}>
                  {busy === 'agency' ? 'Opening agency…' : 'Open selected agency'}
                </button>
              ) : (
                <p className="message message-warning" role="status">
                  The public website for {selectedAgency.displayName} is not available at this address yet.
                  {' '}Contact the agency for its current website.
                </p>
              ))}
            </section>
          )}

          {entry?.currentAgencyId != null && (
            <section aria-labelledby="roles-heading">
              <div className="section">
                <p className="workspace-entry-label">Current agency</p>
                <h2 id="roles-heading">What do you need to do?</h2>
                <p className="section-note">
                  Choose the service you need. Staff tools require the appropriate agency role.
                </p>
                <div className="workspace-entry-grid" aria-label="Agency role actions">
                  {ROLE_LINKS.map((link) => (
                    <article className="workspace-entry box" key={link.href}>
                      <p className="workspace-entry-label">{link.label}</p>
                      <h2>{link.title}</h2>
                      <p>{link.description}</p>
                      {link.staff ? (
                        <button className="usa-button usa-button--outline button button-secondary" type="button" onClick={openStaffWorkspace} disabled={busy === 'staff'}>
                          {busy === 'staff' ? 'Opening staff access…' : 'Open staff access'}
                        </button>
                      ) : (
                        <a className="usa-button usa-button--outline button button-secondary" href={link.href}>{link.title}</a>
                      )}
                    </article>
                  ))}
                </div>
              </div>
            </section>
          )}

          {!entry?.isPlatformOwner && <section className="workspace-setup-links" aria-label="Platform administration">
            <p>Platform administrator? <a href="/platform-owner.html">Open the owner console</a>.</p>
          </section>}

          {entry?.preferenceStatus === 'unavailable' && (
            <section className="message message-info" aria-labelledby="preference-heading">
              <strong id="preference-heading">Workspace preference</strong>
              <p>
                A saved workspace preference is unavailable. Ask your agency administrator to confirm your access and workspace address.
              </p>
            </section>
          )}
        </>
      )}

      <p className="workspace-notice message message-warning" role="note">
        <strong>Test environment · synthetic records only</strong>
        <span>Use fictional information. SNAP and Medicaid workflows remain separate.</span>
      </p>
    </div>
  );
}

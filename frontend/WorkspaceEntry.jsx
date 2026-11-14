import React, { useEffect, useState } from 'react';
import { useAuth, useClerk, useUser } from '@clerk/react';

const ROLE_LINKS = [
  {
    label: 'Support staff',
    title: 'Open agency support',
    description: 'Track requests, contact practice, appointments and human handoffs under agency contact rules.',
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
    description: 'Staff permissions are granted separately from signing in. If access is not linked, staff access explains how to request an invitation.',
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
    description: 'Administrators manage agency membership and access; this does not grant platform-wide authority.',
    href: '/staff-management.html',
  },
  {
    label: 'Agency owner',
    title: 'Set up agency ownership',
    description: 'Agency ownership is limited to one agency and requires its separate setup authorization.',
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

  const agencies = Array.isArray(entry?.agencies) ? entry.agencies : [];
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

  function openSelectedAgency() {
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
          <h1>Finding your next step</h1>
          <p className="workspace-lead">Checking the workspaces available to this identity.</p>
        </div>
        <p className="message message-info" role="status">Loading workspace options…</p>
      </div>
    );
  }

  return (
    <div className="workspace-home">
      <header className="workspace-intro">
        <p className="workspace-eyebrow">Benefits and services</p>
        <h1>Your identity, your next step.</h1>
        <p className="workspace-lead">
          Choose a destination deliberately. Signing in identifies you; it does not choose an agency or grant a staff role.
        </p>
      </header>

      <section className="workspace-entry box" aria-labelledby="identity-heading">
        <p className="workspace-entry-label">Active identity</p>
        <h2 id="identity-heading">{isSignedIn ? displayIdentity(user) : 'Signed out'}</h2>
        <p>
          {isSignedIn
            ? 'This is the Clerk identity currently active in this browser.'
            : 'No Clerk identity is currently signed in. You can still use public applicant and partner routes.'}
        </p>
        {isSignedIn && (
          <div className="button-row">
            <button className="button button-secondary" type="button" onClick={switchAccount} disabled={busy === 'signout'}>
              {busy === 'signout' ? 'Signing out…' : 'Switch account'}
            </button>
          </div>
        )}
        <p className="footnote">
          Shared browser? Confirm the identity above before continuing. Sign out before handing this device to someone else.
        </p>
        {actionMessage && <p className="message message-warning" role="status">{actionMessage}</p>}
      </section>

      {error ? (
        <section className="message message-error" role="alert" aria-live="assertive">
          <strong>Workspace options unavailable</strong>
          <p>{error}</p>
          <div className="button-row">
            <button className="button button-secondary" type="button" onClick={() => setRetry((value) => value + 1)}>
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
              <p>This destination is offered for your deliberate choice and will be checked again by the server.</p>
              {supportedUrl(entry.resume.url) ? (
                <button className="button" type="button" onClick={openResume}>Resume this workspace</button>
              ) : (
                <p className="message message-warning" role="note">This workspace has no supported destination right now. Contact the agency for another route.</p>
              )}
            </section>
          )}

          {agencies.length > 0 && (
            <section className="workspace-entry box" aria-labelledby="agency-heading">
              <p className="workspace-entry-label">Choose an agency</p>
              <h2 id="agency-heading">Select a destination</h2>
              {new URLSearchParams(window.location.search).get('entry') === 'choose-agency' &&
                <p className="message message-info" role="status">Choose an agency first to open that service. No agency was selected for you.</p>}
              <p>Choosing an agency only opens its validated destination. It does not set your active agency or grant access.</p>
              <div className="field">
                <label htmlFor="workspace-agency">Agency workspace</label>
                <select
                  className="input input-wide"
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
              {selectedAgency && (supportedUrl(selectedAgency.url) ? (
                <button className="button" type="button" onClick={openSelectedAgency}>Open selected agency</button>
              ) : (
                <p className="message message-warning" role="status">
                  {selectedAgency.displayName} does not have a public preview destination yet.
                  {' '}The platform owner must verify an agency-specific hostname and configure ingress before publishing its link.
                  {' '}For local development, use its configured .localhost hostname. Do not treat the neutral preview as an agency workspace.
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
                  Each route serves a distinct responsibility. Agency staff roles are enforced separately; applicants, partners, reviewers, administrators, and owners do not inherit one another’s permissions.
                </p>
                <div className="workspace-entry-grid" aria-label="Agency role actions">
                  {ROLE_LINKS.map((link) => (
                    <article className="workspace-entry box" key={link.href}>
                      <p className="workspace-entry-label">{link.label}</p>
                      <h2>{link.title}</h2>
                      <p>{link.description}</p>
                      {link.staff ? (
                        <button className="button button-secondary" type="button" onClick={openStaffWorkspace} disabled={busy === 'staff'}>
                          {busy === 'staff' ? 'Opening staff access…' : 'Open staff access'}
                        </button>
                      ) : (
                        <a className="button button-secondary" href={link.href}>{link.title}</a>
                      )}
                    </article>
                  ))}
                </div>
              </div>
            </section>
          )}

          <section className="workspace-setup-links" aria-label="Platform administration">
            <p>
              Platform-wide authority is separate from agency roles.{' '}
              <a href="/platform-owner.html">Open the platform-owner console</a>.
              {entry?.isPlatformOwner && ' Only that console can elevate platform-owner access.'}
            </p>
          </section>

          {entry?.preferenceStatus && (
            <section className="message message-info" aria-labelledby="preference-heading">
              <strong id="preference-heading">Workspace preference</strong>
              <p>
                {entry.preferenceStatus === 'available' && 'A saved workspace preference is available, but no destination is selected automatically.'}
                {entry.preferenceStatus === 'none' && 'No workspace preference is saved. Choose a destination when you are ready.'}
                {entry.preferenceStatus === 'unavailable' && 'A saved workspace preference is unavailable. Confirm your agency access; for the hosted preview, the platform owner must verify the agency hostname and configure ingress.'}
                {entry.preferenceStatus === 'owner_requires_elevation' && 'This identity requires platform-owner elevation before its workspace preference can be used. Only the platform-owner console can elevate access.'}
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

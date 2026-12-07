import React, { useEffect, useState } from 'react';
import { useAuth, useClerk, useUser } from '@clerk/react';
import OwnerAgencyAccess from './OwnerAgencyAccess.jsx';
import OwnerDevelopmentAccounts from './OwnerDevelopmentAccounts.jsx';
import EntryAgencySelection from './EntryAgencySelection.jsx';
import EntryIdentity from './EntryIdentity.jsx';
import EntryTasks from './EntryTasks.jsx';
import { entryExperience } from '../public/entryExperience.js';
import './Entry.css';

function supportedUrl(value) {
  if (typeof value !== 'string' || !value || value.trim() !== value) return null;
  if (value.includes('?') || value.includes('#')) return null;
  try {
    const parsed = new URL(value);
    if (!['https:', 'http:'].includes(parsed.protocol)
      || !parsed.origin
      || parsed.username
      || parsed.password
      || parsed.pathname !== '/'
      || parsed.search
      || parsed.hash) return null;
    return `${parsed.origin}/`;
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
      if (!response.ok) throw new Error(result.message || 'Your services could not be loaded.');
      return result;
    }).then((result) => {
      if (!controller.signal.aborted) setEntry(result);
    }).catch((requestError) => {
      if (!controller.signal.aborted) setError(requestError.message || 'Your services could not be loaded.');
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [isLoaded, isSignedIn, userId, retry]);

  const agencies = Array.isArray(entry?.agencies)
    ? [...entry.agencies].sort((a, b) => String(a.displayName).localeCompare(String(b.displayName))) : [];
  const selectedAgency = agencies.find((agency) => String(agency.agencyId) === agencyChoice);
  const experience = entry ? entryExperience(entry) : null;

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
    if (!selectedAgency) return;
    if (selectedAgency.previewEntry) {
      setBusy('agency');
      setActionMessage('');
      try {
        await entryRequest('/api/development/agency', { agencyId: selectedAgency.agencyId });
        window.location.assign('/staff-auth.html');
      } catch (requestError) {
        setActionMessage(requestError.message || 'The agency could not be opened. Try again.');
        setBusy('');
      }
      return;
    }
    const base = supportedUrl(selectedAgency.url);
    if (base) window.location.assign(new URL('/staff-auth.html', base).href);
  }

  async function openDestination(destination) {
    if (!destination?.href) return;
    if (entry?.membership && entry.currentAgencyId != null) {
      setBusy(`destination:${destination.id}`);
      setActionMessage('');
      try {
        await entryRequest('/api/workspace/selection', { agencyId: entry.currentAgencyId });
      } catch (requestError) {
        if (![401, 403].includes(requestError.status)) {
          setActionMessage(`Could not remember your agency selection. ${requestError.message}`);
          setBusy('');
          return;
        }
        // Destination services remain responsible for checking access.
      }
      window.location.assign(destination.href);
      return;
    }
    window.location.assign(destination.href);
  }

  async function openPrimary() {
    if (experience?.primaryDestination) await openDestination(experience.primaryDestination);
  }

  if (!isLoaded || loading) {
    return (
      <div className="workspace-home entry-home" aria-busy="true">
        <div className="workspace-intro">
          <p className="workspace-eyebrow">Benefits and services</p>
          <h1>Loading your services</h1>
          <p className="workspace-lead">Checking your account and available services.</p>
        </div>
        <div className="entry-skeleton" role="status" aria-label="Loading services">
          <span />
          <span />
          <span />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="workspace-home entry-home">
        <div className="workspace-intro">
          <p className="workspace-eyebrow">Benefits and services</p>
          <h1>Your services are unavailable</h1>
          <p className="workspace-lead">We couldn’t check the services connected to this account.</p>
        </div>
        <section className="message message-error entry-error" role="alert" aria-live="assertive">
          <strong>Service information unavailable</strong>
          <p>{error}</p>
          <button className="usa-button usa-button--outline button button-secondary" type="button" onClick={() => setRetry((value) => value + 1)}>
            Try again
          </button>
        </section>
        {isSignedIn && <EntryIdentity identity={user} onSwitch={switchAccount} busy={busy === 'signout'} />}
      </div>
    );
  }

  return (
    <div className={`workspace-home entry-home entry-home--${experience?.kind || 'visitor'}`}>
      <header className="workspace-intro entry-intro">
        <p className="workspace-eyebrow">
          {experience?.kind === 'owner' ? 'Platform owner access' : 'Benefits and services'}
        </p>
        <h1>{experience?.title || 'Benefits and services'}</h1>
        <p className="workspace-lead">{experience?.description || 'Choose a service to continue.'}</p>
        {entry?.sharedPreview && !entry?.currentAgencyId && (
          <p className="section-note">
            Choose your agency to continue. Agency records and access remain separate.
          </p>
        )}
        {experience?.primaryDestination && (
          <button className="usa-button button entry-primary" type="button" onClick={openPrimary} disabled={Boolean(busy)}>
            {busy.startsWith('destination:') ? 'Opening service…' : experience.primaryDestination.title}
          </button>
        )}
      </header>

      {entry?.isPlatformOwner && <OwnerAgencyAccess publicAgencies={agencies} />}
      {entry?.isPlatformOwner && entry?.sharedPreview && <OwnerDevelopmentAccounts />}

      {entry?.canPublishSharedPolicy && (
        <section className="workspace-entry box entry-owner-control" aria-labelledby="shared-policy-heading">
          <p className="workspace-entry-label">Platform policy</p>
          <h2 id="shared-policy-heading">Shared reference publishing</h2>
          <p>Review corrections and confirm the effective dates of shared rule tables before publishing.</p>
          <a className="usa-button button" href="/platform-reference-publication.html">Open policy publishing</a>
        </section>
      )}

      {isSignedIn && <EntryIdentity identity={user} onSwitch={switchAccount} busy={busy === 'signout'} />}

      {actionMessage && <p className="message message-warning" role="status">{actionMessage}</p>}

      {entry?.resume && (
        <section className="workspace-entry box entry-resume" aria-labelledby="resume-heading">
          <p className="workspace-entry-label">Return to an agency</p>
          <h2 id="resume-heading">Resume {entry.resume.displayName}</h2>
          <p>Continue to this agency. Its services check your access when you open them.</p>
          {supportedUrl(entry.resume.url) ? (
            <button className="usa-button button" type="button" onClick={() => {
              const target = supportedUrl(entry.resume.url);
              if (target) window.location.assign(target);
            }}>Return to this agency</button>
          ) : (
            <p className="message message-warning" role="note">This agency’s website is not available right now. Contact the agency for another way to get help.</p>
          )}
        </section>
      )}

      {experience && <EntryTasks experience={experience} onOpen={openDestination} busy={busy} />}

      {!entry?.isPlatformOwner && (
        <EntryAgencySelection
          agencies={agencies}
          selectedAgency={selectedAgency}
          selectedAgencyCanOpen={Boolean(selectedAgency?.previewEntry || supportedUrl(selectedAgency?.url))}
          value={agencyChoice}
          onChange={setAgencyChoice}
          onOpen={openSelectedAgency}
          busy={busy === 'agency'}
          show={agencies.length > 0 && (!entry?.currentAgencyId
            || new URLSearchParams(window.location.search).get('entry') === 'choose-agency')
            && experience?.kind !== 'partner'}
          forced={new URLSearchParams(window.location.search).get('entry') === 'choose-agency'}
          kind={experience?.kind}
        />
      )}

      {entry?.preferenceStatus === 'unavailable' && (
        <section className="message message-info" aria-labelledby="preference-heading">
          <strong id="preference-heading">Remembered agency unavailable</strong>
          <p>Ask your agency administrator to confirm your access and the agency website address.</p>
        </section>
      )}

      {(experience?.kind === 'unlinked' || experience?.kind === 'visitor') && (
        <section className="entry-choice-panel" aria-labelledby="entry-choice-heading">
          <p className="workspace-entry-label">Choose how to continue</p>
          <h2 id="entry-choice-heading">Use the service that fits your role</h2>
          <p>These options start separate access processes. Choosing one does not grant an account or agency permission.</p>
          <div className="entry-choice-links">
            <a href="/resident">Use resident account services</a>
            <a href="/staff-access">Request or use a staff invitation</a>
            <a href="/partner.html">Partner access and evidence</a>
          </div>
        </section>
      )}

      <p className="workspace-notice message message-warning" role="note">
        <strong>Test records only</strong>
        <span>Use fictional information. SNAP and Medicaid workflows remain separate.</span>
      </p>
    </div>
  );
}

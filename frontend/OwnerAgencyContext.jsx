import React, { useEffect, useMemo, useState } from 'react';

async function request(path, { method = 'GET', body, signal } = {}) {
  const response = await fetch(path, {
    method,
    credentials: 'include',
    cache: 'no-store',
    headers: body === undefined
      ? { accept: 'application/json' }
      : { accept: 'application/json', 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    ...(signal ? { signal } : {}),
  });
  let result = {};
  try {
    result = await response.json();
  } catch {
    // Preserve a useful generic message for non-JSON responses.
  }
  if (!response.ok) {
    const error = new Error(result.message || 'The request could not be completed.');
    error.status = response.status;
    throw error;
  }
  return result;
}

export default function OwnerAgencyContext() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [busyAgency, setBusyAgency] = useState('');
  const [clearing, setClearing] = useState(false);
  const [actionError, setActionError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    request('/api/platform/session', { signal: controller.signal })
      .then((result) => {
        if (!result.isPlatformOwner) {
          throw new Error('Your account does not have platform-owner access. Return to the owner console or sign in with an owner account.');
        }
        if (!controller.signal.aborted) setSession(result);
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) setError(requestError.message || 'The agency list could not be loaded.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [retry]);

  const agencies = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return (Array.isArray(session?.agencies) ? session.agencies : [])
      .filter((agency) => !query
        || `${agency.displayName} ${agency.agencyId}`.toLocaleLowerCase().includes(query))
      .sort((left, right) => String(left.displayName).localeCompare(String(right.displayName)));
  }, [search, session]);
  const selectedAgency = session?.selectedAgency;

  async function openAgency(agency) {
    if (busyAgency) return;
    setBusyAgency(agency.agencyId);
    setActionError('');
    try {
      const result = await request('/api/platform/agency-context', {
        method: 'POST',
        body: { agencyId: agency.agencyId },
      });
      if (result.caseworkUrl !== '/caseworker.html') {
        throw new Error('The casework destination was not recognized. No agency context was opened.');
      }
      window.location.assign('/caseworker.html');
    } catch (requestError) {
      setActionError(requestError.message || 'Casework for the selected agency could not be opened.');
      setBusyAgency('');
    }
  }

  async function clearContext() {
    if (clearing) return;
    setClearing(true);
    setActionError('');
    try {
      await request('/api/platform/agency-context', { method: 'DELETE' });
      window.location.reload();
    } catch (requestError) {
      setActionError(requestError.message || 'The current agency context could not be cleared.');
      setClearing(false);
    }
  }

  return (
    <section className="workspace-entry entry-choice-panel workspace-owner-context" aria-labelledby="owner-agency-heading">
      <p className="workspace-entry-label">Platform owner</p>
      <h2 id="owner-agency-heading">{selectedAgency ? 'Selected agency for casework' : 'Choose an agency for casework'}</h2>
      <p>
        {selectedAgency
          ? `Your current casework context is ${selectedAgency.displayName}. Agency staff accounts and permissions remain separate.`
          : 'Select an agency before opening its casework. Your platform-owner identity stays distinct from agency staff.'}
      </p>

      {loading && <p role="status" aria-live="polite">Loading agencies…</p>}
      {error && (
        <div className="message message-error entry-error" role="alert" aria-live="assertive">
          <strong>Agency list unavailable</strong>
          <p>{error}</p>
          <button className="usa-button usa-button--outline button button-secondary" type="button" onClick={() => setRetry((value) => value + 1)}>
            Try again
          </button>
        </div>
      )}

      {selectedAgency && (
        <div className="entry-choice-links" aria-label="Selected agency actions">
          <a href="/caseworker.html">Continue to casework</a>
          <button className="button button-secondary" type="button" onClick={clearContext} disabled={clearing}>
            {clearing ? 'Clearing agency…' : 'Clear agency selection'}
          </button>
        </div>
      )}

      {!selectedAgency && !loading && !error && (
        <>
          <div className="field">
            <label className="usa-label" htmlFor="owner-agency-search">Search agencies</label>
            <input
              className="input input-wide"
              id="owner-agency-search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              autoComplete="off"
              aria-describedby="owner-agency-search-hint"
            />
            <span className="usa-hint field-hint" id="owner-agency-search-hint">
              Search by agency name or configured agency identifier.
            </span>
          </div>
          {agencies.length === 0
            ? <p className="message message-info" role="status">
              {session?.agencies?.length ? 'No agencies match this search.' : 'No agencies are configured.'}
            </p>
            : (
              <ul className="entry-agency-directory" aria-label="Configured agencies">
                {agencies.map((agency) => (
                  <li key={agency.agencyId} className="entry-agency-directory-row">
                    <div>
                      <strong>{agency.displayName}</strong>
                      <span>{agency.agencyId}</span>
                    </div>
                    <button
                      className="usa-button button"
                      type="button"
                      onClick={() => openAgency(agency)}
                      disabled={Boolean(busyAgency)}
                      aria-busy={busyAgency === agency.agencyId}
                    >
                      {busyAgency === agency.agencyId ? 'Opening casework…' : 'Open casework'}
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </>
      )}

      {actionError && <p className="message message-error" role="alert" aria-live="assertive">{actionError}</p>}
    </section>
  );
}

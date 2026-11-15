import React, { useEffect, useRef, useState } from 'react';

async function request(path, body, signal) {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'include',
    cache: 'no-store',
    headers: body === undefined ? { accept: 'application/json' } : {
      accept: 'application/json',
      'content-type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    ...(signal ? { signal } : {}),
  });
  let result = {};
  try {
    result = await response.json();
  } catch {
    // Keep a useful message for non-JSON responses.
  }
  if (!response.ok) {
    const error = new Error(result.message || 'The request could not be completed.');
    error.status = response.status;
    throw error;
  }
  return result;
}

function supportedPublicUrl(value) {
  if (typeof value !== 'string' || !value) return null;
  try {
    const parsed = new URL(value);
    if (!['https:', 'http:'].includes(parsed.protocol) || !parsed.origin || !value.endsWith('/')) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function agencyLabel(agency) {
  return `${agency.displayName || `Agency ${agency.agencyId}`}${agency.stateCode ? ` · ${agency.stateCode}` : ''}`;
}

export default function OwnerAgencyAccess({ publicAgencies = [] }) {
  const [session, setSession] = useState(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [sessionError, setSessionError] = useState('');
  const [retry, setRetry] = useState(0);
  const [agencyChoice, setAgencyChoice] = useState('');
  const [reasonChoice, setReasonChoice] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [accessError, setAccessError] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    setSessionLoading(true);
    setSessionError('');
    request('/api/platform/session', undefined, controller.signal)
      .then((result) => {
        if (!result.isPlatformOwner) {
          throw new Error('Your account no longer has platform-owner access. Sign in with an owner account or return to the owner console.');
        }
        if (!controller.signal.aborted) setSession(result);
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setSessionError(error.message || 'Platform access options could not be loaded.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setSessionLoading(false);
      });
    return () => controller.abort();
  }, [retry]);

  const ownerAgencies = Array.isArray(session?.agencies) ? session.agencies : [];
  const reasons = Array.isArray(session?.reasons) ? session.reasons : [];
  const sortedAgencies = [...ownerAgencies].sort((a, b) => String(a.displayName).localeCompare(String(b.displayName)));
  const selectedAgency = sortedAgencies.find((agency) => String(agency.agencyId) === agencyChoice);
  const publicAgency = publicAgencies.find((agency) => String(agency.agencyId) === agencyChoice);
  const publicUrl = supportedPublicUrl(publicAgency?.url || selectedAgency?.url);
  const activeAccess = session?.activeAccess;
  const activeAgency = sortedAgencies.find((agency) => agency.agencyId === activeAccess?.agencyId);

  async function openAgency(event) {
    event.preventDefault();
    if (submitting.current) return;
    const nextErrors = {};
    if (!agencyChoice || !sortedAgencies.some((agency) => String(agency.agencyId) === agencyChoice)) {
      nextErrors.agency = 'Choose an agency workspace.';
    }
    if (!reasonChoice || !reasons.some((reason) => String(reason.value) === reasonChoice)) {
      nextErrors.reason = 'Choose a reason for this access.';
    }
    setFieldErrors(nextErrors);
    setAccessError('');
    if (Object.keys(nextErrors).length) {
      document.getElementById(nextErrors.agency ? 'workspace-agency' : 'owner-entry-reason')?.focus();
      return;
    }

    submitting.current = true;
    setBusy(true);
    try {
      const result = await request('/api/platform/access', {
        agencyId: agencyChoice,
        reasonCode: reasonChoice,
      });
      // The API contract is an exact same-origin path. Never navigate to a returned host or URL.
      if (result.workspaceUrl === '/caseworker.html') {
        window.location.assign('/caseworker.html');
        return;
      }
      setAccessError('Access could not be opened because the workspace destination was not recognized. Refresh access status and try again.');
      setRetry((value) => value + 1);
    } catch (error) {
      if ([401, 403].includes(error.status)) {
        setAccessError('This access request was not authorized or the previous access has expired. Refresh access status, then try again.');
        setRetry((value) => value + 1);
      } else {
        setAccessError(error.message || 'Audited agency access could not be started. Your selections have been kept.');
      }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="workspace-entry workspace-owner-agency box" aria-labelledby="agency-heading">
      <p className="workspace-entry-label">Agency workspaces</p>
      <h2 id="agency-heading">Open an agency workspace</h2>
      <p>Choose an agency and state why you need access. Each entry is explicitly requested and audited.</p>

      {sessionLoading && (
        <p className="owner-access-loading" role="status" aria-live="polite">Loading agency access options…</p>
      )}
      {sessionError && (
        <div className="message message-error" role="alert" aria-live="assertive">
          <strong>Agency access options unavailable</strong>
          <p>{sessionError}</p>
          <button className="usa-button usa-button--outline button button-secondary" type="button" onClick={() => setRetry((value) => value + 1)}>
            Retry access options
          </button>
        </div>
      )}

      {activeAgency && (
        <p className="message message-info owner-access-status" role="status">
          Your access to {activeAgency.displayName} is active.{' '}
          <a href="/caseworker.html">Continue in this workspace</a>.
        </p>
      )}

      <form className="owner-entry-form" onSubmit={openAgency} noValidate>
        <div className="field">
          <label className="usa-label" htmlFor="workspace-agency">Agency workspace</label>
          <select
            className="usa-select input input-wide"
            id="workspace-agency"
            name="agencyId"
            value={agencyChoice}
            onChange={(event) => {
              setAgencyChoice(event.target.value);
              setFieldErrors((previous) => ({ ...previous, agency: '' }));
              setAccessError('');
            }}
            disabled={sessionLoading || busy || ownerAgencies.length === 0}
            aria-invalid={Boolean(fieldErrors.agency)}
            aria-describedby={`workspace-agency-hint${fieldErrors.agency ? ' workspace-agency-error' : ''}`}
            required
          >
            <option value="">Choose an agency…</option>
            {sortedAgencies.map((agency) => (
              <option key={agency.agencyId} value={String(agency.agencyId)}>{agencyLabel(agency)}</option>
            ))}
          </select>
          <span className="usa-hint field-hint" id="workspace-agency-hint">Select the agency you need to work with.</span>
          {fieldErrors.agency && <span className="owner-field-error" id="workspace-agency-error">{fieldErrors.agency}</span>}
        </div>

        <div className="field">
          <label className="usa-label" htmlFor="owner-entry-reason">Reason for access</label>
          <select
            className="usa-select input input-wide"
            id="owner-entry-reason"
            name="reasonCode"
            value={reasonChoice}
            onChange={(event) => {
              setReasonChoice(event.target.value);
              setFieldErrors((previous) => ({ ...previous, reason: '' }));
              setAccessError('');
            }}
            disabled={sessionLoading || busy || reasons.length === 0}
            aria-invalid={Boolean(fieldErrors.reason)}
            aria-describedby={`owner-entry-reason-hint${fieldErrors.reason ? ' owner-entry-reason-error' : ''}`}
            required
          >
            <option value="">Choose a reason…</option>
            {reasons.map((reason) => (
              <option key={reason.value} value={String(reason.value)}>{reason.label || reason.value}</option>
            ))}
          </select>
          <span className="usa-hint field-hint" id="owner-entry-reason-hint">Your reason is recorded with the access request.</span>
          {fieldErrors.reason && <span className="owner-field-error" id="owner-entry-reason-error">{fieldErrors.reason}</span>}
        </div>

        {accessError && <p className="message message-error owner-entry-error" role="alert" aria-live="assertive">{accessError}</p>}
        <div className="owner-entry-actions">
          <button
            className="usa-button button"
            type="submit"
            disabled={sessionLoading || Boolean(sessionError) || busy || !ownerAgencies.length || !reasons.length}
            aria-busy={busy}
          >
            {busy ? 'Opening agency workspace…' : 'Open agency workspace'}
          </button>
          {selectedAgency && publicUrl && (
            <a className="owner-public-link" href={publicUrl}>Open public services for {selectedAgency.displayName}</a>
          )}
        </div>
      </form>
    </section>
  );
}

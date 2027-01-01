import React, { useCallback, useEffect, useState } from 'react';
import { useAuth, useClerk, useUser } from './authContext.jsx';
import { BenefitInterview } from './BenefitInterview.jsx';
import { ResidentTaxHelp } from './ResidentTaxHelp.jsx';
import './ResidentWorkspace.css';

class ResidentApiError extends Error {
  constructor(status, result) {
    super(typeof result?.message === 'string' ? result.message : 'The request could not be completed.');
    this.status = status;
    this.code = result?.error;
  }
}

async function residentRequest(path, method = 'GET', body) {
  const response = await fetch(path, {
    method,
    credentials: 'include',
    cache: 'no-store',
    headers:
      body === undefined
        ? { accept: 'application/json' }
        : { accept: 'application/json', 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let result = {};
  try {
    result = await response.json();
  } catch {
    // An empty or non-JSON error body is handled with a safe message below.
  }
  if (!response.ok) throw new ResidentApiError(response.status, result);
  return result;
}

function safeLinkError(error) {
  if ([400, 404, 409, 422].includes(error?.status)) {
    return 'Those details don’t match. Check them and try again.';
  }
  if ([401, 403].includes(error?.status)) {
    return 'Sign in again, then try once more.';
  }
  return 'That did not work. Try again later.';
}

function formatDate(value) {
  if (!value) return 'Date not provided';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}

function safeInternalUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value, window.location.origin);
    return url.origin === window.location.origin ? `${url.pathname}${url.search}${url.hash}` : null;
  } catch {
    return null;
  }
}

function readableValue(value) {
  if (value == null || value === '') return 'Not provided';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
    return String(value);
  if (Array.isArray(value)) return value.map(readableValue).join(', ');
  return Object.entries(value)
    .map(([key, item]) => `${key}: ${readableValue(item)}`)
    .join(' · ');
}

function ApplicationCard({ application, onUnlink, busy }) {
  const continueUrl = safeInternalUrl(application.continueUrl);
  const isIncome = application.kind === 'income';

  return (
    <article
      className="resident-app-card"
      aria-labelledby={`resident-app-${application.kind}-${application.id}`}
    >
      <div className="resident-app-heading">
        <div>
          <h3 id={`resident-app-${application.kind}-${application.id}`}>
            {application.label || application.program || 'Benefits application'}
          </h3>
          <p className="resident-app-meta">
            {[isIncome ? 'SNAP application' : 'Program case', application.label ? application.program : '', application.jurisdictionCode].filter(Boolean).join(', ')}
          </p>
        </div>
        <span className="resident-state">{readableValue(application.state)}</span>
      </div>

      <p className="resident-next"><strong>Next:</strong> {application.nextAction || 'Nothing to do right now.'}</p>

      {Array.isArray(application.requests) && application.requests.length > 0 && (
        <section className="resident-records" aria-label="What the agency asked for">
          <h4>The agency asked for</h4>
          <ul className="resident-record-list">
            {application.requests.map((request) => (
              <li key={request.id}>
                <div>
                  <strong>
                    {Array.isArray(request.items)
                      ? request.items.map(readableValue).join(', ')
                      : readableValue(request.items)}
                  </strong>
                  <span>{request.dueOn ? `Due ${formatDate(request.dueOn)}` : ''}</span>
                </div>
                <span className="resident-record-status">{readableValue(request.status)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <details className="fold resident-more">
        <summary><span className="fold-title">More about this application</span></summary>
        <div className="fold-body">
          <dl className="resident-facts">
            <div>
              <dt>Progress</dt>
              <dd>{typeof application.progress === 'number' ? `${application.progress}%` : readableValue(application.progress)}</dd>
            </div>
            {application.consentStatus != null && (
              <div><dt>Permission to use pay information</dt><dd>{readableValue(application.consentStatus)}</dd></div>
            )}
            {application.evidenceStatus != null && (
              <div><dt>Proof</dt><dd>{readableValue(application.evidenceStatus)}</dd></div>
            )}
          </dl>
          {Array.isArray(application.receipts) && application.receipts.length > 0 && (
            <section className="resident-records" aria-label="Receipts">
              <h4>Receipts</h4>
              <ul className="resident-record-list">
                {application.receipts.map((receipt) => (
                  <li key={receipt.id}>
                    <div><strong>{formatDate(receipt.at)}</strong></div>
                    <span className="resident-record-status">
                      {receipt.authorityReceipt ? readableValue(receipt.authorityReceipt) : 'Saved here only'}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="resident-receipt-note">A receipt shows that we saved your information. It does not show that a government agency has it.</p>
            </section>
          )}
          <button
            className="usa-button usa-button--outline button button-secondary"
            type="button"
            onClick={() => onUnlink(application)}
            disabled={busy}
          >
            {busy ? 'Removing…' : 'Remove from my account'}
          </button>
        </div>
      </details>

      <div className="resident-card-actions">
        {continueUrl && (
          <a className="usa-button button" href={continueUrl}>
            Continue
          </a>
        )}
      </div>
    </article>
  );
}

function LinkForm({ onLinked, busy, setBusy, setError, setNotice }) {
  const [kind, setKind] = useState('income');

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const code = String(values.get('code') || '');
    const body =
      kind === 'income'
        ? {
            kind,
            applicationNumber: String(values.get('applicationNumber') || '').trim(),
            code,
          }
        : {
            kind,
            caseId: String(values.get('caseId') || '').trim(),
            personId: String(values.get('personId') || '').trim(),
            code,
          };

    setBusy('link');
    setError('');
    setNotice('');
    try {
      await residentRequest('/api/resident/links', 'POST', body);
      form.reset();
      setNotice('Added to your account.');
      await onLinked();
    } catch (error) {
      setError(safeLinkError(error));
    } finally {
      // Never retain a submitted access code in the rendered form.
      const codeInput = form.elements.namedItem('code');
      if (codeInput) codeInput.value = '';
      setBusy('');
    }
  }

  return (
    <section className="resident-link-panel" aria-labelledby="resident-link-heading">
      <div className="resident-section-heading">
        <div>
          <h2 id="resident-link-heading">Add an application you already have</h2>
        </div>
      </div>
      <p className="resident-quiet">
        You need the number and the one-time code the agency gave you.
      </p>
      <form onSubmit={submit} className="resident-link-form">
        <div className="resident-field">
          <label htmlFor="resident-link-kind">What do you have?</label>
          <select
            id="resident-link-kind"
            value={kind}
            onChange={(event) => setKind(event.target.value)}
          >
            <option value="income">SNAP application</option>
            <option value="program-case">Program case</option>
          </select>
        </div>
        {kind === 'income' ? (
          <div className="resident-field">
            <label htmlFor="resident-application-number">Application number</label>
            <input
              id="resident-application-number"
              name="applicationNumber"
              autoComplete="off"
              required
              maxLength={100}
            />
          </div>
        ) : (
          <>
            <div className="resident-field">
              <label htmlFor="resident-case-id">Case ID</label>
              <input
                id="resident-case-id"
                name="caseId"
                autoComplete="off"
                required
                maxLength={100}
              />
            </div>
            <div className="resident-field">
              <label htmlFor="resident-person-id">Person ID</label>
              <input
                id="resident-person-id"
                name="personId"
                autoComplete="off"
                required
                maxLength={100}
              />
            </div>
          </>
        )}
        <div className="resident-field">
          <label htmlFor="resident-link-code">One-time code</label>
          <input
            id="resident-link-code"
            name="code"
            type="password"
            autoComplete="new-password"
            required
            maxLength={200}
          />
        </div>
        <button className="usa-button button" type="submit" disabled={Boolean(busy)}>
          {busy === 'link' ? 'Checking…' : 'Add to my account'}
        </button>
      </form>
    </section>
  );
}

function ResidentAccountPage({ account, loading, error, onRetry }) {
  const { isLoaded, isSignedIn } = useAuth();
  const { user } = useUser();
  const clerk = useClerk();
  const [signingOut, setSigningOut] = useState(false);
  const [message, setMessage] = useState('');

  const email =
    user?.primaryEmailAddress?.emailAddress ||
    user?.emailAddresses?.[0]?.emailAddress ||
    'Email not available';
  const identity = user?.fullName || email;

  async function signOut() {
    setSigningOut(true);
    setMessage('');
    try {
      await residentRequest('/api/entry/signout', 'POST', {});
      await clerk.signOut({ redirectUrl: '/sign-in' });
    } catch {
      setMessage('Sign out could not be completed. Please try again.');
      setSigningOut(false);
    }
  }

  function openProfile() {
    if (typeof clerk.openUserProfile === 'function') {
      clerk.openUserProfile();
      return;
    }
    setMessage(
      'You can’t change your sign-in here. Use the sign-in page.',
    );
  }

  return (
    <div className="resident-workspace">
      <header className="resident-intro">
        <h1>Your account</h1>
      </header>
      {loading || !isLoaded ? (
        <ResidentSkeleton />
      ) : error ? (
        <section className="resident-state-panel resident-account-error" role="alert">
          <h2>Account settings unavailable</h2>
          <p>{error}</p>
          <button
            className="usa-button usa-button--outline button button-secondary"
            type="button"
            onClick={onRetry}
          >
            Try again
          </button>
        </section>
      ) : !isSignedIn ? (
        <section className="resident-state-panel" role="status">
          <h2>Sign in to view account settings</h2>
          <a className="usa-button button" href="/sign-in">
            Sign in
          </a>
        </section>
      ) : (
        <>
          <section className="resident-account-card" aria-labelledby="resident-identity-heading">
            <h2 id="resident-identity-heading">{identity}</h2>
            <dl className="resident-account-details">
              <div>
                <dt>Email</dt>
                <dd>{email}</dd>
              </div>
              <div>
                <dt>Agency</dt>
                <dd>{account?.agencyName || 'Resident account'}</dd>
              </div>
              {account?.jurisdictionCode && (
                <div>
                  <dt>Jurisdiction</dt>
                  <dd>{account.jurisdictionCode}</dd>
                </div>
              )}
              {account?.createdAt && (
                <div>
                  <dt>Account linked</dt>
                  <dd>{formatDate(account.createdAt)}</dd>
                </div>
              )}
            </dl>
            <div className="resident-card-actions">
              <button className="usa-button button" type="button" onClick={openProfile}>
                Change my sign-in
              </button>
              <button
                className="usa-button usa-button--outline button button-secondary"
                type="button"
                onClick={signOut}
                disabled={signingOut}
              >
                {signingOut ? 'Signing out…' : 'Sign out'}
              </button>
            </div>
            {message && (
              <p className="resident-inline-message" role="status">
                {message}
              </p>
            )}
          </section>
          <p className="resident-account-footer">
            Forgot your password? Reset it on the <a href="/sign-in">sign-in page</a>. You keep your applications.
          </p>
        </>
      )}
    </div>
  );
}

function ResidentSkeleton() {
  return (
    <div
      className="resident-skeleton-card"
      aria-label="Loading your applications"
      aria-busy="true"
    >
      <span className="resident-skeleton-line resident-skeleton-title" />
      <span className="resident-skeleton-line" />
      <span className="resident-skeleton-line resident-skeleton-short" />
    </div>
  );
}

export default function ScopedResidentWorkspace() {
  const [scopeState, setScopeState] = useState('loading');
  useEffect(() => {
    let active = true;
    residentRequest('/api/entry').then((entry) => {
      if (!active) return;
      if (!entry.currentAgencyId) {
        const next = location.pathname === '/resident/account' ? '/resident/account' : '/resident';
        location.replace(`/home.html?entry=choose-agency&next=${encodeURIComponent(next)}`);
        return;
      }
      setScopeState('ready');
    }).catch(() => { if (active) setScopeState('error'); });
    return () => { active = false; };
  }, []);
  if (scopeState === 'loading') return <section role="status" aria-live="polite">
    <h1>Opening your applications</h1>
  </section>;
  if (scopeState === 'error') return <section role="alert">
    <h1>Choose your agency first</h1>
    <a className="usa-button button" href="/home.html?entry=choose-agency&next=%2Fresident">Choose an agency</a>
  </section>;
  return <ResidentWorkspace />;
}

function ResidentWorkspace() {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const [account, setAccount] = useState(null);
  const [applications, setApplications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [retry, setRetry] = useState(0);
  const [interviewRevision, setInterviewRevision] = useState(0);
  const accountPage = window.location.pathname.replace(/\/$/, '') === '/resident/account';

  const loadWorkspace = useCallback(async () => {
    const [accountResult, workspaceResult] = await Promise.all([
      residentRequest('/api/resident/account'),
      residentRequest('/api/resident/workspace'),
    ]);
    setAccount(accountResult.account || workspaceResult.account || null);
    setApplications(
      Array.isArray(workspaceResult.applications) ? workspaceResult.applications : [],
    );
  }, []);

  useEffect(() => {
    if (!isLoaded) return undefined;
    if (!isSignedIn) {
      setLoading(false);
      setError('');
      setAccount(null);
      setApplications([]);
      return undefined;
    }
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([
      residentRequest('/api/resident/account'),
      residentRequest('/api/resident/workspace'),
    ])
      .then(([accountResult, workspaceResult]) => {
        if (!active || controller.signal.aborted) return;
        setAccount(accountResult.account || workspaceResult.account || null);
        setApplications(
          Array.isArray(workspaceResult.applications) ? workspaceResult.applications : [],
        );
      })
      .catch(() => {
        if (active && !controller.signal.aborted)
          setError('Your applications could not be loaded. Please try again.');
      })
      .finally(() => {
        if (active && !controller.signal.aborted) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [isLoaded, isSignedIn, userId, retry]);

  async function refresh() {
    try {
      await loadWorkspace();
      setError('');
      setInterviewRevision((value) => value + 1);
    } catch {
      setError('Your applications could not be refreshed. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  async function createAccount() {
    setBusy('account');
    setError('');
    setNotice('');
    try {
      await residentRequest('/api/resident/account', 'POST', {});
      setNotice('Your account is ready.');
      await refresh();
    } catch {
      setError('Your account could not be created. Please try again.');
    } finally {
      setBusy('');
    }
  }

  async function unlink(application) {
    const applicationName = application.label || application.program || 'this application';
    if (
      !window.confirm(
        `Remove the link to ${applicationName} from your account? The application itself is not deleted.`,
      )
    )
      return;
    const id = encodeURIComponent(String(application.id));
    setBusy(`unlink:${application.kind}:${application.id}`);
    setError('');
    setNotice('');
    try {
      await residentRequest(
        `/api/resident/links/${encodeURIComponent(application.kind)}/${id}`,
        'DELETE',
      );
      setNotice('The application link was removed.');
      await refresh();
    } catch {
      setError(
        'The application link could not be removed. Your application has not been deleted. Please try again.',
      );
    } finally {
      setBusy('');
    }
  }

  if (accountPage)
    return (
      <div className="resident-workspace">
        <ResidentTaskNavigation />
        <ResidentAccountPage
          account={account}
          loading={loading}
          error={error}
          onRetry={() => setRetry((value) => value + 1)}
        />
      </div>
    );

  if (!isLoaded || loading) {
    return (
      <div className="resident-workspace" aria-busy="true">
        <ResidentTaskNavigation />
        <header className="resident-intro">
          <h1>Welcome back</h1>
        </header>
        <ResidentSkeleton />
      </div>
    );
  }

  if (!isSignedIn) {
    return (
      <div className="resident-workspace">
        <ResidentTaskNavigation />
        <header className="resident-intro">
          <h1>Your applications</h1>
        </header>
        <section className="resident-state-panel">
          <h2>Sign in to continue</h2>
          <a className="usa-button button" href="/sign-in">
            Sign in to your account
          </a>
          <p className="resident-account-footer">
            New to this agency? <a href="/sign-up">Create an account</a>.
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className="resident-workspace">
      <ResidentTaskNavigation />
      <header className="resident-intro resident-home-intro">
        <div>
          <h1>Your applications</h1>
        </div>
      </header>

      {error && (
        <section className="resident-alert resident-alert-error" role="alert">
          <div>
            <strong>Something went wrong</strong>
            <p>{error}</p>
          </div>
          <button
            className="usa-button usa-button--outline button button-secondary"
            type="button"
            onClick={() => setRetry((value) => value + 1)}
          >
            Try again
          </button>
        </section>
      )}
      {notice && (
        <p className="resident-alert resident-alert-success" role="status">
          {notice}
        </p>
      )}

      {!account ? (
        <section className="resident-state-panel resident-setup-panel">
          <h2>Set up your account</h2>
          <p>Then you can apply, or add a case you already have.</p>
          <button
            className="usa-button button"
            type="button"
            onClick={createAccount}
            disabled={Boolean(busy)}
          >
            {busy === 'account' ? 'Setting up…' : 'Set up my account'}
          </button>
        </section>
      ) : (
        <>
          <BenefitInterview key={`${userId}:${account.agencyId}`} request={residentRequest} onFiled={refresh} revision={interviewRevision} />
          <ResidentTaxHelp key={`${userId}:${account.agencyId}:tax-help`} request={residentRequest} />

          {applications.length ? (
            <section
              className="resident-applications"
              aria-labelledby="resident-applications-heading"
            >
              <div className="resident-section-heading">
                <div>
                  <h2 id="resident-applications-heading">In progress</h2>
                </div>
              </div>
              {['income', 'program-case'].map((kind) => {
                const group = applications.filter((application) => application.kind === kind);
                if (!group.length) return null;
                return (
                  <section
                    className="resident-kind-group"
                    key={kind}
                    aria-labelledby={`resident-group-${kind}`}
                  >
                    <h3 id={`resident-group-${kind}`}>
                      {kind === 'income' ? 'SNAP applications' : 'Program cases'}
                    </h3>
                    <div className="resident-card-list">
                      {group.map((application) => (
                        <ApplicationCard
                          key={`${application.kind}:${application.id}`}
                          application={application}
                          onUnlink={unlink}
                          busy={busy === `unlink:${application.kind}:${application.id}`}
                        />
                      ))}
                    </div>
                  </section>
                );
              })}
            </section>
          ) : (
            <section className="resident-empty-state">
              <div>
                <h2>Nothing here yet</h2>
                <p>Start an application above, or add one you already have below.</p>
              </div>
            </section>
          )}

          <LinkForm
            onLinked={refresh}
            busy={busy}
            setBusy={setBusy}
            setError={setError}
            setNotice={setNotice}
          />
        </>
      )}

      <footer className="resident-privacy-note">
        <span>Only you see your applications here. Tax help does not share your answers.</span>
      </footer>
    </div>
  );
}

function ResidentTaskNavigation() {
  const pathname = window.location.pathname.replace(/\/$/, '') || '/';
  const items = [
    { href: '/resident', title: 'Your applications', pathname: '/resident' },
    { href: '/resident/account', title: 'Account', pathname: '/resident/account' },
    { href: '/program-cases.html?applicant=1', title: 'Use a case code' },
    { href: '/apply.html', title: 'Send proof of income' },
    { href: '/interviews/pa', title: 'Check what you may get (Pennsylvania)' },
  ];

  return (
    <nav className="resident-task-navigation" aria-label="Resident tasks">
      <h2 className="visually-hidden">Your pages</h2>
      <ul>
        {items.map((item) => (
          <li key={item.href}>
            <a href={item.href} aria-current={item.pathname === pathname ? 'page' : undefined}>
              {item.title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

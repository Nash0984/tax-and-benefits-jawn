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
    return 'Those details could not be verified. Check them with the program that issued the link information and try again.';
  }
  if ([401, 403].includes(error?.status)) {
    return 'Your secure session could not authorize this change. Sign in again or contact the agency for help.';
  }
  return 'The link could not be completed right now. Your code was cleared; please try again later.';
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
          <span className="resident-kind">{isIncome ? 'SNAP application' : 'Program case'}</span>
          <h3 id={`resident-app-${application.kind}-${application.id}`}>
            {application.label || application.program || 'Benefits application'}
          </h3>
          <p className="resident-app-meta">
            {application.program && application.label ? `${application.program} · ` : ''}
            {application.jurisdictionCode || 'Service area not listed'}
          </p>
        </div>
        <span className="resident-state">{readableValue(application.state)}</span>
      </div>

      <div className="resident-progress-block">
        <div className="resident-progress-caption">
          <span>Application progress</span>
          <strong>
            {typeof application.progress === 'number'
              ? `${application.progress}%`
              : readableValue(application.progress)}
          </strong>
        </div>
        {typeof application.progress === 'number' && (
          <progress
            className="resident-progress"
            max="100"
            value={Math.min(100, Math.max(0, application.progress))}
          >
            {application.progress}%
          </progress>
        )}
      </div>

      <div className="resident-app-facts">
        <section className="resident-fact">
          <h4>Next action</h4>
          <p>{application.nextAction || 'No next action is listed.'}</p>
        </section>
        {application.consentStatus != null && (
          <section className="resident-fact">
            <h4>Permission to use pay information</h4>
            <p>{readableValue(application.consentStatus)}</p>
          </section>
        )}
        {application.evidenceStatus != null && (
          <section className="resident-fact">
            <h4>Case evidence</h4>
            <p>{readableValue(application.evidenceStatus)}</p>
          </section>
        )}
      </div>

      <section className="resident-records" aria-label="Outstanding requests">
        <h4>Requests</h4>
        {Array.isArray(application.requests) && application.requests.length ? (
          <ul className="resident-record-list">
            {application.requests.map((request) => (
              <li key={request.id}>
                <div>
                  <strong>
                    {Array.isArray(request.items)
                      ? request.items.map(readableValue).join(', ')
                      : readableValue(request.items)}
                  </strong>
                  <span>
                    {request.dueOn ? `Due ${formatDate(request.dueOn)}` : 'No due date listed'}
                  </span>
                </div>
                <span className="resident-record-status">{readableValue(request.status)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="resident-quiet">No outstanding requests are listed.</p>
        )}
      </section>

      <section className="resident-records" aria-label="Receipts">
        <h4>Receipts</h4>
        {Array.isArray(application.receipts) && application.receipts.length ? (
          <ul className="resident-record-list">
            {application.receipts.map((receipt) => (
              <li key={receipt.id}>
                <div>
                  <strong>Receipt recorded</strong>
                  <span>{formatDate(receipt.at)}</span>
                </div>
                <span className="resident-record-status">
                  {receipt.authorityReceipt
                    ? readableValue(receipt.authorityReceipt)
                    : 'No receipt from the public agency'}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="resident-quiet">No receipts are listed.</p>
        )}
        <p className="resident-receipt-note">
          This receipt confirms that this system saved your information. It does not confirm
          that the public agency received or accepted it.
        </p>
      </section>

      <div className="resident-card-actions">
        {continueUrl && (
          <a className="usa-button button" href={continueUrl}>
            Continue application
          </a>
        )}
        <button
          className="usa-button usa-button--outline button button-secondary"
          type="button"
          onClick={() => onUnlink(application)}
          disabled={busy}
        >
          {busy ? 'Removing link…' : 'Remove application link'}
        </button>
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
      setNotice('Your application link was added to your account.');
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
          <p className="resident-kicker">Secure linking</p>
          <h2 id="resident-link-heading">Link an existing application or case</h2>
        </div>
        <span className="resident-lock-mark" aria-hidden="true">
          Secure
        </span>
      </div>
      <p className="resident-quiet">
        Use the application or case details and one-time code provided by the program. Each program
        and jurisdiction stays separate.
      </p>
      <form onSubmit={submit} className="resident-link-form">
        <div className="resident-field">
          <label htmlFor="resident-link-kind">What are you linking?</label>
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
          <label htmlFor="resident-link-code">One-time link code</label>
          <input
            id="resident-link-code"
            name="code"
            type="password"
            autoComplete="new-password"
            required
            maxLength={200}
          />
          <span className="resident-field-hint">
            The code is sent securely for linking only and is not saved in your account.
          </span>
        </div>
        <button className="usa-button button" type="submit" disabled={Boolean(busy)}>
          {busy === 'link' ? 'Verifying link…' : 'Link application'}
        </button>
      </form>
    </section>
  );
}

function ResidentAccountPage({ account, loading, error, onRetry }) {
  const { isLoaded, isSignedIn, sessionId } = useAuth();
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
      'Profile management is not available in this browser session. You can still sign out securely.',
    );
  }

  return (
    <div className="resident-workspace">
      <header className="resident-intro">
        <p className="resident-kicker">Your applications · Account</p>
        <h1>Your account</h1>
        <p className="resident-lead">
          Manage your sign-in identity and current session. Your benefits applications remain in
          their own program spaces.
        </p>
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
          <p>Your account and session details are only available after secure sign-in.</p>
          <a className="usa-button button" href="/sign-in">
            Sign in
          </a>
        </section>
      ) : (
        <>
          <section className="resident-account-card" aria-labelledby="resident-identity-heading">
            <p className="resident-kicker">Clerk identity</p>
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
              <div>
                <dt>Current session</dt>
                <dd>{sessionId ? 'Active on this device' : 'Active session'}</dd>
              </div>
            </dl>
            <div className="resident-card-actions">
              <button className="usa-button button" type="button" onClick={openProfile}>
                Manage profile and security
              </button>
              <button
                className="usa-button usa-button--outline button button-secondary"
                type="button"
                onClick={signOut}
                disabled={signingOut}
              >
                {signingOut ? 'Signing out…' : 'Sign out of this session'}
              </button>
            </div>
            {message && (
              <p className="resident-inline-message" role="status">
                {message}
              </p>
            )}
          </section>
          <section className="resident-session-note">
            <h2>Session controls</h2>
            <p>
              Signing out ends this session on this device. To change password, email, or other
              identity details, use Clerk’s secure profile controls above.
            </p>
          </section>
          <section className="resident-session-note">
            <h2>Recover account access</h2>
            <p>
              Use the password-recovery option on the <a href="/sign-in">secure sign-in page</a>.
              Resetting your sign-in credentials keeps applications linked to this same account.
            </p>
          </section>
          <div className="resident-account-footer">
            <a href="/resident">Return to applications</a>
          </div>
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
    <h1>Opening your applications</h1><p>Checking your agency context…</p>
  </section>;
  if (scopeState === 'error') return <section role="alert">
    <h1>Agency options could not be loaded</h1>
    <p>Choose your agency before opening your applications.</p>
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
          <p className="resident-kicker">Your applications</p>
          <h1>Welcome back</h1>
          <p className="resident-lead">Checking your applications and secure account.</p>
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
          <p className="resident-kicker">Your applications</p>
          <h1>Your applications, in one place</h1>
          <p className="resident-lead">
            Sign in to securely link and resume your applications. Each program and service area
            stays separate.
          </p>
        </header>
        <section className="resident-state-panel">
          <h2>Sign in to continue</h2>
          <p>Your application links are private and available only to your signed-in account.</p>
          <a className="usa-button button" href="/sign-in">
            Sign in to your account
          </a>
          <p className="resident-account-footer">
            New to this agency? <a href="/sign-up">Create a resident account</a>.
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
          <p className="resident-kicker">Your applications</p>
          <h1>Your applications</h1>
          <p className="resident-lead">
            Pick up where you left off. Your applications stay organized by program and service area.
          </p>
        </div>
        <a className="resident-account-link" href="/resident/account">
          Account settings
        </a>
      </header>

      {error && (
        <section className="resident-alert resident-alert-error" role="alert">
          <div>
            <strong>Applications unavailable</strong>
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
          <p className="resident-kicker">Private account</p>
          <h2>Set up your account</h2>
          <p>
            Set up your account to start an application for programs available here or link a case
            you already have.
          </p>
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
          <div className="resident-account-strip">
            <span className="resident-account-mark" aria-hidden="true">
              R
            </span>
            <div>
              <strong>{account.agencyName || 'Your agency'}</strong>
              <span>
                {account.jurisdictionCode
                  ? `Jurisdiction ${account.jurisdictionCode}`
                  : 'Your linked applications'}
              </span>
            </div>
            <a href="/resident/account">Account settings</a>
          </div>

          <BenefitInterview key={`${userId}:${account.agencyId}`} request={residentRequest} onFiled={refresh} revision={interviewRevision} />
          <ResidentTaxHelp key={`${userId}:${account.agencyId}:tax-help`} request={residentRequest} />

          {applications.length ? (
            <section
              className="resident-applications"
              aria-labelledby="resident-applications-heading"
            >
              <div className="resident-section-heading">
                <div>
                  <p className="resident-kicker">Your saved links</p>
                  <h2 id="resident-applications-heading">Continue an application</h2>
                </div>
                <span className="resident-count">
                  {applications.length} {applications.length === 1 ? 'application' : 'applications'}
                </span>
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
              <span className="resident-empty-index" aria-hidden="true">
                01
              </span>
              <div>
                <p className="resident-kicker">A clear place to begin</p>
                <h2>No linked applications yet</h2>
                <p>
                  Use the secure link details from a program to add an existing application. This
                  account will show its returned requests and progress.
                </p>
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
        <strong>Private and program-separated</strong>
        <span>
          Only information for your own applications is shown here. Test submissions stay with the
          agency shown above; tax help does not share your benefits answers.
        </span>
      </footer>
    </div>
  );
}

function ResidentTaskNavigation() {
  const pathname = window.location.pathname.replace(/\/$/, '') || '/';
  const items = [
    { href: '/resident', title: 'Your applications', pathname: '/resident' },
    { href: '/resident/account', title: 'Account settings', pathname: '/resident/account' },
    { href: '/program-cases.html?applicant=1', title: 'Access a program case' },
    { href: '/apply.html', title: 'Provide requested pay information' },
    { href: '/interviews/pa', title: 'Pennsylvania benefits and tax interview' },
  ];

  return (
    <nav className="resident-task-navigation" aria-label="Resident tasks">
      <h2>Resident tasks</h2>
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

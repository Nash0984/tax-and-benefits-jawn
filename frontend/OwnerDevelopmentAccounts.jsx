import React, { useEffect, useRef, useState } from 'react';
import { useClerk } from '@clerk/react';

async function request(path, body) {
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
  try { result = await response.json(); } catch { /* Use a safe fallback below. */ }
  if (!response.ok) throw new Error(result.message || 'The request could not be completed.');
  return result;
}

export default function OwnerDevelopmentAccounts() {
  const { signOut } = useClerk();
  const [accounts, setAccounts] = useState([]);
  const [lifetime, setLifetime] = useState(300);
  const [agencyId, setAgencyId] = useState('');
  const [kind, setKind] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [credential, setCredential] = useState(null);
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState(false);
  const [manualCopyReady, setManualCopyReady] = useState(false);
  const [now, setNow] = useState(Date.now());
  const errorRef = useRef(null);
  const codeRef = useRef(null);

  async function loadAccounts() {
    setLoading(true);
    setLoadError('');
    try {
      const result = await request('/api/platform/development/accounts');
      setAccounts(Array.isArray(result.agencies) ? result.agencies : []);
      setLifetime(Number.isFinite(result.codeLifetimeSeconds) ? result.codeLifetimeSeconds : 300);
    } catch (loadFailure) {
      setLoadError(loadFailure.message || 'Development accounts could not be loaded.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadAccounts(); }, []);
  useEffect(() => {
    if (!credential) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [credential]);
  useEffect(() => {
    if (credential && now >= Date.parse(credential.expiresAt)) {
      setCredential(null);
      setShown(false);
      setCopied(false);
      setManualCopyReady(false);
      setMessage('This code has expired. Generate a fresh code to continue.');
    }
  }, [credential, now]);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  const agency = accounts.find((item) => String(item.agencyId) === agencyId);
  const choices = agency?.accounts || [];
  const selected = choices.find((item) => item.kind === kind);
  const remaining = credential ? Math.max(0, Math.ceil((Date.parse(credential.expiresAt) - now) / 1000)) : 0;

  function changeChoice(setter) {
    return (event) => {
      setter(event.target.value);
      setError('');
      setMessage('');
      setCredential(null);
      setShown(false);
      setCopied(false);
      setManualCopyReady(false);
    };
  }

  async function generate(event) {
    event.preventDefault();
    if (busy || !agency || !selected || selected.disabled) return;
    setBusy(true);
    setError('');
    setMessage('');
    setCredential(null);
    setShown(false);
    setCopied(false);
    setManualCopyReady(false);
    try {
      const result = await request('/api/platform/development/sign-in', { agencyId: agency.agencyId, kind: selected.kind });
      setCredential({ ...result, label: selected.label, username: selected.username });
      setShown(false);
      setCopied(false);
      setManualCopyReady(false);
      setNow(Date.now());
    } catch (failure) {
      setError(failure.message || 'A sign-in code could not be generated. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function copyCode() {
    if (!credential) return false;
    try {
      await navigator.clipboard.writeText(credential.code);
      setCopied(true);
      setManualCopyReady(false);
      setMessage('Code copied. It can be used once before it expires.');
      return true;
    } catch {
      codeRef.current?.focus();
      codeRef.current?.select();
      setCopied(false);
      setManualCopyReady(true);
      setMessage('Clipboard access is unavailable. The code is selected; copy it now, then confirm below.');
      return false;
    }
  }

  async function signOutForCode(confirmManualCopy = false) {
    if (!credential || remaining <= 0 || busy) return;
    if (confirmManualCopy && manualCopyReady) setCopied(true);
    else if (!copied && !(await copyCode())) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await request('/api/entry/signout', {});
      await signOut({ redirectUrl: '/sign-in' });
    } catch (failure) {
      setError(`${failure.message || 'The sign-out request could not be completed.'} Could not finish signing out. Use normal sign-in if your session ended, or try again if you are still signed in.`);
      setBusy(false);
    }
  }

  return <section className="workspace-entry box" id="development-accounts" aria-labelledby="development-accounts-heading">
    <p className="workspace-entry-label">Shared development preview</p>
    <h2 id="development-accounts-heading">Development accounts</h2>
    <p>Generate a single-use sign-in code for a provisioned development staff account. Codes expire after {Math.round(lifetime / 60)} minutes.</p>
    {loading ? <div className="cd-loading" aria-busy="true" role="status">
      <span className="cd-skeleton cd-skeleton-heading" /><span className="cd-skeleton" />
      <span className="cd-skeleton cd-skeleton-short" /><span>Loading provisioned accounts…</span>
    </div> : loadError ? <div className="message message-error" role="alert">
      <strong>Development accounts unavailable</strong><p>{loadError}</p>
      <button className="usa-button usa-button--outline button button-secondary" type="button" onClick={loadAccounts}>Try again</button>
    </div> : <form className="owner-entry-form" onSubmit={generate}>
      <div className="field">
        <label className="usa-label" htmlFor="development-agency">Agency</label>
        <select className="usa-select input input-wide" id="development-agency" value={agencyId}
          disabled={busy}
          onChange={(event) => {
            setAgencyId(event.target.value); setKind(''); setError(''); setMessage('');
            setCredential(null); setShown(false); setCopied(false); setManualCopyReady(false);
          }}>
          <option value="">Choose an agency…</option>
          {accounts.map((item) => <option key={item.agencyId} value={String(item.agencyId)}>{item.displayName}</option>)}
        </select>
      </div>
      <div className="field">
        <label className="usa-label" htmlFor="development-role">Provisioned role</label>
        <select className="usa-select input input-wide" id="development-role" value={kind} onChange={changeChoice(setKind)} disabled={!agency || busy}>
          <option value="">Choose an account…</option>
          {choices.map((account) => <option key={account.kind} value={account.kind} disabled={account.disabled}>
            {account.label}{account.disabled ? ' — unavailable' : ''}
          </option>)}
        </select>
        {selected?.username && <span className="usa-hint hint">Account: {selected.username}</span>}
        {selected?.disabled && <span className="message message-warning" role="status">This provisioned account is disabled and cannot receive a code.</span>}
      </div>
      {error && <p ref={errorRef} className="message message-error" role="alert" tabIndex="-1">{error}</p>}
      <div className="button-row">
        <button className="usa-button button" type="submit" disabled={busy || !selected || selected.disabled}>
          {busy ? 'Generating code…' : 'Generate sign-in code'}
        </button>
      </div>
    </form>}
    {credential && remaining > 0 && <div className="cd-card" aria-label="Generated development sign-in code">
      <h3>Ready for {credential.agencyName} · {credential.roleLabel}</h3>
      <p className="footnote">Copy the code before signing out. On the sign-in page, choose
        <strong> Use a development account</strong>. You can also use it in another browser.</p>
      <label className="usa-label" htmlFor="generated-development-code">One-time code</label>
      <input ref={codeRef} className="usa-input input input-wide" id="generated-development-code" type={shown ? 'text' : 'password'}
        value={credential.code} readOnly autoComplete="off" aria-label="Generated one-time development sign-in code" />
      <p className="footnote" aria-live="off">Expires in {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}.</p>
      <div className="button-row">
        <button className="usa-button usa-button--outline button button-secondary" type="button" aria-pressed={shown} aria-controls="generated-development-code" onClick={() => setShown((value) => !value)}>{shown ? 'Hide code' : 'Show code'}</button>
        <button className="usa-button usa-button--outline button button-secondary" type="button" onClick={copyCode}>Copy code</button>
        {!manualCopyReady && <button className="usa-button button" type="button" onClick={signOutForCode} disabled={busy}>{busy ? 'Signing out…' : 'Copy then sign out to use code'}</button>}
        {manualCopyReady && <button className="usa-button button" type="button" onClick={() => signOutForCode(true)} disabled={busy}>{busy ? 'Signing out…' : 'I copied it; sign out'}</button>}
      </div>
    </div>}
    {message && <p className="message message-info" role="status" aria-live="polite">{message}</p>}
    <p className="footnote">Your platform-owner account remains yours. Signing out only ends this session; return through the usual sign-in. You can keep this console open and use the code in another browser.</p>
  </section>;
}

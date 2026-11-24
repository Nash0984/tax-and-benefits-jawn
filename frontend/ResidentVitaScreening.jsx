import React, { useEffect, useRef, useState } from 'react';

const defaultEndpoint = '/api/resident/vita-screening';
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const expiryTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function Comparison({ label, reference }) {
  return (
    <li>
      <strong>{label}: </strong>
      {reference ? <>
        Test income is {reference.comparison === 'above' ? 'above' : 'at or below'} {dollars.format(reference.monthlyLimit)} per month.
        {reference.sources[0]?.url && <> <a href={reference.sources[0].url} target="_blank" rel="noopener noreferrer">View {label.toLowerCase()} source (opens in a new tab)</a>.</>}
      </> : 'No dated comparison is available.'}
    </li>
  );
}

function ScreeningResult({ result }) {
  return (
    <section aria-labelledby="vita-result-heading" className="resident-vita-result">
      <h4 id="vita-result-heading">Test benefit screening result</h4>
      <p>
        This compares tax-year {result.taxYear} test income with rules in effect on {result.policyDate} for {result.jurisdictionCode}.
        Tax income is not the income a benefits program uses to decide eligibility.
        No eligibility decision, benefit application, tax filing, or appointment was made.
      </p>
      {result.opportunities.map((opportunity) => (
        <section key={opportunity.program}>
          <h5>{opportunity.program}</h5>
          {opportunity.program === 'SNAP' ? (
            <ul>
              <Comparison label="Federal gross income reference" reference={opportunity.federalReference} />
              <Comparison label={`${result.jurisdictionCode} jurisdiction income reference`} reference={opportunity.jurisdictionReference} />
            </ul>
          ) : <p>Not assessed. {opportunity.unavailableReason}</p>}
        </section>
      ))}
      <p>
        <a href="/programs/?family=SNAP">Browse SNAP programs in the directory</a> or{' '}
        <a href="https://www.fns.usda.gov/snap/state-directory" target="_blank" rel="noopener noreferrer">find your state’s SNAP office (opens in a new tab)</a>.
        These links do not share your test record or start an application.
      </p>
    </section>
  );
}

export function ResidentVitaScreening({ request, endpoint = defaultEndpoint, showPracticeLink = false }) {
  const [flow, setFlow] = useState(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const nextControl = useRef(null);
  const active = flow?.consent?.status === 'active';
  const expiresAt = active ? flow.consent.expiresAt : null;

  useEffect(() => {
    if (message.startsWith('Permission saved') || message.startsWith('Permission withdrawn')) {
      nextControl.current?.focus();
    }
  }, [message]);

  useEffect(() => {
    let current = true;
    request(endpoint).then(
      (value) => { if (current) { setFlow(value); setError(''); } },
      () => { if (current) setError('Could not load the test screening. Try again.'); },
    );
    return () => { current = false; };
  }, [request, endpoint, reload]);

  useEffect(() => {
    if (!expiresAt) return undefined;
    const refreshAtExpiry = setTimeout(() => {
      setFlow((value) => value?.consent?.status === 'active'
        ? { ...value, consent: { ...value.consent, status: 'expired' }, result: null } : value);
      setReload((attempt) => attempt + 1);
    }, Math.max(0, Date.parse(expiresAt) - Date.now()));
    return () => clearTimeout(refreshAtExpiry);
  }, [expiresAt]);

  async function act(action) {
    setBusy(action);
    setMessage('');
    setError('');
    try {
      if (action === 'grant') {
        const { consent } = await request(`${endpoint}/consent`, 'POST', { confirmed, noticeVersion: flow.notice.version });
        setFlow({ ...flow, consent, result: null });
        setConfirmed(false);
        setMessage('Permission saved. No test data has been sent yet.');
      } else {
        const response = await request(`${endpoint}/consent/${flow.consent.id}/${action}`, 'POST', {});
        if (action === 'screen') {
          setFlow({ ...flow, result: response.result });
          setMessage('Test screening result is ready below.');
        } else {
          setFlow({ ...flow, consent: response.consent, result: null });
          setMessage('Permission withdrawn. This consent can no longer be used to screen or view the result.');
        }
      }
    } catch (problem) {
      if (problem?.code === 'vita_consent_not_active') {
        setFlow(null);
        setReload((attempt) => attempt + 1);
        setMessage('This permission is no longer active. Check its status below.');
      } else {
        setError(problem?.status ? problem.message : 'The request could not be confirmed. Try again.');
      }
    } finally {
      setBusy('');
    }
  }

  if (flow?.available === false) return null;
  return (
    <section className="resident-vita-screening" aria-labelledby="vita-screening-heading" aria-busy={Boolean(busy)}>
      <h3 id="vita-screening-heading">Benefit screening with a practice tax record</h3>
      {error && <p role="alert">{error}</p>}
      {!flow && (error ? <button type="button" className="usa-button button button-secondary"
        onClick={() => { setError(''); setReload((attempt) => attempt + 1); }}>Reload test screening</button>
        : <p role="status">Checking test screening access…</p>)}
      {(flow?.available && !flow.notice) && <p>This agency has no authorized tax-record source connected. No record can be shared or screened.</p>}
      {flow?.notice && <>
        {showPracticeLink && <p><a href="/vita-practice">Open the VITA test workflow</a> to practice the entire journey before screening.</p>}
        <p>
          This optional exercise sends only test data from jawn_vita_efile_diy to jawn_iee for benefit screening
          in this agency. It does not use your application answers, tax documents, or real tax information.
        </p>
        <p>
          The test record contains tax year {flow.notice.taxYear}, {dollars.format(flow.notice.annualIncome)} in annual adjusted
          gross income, {flow.notice.householdSize} household members, and {flow.notice.children} child. It also shares the
          jurisdiction ({flow.notice.jurisdictionCode}) and internal reference numbers for this screening and permission.
        </p>
        {endpoint !== defaultEndpoint && <p>Permission notice: {flow.notice.version}</p>}
        {active ? <>
          <p>Permission is active until {expiryTime.format(new Date(expiresAt))}.</p>
          <div className="benefit-interview-actions">
            <button ref={nextControl} type="button" className="usa-button button" onClick={() => act('screen')} disabled={Boolean(busy)}>
              {busy === 'screen' ? 'Screening…' : flow.result ? 'Retrieve same test result' : 'Run test screening'}
            </button>
            <button type="button" className="usa-button button button-secondary" onClick={() => act('revoke')} disabled={Boolean(busy)}>
              {busy === 'revoke' ? 'Withdrawing…' : 'Withdraw permission'}
            </button>
          </div>
        </> : <>
          {flow.consent && <p>The last permission was {flow.consent.status === 'revoked' ? 'withdrawn' : 'expired'}.</p>}
          <p>Permission lasts {flow.notice.validityHours} hours. You can withdraw it here at any time.</p>
          <form onSubmit={(event) => { event.preventDefault(); if (confirmed && !busy) void act('grant'); }}>
            <label className="benefit-interview-check">
              <input ref={nextControl} type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} required />
              I agree to share this test record for benefit screening only.
            </label>
            <button type="submit" className="usa-button button" disabled={!confirmed || Boolean(busy)}>
              {busy === 'grant' ? 'Saving…' : 'Give screening permission'}
            </button>
          </form>
        </>}
      </>}
      {message && <p role="status">{message}</p>}
      {active && flow.result && <ScreeningResult result={flow.result} />}
    </section>
  );
}

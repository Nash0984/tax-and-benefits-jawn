import React, { useEffect, useRef, useState } from 'react';
import { INTERVIEW_FIELDS, INTERVIEW_STEPS, fieldsForPrograms } from '../src/resident/benefitInterviewFields.js';
import './BenefitInterview.css';

const endpoint = '/api/resident/benefit-interview';
const states = {
  PA: 'Pennsylvania', CA: 'California', DE: 'Delaware', DC: 'District of Columbia',
  VA: 'Virginia', WA: 'Washington', OR: 'Oregon',
};

function InterviewField({ field, value, onChange }) {
  const id = `interview-${field.key}`;
  const props = { id, value: value ?? '', required: field.required, onChange: (event) => onChange(field.key, event.target.value) };
  return (
    <div className="benefit-interview-field">
      <label htmlFor={id}>{field.label}{field.required ? ' (required)' : ''}</label>
      {field.type === 'choice' ? (
        <select className="input" {...props}>
          <option value="">Choose an answer</option>
          {field.options.map((option) => <option key={option}>{option}</option>)}
        </select>
      ) : (
        <input className="input" {...props} {...(field.type === 'text'
          ? { type: 'text', maxLength: 80, autoComplete: 'off' }
          : { type: 'number', inputMode: 'numeric', step: 1, min: field.min ?? 0, max: field.max })} />
      )}
    </div>
  );
}

function verifiedIdentityLabel(identity) {
  const sources = identity.cases.slice(0, 3)
    .map(({ reference, jurisdictionCode }) => `${reference} · ${jurisdictionCode}`)
    .join('; ');
  const additional = identity.cases.length > 3 ? `; and ${identity.cases.length - 3} more linked cases` : '';
  return `Verified through ${sources}${additional}`;
}

function Review({ answers, programs, settings, identitySummary, filingSummary, signature, setSignature, confirmed, setConfirmed }) {
  const selected = settings.availablePrograms.filter(({ code }) => programs.includes(code));
  return (
    <>
      <p>Check the answers being sent for local test review. Use Back to make changes before you sign.</p>
      <dl className="benefit-interview-review">
        <div><dt>Programs</dt><dd>{selected.map(({ name }) => name).join(', ')}</dd></div>
        <div><dt>Applicant identity</dt><dd>{identitySummary}</dd></div>
        <div><dt>Case handling</dt><dd>{filingSummary}</dd></div>
        {selected.filter(({ authority }) => authority).map(({ code, authority }) => (
          <div key={code}><dt>Responsible public agency</dt><dd>{authority.name}. Nothing is sent there.</dd></div>
        ))}
        {fieldsForPrograms(programs).filter(({ key, step }) => answers[key] && (step !== 4 || programs.includes('CHIP'))).map(({ key, label }) => (
          <div key={key}><dt>{label}</dt><dd>{answers[key]}</dd></div>
        ))}
      </dl>
      <div className="benefit-interview-field">
        <label htmlFor="benefit-interview-signature">Type the test first and last name shown above (required)</label>
        <input id="benefit-interview-signature" className="input" value={signature} onChange={(event) => setSignature(event.target.value)} required maxLength={161} autoComplete="off" />
      </div>
      <label className="benefit-interview-check">
        <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} required />
        I used fictional information and want to send this test application for staff review here.
      </label>
    </>
  );
}

function InterviewReceipt({ receipt }) {
  return (
    <section aria-label="Test application confirmation" className="resident-alert resident-alert-success benefit-interview-receipt">
      <h3>Test application received here</h3>
      <p>Each program and jurisdiction has its own case. Repeat applications are recorded as new filings in the existing case, with prior history retained. Nothing was sent to a public agency or tax service. This is not an eligibility decision or a payment.</p>
      <ul>
        {receipt.cases.map(({ id, program, reference, receiptId, reused }) => (
          <li key={id}>
            <a href={`/program-cases.html?applicant=1&resident=1&case=${encodeURIComponent(id)}`}>{program} · {reference}</a>
            <span>{reused ? 'New filing added to the existing case for fresh staff review.' : 'New case recorded for staff review.'} Local test receipt: {receiptId}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function BenefitInterview({ request, onFiled, revision = 0 }) {
  const [settings, setSettings] = useState(null);
  const [draft, setDraft] = useState(null);
  const [answers, setAnswers] = useState({});
  const [programs, setPrograms] = useState([]);
  const [identityProofCaseId, setIdentityProofCaseId] = useState(null);
  const [signature, setSignature] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);
  const heading = useRef(null);

  function replaceDraft(interview) {
    setDraft(interview);
    setAnswers(interview?.answers ?? {});
    setPrograms(interview?.programs ?? []);
    setIdentityProofCaseId(interview?.identityProofCaseId ?? null);
    if (interview?.receipt) {
      setSignature('');
      setConfirmed(false);
    }
  }

  useEffect(() => {
    let active = true;
    request(endpoint).then((result) => {
      if (!active) return;
      setSettings(result);
      replaceDraft(result.interview);
    }).catch(() => { if (active) setError('The benefits application could not be opened.'); });
    return () => { active = false; };
  }, [request, reload, revision]);

  useEffect(() => {
    if (open || draft?.receipt) heading.current?.focus();
  }, [open, draft?.step, draft?.receipt]);

  function showError(cause, fallback) {
    if (cause?.code === 'benefit_interview_identity_unverified') setReload((value) => value + 1);
    setError(cause?.code === 'invalid_benefit_interview' ? cause.message
      : cause?.code === 'benefit_interview_policy_unavailable' ? cause.message
      : cause?.code === 'benefit_interview_identity_unverified' ? cause.message
      : cause?.code === 'benefit_interview_not_configured'
        ? 'Applications are not available for this agency right now. Browse the directory for official program information.'
      : cause?.code === 'benefit_interview_changed' ? 'This draft has changed. Reopen the saved version to continue.'
        : fallback);
  }

  async function begin() {
    setNotice('');
    setError('');
    if (draft && !draft.receipt) {
      setOpen(true);
      return;
    }
    setSaving(true);
    try {
      replaceDraft((await request(endpoint, 'POST', {})).interview);
      setOpen(true);
    } catch (cause) {
      showError(cause, 'The test application could not be opened. Try again.');
    } finally {
      setSaving(false);
    }
  }

  async function save(step, exit = false) {
    setError('');
    setSaving(true);
    try {
      replaceDraft((await request(`${endpoint}/${draft.id}`, 'PUT', {
        version: draft.version, step, answers, programs, identityProofCaseId,
      })).interview);
      if (exit) {
        setOpen(false);
        setNotice('Your test application is saved. You can return to it here.');
      }
    } catch (cause) {
      showError(cause, 'Your latest answers could not be saved. Keep this page open and try again.');
    } finally {
      setSaving(false);
    }
  }

  async function advance(event) {
    event.preventDefault();
    if (step === 5 && !programs.length) {
      setError('Choose at least one program to continue.');
      return;
    }
    if (step < INTERVIEW_STEPS.length - 1) {
      await save(step + 1);
      return;
    }
    setError('');
    setSaving(true);
    try {
      const result = await request(`${endpoint}/${draft.id}/submit`, 'POST', { version: draft.version, typedSignature: signature, confirmed });
      replaceDraft(result.interview);
      setOpen(false);
      void onFiled();
    } catch (cause) {
      showError(cause, 'We could not confirm this submission. Try again here to check the result without creating duplicate cases.');
    } finally {
      setSaving(false);
    }
  }

  if (!settings && !error) return null;
  if (settings && !settings.availablePrograms.length && !draft) return (
    <section className="resident-state-panel benefit-interview" aria-labelledby="benefit-interview-heading">
      <h2 id="benefit-interview-heading">Applications are not available here yet</h2>
      <p>Browse the directory for programs in your area and their official application steps.</p>
      <a className="usa-button button" href="/programs/">Find programs and services</a>
    </section>
  );
  const step = draft?.step ?? 0;
  const finalStep = step === INTERVIEW_STEPS.length - 1;
  const fields = (step === 6 ? fieldsForPrograms(programs) : INTERVIEW_FIELDS).filter((field) => field.step === step);
  const stateName = states[settings?.stateCode] ?? settings?.stateCode;
  const setAnswer = (key, value) => setAnswers((prior) => ({ ...prior, [key]: value }));
  const identities = settings?.verifiedIdentities ?? [];
  const selectedIdentity = identities.find(({ identityProofCaseId: id }) => id === identityProofCaseId);
  const identityChoiceUnavailable = Boolean(identityProofCaseId && !selectedIdentity);
  const selectedPrograms = settings?.availablePrograms.filter(({ code }) => programs.includes(code)) ?? [];
  const repeatedCases = selectedIdentity ? selectedPrograms.flatMap((program) => {
    const existingCase = selectedIdentity.cases.find((item) => item.programCode === program.programCode
      && item.jurisdictionCode === program.jurisdictionCode);
    return existingCase ? [{ program, existingCase }] : [];
  }) : [];
  const identitySummary = identityChoiceUnavailable
    ? 'The saved person identity needs a current verified case link'
    : selectedIdentity
    ? `Reuse the verified person identity ${verifiedIdentityLabel(selectedIdentity)}`
    : 'Use a new person identity for these separate cases';
  const filingSummary = repeatedCases.length
    ? `Add a new filing to ${repeatedCases.map(({ program, existingCase }) => `${program.name} case ${existingCase.reference}`).join('; ')}. Prior history stays in the case and staff must review the new filing.${selectedPrograms.length > repeatedCases.length ? ' Other selected programs receive separate cases.' : ''}`
    : 'Create a separate case for each selected program and jurisdiction.';
  return (
    <section className="resident-state-panel benefit-interview" aria-labelledby="benefit-interview-heading">
      <div>
        <p className="resident-kicker">{stateName ? `${stateName} · Test application` : 'Test application'}</p>
        <h2 id="benefit-interview-heading" ref={!open ? heading : null} tabIndex={-1}>Apply for benefits</h2>
        <p>Answer household questions once, choose programs, and send separate test cases for staff review. Use fictional answers only.</p>
      </div>
      {notice && <p role="status">{notice}</p>}
      {error && <div className="resident-alert resident-alert-error" role="alert">
        <p>{error}</p>
        {!settings && <button type="button" className="button button-secondary" onClick={() => {
          setError('');
          setReload((value) => value + 1);
        }}>Try again</button>}
        {error.includes('draft has changed') && (
          <button type="button" className="button button-secondary" onClick={() => {
            setOpen(false);
            setError('');
            setSignature('');
            setConfirmed(false);
            setReload((value) => value + 1);
          }}>Reopen saved application</button>
        )}
      </div>}
      {!open && draft?.receipt && <InterviewReceipt receipt={draft.receipt} />}
      {!open && settings?.availablePrograms.length > 0 && <div><button type="button" className="usa-button button" disabled={saving} onClick={begin}>
        {saving ? 'Opening…' : draft && !draft.receipt ? 'Continue test application' : draft?.receipt ? 'Start another test application' : 'Start test application'}
      </button></div>}
      {!open && settings && !settings.availablePrograms.length && draft && !draft.receipt && (
        <div role="status">
          <p>Your draft is saved. You can continue when the dated program rules are available.</p>
          <a href="/programs/">Review program information</a>
        </div>
      )}
      {open && (
        <form onSubmit={advance} className="benefit-interview-form">
          <p className="resident-kicker">Step {step + 1} of {INTERVIEW_STEPS.length}</p>
          <h3 ref={heading} tabIndex={-1}>{INTERVIEW_STEPS[step]}</h3>
          <progress aria-label="Application steps" className="resident-progress" value={step + 1} max={INTERVIEW_STEPS.length} />
          <fieldset disabled={saving} className="benefit-interview-fields">
            <legend className="usa-sr-only">{INTERVIEW_STEPS[step]} questions</legend>
            {fields.map((field) => <InterviewField key={field.key} field={field} value={answers[field.key]} onChange={setAnswer} />)}
            {step === 5 && <>
              <p>Pick the programs you want to apply for. This list does not screen or determine eligibility.</p>
              {settings.availablePrograms.map(({ code, name, authority }) => <div key={code}>
                <label className="benefit-interview-check">
                  <input type="checkbox" checked={programs.includes(code)} aria-describedby={authority ? `authority-${code}` : undefined}
                    onChange={(event) => setPrograms(event.target.checked ? [...programs, code] : programs.filter((item) => item !== code))} />
                  {name}
                </label>
                {authority && <p id={`authority-${code}`}>Responsible public agency: {authority.name}. Your test application stays in this workspace.
                  {' '}<a href={authority.url} referrerPolicy="no-referrer" target="_blank" rel="noopener noreferrer">Visit the official program (opens in a new tab)</a>.
                </p>}
              </div>)}
              <fieldset className="benefit-interview-identity">
                <legend>Who is this application for?</legend>
                <p id="benefit-interview-identity-help">
                  Your sign-in account is not used to decide who the applicant is. Reuse is available only for a person identity from a case you linked with a one-time person access code.
                </p>
                {identityChoiceUnavailable && <p className="resident-alert resident-alert-error" role="alert">
                  The saved person link is no longer verified. Choose an active verified case or select a new person identity.
                </p>}
                <label className="benefit-interview-check">
                  <input type="radio" name="applicant-identity" value="" checked={identityProofCaseId === null}
                    onChange={() => { setIdentityProofCaseId(null); setError(''); }} />
                  Use a new person identity for these cases
                </label>
                {identities.map((identity) => (
                  <label className="benefit-interview-check" key={identity.identityProofCaseId}>
                    <input type="radio" name="applicant-identity" value={identity.identityProofCaseId}
                      checked={identityProofCaseId === identity.identityProofCaseId}
                      onChange={() => { setIdentityProofCaseId(identity.identityProofCaseId); setError(''); }} />
                    Reuse a verified person identity · {verifiedIdentityLabel(identity)}
                  </label>
                ))}
                <p className="resident-quiet">
                  Each selected program and jurisdiction still gets its own case. This choice only connects those cases to the same person.
                </p>
                {repeatedCases.length > 0 && <p className="resident-alert" role="note">
                  {filingSummary}
                </p>}
              </fieldset>
            </>}
            {step === 7 && <p>Do not upload real documents. You can send this test application without attachments; staff can request more information after they review the case.</p>}
            {finalStep && identityChoiceUnavailable && <div className="resident-alert resident-alert-error" role="alert">
              <p>The saved person link is no longer verified. Review the applicant identity before continuing.</p>
              <button type="button" className="usa-button usa-button--outline button button-secondary"
                onClick={() => { setError(''); setDraft((current) => ({ ...current, step: 5 })); }}>
                Review applicant identity
              </button>
            </div>}
            {finalStep && <Review answers={answers} programs={programs} settings={settings}
              identitySummary={identitySummary} filingSummary={filingSummary}
              signature={signature} setSignature={setSignature} confirmed={confirmed} setConfirmed={setConfirmed} />}
          </fieldset>
          <div className="benefit-interview-actions">
            <button type="submit" className="usa-button button" disabled={saving || identityChoiceUnavailable}>{saving ? 'Working…' : finalStep ? 'Submit test application' : 'Save and continue'}</button>
            {step > 0 && <button type="button" className="usa-button usa-button--outline button button-secondary" disabled={saving} onClick={() => save(step - 1)}>Back</button>}
            <button type="button" className="usa-button usa-button--outline button button-secondary" disabled={saving} onClick={() => save(step, true)}>Save and exit</button>
          </div>
        </form>
      )}
    </section>
  );
}

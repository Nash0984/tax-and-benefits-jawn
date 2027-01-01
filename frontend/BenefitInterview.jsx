import React, { useEffect, useRef, useState } from 'react';
import { BenefitInterviewReview } from './BenefitInterviewReview.jsx';
import { InterviewQuestion, UnavailablePrograms } from './BenefitInterviewQuestions.jsx';
import { interviewFieldsAtStep, nextInterviewStep } from '../public/application-navigation.js';
import './BenefitInterview.css';
import { BenefitInterviewPrograms, verifiedIdentityLabel } from './BenefitInterviewPrograms.jsx';

const endpoint = '/api/resident/benefit-interview';

function InterviewReceipt({ receipt }) {
  return (
    <section aria-label="Application confirmation" className="resident-alert resident-alert-success benefit-interview-receipt">
      <h3>We have your application</h3>
      <p>Agency staff will review it. This is a test, so nothing went to a government agency.</p>
      <ul>
        {receipt.cases.map(({ id, program, reference, receiptId, reused }) => (
          <li key={id}>
            <a href={`/program-cases.html?applicant=1&resident=1&case=${encodeURIComponent(id)}`}>{program}: {reference}</a>
            <span>{reused ? 'Added to your existing case.' : 'New case.'} Receipt {receiptId}</span>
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
  const requestRef = useRef(request);
  const pendingSaveRef = useRef(null);
  const preserveDraftOnReload = useRef(false);
  requestRef.current = request;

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
    requestRef.current(endpoint).then((result) => {
      if (!active) return;
      setSettings(result);
      if (preserveDraftOnReload.current) preserveDraftOnReload.current = false;
      else replaceDraft(result.interview);
    }).catch(() => { if (active) setError('The benefits application could not be opened.'); });
    return () => { active = false; };
  }, [reload, revision]);

  useEffect(() => {
    if (open || draft?.receipt) heading.current?.focus();
  }, [open, draft?.step, draft?.receipt]);

  function showError(cause, fallback) {
    if (cause?.code === 'benefit_interview_identity_unverified') {
      preserveDraftOnReload.current = true;
      setReload((value) => value + 1);
    }
    setError(cause?.code === 'invalid_benefit_interview' ? cause.message
      : cause?.code === 'benefit_interview_policy_unavailable' ? cause.message
      : cause?.code === 'benefit_interview_identity_unverified' ? cause.message
      : cause?.code === 'benefit_interview_not_configured'
        ? 'You can’t apply here right now.'
      : cause?.code === 'benefit_interview_changed' ? 'This draft has changed. Open the saved one to go on.'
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
    if (saving) return;
    setError('');
    setSaving(true);
    pendingSaveRef.current = { step, exit };
    // React state already contains edits made in the current step; do not replace it
    // unless the server confirms the save, so failures remain safely retryable.
    try {
      const result = await request(`${endpoint}/${draft.id}`, 'PUT', {
        version: draft.version, step, answers, programs, identityProofCaseId,
      });
      pendingSaveRef.current = null;
      replaceDraft(result.interview);
      if (exit) {
        setOpen(false);
        setNotice('Your application is saved. You can return to it here.');
      }
    } catch (cause) {
      showError(cause, 'Your answers were not saved. Keep this page open and try again.');
    } finally {
      setSaving(false);
    }
  }

  async function advance(event) {
    event.preventDefault();
    if (step === settings.programSelectionStep && !programs.length) {
      setError('Choose at least one program to continue.');
      return;
    }
    if (step < steps.length - 1) {
      await save(nextInterviewStep(settings, step, programs, 1, answers));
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
      showError(cause, 'We’re not sure that went through. Try again here. It won’t make a second case.');
    } finally {
      setSaving(false);
    }
  }

  if (!settings && !error) return null;
  if (settings && !(settings.availablePrograms ?? []).length && !draft) return (
    <section className="resident-state-panel benefit-interview" aria-labelledby="benefit-interview-heading">
      <h2 id="benefit-interview-heading">You can’t apply here yet</h2>
      <UnavailablePrograms programs={settings.unavailablePrograms} />
      <a className="usa-button button" href="/programs/">Find a program</a>
    </section>
  );
  const steps = settings?.steps ?? [];
  const step = draft?.step ?? 0;
  const finalStep = step === steps.length - 1;
  const fields = settings ? interviewFieldsAtStep(settings, step, programs, answers) : [];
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
    ? 'Not chosen'
    : selectedIdentity
    ? verifiedIdentityLabel(selectedIdentity)
    : 'Someone new';
  const filingSummary = repeatedCases.length
    ? `This adds to ${repeatedCases.map(({ program, existingCase }) => `${program.name} case ${existingCase.reference}`).join(', ')}.${selectedPrograms.length > repeatedCases.length ? ' Your other programs each get a new case.' : ''}`
    : 'Each program gets its own case.';
  return (
    <section className="resident-state-panel benefit-interview" aria-labelledby="benefit-interview-heading">
      <div>
        <h2 id="benefit-interview-heading" ref={!open ? heading : null} tabIndex={-1}>Apply for benefits</h2>
        {!open && <p>Answer once for every program. Use made-up answers.</p>}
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
        {open && !error.includes('draft has changed') && step < steps.length - 1 && (
          <button type="button" className="button button-secondary" disabled={saving} onClick={() => {
            const pending = pendingSaveRef.current;
            void save(pending?.step ?? step, pending?.exit ?? false);
          }}>
            Retry save
          </button>
        )}
      </div>}
      {!open && draft?.receipt && <InterviewReceipt receipt={draft.receipt} />}
      {!open && (settings?.availablePrograms ?? []).length > 0 && <div><button type="button" className="usa-button button" disabled={saving} onClick={begin}>
        {saving ? 'Opening…' : draft && !draft.receipt ? 'Continue' : draft?.receipt ? 'Start another' : 'Start'}
      </button></div>}
      {!open && settings && !(settings.availablePrograms ?? []).length && draft && !draft.receipt && (
        <div role="status">
          <p>Your answers are saved. You can’t go on right now.</p>
          <UnavailablePrograms programs={settings.unavailablePrograms} />
          <a href="/programs/">Find a program</a>
          <button type="button" className="usa-button usa-button--outline button button-secondary" disabled={saving} onClick={begin}>Open my answers</button>
        </div>
      )}
      {open && (
        <form onSubmit={advance} className="benefit-interview-form">
          <p className="benefit-interview-step">Step {step + 1} of {steps.length}</p>
          <h3 ref={heading} tabIndex={-1}>{steps[step]}</h3>
          <progress aria-label="Application steps" className="resident-progress" value={step + 1} max={steps.length} />
          <fieldset disabled={saving} className="benefit-interview-fields">
            <legend className="usa-sr-only">{steps[step]} questions</legend>
            {fields.map((field) => (
              <InterviewQuestion key={field.key} field={field} value={answers[field.key]} onChange={setAnswer} />
            ))}
            {step === 6 && !fields.length && <p>No more questions on this step.</p>}
            {step === settings.programSelectionStep && <BenefitInterviewPrograms
              settings={settings} programs={programs} setPrograms={setPrograms} identities={identities}
              identityProofCaseId={identityProofCaseId} identityChoiceUnavailable={identityChoiceUnavailable}
              chooseIdentity={(id) => { setIdentityProofCaseId(id); setError(''); }}
              filingSummary={filingSummary} hasRepeatedCases={repeatedCases.length > 0} />}
            {step === 7 && <p>You don’t need to send documents now. Staff will ask if they need any.</p>}
            {finalStep && identityChoiceUnavailable && <div className="resident-alert resident-alert-error" role="alert">
              <p>Choose who this application is for before you go on.</p>
              <button type="button" className="usa-button usa-button--outline button button-secondary"
                onClick={() => { setError(''); setDraft((current) => ({ ...current, step: settings.programSelectionStep })); }}>
                Choose the person
              </button>
            </div>}
            {finalStep && <BenefitInterviewReview answers={answers} programs={programs} settings={settings}
              identitySummary={identitySummary} filingSummary={filingSummary}
              signature={signature} setSignature={setSignature} confirmed={confirmed} setConfirmed={setConfirmed} />}
          </fieldset>
          <div className="benefit-interview-actions">
            <button type="submit" className="usa-button button" disabled={saving || identityChoiceUnavailable}>{saving ? 'Working…' : finalStep ? 'Send application' : 'Save and continue'}</button>
            {step > 0 && <button type="button" className="usa-button usa-button--outline button button-secondary" disabled={saving} onClick={() => save(nextInterviewStep(settings, step, programs, -1, answers))}>Back</button>}
            <button type="button" className="usa-button usa-button--outline button button-secondary" disabled={saving} onClick={() => save(step, true)}>Save and exit</button>
          </div>
        </form>
      )}
    </section>
  );
}

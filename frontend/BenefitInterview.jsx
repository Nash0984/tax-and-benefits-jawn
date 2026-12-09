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
      <h3>Application recorded for staff review</h3>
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
      showError(cause, 'Your latest answers could not be saved. Keep this page open and try again.');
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
      showError(cause, 'We could not confirm this submission. Try again here to check the result without creating duplicate cases.');
    } finally {
      setSaving(false);
    }
  }

  if (!settings && !error) return null;
  if (settings && !(settings.availablePrograms ?? []).length && !draft) return (
    <section className="resident-state-panel benefit-interview" aria-labelledby="benefit-interview-heading">
      <h2 id="benefit-interview-heading">Applications are not available here yet</h2>
      <p>Browse the directory for programs in your area and their official application steps.</p>
      <UnavailablePrograms programs={settings.unavailablePrograms} />
      <a className="usa-button button" href="/programs/">Find programs and services</a>
    </section>
  );
  const steps = settings?.steps ?? [];
  const step = draft?.step ?? 0;
  const finalStep = step === steps.length - 1;
  const fields = settings ? interviewFieldsAtStep(settings, step, programs, answers) : [];
  const stateCode = settings?.stateCode;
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
    ? 'The saved applicant record needs a current verified case link'
    : selectedIdentity
    ? `Use the existing applicant record, ${verifiedIdentityLabel(selectedIdentity)}`
    : 'Start a new applicant record for these separate cases';
  const filingSummary = repeatedCases.length
    ? `Add a new filing to ${repeatedCases.map(({ program, existingCase }) => `${program.name} case ${existingCase.reference}`).join('; ')}. Prior history stays in the case and staff must review the new filing.${selectedPrograms.length > repeatedCases.length ? ' Other selected programs receive separate cases.' : ''}`
    : 'Create a separate case for each selected program and jurisdiction.';
  return (
    <section className="resident-state-panel benefit-interview" aria-labelledby="benefit-interview-heading">
      <div>
        <p className="resident-kicker">{stateCode ? `Jurisdiction · ${stateCode}` : 'Jurisdiction not specified'} · Test application</p>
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
        {saving ? 'Opening…' : draft && !draft.receipt ? 'Continue test application' : draft?.receipt ? 'Start another test application' : 'Start test application'}
      </button></div>}
      {!open && settings && !(settings.availablePrograms ?? []).length && draft && !draft.receipt && (
        <div role="status">
          <p>Your draft is saved. You can continue when the dated program rules are available.</p>
          <UnavailablePrograms programs={settings.unavailablePrograms} />
          <a href="/programs/">Review program information</a>
          <button type="button" className="usa-button usa-button--outline button button-secondary" disabled={saving} onClick={begin}>Return to saved application</button>
        </div>
      )}
      {open && (
        <form onSubmit={advance} className="benefit-interview-form">
          <p className="resident-kicker">Step {step + 1} of {steps.length}</p>
          <h3 ref={heading} tabIndex={-1}>{steps[step]}</h3>
          <progress aria-label="Application steps" className="resident-progress" value={step + 1} max={steps.length} />
          <fieldset disabled={saving} className="benefit-interview-fields">
            <legend className="usa-sr-only">{steps[step]} questions</legend>
            {fields.map((field) => (
              <InterviewQuestion key={field.key} field={field} value={answers[field.key]} onChange={setAnswer} />
            ))}
            {step === 6 && !fields.length && <p>No additional questions are configured for the selected programs.</p>}
            {step === settings.programSelectionStep && <BenefitInterviewPrograms
              settings={settings} programs={programs} setPrograms={setPrograms} identities={identities}
              identityProofCaseId={identityProofCaseId} identityChoiceUnavailable={identityChoiceUnavailable}
              chooseIdentity={(id) => { setIdentityProofCaseId(id); setError(''); }}
              filingSummary={filingSummary} hasRepeatedCases={repeatedCases.length > 0} />}
            {step === 7 && <p>Do not upload real documents. You can send this test application without attachments; staff can request more information after they review the case.</p>}
            {finalStep && identityChoiceUnavailable && <div className="resident-alert resident-alert-error" role="alert">
              <p>The saved person link is no longer verified. Review the applicant identity before continuing.</p>
              <button type="button" className="usa-button usa-button--outline button button-secondary"
                onClick={() => { setError(''); setDraft((current) => ({ ...current, step: settings.programSelectionStep })); }}>
                Review applicant identity
              </button>
            </div>}
            {finalStep && <BenefitInterviewReview answers={answers} programs={programs} settings={settings}
              identitySummary={identitySummary} filingSummary={filingSummary}
              signature={signature} setSignature={setSignature} confirmed={confirmed} setConfirmed={setConfirmed} />}
          </fieldset>
          <div className="benefit-interview-actions">
            <button type="submit" className="usa-button button" disabled={saving || identityChoiceUnavailable}>{saving ? 'Working…' : finalStep ? 'Submit test application' : 'Save and continue'}</button>
            {step > 0 && <button type="button" className="usa-button usa-button--outline button button-secondary" disabled={saving} onClick={() => save(nextInterviewStep(settings, step, programs, -1, answers))}>Back</button>}
            <button type="button" className="usa-button usa-button--outline button button-secondary" disabled={saving} onClick={() => save(step, true)}>Save and exit</button>
          </div>
        </form>
      )}
    </section>
  );
}

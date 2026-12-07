import React from 'react';
import { fieldApplies } from '../public/application-navigation.js';

export function BenefitInterviewReview({
  answers,
  programs,
  settings,
  identitySummary,
  filingSummary,
  signature,
  setSignature,
  confirmed,
  setConfirmed,
}) {
  const selected = (settings.availablePrograms ?? []).filter(({ code }) => programs.includes(code));
  const visibleAnswers = (settings.fields ?? []).filter((field) => fieldApplies(field, programs)
    && Object.hasOwn(answers, field.key)
    && answers[field.key] !== ''
    && answers[field.key] !== null
    && answers[field.key] !== undefined);
  return (
    <>
      <p>Check the answers being sent for staff review. Use Back to make changes before you sign.</p>
      <dl className="benefit-interview-review">
        <div>
          <dt>Programs and jurisdictions</dt>
          <dd>{selected.map(({ name, jurisdictionCode }) => `${name} — ${jurisdictionCode || 'Jurisdiction not specified'}`).join('; ') || 'No programs selected'}</dd>
        </div>
        <div><dt>Applicant identity</dt><dd>{identitySummary}</dd></div>
        <div><dt>Case handling</dt><dd>{filingSummary}</dd></div>
        {selected.filter(({ authority }) => authority).map(({ code, authority }) => (
          <div key={code}><dt>Responsible public agency</dt><dd>{authority.name}. Nothing is sent there.</dd></div>
        ))}
        {visibleAnswers.map((field) => (
          <div key={field.key}>
            <dt>{field.source?.jurisdictionCode ? `${field.label} (${field.source.jurisdictionCode})` : field.label}</dt>
            <dd>{String(answers[field.key])}</dd>
          </div>
        ))}
      </dl>
      <div className="benefit-interview-field">
        <label htmlFor="benefit-interview-signature">Type the first and last name shown above (required)</label>
        <input
          id="benefit-interview-signature"
          className="input"
          value={signature}
          onChange={(event) => setSignature(event.target.value)}
          required
          maxLength={161}
          autoComplete="off"
        />
      </div>
      <label className="benefit-interview-check">
        <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} required />
        I used fictional information and want to send this application for staff review here.
      </label>
    </>
  );
}

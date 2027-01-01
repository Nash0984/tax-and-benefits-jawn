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
      <p>Use Back to change an answer.</p>
      <dl className="benefit-interview-review">
        <div>
          <dt>Programs</dt>
          <dd>{selected.map(({ name, jurisdictionCode }) => (jurisdictionCode ? `${name} (${jurisdictionCode})` : name)).join(', ') || 'No programs selected'}</dd>
        </div>
        <div><dt>Who it is for</dt><dd>{identitySummary}</dd></div>
        <div><dt>Cases</dt><dd>{filingSummary}</dd></div>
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
        I used made-up information. Send this to agency staff to review.
      </label>
    </>
  );
}

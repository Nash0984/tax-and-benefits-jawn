import React from 'react';
import { UnavailablePrograms } from './BenefitInterviewQuestions.jsx';

export function verifiedIdentityLabel(identity) {
  const sources = identity.cases.slice(0, 3)
    .map(({ reference, jurisdictionCode }) => `${reference} (${jurisdictionCode})`).join(', ');
  const additional = identity.cases.length > 3 ? ` and ${identity.cases.length - 3} more` : '';
  return `The person in case ${sources}${additional}`;
}

export function BenefitInterviewPrograms({
  settings, programs, setPrograms, identities, identityProofCaseId,
  identityChoiceUnavailable, chooseIdentity, filingSummary, hasRepeatedCases,
}) {
  return <>
    <div className="benefit-interview-programs">
      {settings.availablePrograms.map(({ code, name, jurisdictionCode, authority }) => (
        <div className="benefit-interview-program" key={code}>
          <label className="benefit-interview-check">
            <input type="checkbox" checked={programs.includes(code)}
              onChange={(event) => setPrograms(event.target.checked ? [...programs, code] : programs.filter((item) => item !== code))} />
            <span><strong>{name}</strong><br />{authority?.name || (jurisdictionCode ? `For ${jurisdictionCode}` : '')}</span>
          </label>
          {authority && <p><a href={authority.url} referrerPolicy="no-referrer" target="_blank" rel="noopener noreferrer">Official program site (new tab)</a></p>}
        </div>
      ))}
    </div>
    <UnavailablePrograms programs={settings.unavailablePrograms} />
    <fieldset className="benefit-interview-identity">
      <legend>Who is this application for?</legend>
      <p id="benefit-interview-identity-help">
        To apply for someone with a case here, first add that case to your account.
      </p>
      {identityChoiceUnavailable && <p className="resident-alert resident-alert-error" role="alert">
        Choose the person again.
      </p>}
      <label className="benefit-interview-check">
        <input type="radio" name="applicant-identity" value="" checked={identityProofCaseId === null}
          onChange={() => chooseIdentity(null)} />
        Someone new
      </label>
      {identities.map((identity) => (
        <label className="benefit-interview-check" key={identity.identityProofCaseId}>
          <input type="radio" name="applicant-identity" value={identity.identityProofCaseId}
            checked={identityProofCaseId === identity.identityProofCaseId}
            onChange={() => chooseIdentity(identity.identityProofCaseId)} />
          Use the applicant from verified cases · {verifiedIdentityLabel(identity)}
        </label>
      ))}
      <p className="resident-quiet">
        Each program still gets its own case.
      </p>
      {hasRepeatedCases && <p className="resident-alert" role="note">{filingSummary}</p>}
    </fieldset>
  </>;
}

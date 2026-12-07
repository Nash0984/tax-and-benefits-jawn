import React from 'react';
import { UnavailablePrograms } from './BenefitInterviewQuestions.jsx';

export function verifiedIdentityLabel(identity) {
  const sources = identity.cases.slice(0, 3)
    .map(({ reference, jurisdictionCode }) => `${reference} · ${jurisdictionCode}`).join('; ');
  const additional = identity.cases.length > 3 ? `; and ${identity.cases.length - 3} more linked cases` : '';
  return `Verified through ${sources}${additional}`;
}

export function BenefitInterviewPrograms({
  settings, programs, setPrograms, identities, identityProofCaseId,
  identityChoiceUnavailable, chooseIdentity, filingSummary, hasRepeatedCases,
}) {
  return <>
    <p>Choose the programs for review. Each selection belongs to a specific program and jurisdiction; this list does not screen or determine eligibility.</p>
    <div className="benefit-interview-programs">
      {settings.availablePrograms.map(({ code, name, jurisdictionCode, authority, sourceSummary }) => (
        <div className="benefit-interview-program" key={code}>
          <label className="benefit-interview-check">
            <input type="checkbox" checked={programs.includes(code)}
              onChange={(event) => setPrograms(event.target.checked ? [...programs, code] : programs.filter((item) => item !== code))} />
            <span><strong>{name}</strong><br />{jurisdictionCode ? `Applies in ${jurisdictionCode}` : 'Jurisdiction not specified'}</span>
          </label>
          {authority && <p>Responsible public agency: {authority.name}. Your application stays in this workspace.
            {' '}<a href={authority.url} referrerPolicy="no-referrer" target="_blank" rel="noopener noreferrer">Visit the official program (opens in a new tab)</a>.
          </p>}
          {sourceSummary && <p>{sourceSummary}</p>}
        </div>
      ))}
    </div>
    <UnavailablePrograms programs={settings.unavailablePrograms} />
    <fieldset className="benefit-interview-identity">
      <legend>Who is this application for?</legend>
      <p id="benefit-interview-identity-help">
        Your sign-in account and the person applying are separate. You can use an existing applicant record only after linking its case with a one-time access code.
      </p>
      {identityChoiceUnavailable && <p className="resident-alert resident-alert-error" role="alert">
        The saved applicant link is no longer verified. Choose an active verified case or start a new applicant record.
      </p>}
      <label className="benefit-interview-check">
        <input type="radio" name="applicant-identity" value="" checked={identityProofCaseId === null}
          onChange={() => chooseIdentity(null)} />
        Start a new applicant record for these cases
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
        Each selected program and jurisdiction still gets its own case. This choice connects those cases to the same applicant.
      </p>
      {hasRepeatedCases && <p className="resident-alert" role="note">{filingSummary}</p>}
    </fieldset>
  </>;
}

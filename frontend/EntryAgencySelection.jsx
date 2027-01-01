import React from 'react';

export default function EntryAgencySelection({
  agencies,
  selectedAgency,
  selectedAgencyCanOpen,
  value,
  onChange,
  onOpen,
  busy,
  show,
  kind,
}) {
  if (!show) return null;

  const description = kind === 'staff' || kind === 'admin'
    ? 'You need an invitation from the agency.'
    : 'Pick the agency that helps you.';

  return (
    <section className="workspace-entry box entry-agency-choice" aria-labelledby="agency-choice-heading">
      <h2 id="agency-choice-heading">Choose your agency</h2>
      <p>{description}</p>
      <div className="field">
        <label className="usa-label" htmlFor="workspace-agency">Agency</label>
        <select
          className="usa-select input input-wide"
          id="workspace-agency"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">Choose an agency…</option>
          {agencies.map((agency) => (
            <option key={agency.agencyId} value={String(agency.agencyId)}>
              {agency.displayName}{agency.stateCode ? ` (${agency.stateCode})` : ''}
            </option>
          ))}
        </select>
      </div>
      {selectedAgency && selectedAgencyCanOpen && (
        <button className="usa-button button" type="button" onClick={onOpen} disabled={busy}>
          {busy ? 'Opening…' : 'Continue'}
        </button>
      )}
      {selectedAgency && !selectedAgencyCanOpen && (
        <p className="message message-warning" role="status">
          The website for {selectedAgency.displayName} is not available yet.
        </p>
      )}
      {kind === 'staff' && <a href="/staff-access">Staff access and invitations</a>}
    </section>
  );
}

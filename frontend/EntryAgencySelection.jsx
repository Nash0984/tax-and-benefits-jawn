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
  forced,
  kind,
}) {
  if (!show) return null;

  const description = kind === 'staff' || kind === 'admin'
    ? 'Choose an agency where you have access. Staff access still requires an agency invitation.'
    : 'Choose the agency that provides the service you need. Agency services verify access when you continue.';

  return (
    <section className="workspace-entry box entry-agency-choice" aria-labelledby="agency-choice-heading">
      <p className="workspace-entry-label">Agency selection</p>
      <h2 id="agency-choice-heading">Choose your agency</h2>
      {forced && <p className="message message-info" role="status">Select the agency that provides the service you need.</p>}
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
              {agency.displayName}{agency.stateCode ? ` · ${agency.stateCode}` : ''}
            </option>
          ))}
        </select>
      </div>
      {selectedAgency && selectedAgencyCanOpen && (
        <button className="usa-button button" type="button" onClick={onOpen} disabled={busy}>
          {busy ? 'Opening agency…' : 'Continue to selected agency'}
        </button>
      )}
      {selectedAgency && !selectedAgencyCanOpen && (
        <p className="message message-warning" role="status">
          The public website for {selectedAgency.displayName} is not available at this address yet. Contact the agency for its current website.
        </p>
      )}
      {kind === 'staff' && <a href="/staff-access">Staff access and invitations</a>}
    </section>
  );
}

import React from 'react';

function displayIdentity(user) {
  return user?.fullName
    || user?.primaryEmailAddress?.emailAddress
    || user?.emailAddresses?.[0]?.emailAddress
    || 'Signed-in account';
}

export default function EntryIdentity({ identity, onSwitch, busy }) {
  if (!identity) {
    return (
      <section className="entry-identity" role="status" aria-label="Account access">
        <div>
          <p className="workspace-entry-label">Account</p>
          <p className="entry-identity-title">Loading signed-in account details…</p>
        </div>
      </section>
    );
  }

  return (
    <section className="entry-identity" aria-label="Signed-in account">
      <div>
        <p className="workspace-entry-label">Signed in as</p>
        <p className="entry-identity-title">{displayIdentity(identity)}</p>
        <p className="entry-identity-note">On a shared device, sign out when you finish.</p>
      </div>
      <button
        className="usa-button usa-button--outline button button-secondary"
        type="button"
        onClick={onSwitch}
        disabled={busy}
      >
        {busy ? 'Signing out…' : 'Switch account'}
      </button>
    </section>
  );
}

// Display-only metadata; jurisdiction and environment come from the validated agency profile.
export function agencyDemoNotice(session) {
  if (session?.environment !== 'synthetic') return '';
  const jurisdiction = /^[A-Z]{2}$/.test(session.stateCode ?? '') ? session.stateCode : 'US';
  const agency = typeof session.branding?.agencyDisplayName === 'string' ? session.branding.agencyDisplayName : '';
  const shared = session.sharedPreview
    ? ' Shared preview address; accounts and records remain agency-specific.'
    : '';
  return `${agency ? `${agency} · ` : ''}${jurisdiction} jurisdiction · Test records only, kept separate for each agency. This is not an official government website.${shared}`;
}

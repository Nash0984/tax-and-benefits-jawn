// Display-only metadata; jurisdiction and environment come from the validated agency profile.
export function agencyDemoNotice(session) {
  if (session?.environment !== 'synthetic') return '';
  const jurisdiction = /^[A-Z]{2}$/.test(session.stateCode ?? '') ? session.stateCode : 'US';
  const shared = session.sharedPreview
    ? ' Shared preview address; accounts and records remain agency-specific.'
    : '';
  return `${jurisdiction} jurisdiction · Synthetic records only in an isolated database. Development environment with fictional agency branding; not an official government website.${shared}`;
}

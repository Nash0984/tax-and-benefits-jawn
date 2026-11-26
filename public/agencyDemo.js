// Display-only metadata; jurisdiction and environment come from the validated agency profile.
export function agencyDemoNotice(session) {
  if (session?.environment !== 'synthetic') return '';
  const jurisdiction = /^[A-Z]{2}$/.test(session.stateCode ?? '') ? session.stateCode : 'US';
  const agency = typeof session.branding?.agencyDisplayName === 'string' ? session.branding.agencyDisplayName : '';
  return `${agency ? `${agency} · ` : ''}${jurisdiction} jurisdiction · Test information only. Do not enter real applicant information. This is not an official government website.`;
}

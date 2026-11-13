// Display-only metadata; jurisdiction and environment come from the validated agency profile.
export function agencyDemoNotice(session) {
  if (session?.environment !== 'synthetic') return '';
  const jurisdiction = /^[A-Z]{2}$/.test(session.stateCode ?? '') ? session.stateCode : 'US';
  return `White-label network demonstration · ${jurisdiction} jurisdiction · Synthetic records only. Sample records are loaded into this agency’s isolated database. Fictional agency branding; no official government affiliation or live government-system connection.`;
}

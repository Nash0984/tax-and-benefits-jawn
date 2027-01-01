// Display only. The environment comes from the validated agency profile, and the header already names the agency.
export function agencyDemoNotice(session) {
  if (session?.environment !== 'synthetic') return '';
  return 'Test information only. Do not enter real applicant information. This is not an official government website.';
}

// Navigation describes destinations, not authorization. Every service retains
// its own agency/person/role checks; displaying a link never grants access.
export const DESTINATIONS = [
  { id: 'home', href: '/', title: 'Home', audience: 'all' },
  { id: 'directory', href: '/programs/', title: 'Find benefits and services', audience: 'all',
    description: 'Explore programs and official next steps for your jurisdiction.' },
  { id: 'income', href: '/apply.html', title: 'Provide requested SNAP pay information', audience: 'resident',
    description: 'Use the application number and one-time code from the agency to share pay information or documents for staff review.' },
  { id: 'person-cases', href: '/program-cases.html?applicant=1', title: 'Your program cases', audience: 'resident',
    description: 'Use your program access to resume renewals, report changes, add evidence and follow staff review.' },
  { id: 'consent', href: '/consent.html', title: 'Manage your consent', audience: 'resident',
    description: 'Choose which partners can provide evidence for you.' },
  { id: 'partner', href: '/partner.html', title: 'Partner evidence', audience: 'partner',
    description: 'Send consented income, work or exemption evidence and follow its review.' },
  { id: 'income-review', href: '/caseworker.html', title: 'Income review', audience: 'staff',
    description: 'Review reported income, documents and the rule-based calculation.' },
  { id: 'cases', href: '/program-cases.html', title: 'Program cases', audience: 'staff',
    description: 'Review program facts, renewals, reported changes, evidence and staff determinations.' },
  { id: 'qc-follow-up', href: '/eligibility-qc-corrections.html', title: 'SNAP QC follow-up', audience: 'qc-follow-up',
    description: 'Assign or carry out corrections on existing SNAP cases after a released QC finding.' },
  { id: 'qc-release-linking', href: '/eligibility-qc-releases.html', title: 'Link SNAP QC findings', audience: 'qc-release',
    description: 'Match a released quality control finding to the right SNAP case or see its follow-up status.' },
  { id: 'qc-connection', href: '/eligibility-qc-connection.html', title: 'SNAP QC connection', audience: 'qc-connection',
    description: 'Maintain the approved QC connection and designate the staff who can link findings.' },
  { id: 'evidence', href: '/review.html', title: 'Partner evidence review', audience: 'staff',
    description: 'Review partner submissions and exemptions before applying evidence.' },
  { id: 'support', href: '/support.html', title: 'Support and follow-up', audience: 'staff',
    description: 'Manage contacts, appointments, referrals and follow-up work.' },
  { id: 'staff', href: '/staff-management.html', title: 'Staff and access', audience: 'admin',
    description: 'Invite staff and maintain agency roles.' },
  { id: 'branding', href: '/agency-branding.html', title: 'Agency branding', audience: 'admin',
    description: 'Set the public agency and service identity.' },
  { id: 'policy', href: '/policy-admin.html', title: 'Income policy', audience: 'admin',
    description: 'Test and activate dated income-policy changes.' },
  { id: 'program-policy', href: '/program-policy.html', title: 'Program policy', audience: 'admin',
    description: 'Maintain tested, versioned program policy parameters.' },
  { id: 'models', href: '/ai-provider-settings.html', title: 'AI model settings', audience: 'admin',
    description: 'Configure agency-approved model providers and assistance routes.' },
  { id: 'owner', href: '/platform-owner.html', title: 'Owner console', audience: 'owner' },
  { id: 'rules', href: '/rules.html', title: 'Income rule sources', audience: 'sources' },
  { id: 'jurisdiction-rules', href: '/jurisdiction-rules.html', title: 'Jurisdiction rule sources', audience: 'sources' },
];

export function entryDestinations(membership) {
  const audiences = membership ? ['staff', ...(membership.role === 'admin' ? ['admin'] : [])]
    : ['resident', 'partner'];
  return DESTINATIONS.filter((item) => audiences.includes(item.audience) || item.id === 'directory');
}

export function navigationDestinations(session = {}, pathname = '/', search = '') {
  const applicant = pathname === '/program-cases.html' && new URLSearchParams(search).get('applicant') === '1';
  const screen = DESTINATIONS.find((item) => item.href.split('?')[0] === pathname
    && (item.id !== 'person-cases' || applicant));
  const residentScreen = applicant || screen?.audience === 'resident';
  const partnerScreen = screen?.audience === 'partner';
  const hasStaff = Boolean(session.user);
  const audiences = ['all', 'sources'];
  if (pathname === '/platform-owner.html') audiences.push('owner');
  else if (residentScreen || partnerScreen || !hasStaff) audiences.push(partnerScreen ? 'partner' : 'resident');
  else {
    audiences.push('staff');
    if (session.user.role === 'admin') audiences.push('admin');
    if (session.qcFollowUp === true) audiences.push('qc-follow-up');
    if (session.qcReleaseOperator === true) audiences.push('qc-release');
    if (session.user.role === 'admin' && session.programs?.SNAP === true) audiences.push('qc-connection');
  }
  if (screen?.audience === 'sources') audiences.push('sources');
  return DESTINATIONS.filter((item) => audiences.includes(item.audience));
}

export function isCurrentDestination(item, pathname, search = '') {
  const target = new URL(item.href, 'https://navigation.invalid');
  const normalized = (path) => path.replace(/index\.html$/, '').replace(/\/$/, '') || '/';
  return normalized(target.pathname) === normalized(pathname)
    && (item.id === 'person-cases' || item.id === 'cases'
      ? target.searchParams.get('applicant') === new URLSearchParams(search).get('applicant') : true);
}

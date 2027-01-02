// Navigation describes destinations, not authorization. Every service retains
// its own agency/person/role checks; displaying a link never grants access.
export const NAVIGATION_SECTIONS = [
  { id: 'find', title: 'Find services' },
  { id: 'resident', title: 'Your applications and cases' },
  { id: 'partner', title: 'For community partners' },
  { id: 'casework', title: 'Your work' },
  { id: 'quality-control', title: 'SNAP quality control' },
  { id: 'agency', title: 'Agency settings' },
  { id: 'platform', title: 'Platform' },
  { id: 'sources', title: 'Rules' },
  { id: 'test', title: 'Practice' },
];

const STAFF_ORDER = ['casework', 'quality-control', 'agency', 'platform', 'sources', 'partner', 'find', 'resident', 'test'];

export const DESTINATIONS = [
  { id: 'home', href: '/', title: 'Home', audience: 'all', section: 'find' },
  { id: 'directory', href: '/programs/', title: 'Find programs', audience: 'all', section: 'find',
    description: 'See who runs each program and how to apply.' },
  { id: 'application', href: '/application.html', title: 'Start an application', audience: 'all', section: 'find',
    description: 'You don’t need an account.' },
  { id: 'resident-account', href: '/resident', title: 'Your applications', audience: 'resident', section: 'resident',
    description: 'Sign in to see applications linked to your account.', showInEntry: false },
  { id: 'resident-settings', href: '/resident/account', title: 'Your account', audience: 'resident', section: 'resident',
    description: 'Review your resident account.', showInEntry: false },
  { id: 'income', href: '/apply.html', title: 'Send proof of income', audience: 'resident', section: 'resident',
    description: 'For a SNAP application you already sent.' },
  { id: 'person-cases', href: '/program-cases.html?applicant=1', title: 'Your cases', audience: 'resident', section: 'resident',
    description: 'See where your case stands, renew or report a change.' },
  { id: 'consent', href: '/consent.html', title: 'Who can share your records', audience: 'resident', section: 'resident',
    description: 'Choose who can send records about you.' },
  { id: 'partner', href: '/partner.html', title: 'Send records to your agency', audience: 'partner', section: 'partner',
    description: 'Send income, work or exemption records.' },
  { id: 'income-review', href: '/caseworker.html', title: 'SNAP income', audience: 'staff', section: 'casework', requiredProgram: 'SNAP',
    description: 'Check income and decide SNAP cases.' },
  { id: 'cases', href: '/program-cases.html', title: 'Program cases', audience: 'staff', section: 'casework', requiresProgramAssignment: true,
    description: 'Facts, proof, renewals and decisions.' },
  { id: 'evidence', href: '/review.html', title: 'Partner records', audience: 'staff', section: 'casework', requiredProgram: 'SNAP',
    description: 'Approve or decline what partners send.' },
  { id: 'support', href: '/support.html', title: 'Contact center', audience: 'staff', section: 'casework',
    description: 'Requests, appointments and follow-up.' },
  { id: 'qc-follow-up', href: '/eligibility-qc-corrections.html', title: 'SNAP QC follow-up', audience: 'qc-follow-up', section: 'quality-control',
    description: 'Fix underpayments found in review.' },
  { id: 'qc-release-linking', href: '/eligibility-qc-releases.html', title: 'Link SNAP QC findings', audience: 'qc-release', section: 'quality-control',
    description: 'Match a finding to its SNAP case.' },
  { id: 'qc-connection', href: '/eligibility-qc-connection.html', title: 'SNAP QC connection', audience: 'qc-connection', section: 'quality-control',
    description: 'Set up the connection and who can use it.' },
  { id: 'staff', href: '/staff-management.html', title: 'Staff', audience: 'admin', section: 'agency',
    description: 'Invite people and set roles.' },
  { id: 'branding', href: '/agency-branding.html', title: 'Agency branding', audience: 'admin', section: 'agency',
    description: 'Name, logo and colors.' },
  { id: 'policy', href: '/policy-admin.html', title: 'SNAP policy versions', audience: 'admin', section: 'agency',
    description: 'Test and start SNAP policy changes.' },
  { id: 'program-policy', href: '/program-policy.html', title: 'Program policy versions', audience: 'admin', section: 'agency',
    description: 'Amounts and rules for each program.' },
  { id: 'models', href: '/ai-provider-settings.html', title: 'AI settings', audience: 'admin', section: 'agency',
    description: 'Which AI your agency uses.' },
  { id: 'owner', href: '/platform-owner.html', title: 'Platform owner', audience: 'owner', section: 'platform',
    description: 'Agencies, owners and rule sources.' },
  { id: 'rules', href: '/rules.html', title: 'Ask a SNAP rule question', audience: 'sources', section: 'sources',
    description: 'SNAP limits and how they are worked out.' },
  { id: 'jurisdiction-rules', href: '/jurisdiction-rules.html', title: 'SNAP income limits by date', audience: 'sources', section: 'sources',
    description: 'Income limits by state and date.' },
  { id: 'rule-changes', href: '/rule-changes.html', title: 'What changed in the rules', audience: 'staff', section: 'sources', showInEntry: false,
    description: 'See what changed in the rules, when it starts and why.' },
  { id: 'vita-test', href: '/vita-practice', title: 'VITA practice', audience: 'vita-test', section: 'test', showInEntry: false },
];

export function entryDestinations(entry = {}) {
  const hasRole = Boolean(entry.membership || entry.partnerMemberships?.length
    || entry.residentAccount || entry.personSignedIn || entry.isPlatformOwner);
  return navigationDestinations({ ...entry, user: entry.membership })
    .filter((item) => item.showInEntry !== false
      && !['sources', 'owner'].includes(item.audience)
      && (item.audience !== 'all' || (!hasRole && ['directory', 'application'].includes(item.id))));
}

export function safeAgencyDestination(value) {
  return ['/signin.html', '/staff-auth.html', '/resident', '/resident/account'].includes(value)
    || DESTINATIONS.some((item) => ['all', 'resident', 'partner'].includes(item.audience) && item.href === value)
    ? value : null;
}

export function navigationDestinations(session = {}, pathname = '/') {
  const role = session.user?.role;
  const hasStaff = role === 'caseworker' || role === 'admin';
  const assignedPrograms = new Set(Array.isArray(session.assignedProgramCodes)
    ? session.assignedProgramCodes.map((code) => String(code).toUpperCase()) : []);
  const audiences = ['all', 'sources'];

  if (session.isPlatformOwner === true) audiences.push('owner');
  if (hasStaff) {
    audiences.push('staff');
    if (role === 'admin') audiences.push('admin');
    if (session.qcFollowUp === true) audiences.push('qc-follow-up');
    if (session.qcReleaseOperator === true) audiences.push('qc-release');
    if (role === 'admin' && session.programs?.SNAP === true) audiences.push('qc-connection');
    if (session.vitaPracticeAvailable === true && pathname === '/caseworker.html') audiences.push('vita-test');
  } else if (session.person || session.personSignedIn === true || session.residentAccount === true) {
    audiences.push('resident');
  } else if (session.partnerMemberships?.length > 0) {
    audiences.push('partner');
  } else if (!session.user && session.isPlatformOwner !== true && session.clerkSignedIn !== true) {
    audiences.push('resident', 'partner');
  }
  if (session.partnerMemberships?.length > 0 && !audiences.includes('partner')) audiences.push('partner');

  return DESTINATIONS.filter((item) => audiences.includes(item.audience)
    && (!item.requiredProgram || assignedPrograms.has(item.requiredProgram))
    && (!item.requiresProgramAssignment || assignedPrograms.size > 0));
}

const SHORT_TITLES = {
  directory: 'Find programs', application: 'Apply', income: 'Send proof', consent: 'Sharing',
  partner: 'Send records', rules: 'Rules',
};
// The few links beside the menu are the tasks this kind of person comes for, most used first.
const PRIMARY_LINKS = {
  admin: ['home', 'cases', 'income-review', 'support', 'staff'],
  staff: ['home', 'cases', 'income-review', 'evidence', 'support'],
  owner: ['home', 'owner', 'directory', 'rules'],
  visitor: ['home', 'directory', 'application', 'person-cases'],
  resident: ['home', 'person-cases', 'income', 'consent'],
  partner: ['home', 'partner', 'directory', 'rules'],
};

function audienceOf(destinations) {
  const has = (...ids) => destinations.some((item) => ids.includes(item.id));
  if (has('staff')) return 'admin';
  if (has('support')) return 'staff';
  if (has('owner')) return 'owner';
  if (has('person-cases')) return has('partner') ? 'visitor' : 'resident';
  return has('partner') ? 'partner' : 'visitor';
}

export function primaryNavigationDestinations(destinations = []) {
  const byId = new Map(destinations.map((item) => [item.id, item]));
  return PRIMARY_LINKS[audienceOf(destinations)].filter((id) => byId.has(id))
    .map((id) => ({ ...byId.get(id), shortTitle: SHORT_TITLES[id] || byId.get(id).title }));
}

export function groupDestinations(destinations) {
  // Staff see their own work first. Everyone else sees the public services first.
  const working = ['admin', 'staff', 'owner'].includes(audienceOf(destinations));
  const sections = working
    ? [...NAVIGATION_SECTIONS].sort((a, b) => STAFF_ORDER.indexOf(a.id) - STAFF_ORDER.indexOf(b.id)) : NAVIGATION_SECTIONS;
  return sections
    .map((section) => ({ ...section, items: destinations.filter((item) => item.section === section.id) }))
    .filter((section) => section.items.length > 0);
}

export function isCurrentDestination(item, pathname, search = '') {
  const target = new URL(item.href, 'https://navigation.invalid');
  const normalized = (path) => path.replace(/index\.html$/, '').replace(/\/$/, '') || '/';
  return normalized(target.pathname) === normalized(pathname)
    && (item.id === 'person-cases' || item.id === 'cases'
      ? target.searchParams.get('applicant') === new URLSearchParams(search).get('applicant') : true);
}

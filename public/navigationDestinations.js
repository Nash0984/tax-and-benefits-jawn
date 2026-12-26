// Navigation describes destinations, not authorization. Every service retains
// its own agency/person/role checks; displaying a link never grants access.
export const NAVIGATION_SECTIONS = [
  { id: 'find', title: 'Find services' },
  { id: 'resident', title: 'Your applications and cases' },
  { id: 'partner', title: 'Share partner evidence' },
  { id: 'casework', title: 'Review cases and support people' },
  { id: 'quality-control', title: 'Resolve SNAP QC findings' },
  { id: 'agency', title: 'Manage agency services' },
  { id: 'platform', title: 'Manage platform access' },
  { id: 'sources', title: 'Check rules and sources' },
  { id: 'test', title: 'Test workflows' },
];

export const DESTINATIONS = [
  { id: 'home', href: '/', title: 'Home', audience: 'all', section: 'find' },
  { id: 'directory', href: '/programs/', title: 'Find benefits and services', audience: 'all', section: 'find',
    description: 'Explore programs and official next steps for your jurisdiction.' },
  { id: 'application', href: '/application.html', title: 'Apply without an account', audience: 'all', section: 'find',
    description: 'Start or return to an application without creating an account or providing an email address.' },
  { id: 'resident-account', href: '/resident', title: 'Your resident account', audience: 'resident', section: 'resident',
    description: 'Manage your account and linked applications.', showInEntry: false },
  { id: 'resident-settings', href: '/resident/account', title: 'Account settings', audience: 'resident', section: 'resident',
    description: 'Review your resident account.', showInEntry: false },
  { id: 'income', href: '/apply.html', title: 'Provide requested SNAP pay information', audience: 'resident', section: 'resident',
    description: 'Use the application number and one-time code from the agency to share pay information or documents for staff review.' },
  { id: 'person-cases', href: '/program-cases.html?applicant=1', title: 'Your program cases', audience: 'resident', section: 'resident',
    description: 'Use your program access to resume renewals, report changes, add evidence and follow staff review.' },
  { id: 'consent', href: '/consent.html', title: 'Manage your consent', audience: 'resident', section: 'resident',
    description: 'Choose which partners can provide evidence for you.' },
  { id: 'partner', href: '/partner.html', title: 'Send partner evidence', audience: 'partner', section: 'partner',
    description: 'Send consented income, work or exemption evidence and follow its review.' },
  { id: 'income-review', href: '/caseworker.html', title: 'Review SNAP income', audience: 'staff', section: 'casework', requiredProgram: 'SNAP',
    description: 'Review reported income, documents and the rule-based calculation.' },
  { id: 'cases', href: '/program-cases.html', title: 'Review program cases', audience: 'staff', section: 'casework', requiresProgramAssignment: true,
    description: 'Review program facts, renewals, reported changes, evidence and staff determinations.' },
  { id: 'evidence', href: '/review.html', title: 'Review partner evidence', audience: 'staff', section: 'casework', requiredProgram: 'SNAP',
    description: 'Review partner submissions and exemptions before applying evidence.' },
  { id: 'support', href: '/support.html', title: 'Support and follow-up', audience: 'staff', section: 'casework',
    description: 'Manage contacts, appointments, referrals and follow-up work.' },
  { id: 'qc-follow-up', href: '/eligibility-qc-corrections.html', title: 'SNAP QC follow-up', audience: 'qc-follow-up', section: 'quality-control',
    description: 'Assign or carry out corrections on existing SNAP cases after a released QC finding.' },
  { id: 'qc-release-linking', href: '/eligibility-qc-releases.html', title: 'Link SNAP QC findings', audience: 'qc-release', section: 'quality-control',
    description: 'Match a released quality control finding to the right SNAP case or see its follow-up status.' },
  { id: 'qc-connection', href: '/eligibility-qc-connection.html', title: 'SNAP QC connection', audience: 'qc-connection', section: 'quality-control',
    description: 'Maintain the approved QC connection and designate the staff who can link findings.' },
  { id: 'staff', href: '/staff-management.html', title: 'Staff and access', audience: 'admin', section: 'agency',
    description: 'Invite staff and maintain agency roles.' },
  { id: 'branding', href: '/agency-branding.html', title: 'Agency branding', audience: 'admin', section: 'agency',
    description: 'Set the public agency and service identity.' },
  { id: 'policy', href: '/policy-admin.html', title: 'Income policy', audience: 'admin', section: 'agency',
    description: 'Test and activate dated income-policy changes.' },
  { id: 'program-policy', href: '/program-policy.html', title: 'Program policy', audience: 'admin', section: 'agency',
    description: 'Maintain tested, versioned program policy parameters.' },
  { id: 'models', href: '/ai-provider-settings.html', title: 'AI model settings', audience: 'admin', section: 'agency',
    description: 'Configure agency-approved model providers and assistance routes.' },
  { id: 'owner', href: '/platform-owner.html', title: 'Owner console', audience: 'owner', section: 'platform',
    description: 'Manage platform ownership, agency registry, and rule-source history.' },
  { id: 'rules', href: '/rules.html', title: 'Income rule sources', audience: 'sources', section: 'sources',
    description: 'Inspect cited SNAP income limits, deductions, and rule calculations.' },
  { id: 'jurisdiction-rules', href: '/jurisdiction-rules.html', title: 'Jurisdiction rule sources', audience: 'sources', section: 'sources',
    description: 'Compare dated rule parameters across states and service areas.' },
  { id: 'rule-changes', href: '/rule-changes.html', title: 'Rule changes', audience: 'staff', section: 'sources', showInEntry: false,
    description: 'See what changed in the rules, when it starts and why.' },
  { id: 'vita-test', href: '/vita-practice', title: 'VITA test workflow', audience: 'vita-test', section: 'test', showInEntry: false },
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

export function primaryNavigationDestinations(destinations = []) {
  const shortLabels = {
    home: 'Home',
    directory: 'Program directory',
    rules: 'Rule sources',
    'jurisdiction-rules': 'Jurisdictions',
    cases: 'Program cases',
    'income-review': 'SNAP income',
    staff: 'Staff',
    owner: 'Owner console',
    partner: 'Partner portal',
  };
  const priorityIds = ['home', 'directory', 'cases', 'income-review', 'owner', 'partner', 'rules', 'jurisdiction-rules'];
  const byId = new Map(destinations.map((item) => [item.id, item]));
  const picked = [];
  for (const id of priorityIds) {
    const item = byId.get(id);
    if (!item) continue;
    picked.push({ ...item, shortTitle: shortLabels[id] || item.title });
    if (picked.length === 4) break;
  }
  return picked;
}

export function groupDestinations(destinations) {
  return NAVIGATION_SECTIONS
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

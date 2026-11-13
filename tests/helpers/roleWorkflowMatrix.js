// Business responsibilities remain explicit even where the current agency
// authorization model deliberately shares caseworker or administrator grants.
export const ROLE_WORKFLOW_MATRIX = [
  { role: 'applicant', page: '/apply.html', allowed: ['/api/applications/4826'], denied: ['/api/cases', '/api/admin/staff', '/api/admin/partners'] },
  { role: 'consenting person', page: '/consent.html', allowed: ['/api/person/consents'], denied: ['/api/cases', '/api/admin/partners', '/api/applications/4826'] },
  { role: 'community partner', page: '/partner.html', allowed: ['/api/partner/rules'], denied: ['/api/cases', '/api/admin/partner-records', '/api/admin/partners', '/api/person/consents'] },
  { role: 'caseworker', page: '/caseworker.html', allowed: ['/api/cases', '/api/support'], denied: ['/api/admin/staff', '/api/admin/partners'] },
  { role: 'reviewer', page: '/review.html', allowed: ['/api/admin/partner-records', '/api/admin/consents'], denied: ['/api/admin/staff', '/api/admin/partners'] },
  { role: 'agency administrator', page: '/staff-management.html', allowed: ['/api/admin/staff', '/api/admin/partners', '/api/support'], denied: ['/api/platform/history'] },
  { role: 'agency owner', page: '/setup.html', allowed: ['/api/admin/staff', '/api/admin/partners'], denied: ['/api/platform/history'] },
];

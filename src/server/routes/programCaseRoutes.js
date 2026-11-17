export function registerProgramCaseRoutes({ route, adminRoute, publicRoute, personRoute, cases, readJson }) {
  const base = '/api/program-cases';
  const item = `${base}/([a-f0-9-]{36})`;
  route('GET', `${base}/catalog`, async () => ({ status: 200, body: cases.catalog() }));
  route('GET', `${base}/policies`, async () => ({ status: 200, body: cases.policyList() }));
  const policies = '/api/admin/program-policies';
  adminRoute('POST', policies, async (_match, request, user) => ({ status: 201, body: cases.policyStage(await readJson(request), user) }));
  for (const action of ['test', 'activate']) {
    adminRoute('POST', `${policies}/([a-f0-9-]{36})/${action}`, async (match, request, user) => ({
      status: 200, body: await cases[action === 'test' ? 'policyTest' : 'policyActivate'](match[1], await readJson(request), user),
    }));
  }
  route('GET', base, async () => ({ status: 200, body: cases.list() }));
  route('POST', base, async (_match, request, user) => ({ status: 201, body: cases.create(await readJson(request), user) }));
  route('GET', item, async (match) => ({ status: 200, body: cases.read(match[1]) }));
  route('PUT', `${item}/facts`, async (match, request, user) => ({ status: 200, body: cases.saveFacts(match[1], await readJson(request), user) }));
  for (const [path, method] of [['evaluate', 'evaluate'], ['decision', 'decide'], ['submit', 'submit']]) {
    route('POST', `${item}/${path}`, async (match, request, user) => ({
      status: 200, body: await cases[method](match[1], await readJson(request), user),
    }));
  }
  route('POST', `${item}/access-code`, async (match, _request, user) => ({ status: 201, body: cases.issueCode(match[1], user) }));
  route('POST', `${item}/policy`, async (match, request, user) => ({ status: 200, body: cases.bindPolicy(match[1], await readJson(request), user) }));
  route('POST', `${item}/information-requests`, async (match, request, user) => ({
    status: 201, body: cases.requestInformation(match[1], await readJson(request), user),
  }));
  route('POST', `${item}/information-requests/([a-f0-9-]{36}|retained-[a-f0-9-]{36})/response`, async (match, request, user) => ({
    status: 200, body: cases.respondInformation(match[1], match[2], await readJson(request), user),
  }));
  publicRoute('POST', '/api/partner/program-evidence', async (_match, request) => ({ status: 201, body: cases.submitPartnerEvidence(await readJson(request)) }));
  route('POST', `${item}/partner-evidence/([a-f0-9-]{36})/review`, async (match, request, user) => ({
    status: 200, body: cases.reviewPartnerEvidence(match[1], match[2], await readJson(request), user),
  }));
  const applicant = '/api/person/program-cases';
  const own = `${applicant}/([a-f0-9-]{36})`;
  personRoute('GET', applicant, async (_match, _request, person) => ({ status: 200, body: cases.applicantList(person) }));
  personRoute('GET', own, async (match, _request, person) => ({ status: 200, body: cases.applicantRead(match[1], person) }));
  personRoute('PUT', `${own}/facts`, async (match, request, person) => ({ status: 200, body: cases.applicantFacts(match[1], await readJson(request), person) }));
  personRoute('POST', `${own}/attest`, async (match, request, person) => ({ status: 200, body: cases.attest(match[1], await readJson(request), person) }));
  personRoute('POST', `${own}/file`, async (match, request, person) => ({ status: 200, body: cases.attest(match[1], await readJson(request), person) }));
  personRoute('POST', `${own}/information-requests/([a-f0-9-]{36}|retained-[a-f0-9-]{36})/response`, async (match, request, person) => ({
    status: 200, body: cases.applicantRespondInformation(match[1], match[2], await readJson(request), person),
  }));
}

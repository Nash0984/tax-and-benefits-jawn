export function registerQcCorrectionRoutes({ route, corrections, readJson }) {
  const base = '/api/eligibility-qc-corrections';
  const item = `${base}/([0-9a-f-]{36})`;
  route('GET', base, async (_match, _request, user) => ({ status: 200, body: corrections.list(user) }));
  route('GET', item, async (match, _request, user) => ({ status: 200, body: await corrections.read(match[1], user) }));
  route('POST', `${item}/(assign|accept|submit-evidence|return|confirm)`, async (match, request, user) => ({
    status: 200, body: await corrections.advance(match[1], match[2], await readJson(request), user),
  }));
}

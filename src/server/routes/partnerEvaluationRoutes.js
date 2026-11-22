import { AppError } from '../../errors.js';

export function registerPartnerEvaluationRoutes({ route, evaluations, readJson, requireLegacyPerson }) {
  const base = '/api/admin/people/([A-Za-z0-9-]+)/rules-evaluations';
  route('POST', base, async (match, request, user) => {
    requireLegacyPerson(match[1]);
    return { status: 201, body: await evaluations.evaluate(match[1], await readJson(request), user) };
  });
  route('GET', base, async (match, request) => {
    requireLegacyPerson(match[1]);
    const query = new URL(request.url, 'http://localhost').searchParams;
    if ([...query.keys()].some((key) => key !== 'month') || query.getAll('month').length !== 1) {
      throw new AppError(400, 'invalid_partner_evaluation', 'Provide one reporting month only.');
    }
    return { status: 200, body: evaluations.list(match[1], query.get('month')) };
  });
  route('GET', `${base}/([a-f0-9-]{36})`, async (match) => {
    requireLegacyPerson(match[1]);
    return { status: 200, body: evaluations.read(match[1], match[2]) };
  });
  route('GET', `${base}/([a-f0-9-]{36})/verify`, async (match, _request, user) => {
    requireLegacyPerson(match[1]);
    return { status: 200, body: await evaluations.replay(match[1], match[2], user) };
  });
}

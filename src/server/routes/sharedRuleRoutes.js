export function registerSharedRuleRoutes({ route, cases, readJson }) {
  route('GET', '/api/shared-rules', async (_match, request, user) => {
    const query = new URL(request.url, 'http://localhost').searchParams;
    const number = (name, fallback) => query.has(name) && query.get(name) !== '' ? Number(query.get(name)) : fallback;
    return { status: 200, body: cases.listSharedRules({
      program: query.get('program'), ...(query.has('jurisdiction') ? { jurisdiction: query.get('jurisdiction') } : {}),
      offset: number('offset', 0), limit: number('limit', 50),
    }, user) };
  });
  route('POST', '/api/shared-rules/resolve', async (_match, request, user) => ({
    status: 200, body: cases.readSharedRule(await readJson(request), user),
  }));
  route('POST', '/api/shared-rules/policy-tests', async (_match, request, user) => ({
    status: 201, body: await cases.evaluateSharedRules(await readJson(request), user),
  }));
  route('GET', '/api/shared-rules/policy-tests/([a-f0-9-]{36})', async (match, _request, user) => ({
    status: 200, body: cases.readSharedRuleTest(match[1], user),
  }));
}

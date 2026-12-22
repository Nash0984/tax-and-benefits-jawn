import { AppError } from '../../errors.js';

export function registerVitaPracticeRoutes({ clerkRoute, currentRuntime, readJson, limitLink }) {
  const path = '/api/vita/practice';
  const uuid = '([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})';
  const item = `${path}/${uuid}`;
  const benefits = `${item}/benefits`;
  function service() {
    const practice = currentRuntime().vitaPractice;
    if (!practice) throw new AppError(403, 'vita_practice_not_available', 'VITA practice is not available for this agency.');
    return practice;
  }
  async function exchange(request, id) {
    return {
      scope: await service().acceptedRecord(request.staffClerkId, id),
      screening: currentRuntime().vitaScreening,
    };
  }
  clerkRoute('GET', `${path}/access`, async (_match, request) => ({
    status: 200, body: { available: await currentRuntime().vitaPractice?.available(request.staffClerkId) ?? false },
  }));
  clerkRoute('GET', path, async (_match, request) => ({
    status: 200, body: await service().read(request.staffClerkId),
  }));
  clerkRoute('POST', path, async (_match, request) => {
    await limitLink(request);
    return { status: 200, body: { case: await service().start(request.staffClerkId, await readJson(request)) } };
  });
  clerkRoute('POST', `${item}/actions`, async (match, request) => {
    await limitLink(request);
    return { status: 200, body: { case: await service().act(request.staffClerkId, match[1], await readJson(request)) } };
  });
  clerkRoute('GET', benefits, async (match, request) => {
    const { scope, screening } = await exchange(request, match[1]);
    return { status: 200, body: await screening.read(request.staffClerkId, scope) };
  });
  clerkRoute('POST', `${benefits}/consent`, async (match, request) => {
    await limitLink(request);
    const { scope, screening } = await exchange(request, match[1]);
    return { status: 200, body: { consent: await screening.grant(request.staffClerkId, await readJson(request), scope) } };
  });
  clerkRoute('POST', `${benefits}/consent/${uuid}/screen`, async (match, request) => {
    await limitLink(request);
    const { scope, screening } = await exchange(request, match[1]);
    const { result, created } = await screening.run(request.staffClerkId, match[2], await readJson(request), scope);
    return { status: created ? 201 : 200, body: { result } };
  });
  clerkRoute('POST', `${benefits}/consent/${uuid}/revoke`, async (match, request) => {
    await limitLink(request);
    const { scope, screening } = await exchange(request, match[1]);
    return { status: 200, body: { consent: await screening.revoke(request.staffClerkId, match[2], await readJson(request), scope) } };
  });
}

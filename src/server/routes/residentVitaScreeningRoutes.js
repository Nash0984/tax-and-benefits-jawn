import { AppError } from '../../errors.js';

export function registerResidentVitaScreeningRoutes({ clerkRoute, currentRuntime, readJson, limitLink }) {
  const path = '/api/resident/vita-screening';
  const consentPath = `${path}/consent/([a-f0-9-]{36})`;
  function service() {
    const flow = currentRuntime().vitaScreening;
    if (!flow) throw new AppError(403, 'vita_screening_unavailable', 'The test screening service is not available for this agency.');
    return flow;
  }
  clerkRoute('GET', path, async (_match, request) => {
    const flow = currentRuntime().vitaScreening;
    return { status: 200, body: flow ? await flow.read(request.staffClerkId) : { available: false } };
  });
  clerkRoute('POST', `${path}/consent`, async (_match, request) => {
    await limitLink(request);
    const consent = await service().grant(request.staffClerkId, await readJson(request));
    return { status: 200, body: { consent } };
  });
  clerkRoute('POST', `${consentPath}/screen`, async (match, request) => {
    await limitLink(request);
    const { result, created } = await service().run(request.staffClerkId, match[1], await readJson(request));
    return { status: created ? 201 : 200, body: { result } };
  });
  clerkRoute('POST', `${consentPath}/revoke`, async (match, request) => {
    await limitLink(request);
    const consent = await service().revoke(request.staffClerkId, match[1], await readJson(request));
    return { status: 200, body: { consent } };
  });
}

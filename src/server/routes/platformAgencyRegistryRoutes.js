import { AppError } from '../../errors.js';

export function registerPlatformAgencyRegistryRoutes({
  publicRoute, getPlatformOwner, readJson, limitSignIn,
}) {
  async function registry(request) {
    await limitSignIn(request);
    return getPlatformOwner().agencyRegistry;
  }

  function query(request, allowedKeys) {
    const url = new URL(request.url, 'https://platform.internal');
    for (const key of url.searchParams.keys()) {
      if (!allowedKeys.has(key) || url.searchParams.getAll(key).length !== 1) {
        throw new AppError(400, 'invalid_agency_registry_query', 'Use one value for each supported agency filter.');
      }
    }
    return url.searchParams;
  }

  function integer(params, key, fallback, maximum) {
    const value = params.get(key);
    if (value === null) return fallback;
    if (!/^(0|[1-9]\d*)$/.test(value) || Number(value) > maximum) {
      throw new AppError(400, 'invalid_agency_registry_query', 'Agency registry pagination values are invalid.');
    }
    return Number(value);
  }

  publicRoute('GET', '/api/agency-services/([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)', async (match) => {
    const service = await getPlatformOwner().agencyRegistry.publicService(match[1]);
    if (!service) throw new AppError(404, 'agency_service_unavailable', 'That agency service is not available.');
    return { status: 200, body: service };
  });

  publicRoute('GET', '/api/platform/agency-registry/catalog', async (_match, request) => ({
    status: 200,
    body: await (await registry(request)).options(request.staffClerkId),
  }));

  publicRoute('GET', '/api/platform/agencies', async (_match, request) => {
    const params = query(request, new Set(['search', 'status', 'limit', 'offset']));
    return {
      status: 200,
      body: await (await registry(request)).list(request.staffClerkId, {
        search: params.get('search') ?? '',
        status: params.get('status') ?? 'recorded',
        limit: integer(params, 'limit', 50, 100),
        offset: integer(params, 'offset', 0, 1000000),
      }),
    };
  });

  publicRoute('POST', '/api/platform/agencies', async (_match, request) => ({
    status: 201,
    body: await (await registry(request)).create(await readJson(request), request.staffClerkId),
  }));

  publicRoute('POST', '/api/platform/agencies/([0-9a-f-]{32,36})/program-relationships', async (match, request) => ({
    status: 201,
    body: await (await registry(request)).addProgramRelationship(match[1], await readJson(request), request.staffClerkId),
  }));

  publicRoute('POST', '/api/platform/agencies/([0-9a-f-]{32,36})/jurisdiction-authorities', async (match, request) => ({
    status: 201,
    body: await (await registry(request)).addJurisdictionAuthority(match[1], await readJson(request), request.staffClerkId),
  }));

  publicRoute('POST', '/api/platform/agencies/([0-9a-f-]{32,36})/rule-attributions', async (match, request) => ({
    status: 201,
    body: await (await registry(request)).addRuleAttribution(match[1], await readJson(request), request.staffClerkId),
  }));

  publicRoute('POST', '/api/platform/agencies/([0-9a-f-]{32,36})/unresolved-scopes', async (match, request) => ({
    status: 201,
    body: await (await registry(request)).addUnresolvedScope(match[1], await readJson(request), request.staffClerkId),
  }));

  publicRoute('PUT', '/api/platform/agencies/([0-9a-f-]{32,36})/service', async (match, request) => ({
    status: 200,
    body: await (await registry(request)).updateService(match[1], await readJson(request), request.staffClerkId),
  }));

  publicRoute('POST', '/api/platform/agencies/([0-9a-f-]{32,36})/program-relationships/([0-9a-f-]{32,36})/retire',
    async (match, request) => {
      const input = await readJson(request);
      if (!input || Array.isArray(input) || typeof input !== 'object' || Object.keys(input).length) {
        throw new AppError(400, 'invalid_agency_registry_input', 'No fields are needed to retire a relationship.');
      }
      return { status: 200, body: await (await registry(request)).retireProgramRelationship(match[1], match[2], request.staffClerkId) };
    });

  publicRoute('POST', '/api/platform/agencies/([0-9a-f-]{32,36})/jurisdiction-authorities/([0-9a-f-]{32,36})/retire',
    async (match, request) => {
      const input = await readJson(request);
      if (!input || Array.isArray(input) || typeof input !== 'object' || Object.keys(input).length) {
        throw new AppError(400, 'invalid_agency_registry_input', 'No fields are needed to retire a jurisdiction relationship.');
      }
      return { status: 200, body: await (await registry(request)).retireJurisdictionAuthority(match[1], match[2], request.staffClerkId) };
    });

  publicRoute('POST', '/api/platform/agencies/([0-9a-f-]{32,36})/rule-attributions/([0-9a-f-]{32,36})/retire',
    async (match, request) => {
      const input = await readJson(request);
      if (!input || Array.isArray(input) || typeof input !== 'object' || Object.keys(input).length) {
        throw new AppError(400, 'invalid_agency_registry_input', 'No fields are needed to retire a rule attribution.');
      }
      return { status: 200, body: await (await registry(request)).retireRuleAttribution(match[1], match[2], request.staffClerkId) };
    });

  publicRoute('POST', '/api/platform/agencies/([0-9a-f-]{32,36})/unresolved-scopes/([0-9a-f-]{32,36})/resolve',
    async (match, request) => {
      const input = await readJson(request);
      if (!input || Array.isArray(input) || typeof input !== 'object' || Object.keys(input).length) {
        throw new AppError(400, 'invalid_agency_registry_input', 'No fields are needed to resolve a scope note.');
      }
      return { status: 200, body: await (await registry(request)).resolveUnresolvedScope(match[1], match[2], request.staffClerkId) };
    });

  publicRoute('POST', '/api/platform/agencies/([0-9a-f-]{32,36})/retire', async (match, request) => {
    const input = await readJson(request);
    if (!input || Array.isArray(input) || typeof input !== 'object' || Object.keys(input).length) {
      throw new AppError(400, 'invalid_agency_registry_input', 'No fields are needed to retire an agency record.');
    }
    return { status: 200, body: await (await registry(request)).retire(match[1], request.staffClerkId) };
  });
}

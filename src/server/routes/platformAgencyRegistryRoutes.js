import { AppError } from '../../errors.js';

export function registerPlatformAgencyRegistryRoutes({
  publicRoute, getPlatformOwner, readJson, limitSignIn, agencies,
}) {
  function registry(request) {
    limitSignIn(request);
    return getPlatformOwner().agencyRegistry;
  }

  function query(request, allowedKeys) {
    const url = new URL(request.url, 'https://platform.internal');
    for (const key of url.searchParams.keys()) {
      if (!allowedKeys.has(key) || url.searchParams.getAll(key).length !== 1) {
        throw new AppError(400, 'invalid_agency_registry_query', 'Use one value for each supported agency registry filter.');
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

  publicRoute('GET', '/api/platform/agency-registry/catalog', async (_match, request) => ({
    status: 200,
    body: registry(request).options(request.staffClerkId),
  }));

  publicRoute('GET', '/api/platform/agencies', async (_match, request) => {
    const params = query(request, new Set(['search', 'status', 'limit', 'offset']));
    const result = registry(request).list(request.staffClerkId, {
      search: params.get('search') ?? '',
      status: params.get('status') ?? 'recorded',
      limit: integer(params, 'limit', 50, 100),
      offset: integer(params, 'offset', 0, 1000000),
    });
    return {
      status: 200,
      body: {
        ...result,
        records: result.records.map((agency) => ({
          ...agency,
          agencyServiceConfigured: agencies.has(agency.agencyId),
        })),
      },
    };
  });

  publicRoute('POST', '/api/platform/agencies', async (_match, request) => ({
    status: 201,
    body: registry(request).create(await readJson(request), request.staffClerkId),
  }));

  publicRoute('POST', '/api/platform/agencies/([0-9a-f-]{36})/program-administrations', async (match, request) => ({
    status: 201,
    body: registry(request).addProgramAdministration(match[1], await readJson(request), request.staffClerkId),
  }));

  publicRoute('POST', '/api/platform/agencies/([0-9a-f-]{36})/retire', async (match, request) => {
    const input = await readJson(request);
    if (!input || Array.isArray(input) || typeof input !== 'object' || Object.keys(input).length !== 0) {
      throw new AppError(400, 'invalid_agency_registry_input', 'No fields are needed to retire an agency registry record.');
    }
    if (agencies.has(match[1])) {
      throw new AppError(409, 'agency_service_configured', 'An agency with active services cannot be retired from the registry.');
    }
    return {
      status: 200,
      body: registry(request).retire(match[1], request.staffClerkId),
    };
  });
}

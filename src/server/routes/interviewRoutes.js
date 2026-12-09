import { AppError } from '../../errors.js';
import {
  buildStandaloneInterview,
  buildUnifiedInterview,
  evaluateAdaptiveInterview,
  serializeInterviewDefinition,
} from '../../interviews/adaptiveInterviewEngine.js';

const JURISDICTION = /^[a-z0-9][a-z0-9_-]{0,31}$/i;
const PROGRAM_CODE = /^[a-z0-9][a-z0-9._-]{0,79}$/i;
const SERVICE_KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;

export function registerInterviewRoutes({
  publicRoute,
  getPlatformOwner,
  readJson,
}) {
  function requireRegistry() {
    const owner = getPlatformOwner();
    if (!owner?.agencyRegistry) {
      throw new AppError(503, 'agency_registry_unavailable', 'The agency authority registry is unavailable.');
    }
    return owner.agencyRegistry;
  }

  publicRoute('GET', '/api/interviews/([A-Za-z0-9][A-Za-z0-9_-]{0,31})', async (match) => {
    const jurisdictionCode = match[1].toLowerCase();
    const interview = buildUnifiedInterview({
      agencyRegistry: requireRegistry(),
      jurisdictionCode,
    });
    if (!interview) {
      throw new AppError(
        404,
        'jurisdiction_interview_unavailable',
        'No agency pack is configured for the requested jurisdiction.',
      );
    }
    return { status: 200, body: serializeInterviewDefinition(interview) };
  });

  publicRoute(
    'GET',
    '/api/interviews/([A-Za-z0-9][A-Za-z0-9_-]{0,31})/([A-Za-z0-9][A-Za-z0-9._-]{0,79})',
    async (match) => {
      const jurisdictionCode = match[1].toLowerCase();
      const programCode = match[2].toLowerCase();
      const interview = buildStandaloneInterview({
        agencyRegistry: requireRegistry(),
        jurisdictionCode,
        programCode,
      });
      if (!interview) {
        throw new AppError(
          404,
          'program_interview_unavailable',
          'That program interview is not available under an active confirmed agency authority.',
        );
      }
      return { status: 200, body: serializeInterviewDefinition(interview) };
    },
  );

  publicRoute(
    'GET',
    '/api/agency-services/([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)/interviews/([A-Za-z0-9][A-Za-z0-9._-]{0,79})',
    async (match) => {
      const serviceKey = match[1].toLowerCase();
      const programCode = match[2].toLowerCase();
      const interview = buildStandaloneInterview({
        agencyRegistry: requireRegistry(),
        serviceKey,
        programCode,
      });
      if (!interview) {
        throw new AppError(
          404,
          'agency_program_authority_required',
          'This agency service does not have active confirmed authority for the requested program workflow.',
        );
      }
      return { status: 200, body: serializeInterviewDefinition(interview) };
    },
  );

  publicRoute('POST', '/api/interviews/([A-Za-z0-9][A-Za-z0-9_-]{0,31})/evaluate', async (match, request) => {
    const jurisdictionCode = match[1].toLowerCase();
    if (!JURISDICTION.test(jurisdictionCode)) {
      throw new AppError(400, 'invalid_interview_evaluation', 'Specify a valid jurisdiction code.');
    }
    const body = await readJson(request);
    if (!body || Array.isArray(body) || typeof body !== 'object') {
      throw new AppError(400, 'invalid_interview_evaluation', 'Provide a valid interview evaluation request.');
    }
    const allowed = new Set(['mode', 'programCode', 'serviceKey', 'selectedPrograms', 'answers']);
    if (Object.keys(body).some((key) => !allowed.has(key))) {
      throw new AppError(400, 'invalid_interview_evaluation', 'Use only supported fields when evaluating interview answers.');
    }
    const mode = body.mode === 'standalone' ? 'standalone' : 'unified';
    const answers = body.answers && !Array.isArray(body.answers) && typeof body.answers === 'object'
      ? body.answers : {};
    const agencyRegistry = requireRegistry();
    let definition;
    if (mode === 'standalone') {
      if (typeof body.programCode !== 'string' || !PROGRAM_CODE.test(body.programCode)) {
        throw new AppError(400, 'invalid_interview_evaluation', 'Specify a valid program code.');
      }
      if (body.serviceKey !== undefined && body.serviceKey !== null
        && (typeof body.serviceKey !== 'string' || !SERVICE_KEY.test(body.serviceKey))) {
        throw new AppError(400, 'invalid_interview_evaluation', 'Specify a valid agency service key.');
      }
      definition = buildStandaloneInterview({
        agencyRegistry,
        jurisdictionCode,
        programCode: body.programCode,
        serviceKey: body.serviceKey ?? null,
      });
      if (!definition) {
        throw new AppError(
          404,
          'agency_program_authority_required',
          'That program interview is not available under active confirmed agency authority.',
        );
      }
    } else {
      definition = buildUnifiedInterview({ agencyRegistry, jurisdictionCode });
      if (!definition) {
        throw new AppError(
          404,
          'jurisdiction_interview_unavailable',
          'No agency pack is configured for the requested jurisdiction.',
        );
      }
    }
    const selectedPrograms = Array.isArray(body.selectedPrograms)
      ? body.selectedPrograms.filter((code) => typeof code === 'string')
      : [];
    return {
      status: 200,
      body: evaluateAdaptiveInterview({ definition, selectedPrograms, answers }),
    };
  });
}

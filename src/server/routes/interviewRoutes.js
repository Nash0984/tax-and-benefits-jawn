import { AppError } from '../../errors.js';
import {
  buildStandaloneInterview,
  buildUnifiedInterview,
  evaluateAdaptiveInterview,
  serializeInterviewDefinition,
} from '../../interviews/adaptiveInterviewEngine.js';
import { ADAPTIVE_INTERVIEW_DRAFT_TTL_SECONDS } from '../../interviews/adaptiveInterviewDraftPolicy.js';

const JURISDICTION = /^[a-z0-9][a-z0-9_-]{0,31}$/i;
const PROGRAM_CODE = /^[a-z0-9][a-z0-9._-]{0,79}$/i;
const SERVICE_KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;

export function registerInterviewRoutes({
  publicRoute,
  getPlatformOwner,
  readJson,
  readCookie = () => null,
  sessionCookie = null,
  draftCookieName = '__Host-ivs_interview_draft',
  limitWrite = () => {},
}) {
  function requirePlatformServices() {
    const owner = getPlatformOwner();
    if (!owner?.agencyRegistry) {
      throw new AppError(503, 'agency_registry_unavailable', 'The agency authority registry is unavailable.');
    }
    return owner;
  }

  function requireDraftService() {
    const owner = requirePlatformServices();
    if (!owner.interviewDrafts) {
      throw new AppError(503, 'interview_drafts_unavailable', 'Interview draft storage is unavailable.');
    }
    return owner.interviewDrafts;
  }

  const draftToken = (request) => readCookie(request, draftCookieName);

  async function loadUnified(jurisdictionCode) {
    const interview = await buildUnifiedInterview({
      agencyRegistry: requirePlatformServices().agencyRegistry,
      jurisdictionCode,
    });
    if (!interview) {
      throw new AppError(
        404,
        'jurisdiction_interview_unavailable',
        'No agency pack is configured for the requested jurisdiction.',
      );
    }
    return interview;
  }

  async function loadStandaloneJurisdiction(jurisdictionCode, programCode) {
    const interview = await buildStandaloneInterview({
      agencyRegistry: requirePlatformServices().agencyRegistry,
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
    return interview;
  }

  async function loadStandaloneAgencyService(serviceKey, programCode) {
    const interview = await buildStandaloneInterview({
      agencyRegistry: requirePlatformServices().agencyRegistry,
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
    return interview;
  }

  async function definitionWithDraft(interview, request) {
    const owner = requirePlatformServices();
    const draft = owner.interviewDrafts
      ? await owner.interviewDrafts.read({ token: draftToken(request), definition: interview })
      : null;
    return {
      ...serializeInterviewDefinition(interview),
      draft,
    };
  }

  async function handleSaveDraft(interview, request) {
    await limitWrite(request);
    const drafts = requireDraftService();
    const body = await readJson(request);
    const { token, draft } = await drafts.save({
      token: draftToken(request),
      definition: interview,
      body,
    });
    const maxAge = drafts.ttlSeconds ?? ADAPTIVE_INTERVIEW_DRAFT_TTL_SECONDS;
    const headers = sessionCookie
      ? { 'set-cookie': sessionCookie(token, maxAge, draftCookieName) }
      : {};
    return { status: 200, body: { draft }, headers };
  }

  async function handleClearDraft(interview, request) {
    await limitWrite(request);
    const drafts = requireDraftService();
    const result = await drafts.clear({
      token: draftToken(request),
      definition: interview,
    });
    const headers = sessionCookie && result.clearCookie
      ? { 'set-cookie': sessionCookie('', 0, draftCookieName) }
      : {};
    return {
      status: 200,
      body: { cleared: true, hadDraft: result.hadDraft },
      headers,
    };
  }

  publicRoute('GET', '/api/interviews/([A-Za-z0-9][A-Za-z0-9_-]{0,31})', async (match, request) => {
    const interview = await loadUnified(match[1].toLowerCase());
    return { status: 200, body: await definitionWithDraft(interview, request) };
  });

  publicRoute('PUT', '/api/interviews/([A-Za-z0-9][A-Za-z0-9_-]{0,31})/draft', async (match, request) => {
    const interview = await loadUnified(match[1].toLowerCase());
    return handleSaveDraft(interview, request);
  });

  publicRoute('DELETE', '/api/interviews/([A-Za-z0-9][A-Za-z0-9_-]{0,31})/draft', async (match, request) => {
    const interview = await loadUnified(match[1].toLowerCase());
    return handleClearDraft(interview, request);
  });

  publicRoute(
    'GET',
    '/api/interviews/([A-Za-z0-9][A-Za-z0-9_-]{0,31})/([A-Za-z0-9][A-Za-z0-9._-]{0,79})',
    async (match, request) => {
      const interview = await loadStandaloneJurisdiction(match[1].toLowerCase(), match[2].toLowerCase());
      return { status: 200, body: await definitionWithDraft(interview, request) };
    },
  );

  publicRoute(
    'PUT',
    '/api/interviews/([A-Za-z0-9][A-Za-z0-9_-]{0,31})/([A-Za-z0-9][A-Za-z0-9._-]{0,79})/draft',
    async (match, request) => {
      const interview = await loadStandaloneJurisdiction(match[1].toLowerCase(), match[2].toLowerCase());
      return handleSaveDraft(interview, request);
    },
  );

  publicRoute(
    'DELETE',
    '/api/interviews/([A-Za-z0-9][A-Za-z0-9_-]{0,31})/([A-Za-z0-9][A-Za-z0-9._-]{0,79})/draft',
    async (match, request) => {
      const interview = await loadStandaloneJurisdiction(match[1].toLowerCase(), match[2].toLowerCase());
      return handleClearDraft(interview, request);
    },
  );

  publicRoute(
    'GET',
    '/api/agency-services/([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)/interviews/([A-Za-z0-9][A-Za-z0-9._-]{0,79})',
    async (match, request) => {
      const interview = await loadStandaloneAgencyService(match[1].toLowerCase(), match[2].toLowerCase());
      return { status: 200, body: await definitionWithDraft(interview, request) };
    },
  );

  publicRoute(
    'PUT',
    '/api/agency-services/([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)/interviews/([A-Za-z0-9][A-Za-z0-9._-]{0,79})/draft',
    async (match, request) => {
      const interview = await loadStandaloneAgencyService(match[1].toLowerCase(), match[2].toLowerCase());
      return handleSaveDraft(interview, request);
    },
  );

  publicRoute(
    'DELETE',
    '/api/agency-services/([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)/interviews/([A-Za-z0-9][A-Za-z0-9._-]{0,79})/draft',
    async (match, request) => {
      const interview = await loadStandaloneAgencyService(match[1].toLowerCase(), match[2].toLowerCase());
      return handleClearDraft(interview, request);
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
    const agencyRegistry = requirePlatformServices().agencyRegistry;
    let definition;
    if (mode === 'standalone') {
      if (typeof body.programCode !== 'string' || !PROGRAM_CODE.test(body.programCode)) {
        throw new AppError(400, 'invalid_interview_evaluation', 'Specify a valid program code.');
      }
      if (body.serviceKey !== undefined && body.serviceKey !== null
        && (typeof body.serviceKey !== 'string' || !SERVICE_KEY.test(body.serviceKey))) {
        throw new AppError(400, 'invalid_interview_evaluation', 'Specify a valid agency service key.');
      }
      definition = await buildStandaloneInterview({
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
      definition = await buildUnifiedInterview({ agencyRegistry, jurisdictionCode });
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

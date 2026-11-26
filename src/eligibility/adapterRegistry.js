import { IEE_PROGRAMS, listAgencyProfiles, validateAgencyRuleSetBindings } from './agencyProfile.js';
import { sameCode } from '../identifiers/codeIdentity.js';

const AGENCY_ID = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
const EXTERNAL_CASE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;
const VERIFICATION_STATUSES = new Set(['verified', 'insufficient_evidence']);
const ownKeysAre = (value, expected) => value !== null && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === expected.slice().sort().join(',');

function adapterError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function requestFields(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw adapterError('invalid_iee_request', 'An IEE request must be an object.');
  }
  return value;
}

function validateAdapter(adapter) {
  if (adapter === null || typeof adapter !== 'object' || Array.isArray(adapter)) {
    throw adapterError('invalid_iee_adapter', 'An IEE adapter must be an object.');
  }
  if (typeof adapter.id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(adapter.id)) {
    throw adapterError('invalid_iee_adapter', 'An IEE adapter needs a valid ID.');
  }
  const program = IEE_PROGRAMS.find((candidate) => sameCode(candidate, adapter.program));
  if (!program) throw adapterError('invalid_iee_adapter', 'An IEE adapter must serve exactly one supported program.');
  if (!['synthetic', 'live'].includes(adapter.environment)) throw adapterError('invalid_iee_adapter', 'An IEE adapter needs an environment.');
  if (typeof adapter.readCase !== 'function' || typeof adapter.submitIncomeVerification !== 'function') {
    throw adapterError('invalid_iee_adapter', 'An IEE adapter must implement readCase and submitIncomeVerification.');
  }
  return program;
}

function validateExternalCaseId(value) {
  if (typeof value !== 'string' || !EXTERNAL_CASE_ID.test(value)) {
    throw adapterError('invalid_iee_request', 'externalCaseId has an invalid format.');
  }
  return value;
}

function validateReadResponse(response, program, requestedCaseId) {
  if (!ownKeysAre(response, ['externalCaseId', 'program', 'caseStatus'])
    || response.externalCaseId !== requestedCaseId
    || !sameCode(response.program, program)
    || !['open', 'closed'].includes(response.caseStatus)) {
    throw adapterError('invalid_iee_response', 'The IEE adapter returned an invalid case response.');
  }
  return Object.freeze({
    externalCaseId: response.externalCaseId,
    program,
    caseStatus: response.caseStatus,
  });
}

function validateSubmitResponse(response, program, requestedCaseId) {
  if (!ownKeysAre(response, ['externalCaseId', 'program', 'accepted', 'receiptId'])
    || response.externalCaseId !== requestedCaseId
    || !sameCode(response.program, program)
    || response.accepted !== true
    || typeof response.receiptId !== 'string'
    || !EXTERNAL_CASE_ID.test(response.receiptId)) {
    throw adapterError('invalid_iee_response', 'The IEE adapter returned an invalid submission response.');
  }
  return Object.freeze({
    externalCaseId: response.externalCaseId,
    program,
    accepted: response.accepted,
    receiptId: response.receiptId,
  });
}

/** Resolve adapters only through an explicit tenant + program binding; never fall back across programs. */
export function createIeeAdapterRegistry({ profiles, adapters, ruleSetIdsByProgram }) {
  const agencyProfiles = listAgencyProfiles(profiles);
  validateAgencyRuleSetBindings(profiles, ruleSetIdsByProgram);
  if (!Array.isArray(adapters)) throw adapterError('invalid_iee_adapter', 'Adapters must be provided as a list.');
  const profileById = new Map(agencyProfiles.map((profile) => [profile.agencyId, profile]));
  const adapterById = new Map();
  for (const adapter of adapters) {
    const program = validateAdapter(adapter);
    if (adapterById.has(adapter.id)) throw adapterError('duplicate_iee_adapter', `Duplicate IEE adapter ID: ${adapter.id}.`);
    adapterById.set(adapter.id, Object.freeze({
      id: adapter.id,
      program,
      environment: adapter.environment,
      readCase: adapter.readCase,
      submitIncomeVerification: adapter.submitIncomeVerification,
    }));
  }

  function resolve(agencyId, program) {
    const normalizedProgram = IEE_PROGRAMS.find((candidate) => sameCode(candidate, program));
    if (typeof agencyId !== 'string' || !AGENCY_ID.test(agencyId) || !normalizedProgram) {
      throw adapterError('invalid_iee_request', 'A valid agency ID and program are required.');
    }
    const profile = profileById.get(agencyId);
    if (!profile) throw adapterError('unknown_agency', 'No agency is configured for that ID.');
    const binding = profile.programs[normalizedProgram];
    if (!binding.enabled) throw adapterError('program_not_enabled', `${normalizedProgram} is not enabled for this agency.`);
    const adapter = adapterById.get(binding.ieeAdapterId);
    if (!adapter || !sameCode(adapter.program, normalizedProgram) || adapter.environment !== profile.environment) {
      throw adapterError('iee_adapter_mismatch', `The configured ${normalizedProgram} adapter is unavailable or has the wrong scope.`);
    }
    return { adapter, program: normalizedProgram };
  }

  async function readCase(input) {
    const { agencyId, program, externalCaseId } = requestFields(input);
    const id = validateExternalCaseId(externalCaseId);
    const resolved = resolve(agencyId, program);
    return validateReadResponse(await resolved.adapter.readCase({ agencyId, externalCaseId: id }), resolved.program, id);
  }

  async function submitIncomeVerification(input) {
    const { agencyId, program, externalCaseId, status, idempotencyKey } = requestFields(input);
    const id = validateExternalCaseId(externalCaseId);
    if (!VERIFICATION_STATUSES.has(status)) {
      throw adapterError('invalid_iee_request', 'status must be verified or insufficient_evidence.');
    }
    if (typeof idempotencyKey !== 'string' || !IDEMPOTENCY_KEY.test(idempotencyKey)) {
      throw adapterError('invalid_iee_request', 'idempotencyKey has an invalid format.');
    }
    const resolved = resolve(agencyId, program);
    return validateSubmitResponse(
      await resolved.adapter.submitIncomeVerification({ agencyId, externalCaseId: id, status, idempotencyKey }),
      resolved.program,
      id,
    );
  }

  return Object.freeze({
    agencyProfiles,
    readCase,
    submitIncomeVerification,
  });
}

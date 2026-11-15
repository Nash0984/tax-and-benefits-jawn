import { createHash, generateKeyPairSync, sign, createPrivateKey, createPublicKey, verify } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { appendAudit } from '../audit/auditLog.js';
import { createApplicationConsentService } from '../applications/applicationConsent.js';
import { SYNTHETIC_WORKFLOW_SEED_PROVENANCE, SYNTHETIC_WORKFLOW_SEED_VERSION } from '../applications/syntheticUploadCleanup.js';
import { createApplicantAuth } from '../auth/applicantAuth.js';
import { createPersonAuth } from '../auth/personAuth.js';
import { addDays } from '../cases/caseService.js';
import { withTransaction } from '../database/openDatabase.js';
import { evaluateIncomeEvidence, DEFAULT_SNAP_INCOME_EVIDENCE_POLICY, SNAP_INCOME_CONSENT_VERSION, snapIncomeConsentText } from '../income/incomeEvidence.js';
import { canonicalJson } from '../partners/canonicalJson.js';
import { createPartnerService } from '../partners/partnerService.js';
import { createAiProviderRegistry } from '../ai/providerRegistry.js';
import { createProgramCaseService } from '../programs/programCaseService.js';
import { loadPortfolioCatalog } from '../rules/portfolioCatalog.js';

export { SYNTHETIC_WORKFLOW_SEED_VERSION };
const SEED_ACTOR = `synthetic-workflow-seeder:${SYNTHETIC_WORKFLOW_SEED_VERSION}`;
const SEED_CASES = [
  { key: 'applicant-awaiting', suffix: '01', name: 'Synthetic Jordan Household', status: 'awaiting_applicant', reported: 0, size: 2 },
  { key: 'worker-review', suffix: '02', name: 'Synthetic Morgan Household', status: 'needs_confirmation', reported: 760, amount: 810, size: 2 },
  { key: 'worker-ready', suffix: '03', name: 'Synthetic Taylor Household', status: 'ready', reported: 920, amount: 920, size: 1 },
];

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const validAgency = (agencyId) => typeof agencyId === 'string' && /^[a-z0-9][a-z0-9-]{1,62}$/.test(agencyId);

function ensureRegistry(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS synthetic_workflow_seed_registry (
    agency_id TEXT NOT NULL,
    seed_version TEXT NOT NULL,
    entity_key TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    provenance TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (agency_id, seed_version, entity_key)
  )`);
}

function registryId(db, agencyId, entityKey) {
  return db.prepare(`SELECT entity_id FROM synthetic_workflow_seed_registry
    WHERE agency_id=? AND seed_version=? AND entity_key=?`)
    .get(agencyId, SYNTHETIC_WORKFLOW_SEED_VERSION, entityKey)?.entity_id ?? null;
}

function remember(db, agencyId, entityKey, entityId, at) {
  db.prepare(`INSERT OR IGNORE INTO synthetic_workflow_seed_registry
    (agency_id,seed_version,entity_key,entity_id,provenance,created_at) VALUES(?,?,?,?,?,?)`)
    .run(agencyId, SYNTHETIC_WORKFLOW_SEED_VERSION, entityKey, String(entityId),
      SYNTHETIC_WORKFLOW_SEED_PROVENANCE, at);
}

function applicationNumberFor(db, agencyId, suffix) {
  const base = 700000000 + (parseInt(sha256(agencyId).slice(0, 6), 16) % 20000000) * 10;
  for (let offset = 0; offset < 10; offset += 1) {
    const candidate = String(base + offset).slice(0, 12);
    const applicationNumber = `${candidate}${suffix}`;
    const collision = db.prepare('SELECT id FROM cases WHERE application_number=?').get(applicationNumber);
    if (!collision) return applicationNumber;
  }
  throw new Error(`Unable to allocate a synthetic application number for ${agencyId}.`);
}

function createSyntheticCase(db, agencyId, definition, clock) {
  const existingId = registryId(db, agencyId, `case:${definition.key}`);
  if (existingId) return { id: Number(existingId), added: false };
  const applicationNumber = applicationNumberFor(db, agencyId, definition.suffix);
  const at = clock().toISOString();
  const appliedOn = at.slice(0, 10);
  const dueOn = addDays(appliedOn, 30);
  const insert = db.prepare(`INSERT INTO cases
    (application_number,household_name,applied_on,due_on,household_size,shelter_costs,reported_monthly_income,status,created_at,is_synthetic)
    VALUES(?,?,?,?,?,?,?,?,?,1)`).run(applicationNumber, definition.name, appliedOn, dueOn,
    definition.size, 720, definition.reported, definition.status, at);
  const caseId = Number(insert.lastInsertRowid);
  appendAudit(db, { actor: SEED_ACTOR, event: 'case.created', caseId, at,
    details: { summary: `Synthetic development application ${applicationNumber} created.`, provenance: SYNTHETIC_WORKFLOW_SEED_VERSION } });
  appendAudit(db, { actor: SEED_ACTOR, event: 'case.synthetic_provenance_recorded', caseId, at,
    details: { summary: 'Synthetic provenance explicitly recorded by the development workflow hydrator.', seedVersion: SYNTHETIC_WORKFLOW_SEED_VERSION } });
  remember(db, agencyId, `case:${definition.key}`, caseId, at);
  return { id: caseId, added: true };
}

function addSyntheticIncome(db, agencyId, caseId, definition, clock) {
  if (!definition.amount || registryId(db, agencyId, `income:${definition.key}`)) return false;
  const at = clock().toISOString();
  const periodStart = `${at.slice(0, 7)}-01`;
  const periodEnd = at.slice(0, 10);
  const evidence = {
    program: 'SNAP', sourceAdapterId: 'synthetic-workflow-hydrator',
    sourceEnvironment: 'synthetic', sourceRecordId: `swf-${agencyId}-${definition.suffix}`,
    employerName: 'Synthetic Sample Employer', monthlyPay: definition.amount, payFrequency: 'monthly',
    periodStart, periodEnd, sourceVerified: true,
    normalizationMethod: 'synthetic-monthly-source-record', normalizationCitation: null,
  };
  const evaluation = evaluateIncomeEvidence({ reportedMonthlyIncome: definition.reported, evidence }, DEFAULT_SNAP_INCOME_EVIDENCE_POLICY);
  const verificationId = `swf-${sha256(`${agencyId}:${definition.key}`).slice(0, 32)}`;
  withTransaction(db, () => {
    db.prepare(`INSERT INTO income_records
      (case_id,source,employer_name,found_monthly,submitted_at,confirmed_by,confirmed_at)
      VALUES(?,'employer_record',?,?,?,NULL,NULL)`).run(caseId, evidence.employerName, evidence.monthlyPay, at);
    db.prepare(`INSERT INTO income_verification_runs
      (id,case_id,program,source_adapter_id,source_record_id,outcome,reason_code,rule_version,consent_id,
       extraction_status,evidence_json,checks_json,created_at)
      VALUES(?,?,'SNAP',?,?,?,?,?,NULL,'not_used',?,?,?)`)
      .run(verificationId, caseId, evidence.sourceAdapterId, evidence.sourceRecordId, evaluation.status,
        evaluation.reasonCode, evaluation.ruleVersion, JSON.stringify(evidence), JSON.stringify(evaluation.checks), at);
    appendAudit(db, { actor: 'applicant', event: 'income.evidence_checked', caseId, at, details: {
      summary: evaluation.status === 'verified'
        ? 'Synthetic SNAP source evidence matches the report; staff still make any eligibility decision.'
        : 'Synthetic SNAP source evidence differs from the report and awaits caseworker review.',
      program: 'SNAP', status: evaluation.status, reasonCode: evaluation.reasonCode,
      sourceAdapterId: evidence.sourceAdapterId, verificationId, provenance: SYNTHETIC_WORKFLOW_SEED_VERSION,
    } });
    remember(db, agencyId, `income:${definition.key}`, verificationId, at);
  });
  return true;
}

function ensurePartnerKey(directory, agencyId) {
  const keyDirectory = resolve(directory);
  mkdirSync(keyDirectory, { recursive: true, mode: 0o700 });
  chmodSync(keyDirectory, 0o700);
  const keyPath = join(keyDirectory, 'synthetic-community-partner.key');
  const publicPath = join(keyDirectory, 'synthetic-community-partner.pub');
  let privatePem;
  let publicPem;
  if (existsSync(keyPath) || existsSync(publicPath)) {
    if (!existsSync(keyPath) || !existsSync(publicPath)) throw new Error('The synthetic partner key pair is incomplete; refusing to replace it.');
    privatePem = readFileSync(keyPath, 'utf8');
    publicPem = readFileSync(publicPath, 'utf8');
    if (createPublicKey(privatePem).export({ type: 'spki', format: 'pem' }) !== createPublicKey(publicPem).export({ type: 'spki', format: 'pem' })) {
      throw new Error('The synthetic partner key pair does not match; refusing to replace it.');
    }
  } else {
    const pair = generateKeyPairSync('ed25519');
    privatePem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' });
    publicPem = pair.publicKey.export({ type: 'spki', format: 'pem' });
    writeFileSync(keyPath, privatePem, { mode: 0o600, flag: 'wx' });
    writeFileSync(publicPath, publicPem, { mode: 0o600, flag: 'wx' });
  }
  chmodSync(keyPath, 0o600);
  chmodSync(publicPath, 0o600);
  return { keyPath, publicPath, privatePem, publicPem };
}

function defaultConsentApi(db, clock) {
  // The CLI has no provider adapters and must not make a network call. Match the
  // runtime notice only when the stored agency policy is disabled; enabled
  // provider policies require the runtime applications service's exact notice.
  const stored = db.prepare('SELECT policy_json FROM ai_provider_policy WHERE id=1').get();
  if (stored && JSON.parse(stored.policy_json).enabled === true) return null;
  const sourceMode = 'synthetic_payroll';
  const text = `${snapIncomeConsentText(sourceMode)} LLM rules assistance is off for this agency. Z3 rules checks still run.`;
  const notice = { text, providerId: null, providerName: null, modelId: null, rulesProviderId: null, rulesModelId: null };
  notice.noticeId = sha256(JSON.stringify({
    version: SNAP_INCOME_CONSENT_VERSION, sourceMode, providerId: null, modelId: null, text,
  }));
  const consent = createApplicationConsentService({
    db,
    loadApplication: (number) => db.prepare('SELECT * FROM cases WHERE application_number=?').get(String(number)),
    currentNotice: () => notice,
    now: () => clock().toISOString(),
  });
  return {
    getApplication: () => ({ incomeConsentNoticeIds: { synthetic_payroll: notice.noticeId } }),
    grantIncomeConsent: consent.grantIncomeConsent,
  };
}

function configuredProfile(agencyId) {
  const config = JSON.parse(readFileSync(new URL('../../config/iee-agency-profiles.json', import.meta.url), 'utf8'));
  return config.profiles.find((profile) => profile.agencyId === agencyId) ?? null;
}

function programCaseApi({ db, agencyId, personAuth, services }) {
  if (services.programCases) return services.programCases;
  return createProgramCaseService({
    db, agencyId, environment: 'synthetic', personAuth,
    providerRegistry: createAiProviderRegistry([]),
    providerSettings: { read: () => ({ revision: 1, policy: { enabled: false, profiles: [], taskRoutes: {} } }) },
  });
}

function matchingMedicaidPackage(profile) {
  if (!profile || profile.environment !== 'synthetic' || !profile.stateCode) return null;
  const state = profile.stateCode.toLowerCase();
  return loadPortfolioCatalog().list()
    .filter((item) => item.current && !item.scopeIssue && !item.executionIssue
      && item.jurisdictionCode.toLowerCase() === state && item.programCode.toLowerCase().includes('medicaid'))
    .sort((a, b) => {
      const aPreferred = a.programCode.toLowerCase() === `${state}_medicaid` ? 0 : 1;
      const bPreferred = b.programCode.toLowerCase() === `${state}_medicaid` ? 0 : 1;
      return aPreferred - bPreferred || a.id.localeCompare(b.id);
    })[0] ?? null;
}

function lookupSeededProgramCase(db, agencyId) {
  const registered = db.prepare(`SELECT entity_key,entity_id FROM synthetic_workflow_seed_registry
    WHERE agency_id=? AND seed_version=? AND entity_key LIKE 'program-case:medicaid:%'
    ORDER BY entity_key LIMIT 1`).get(agencyId, SYNTHETIC_WORKFLOW_SEED_VERSION);
  if (registered) {
    const row = db.prepare('SELECT * FROM program_cases WHERE id=? AND agency_id=?').get(registered.entity_id, agencyId);
    if (!row) throw new Error(`Registered synthetic program case ${registered.entity_id} is missing; refusing to create a replacement.`);
    return row;
  }
  return null;
}

function createMedicaidProgramCase({ db, agencyId, clock, personAuth, services }) {
  const prior = lookupSeededProgramCase(db, agencyId);
  if (prior) return { added: false, id: prior.id, reference: prior.reference, personId: prior.person_id,
    packageId: prior.package_id, programCode: prior.program_code, jurisdictionCode: prior.jurisdiction_code, state: prior.state };
  const profile = configuredProfile(agencyId);
  const packageSummary = matchingMedicaidPackage(profile);
  if (!packageSummary) return { added: false, case: null, reason: `No current, executable Medicaid portfolio package matches configured synthetic jurisdiction ${profile?.stateCode ?? 'unknown'}.` };
  const service = programCaseApi({ db, agencyId, personAuth, services });
  const priorAudit = db.prepare(`SELECT json_extract(details_json,'$.caseId') AS case_id FROM audit_log
    WHERE actor=? AND event='program.case_created' AND json_extract(details_json,'$.packageId')=?
    ORDER BY seq DESC LIMIT 1`).get(SEED_ACTOR, packageSummary.id);
  if (priorAudit?.case_id) {
    const row = db.prepare('SELECT * FROM program_cases WHERE id=? AND agency_id=?').get(priorAudit.case_id, agencyId);
    if (row) {
      remember(db, agencyId, `program-case:medicaid:${packageSummary.id}`, row.id, clock().toISOString());
      return { added: false, id: row.id, reference: row.reference, personId: row.person_id,
        packageId: row.package_id, programCode: row.program_code, jurisdictionCode: row.jurisdiction_code, state: row.state };
    }
  }
  const sourceEffectiveDate = packageSummary.rules.map((rule) => rule.effectiveDate).filter(Boolean).sort().at(-1) ?? '1900-01-01';
  const policyDate = [clock().toISOString().slice(0, 10), sourceEffectiveDate].sort().at(-1);
  const created = service.create({ packageId: packageSummary.id, policyDate }, SEED_ACTOR);
  const at = clock().toISOString();
  remember(db, agencyId, `program-case:medicaid:${packageSummary.id}`, created.id, at);
  return { added: true, id: created.id, reference: created.reference, personId: created.personId,
    packageId: created.package.id, programCode: created.programCode, jurisdictionCode: created.jurisdictionCode, state: created.state };
}

function hydratePartner({ db, agencyId, rules, clock, keyPair, services }) {
  if (!rules) return { added: 0, partnerId: null, personId: null, recordId: null, reason: 'Partner rules were not supplied.' };
  const agencyToken = sha256(agencyId).slice(0, 12);
  const partnerId = `synthetic-${agencyToken}-partner`;
  const personId = `swf-${agencyToken}-person`;
  const recordId = `swf-${agencyToken}-hours-01`;
  const partners = services?.partners ?? createPartnerService({ db, rules, clock });
  const priorPartner = db.prepare('SELECT public_key_pem FROM partners WHERE id=?').get(partnerId);
  let added = 0;
  if (!priorPartner) {
    partners.registerPartner({ id: partnerId, name: `Synthetic ${agencyId} Community Employment Partner`,
      partnerType: 'employer', publicKeyPem: keyPair.publicPem }, SEED_ACTOR);
    added += 1;
  } else if (priorPartner.public_key_pem !== createPublicKey(keyPair.publicPem).export({ type: 'spki', format: 'pem' })) {
    throw new Error(`Partner ID collision for ${partnerId}; existing partner was not changed.`);
  }
  const consent = db.prepare('SELECT id FROM partner_consents WHERE person_id=? AND partner_id=? AND revoked_at IS NULL').get(personId, partnerId);
  if (!consent) {
    partners.grantConsent({ personId, partnerId }, `person:${personId}`, 'person_portal');
    added += 1;
  }
  const priorRecord = db.prepare('SELECT record_id FROM partner_records WHERE partner_id=? AND record_id=?').get(partnerId, recordId);
  if (!priorRecord) {
    const record = { schemaVersion: '1.0', recordId, partnerId, personId, recordType: 'hours',
      issuedAt: clock().toISOString(), hours: { month: clock().toISOString().slice(0, 7), activity: 'work', hours: 24 } };
    const signature = sign(null, Buffer.from(canonicalJson(record), 'utf8'), createPrivateKey(keyPair.privatePem)).toString('base64');
    if (!verify(null, Buffer.from(canonicalJson(record), 'utf8'), createPublicKey(keyPair.publicPem), Buffer.from(signature, 'base64'))) {
      throw new Error('The generated synthetic partner signature did not verify.');
    }
    partners.submitRecord({ record, signature });
    added += 1;
  }
  return { added, partnerId, personId, recordId };
}

/**
 * Adds only explicitly synthetic workflow fixtures. Pass runtime services when available
 * to ensure current consent notices and auth issuance use the same domain implementation
 * as the running agency. No submission, model, payroll, or contact-provider calls occur.
 */
export async function hydrateSyntheticWorkflows({ db, agencyId, rules, directory, clock = () => new Date(), services = {} }) {
  if (process.env.NODE_ENV === 'production') throw new Error('Synthetic workflow hydration is development-only and is disabled in production.');
  if (!db || typeof db.prepare !== 'function') throw new TypeError('A configured agency database is required.');
  if (!validAgency(agencyId)) throw new TypeError('agencyId must be a valid agency identifier.');
  if (!rules || !Array.isArray(rules.partnerTypes) || !rules.partnerTypes.includes('employer')) {
    throw new TypeError('Validated partner rules supporting employer evidence are required.');
  }
  if (typeof directory !== 'string' || !directory.trim()) throw new TypeError('An operator-only ignored directory is required for synthetic credentials.');
  ensureRegistry(db);
  const startingCaseIds = new Set(db.prepare('SELECT id FROM cases').all().map((row) => row.id));
  const caseResults = {};
  let incomeEvidenceAdded = 0;
  for (const definition of SEED_CASES) {
    const result = createSyntheticCase(db, agencyId, definition, clock);
    caseResults[definition.key] = result.id;
    if (definition.amount && addSyntheticIncome(db, agencyId, result.id, definition, clock)) incomeEvidenceAdded += 1;
  }

  const keyPair = ensurePartnerKey(directory, agencyId);
  const partnerResult = hydratePartner({ db, agencyId, rules, clock, keyPair, services });

  const credentialDirectory = resolve(directory);
  mkdirSync(credentialDirectory, { recursive: true, mode: 0o700 });
  chmodSync(credentialDirectory, 0o700);
  const applicantAuth = services.applicantAuth ?? createApplicantAuth({ db, clock });
  const personAuth = services.personAuth ?? createPersonAuth({ db, clock });
  const programCase = createMedicaidProgramCase({ db, agencyId, clock, personAuth, services });
  const credentialsPath = join(credentialDirectory, 'synthetic-access-codes.json');
  const activeCredential = (table, ownerColumn, ownerId, code) => {
    if (typeof code !== 'string') return false;
    const hash = sha256(code.toUpperCase().replace(/[ -]/g, ''));
    return Boolean(db.prepare(`SELECT 1 FROM ${table} WHERE ${ownerColumn}=? AND code_hash=?
      AND used_at IS NULL AND expires_at>?`).get(ownerId, hash, clock().toISOString()));
  };
  let credentials = null;
  if (existsSync(credentialsPath)) {
    try {
      const saved = JSON.parse(readFileSync(credentialsPath, 'utf8'));
      const applicantsValid = saved.seedVersion === SYNTHETIC_WORKFLOW_SEED_VERSION && saved.agencyId === agencyId
        && Array.isArray(saved.applicants) && saved.applicants.length === Object.keys(caseResults).length
        && Object.values(caseResults).every((caseId) => {
          const code = saved.applicants.find((item) => item.applicationNumber
            === db.prepare('SELECT application_number FROM cases WHERE id=?').get(caseId).application_number)?.code;
          return activeCredential('applicant_codes', 'case_id', caseId, code);
        });
      const peopleValid = Array.isArray(saved.people) && saved.people.some((item) => item.personId === partnerResult.personId
        && activeCredential('person_codes', 'person_id', partnerResult.personId, item.code));
      const programPeopleValid = programCase.personId
        ? Array.isArray(saved.programApplicants) && saved.programApplicants.some((item) => item.personId === programCase.personId
          && activeCredential('person_codes', 'person_id', programCase.personId, item.code))
        : Array.isArray(saved.programApplicants);
      if (applicantsValid && peopleValid && programPeopleValid) credentials = saved;
    } catch { /* An unreadable operator credential file is renewed through the auth services below. */ }
  }
  if (!credentials) {
    credentials = { seedVersion: SYNTHETIC_WORKFLOW_SEED_VERSION, agencyId, generatedAt: clock().toISOString(),
      applicants: [], people: [], programApplicants: [] };
    for (const [key, caseId] of Object.entries(caseResults)) {
      const row = db.prepare('SELECT application_number FROM cases WHERE id=?').get(caseId);
      const issued = applicantAuth.issueCode(caseId, SEED_ACTOR);
      credentials.applicants.push({ workflow: key, applicationNumber: row.application_number, code: issued.code, expiresAt: issued.expiresAt });
    }
    const personCode = personAuth.issueCode(partnerResult.personId, SEED_ACTOR);
    credentials.people.push({ personId: personCode.personId, code: personCode.code, expiresAt: personCode.expiresAt });
    if (programCase.personId) {
      const access = personAuth.issueCode(programCase.personId, SEED_ACTOR);
      credentials.programApplicants.push({ programCaseId: programCase.id, reference: programCase.reference,
        personId: programCase.personId, code: access.code, expiresAt: access.expiresAt });
    }
  }
  writeFileSync(credentialsPath, `${JSON.stringify(credentials, null, 2)}\n`, { mode: 0o600 });
  chmodSync(credentialsPath, 0o600);

  let consentAdded = 0;
  const awaiting = db.prepare('SELECT application_number FROM cases WHERE id=?').get(caseResults['applicant-awaiting']);
  const applications = services.applications ?? defaultConsentApi(db, clock);
  if (applications) {
    const current = applications.getApplication(awaiting.application_number);
    if (!db.prepare("SELECT 1 FROM income_consents WHERE case_id=(SELECT id FROM cases WHERE application_number=?) AND revoked_at IS NULL").get(awaiting.application_number)) {
      applications.grantIncomeConsent(awaiting.application_number, {
        accepted: true, sourceMode: 'synthetic_payroll',
        noticeId: current.incomeConsentNoticeIds.synthetic_payroll,
      });
      consentAdded = 1;
    }
  }
  const newCaseIds = Object.entries(caseResults).filter(([, id]) => !startingCaseIds.has(id)).map(([, id]) => id);
  const counts = {
    casesAdded: newCaseIds.length,
    incomeEvidenceAdded,
    programCasesAdded: programCase.added ? 1 : 0,
    partnerItemsAdded: partnerResult.added,
    snapConsentsAdded: consentAdded,
    pendingPartnerRecords: db.prepare("SELECT COUNT(*) AS n FROM partner_records WHERE partner_id=? AND review_status='pending'").get(partnerResult.partnerId ?? '').n,
  };
  return {
    seedVersion: SYNTHETIC_WORKFLOW_SEED_VERSION,
    agencyId,
    counts,
    identifiers: {
      cases: Object.fromEntries(Object.entries(caseResults).map(([key, id]) => [key, { id, applicationNumber: db.prepare('SELECT application_number FROM cases WHERE id=?').get(id).application_number }])),
      programCase: programCase.id ? {
        id: programCase.id, reference: programCase.reference, personId: programCase.personId,
        packageId: programCase.packageId, programCode: programCase.programCode,
        jurisdictionCode: programCase.jurisdictionCode, state: programCase.state,
      } : null,
      partnerId: partnerResult.partnerId, partnerPersonId: partnerResult.personId, partnerRecordId: partnerResult.recordId,
    },
    operatorCredentialPaths: {
      applicantAndPersonCodes: credentialsPath,
      partnerPrivateKey: keyPair.keyPath,
      partnerPublicKey: keyPair.publicPath,
    },
    limitations: [
      ...(!applications ? ['SNAP income consent was not created because an active provider policy requires its exact runtime notice; pass the runtime applications service.'] : []),
      ...(programCase.reason ? [programCase.reason] : []),
      ...(programCase.id ? ['The matching Medicaid source package is used only for a separate draft case; no policy thresholds, evidence, evaluation, approval, or submission are synthesized.'] : []),
      'Medicaid IEE configuration is unchanged, including agencies where it is disabled; SNAP and Medicaid workflows remain separate.',
      'The awaiting SNAP applicant can upload a synthetic paystub through the normal UI when the agency has an active reviewed document-retention policy; the hydrator does not bypass that requirement.',
      'Partner evidence is submitted signed and left pending for human review; no partner evidence, SNAP benefit, or Medicaid decision is pre-approved.',
      'Staff identities are provisioned separately by the owner-controlled Clerk workflow.',
    ],
  };
}

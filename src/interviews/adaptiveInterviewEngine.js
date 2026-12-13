import { evaluateCondition } from '../../public/interview-conditions.js';
import { loadCoreAgencyPack } from './agencyPackLoader.js';
import { loadInterviewCatalog } from './interviewCatalog.js';

function buildStepsAndFields({ mode, programs, selectedCodes, packsDir }) {
  const core = loadCoreAgencyPack(packsDir);
  const includedStepIds = mode === 'standalone'
    ? core.steps.filter((item) => item.id !== 'programs').map((item) => item.id)
    : core.steps.map((item) => item.id);

  const stepIndexById = new Map(includedStepIds.map((id, index) => [id, index]));
  const steps = includedStepIds.map((id) => core.steps.find((item) => item.id === id).title);
  const fields = [];
  const seenKeys = new Set();

  for (const field of core.coreFields) {
    if (field.step === 'tax' && mode === 'standalone'
      && programs.every((program) => program.domain !== 'tax')) {
      continue;
    }
    const stepIndex = stepIndexById.get(field.step);
    if (stepIndex === undefined) continue;
    seenKeys.add(field.key);
    fields.push({
      ...field,
      step: stepIndex,
      stepId: field.step,
      role: 'applicant_reported',
    });
  }

  for (const program of programs) {
    for (const question of program.questions) {
      const stepIndex = stepIndexById.get(question.step);
      if (stepIndex === undefined) continue;
      if (seenKeys.has(question.key)) {
        const existing = fields.find((item) => item.key === question.key);
        if (existing && Array.isArray(existing.programs) && !existing.programs.includes(program.code)) {
          existing.programs.push(program.code);
        }
        continue;
      }
      seenKeys.add(question.key);
      fields.push({
        ...question,
        step: stepIndex,
        stepId: question.step,
      });
    }
  }

  return {
    steps,
    stepIds: includedStepIds,
    programSelectionStep: mode === 'unified' ? 0 : -1,
    defaultSelectedPrograms: selectedCodes,
    fields,
  };
}

function publicProgramView({ questions, guidanceRules, ...program }) {
  return { ...program, questionCount: questions.length };
}

export async function buildUnifiedInterview({ agencyRegistry, jurisdictionCode, packsDir }) {
  const catalog = await loadInterviewCatalog({ agencyRegistry, jurisdictionCode, packsDir });
  if (!catalog) return null;
  const structure = buildStepsAndFields({
    mode: 'unified',
    programs: catalog.programs,
    selectedCodes: [],
    packsDir,
  });
  return {
    mode: 'unified',
    jurisdictionCode: catalog.jurisdictionCode,
    jurisdictionSlug: catalog.jurisdictionSlug,
    jurisdictionName: catalog.jurisdictionName,
    title: catalog.unifiedTitle,
    subtitle: catalog.unifiedSubtitle,
    release: catalog.release,
    availablePrograms: catalog.programs.map(publicProgramView),
    unresolvedPrograms: catalog.unresolvedPrograms,
    ...structure,
    _internal: {
      programs: catalog.programs,
      recommendations: catalog.recommendations,
    },
  };
}

export async function buildStandaloneInterview({ agencyRegistry, jurisdictionCode = null, programCode, serviceKey = null, packsDir }) {
  const normalizedCode = String(programCode ?? '').trim().toLowerCase();
  let resolvedJurisdiction = jurisdictionCode;
  if (serviceKey) {
    const confirmed = await agencyRegistry.confirmProgramAuthority(serviceKey, normalizedCode);
    if (!confirmed) return null;
    resolvedJurisdiction = confirmed.program.jurisdictionCode;
  }
  if (!resolvedJurisdiction) return null;
  const catalog = await loadInterviewCatalog({ agencyRegistry, jurisdictionCode: resolvedJurisdiction, packsDir });
  if (!catalog) return null;
  const program = catalog.programs.find((item) => item.code === normalizedCode);
  if (!program) return null;
  if (serviceKey && program.agency.serviceKey.toLowerCase() !== serviceKey.trim().toLowerCase()) {
    return null;
  }
  const structure = buildStepsAndFields({
    mode: 'standalone',
    programs: [program],
    selectedCodes: [program.code],
    packsDir,
  });
  return {
    mode: 'standalone',
    jurisdictionCode: catalog.jurisdictionCode,
    jurisdictionSlug: catalog.jurisdictionSlug,
    jurisdictionName: catalog.jurisdictionName,
    programCode: program.code,
    serviceKey: serviceKey ? program.agency.serviceKey : null,
    title: `${program.name} — ${catalog.jurisdictionName} Adaptive Interview`,
    subtitle: program.summary,
    release: catalog.release,
    program: publicProgramView(program),
    availablePrograms: [publicProgramView(program)],
    unresolvedPrograms: [],
    ...structure,
    _internal: {
      programs: [program],
      recommendations: [],
    },
  };
}

export function serializeInterviewDefinition(definition) {
  if (!definition) return null;
  const { _internal, ...publicView } = definition;
  return publicView;
}

function programGuidanceFor(program, answers) {
  const notes = (program.guidanceRules ?? [])
    .filter((rule) => !rule.when || evaluateCondition(rule.when, answers))
    .map((rule) => rule.note);

  return {
    programCode: program.code,
    name: program.name,
    domain: program.domain,
    agencyName: program.agency.agencyName,
    agencyRole: program.agency.agencyRole,
    agencyServiceRoute: program.routes.agencyService,
    officialSourceUrl: program.agency.sourceUrl,
    ruleCoverage: program.ruleCoverage,
    notes,
    determinationNotice: 'Informational preparation summary only. Not an eligibility determination or agency filing.',
  };
}

export function evaluateAdaptiveInterview({ definition, selectedPrograms, answers = {} }) {
  const validCodes = new Set(definition.availablePrograms.map((program) => program.code));
  const activePrograms = definition.mode === 'standalone'
    ? [definition.programCode]
    : [...new Set((selectedPrograms ?? []).filter((code) => validCodes.has(code)))];

  const visibleFields = [];
  const skippedFields = [];
  for (const field of definition.fields) {
    const programMatch = !field.programs?.length
      || field.programs.some((code) => activePrograms.includes(code));
    if (!programMatch) continue;
    if (field.when && !evaluateCondition(field.when, answers)) {
      skippedFields.push({ key: field.key, label: field.label, step: field.step });
      continue;
    }
    visibleFields.push(field);
  }

  const activeStepIndices = definition.steps
    .map((_, index) => index)
    .filter((index) => index === definition.programSelectionStep
      || index === definition.steps.length - 1
      || visibleFields.some((field) => field.step === index));

  const recommendedPrograms = [];
  if (definition.mode === 'unified') {
    for (const rule of definition._internal?.recommendations ?? []) {
      if (!validCodes.has(rule.programCode) || activePrograms.includes(rule.programCode)) continue;
      if (!rule.when || evaluateCondition(rule.when, answers)) {
        recommendedPrograms.push({ code: rule.programCode, reason: rule.reason });
      }
    }
  }

  const internalPrograms = definition._internal?.programs ?? [];
  const selectedProgramDetails = internalPrograms
    .filter((program) => activePrograms.includes(program.code))
    .map((program) => programGuidanceFor(program, answers));

  return {
    mode: definition.mode,
    jurisdictionCode: definition.jurisdictionCode,
    selectedPrograms: activePrograms,
    activeStepIndices,
    visibleFieldKeys: visibleFields.map((field) => field.key),
    skippedFields,
    recommendedPrograms,
    programSummaries: selectedProgramDetails,
  };
}

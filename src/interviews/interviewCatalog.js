import { programName } from '../../public/program-names.js';
import { installedSharedRules } from '../rules/shared/release.js';
import { reviewMark, settingMark } from '../rules/shared/currentness.js';
import { applicationSourceQuestions } from '../applications/applicationQuestionCatalog.js';
import { loadAgencyPack } from './agencyPackLoader.js';

function collectSharedRuleMetadata(release, jurisdictionCode, sharedRulePrograms) {
  const jurisdictionUpper = jurisdictionCode.toUpperCase();
  const jurisdictionRules = [];
  const federalRules = [];
  const seen = new Set();
  for (const ruleProgram of sharedRulePrograms) {
    for (const scope of [jurisdictionUpper, 'US']) {
      const { records } = release.list({
        program: ruleProgram,
        jurisdiction: scope,
        limit: 200,
        includeCitations: true,
        includeOrigins: false,
      });
      for (const record of records) {
        if (seen.has(record.id)) continue;
        seen.add(record.id);
        const summary = {
          id: record.id,
          title: record.title,
          program: record.program,
          jurisdiction: record.jurisdiction,
          kind: record.kind,
          sourceStatus: record.sourceStatus,
          ...reviewMark(record.reviewMark),
          ...settingMark(record.settingMark),
          citations: record.citations,
        };
        if (scope === jurisdictionUpper) jurisdictionRules.push(summary);
        else federalRules.push(summary);
      }
    }
  }
  return {
    releaseRevision: release.identity.revision,
    releaseRepository: release.identity.repository,
    jurisdictionRuleCount: jurisdictionRules.length,
    federalRuleCount: federalRules.length,
    totalRuleCount: jurisdictionRules.length + federalRules.length,
    unreviewedRuleCount: [...jurisdictionRules, ...federalRules].filter((rule) => rule.reviewMark).length,
    appSettingCount: [...jurisdictionRules, ...federalRules].filter((rule) => rule.settingMark).length,
    ...reviewMark([...jurisdictionRules, ...federalRules].some((rule) => rule.reviewMark)),
    citationCount: new Set([...jurisdictionRules, ...federalRules]
      .flatMap(({ citations }) => citations ?? [])
      .map(({ citation, url, locator }) => `${citation}\n${url ?? ''}\n${locator ?? ''}`)).size,
    citations: [...new Map([...jurisdictionRules, ...federalRules]
      .flatMap(({ citations }) => citations ?? [])
      .map((citation) => [`${citation.citation}\n${citation.url ?? ''}\n${citation.locator ?? ''}`, citation])).values()],
    sampleRules: [...jurisdictionRules.slice(0, 6), ...federalRules.slice(0, 4)],
  };
}

function attachRuleProvenance(question, programCode, jurisdictionCode, ruleMetadata) {
  const matchedRule = ruleMetadata.sampleRules.find(
    (rule) => (!question.ruleBasis?.program || rule.program === question.ruleBasis.program)
      && (!question.ruleBasis?.jurisdiction || rule.jurisdiction === question.ruleBasis.jurisdiction),
  ) ?? ruleMetadata.sampleRules[0] ?? null;

  return {
    key: question.key,
    step: question.step,
    label: question.label,
    type: question.type,
    ...(question.options ? { options: question.options } : {}),
    ...(question.required ? { required: true } : {}),
    ...(question.min !== undefined ? { min: question.min } : {}),
    ...(question.max !== undefined ? { max: question.max } : {}),
    ...(question.helpText ? { helpText: question.helpText } : {}),
    ...(question.when ? { when: question.when } : {}),
    programs: [programCode],
    role: 'applicant_reported',
    source: {
      kind: matchedRule ? 'shared-rule-interview-input' : 'agency-pack-intake',
      jurisdictionCode: matchedRule?.jurisdiction ?? jurisdictionCode.toUpperCase(),
      programCode: matchedRule?.program ?? programCode,
      ruleId: matchedRule?.id ?? null,
      releaseRevision: ruleMetadata.releaseRevision,
    },
  };
}

function catalogQuestionsForProgram(programCode, jurisdictionCode, definition) {
  if (!definition.questionCatalogCodes?.length) return [];
  const questions = [];
  const seen = new Set();
  for (const code of definition.questionCatalogCodes) {
    const items = applicationSourceQuestions({
      code: programCode,
      familyId: code,
      name: definition.name,
      jurisdictionCode: jurisdictionCode.toUpperCase(),
    });
    for (const item of items) {
      if (seen.has(item.key)) continue;
      seen.add(item.key);
      questions.push({
        ...item,
        step: definition.domain === 'tax' ? 'tax' : 'program',
        role: 'applicant_reported',
        programs: [programCode],
      });
    }
  }
  return questions;
}

export async function loadInterviewCatalog({ agencyRegistry, jurisdictionCode, packsDir }) {
  const pack = loadAgencyPack(jurisdictionCode, packsDir);
  if (!pack) return null;
  const slug = pack.jurisdictionCode.toLowerCase();
  const jurisdictionUpper = pack.jurisdictionCode.toUpperCase();
  const release = agencyRegistry.sharedRuleRelease ?? installedSharedRules();
  const { active, unresolved } = await agencyRegistry.activeProgramsForJurisdiction(slug);

  const programs = active.map((registryProgram) => {
    const code = registryProgram.programCode;
    const definition = pack.programs[code] ?? {
      name: programName(code),
      domain: 'benefits',
      category: `${pack.jurisdictionName} program`,
      sharedRulePrograms: [code],
      questionCatalogCodes: [],
      summary: `A ${pack.jurisdictionName} program run by ${registryProgram.agencyName}.`,
      questions: [],
      guidanceRules: [],
    };
    const ruleMetadata = collectSharedRuleMetadata(release, jurisdictionUpper, definition.sharedRulePrograms ?? []);
    const programQuestions = (definition.questions ?? [])
      .map((question) => attachRuleProvenance(question, code, jurisdictionUpper, ruleMetadata));
    const catalogQuestions = catalogQuestionsForProgram(code, jurisdictionUpper, definition);
    return {
      code,
      name: definition.name,
      domain: definition.domain,
      category: definition.category,
      summary: definition.summary,
      jurisdictionCode: jurisdictionUpper,
      agency: {
        serviceKey: registryProgram.serviceKey,
        agencyName: registryProgram.agencyName,
        legalName: registryProgram.legalName,
        agencyRole: registryProgram.agencyRole,
        citation: registryProgram.citation,
        sourceUrl: registryProgram.sourceUrl,
        sourceCheckedOn: registryProgram.sourceCheckedOn,
        effectiveFrom: registryProgram.effectiveFrom,
        effectiveTo: registryProgram.effectiveTo,
      },
      routes: {
        standaloneInterview: `/interviews/${slug}/${code}`,
        agencyInterview: registryProgram.interviewRoute,
        agencyService: `/agency-services/${registryProgram.serviceKey}`,
      },
      ruleCoverage: {
        ...ruleMetadata,
        status: ruleMetadata.totalRuleCount > 0 ? 'shared-rules-backed' : 'agency-authority-intake-only',
      },
      guidanceRules: definition.guidanceRules ?? [],
      questions: [...programQuestions, ...catalogQuestions],
    };
  });

  return {
    jurisdictionCode: jurisdictionUpper,
    jurisdictionSlug: slug,
    jurisdictionName: pack.jurisdictionName,
    unifiedTitle: pack.unifiedTitle,
    unifiedSubtitle: pack.unifiedSubtitle,
    recommendations: pack.recommendations ?? [],
    release: {
      repository: release.identity.repository,
      revision: release.identity.revision,
    },
    programs,
    unresolvedPrograms: unresolved,
  };
}

import { AppError } from '../../errors.js';
import { sameCode } from '../../identifiers/codeIdentity.js';
import { validRuleDate } from '../../rules/shared/dates.js';
import { RULE_CURRENTNESS_STATES } from '../../rules/shared/currentness.js';
import { contactCenterProviderReport } from '../../messaging/contactCenterProviderCatalog.js';
import { clearPlatformAgencyCookie, platformAgencyCookie, readPlatformAgencyId } from '../httpHelpers.js';
import { reviewMark } from '../../rules/shared/currentness.js';

export function registerPlatformOwnerRoutes({
  publicRoute,
  agencies,
  platformOwner,
  platformIdentity,
  requirePlatformService,
  staffAuthMode,
  ruleSets,
  clock,
  communicationProviderStatus,
  programReferenceStore,
  sharedProgramReferences,
  readJson,
  limitSignIn,
}) {
  publicRoute('GET', '/api/platform/session', async (_match, request) => {
    const owner = await platformIdentity(request);
    const selected = owner ? agencies.get(readPlatformAgencyId(request)) : null;
    return {
      status: 200,
      body: {
        staffAuthProvider: staffAuthMode,
        clerkSignedIn: staffAuthMode === 'clerk' && Boolean(request.staffClerkId),
        ownerSetupRequired: Boolean(platformOwner && !(await platformOwner.hasOwner())),
        isPlatformOwner: Boolean(owner),
        isInitialPlatformOwner: Boolean(owner?.isInitialOwner),
        selectedAgency: selected ? {
          agencyId: selected.agencyId,
          displayName: selected.agencyBranding.get().agencyDisplayName,
        } : null,
      },
    };
  });

  publicRoute('POST', '/api/platform/claim-owner', async (_match, request) => {
    await limitSignIn(request);
    return { status: 201, body: await requirePlatformService().claim(await readJson(request), request.staffClerkId) };
  });

  publicRoute('POST', '/api/platform/agency-context', async (_match, request) => {
    await limitSignIn(request);
    const input = await readJson(request);
    if (!input || Array.isArray(input) || typeof input !== 'object'
      || Object.keys(input).join(',') !== 'agencyId' || typeof input.agencyId !== 'string') {
      throw new AppError(400, 'invalid_platform_input', 'Choose one configured agency.');
    }
    const selected = await requirePlatformService().selectAgency(input.agencyId, request.staffClerkId, agencies);
    return {
      status: 200,
      body: { ...selected, caseworkUrl: '/caseworker.html' },
      headers: { 'set-cookie': platformAgencyCookie(selected.agencyId) },
    };
  });

  publicRoute('DELETE', '/api/platform/agency-context', async (_match, request) => {
    await requirePlatformService().requireOwner(request.staffClerkId);
    return { status: 200, body: { cleared: true }, headers: { 'set-cookie': clearPlatformAgencyCookie } };
  });

  publicRoute('GET', '/api/platform/history', async (_match, request) => ({
    status: 200,
    body: await requirePlatformService().history(request.staffClerkId),
  }));

  // One owner page answer to "is the app working, and what is left to set up?"
  // Each check reads state the app already holds; nothing here changes data.
  publicRoute('GET', '/api/platform/overview', async (_match, request) => {
    const platform = requirePlatformService();
    await platform.requireOwner(request.staffClerkId);
    const registry = await platform.agencyRegistryServiceSummary(request.staffClerkId, agencies);
    const today = clock().toISOString().slice(0, 10);
    const runtimes = [...agencies.values()];
    const registeredAgencyIds = new Set(registry.configuredAgencyIds);
    const registeredRuntimes = runtimes.filter((runtime) => registeredAgencyIds.has(runtime.agencyId));
    const answering = runtimes.filter((runtime) => {
      try { return Boolean(runtime.db.prepare('SELECT 1 AS ok').get()); } catch { return false; }
    });
    const registeredAnswering = registeredRuntimes.filter((runtime) => answering.includes(runtime));
    const snapRules = (ruleSets ?? []).filter((rule) => sameCode(rule.program, 'SNAP')
      && rule.effective?.from <= today && rule.effective?.to >= today);
    const hasUnregisteredServices = registry.servicesWithoutAgencyRecord > 0;
    const checks = [
      {
        id: 'agencies',
        ok: registry.registeredCount > 0 && !hasUnregisteredServices,
        label: 'Agency registry and services',
        detail: `${registry.registeredCount} authority records; ${registry.configuredAgencyServiceCount} registered agency services; ${registry.servicesWithoutAgencyRecord} services without registry records.`,
      },
      {
        id: 'database',
        ok: registeredAnswering.length === registeredRuntimes.length && !hasUnregisteredServices,
        label: 'Registered agency data stores answer',
        detail: `${registeredAnswering.length} of ${registeredRuntimes.length} registered agency data stores answer.`,
      },
      {
        id: 'rules',
        ok: snapRules.length > 0,
        label: 'SNAP rules cover today',
        detail: snapRules.length
          ? `SNAP rules for ${today} are loaded: ${snapRules.map((rule) => rule.id).join(', ')}.`
          : `No SNAP rule file covers ${today}. Add the next fiscal year's rule file.`,
      },
      {
        id: 'sign-in',
        ok: staffAuthMode === 'clerk',
        label: 'Staff sign-in works',
        detail: staffAuthMode === 'clerk' ? 'You are signed in through Clerk as the platform owner.' : 'Clerk sign-in is not configured.',
      },
    ];
    const nextSteps = registry.registeredCount === 0 ? [{
      id: 'agency-registry',
      title: 'Record the real administering agencies',
      detail: 'Add source-backed agency identities and their program-administrator scopes. This does not create accounts, client records, or enable casework.',
    }] : hasUnregisteredServices ? [{
      id: 'agency-registry-link',
      title: 'Resolve services outside the agency registry',
      detail: 'Some agency services are not connected to a registered authority identity. They are not shown as enrolled agencies.',
    }] : registry.configuredAgencyServiceCount === 0 ? [{
      id: 'agency-service',
      title: 'No agency services are configured',
      detail: 'Authority records do not activate agency services. Service setup must attach to the same registered agency.',
    }] : registry.configuredWithoutManager.length ? [{
      id: 'agency-owners',
      title: `${registry.configuredWithoutManager.length} of ${registry.configuredAgencyServiceCount} registered agency services have no manager yet`,
      detail: 'The platform console cannot provision agency managers. Connect the supported agency provisioning workflow before enabling staff access.',
      agencies: registry.configuredWithoutManager,
    }] : [];
    return { status: 200, body: { asOf: today, checks, nextSteps } };
  });

  publicRoute('GET', '/api/platform/contact-center-providers', async (_match, request) => {
    const owner = requirePlatformService();
    const selections = (await owner.listContactCenterProviders(request.staffClerkId)).selections;
    return {
      status: 200,
      body: contactCenterProviderReport(await communicationProviderStatus.overview(), selections),
    };
  });

  publicRoute('PUT', '/api/platform/contact-center-providers', async (_match, request) => ({
    status: 200,
    body: await requirePlatformService().updateContactCenterProvider(await readJson(request), request.staffClerkId),
  }));

  publicRoute('GET', '/api/platform/rule-sources', async (_match, request) => {
    const url = new URL(request.url, 'https://platform.internal');
    const allowed = new Set(['search', 'repository', 'category', 'program', 'sourceReviewStatus', 'transferStatus', 'limit', 'offset']);
    for (const key of url.searchParams.keys()) {
      if (!allowed.has(key) || url.searchParams.getAll(key).length !== 1) {
        throw new AppError(400, 'invalid_rule_source_filter', 'Use one value for each supported source filter.');
      }
    }
    const numberFilter = (key, fallback, maximum) => {
      const value = url.searchParams.get(key);
      if (value === null) return fallback;
      if (!/^\d{1,6}$/.test(value) || Number(value) > maximum) {
        throw new AppError(400, 'invalid_rule_source_filter', `The ${key} filter is out of range.`);
      }
      return Number(value);
    };
    const filters = Object.fromEntries([...allowed]
      .filter((key) => !['limit', 'offset'].includes(key) && url.searchParams.has(key))
      .map((key) => [key, url.searchParams.get(key)]));
    for (const [key, maximum] of [['search', 200], ['repository', 100], ['category', 80], ['program', 30]]) {
      if ((filters[key] ?? '').length > maximum) {
        throw new AppError(400, 'invalid_rule_source_filter', `The ${key} filter is too long.`);
      }
    }
    if (filters.sourceReviewStatus && !['unreviewed', 'primary_source_checked', 'candidate_only', 'do_not_use'].includes(filters.sourceReviewStatus)) {
      throw new AppError(400, 'invalid_rule_source_filter', 'Choose a listed source review status.');
    }
    if (filters.transferStatus && !['not_started', 'selected', 'ported', 'deferred'].includes(filters.transferStatus)) {
      throw new AppError(400, 'invalid_rule_source_filter', 'Choose a listed transfer status.');
    }
    filters.limit = numberFilter('limit', 40, 100);
    filters.offset = numberFilter('offset', 0, 10000);
    return { status: 200, body: await requirePlatformService().listRuleSources(request.staffClerkId, filters) };
  });

  publicRoute('GET', '/api/platform/rule-currentness', async (_match, request) => {
    const url = new URL(request.url, 'https://platform.internal');
    const allowed = new Set(['asOf', 'program', 'jurisdiction', 'status', 'search', 'limit', 'offset']);
    for (const key of url.searchParams.keys()) {
      if (!allowed.has(key) || url.searchParams.getAll(key).length !== 1) {
        throw new AppError(400, 'invalid_rule_currentness_filter', 'Use one value for each supported rule-currentness filter.');
      }
    }
    const numberFilter = (key, fallback, maximum) => {
      const value = url.searchParams.get(key);
      if (value === null) return fallback;
      if (!/^\d{1,6}$/.test(value) || Number(value) > maximum) {
        throw new AppError(400, 'invalid_rule_currentness_filter', `The ${key} filter is out of range.`);
      }
      return Number(value);
    };
    const filters = Object.fromEntries(['asOf', 'program', 'jurisdiction', 'status', 'search']
      .filter((key) => url.searchParams.has(key))
      .map((key) => [key, url.searchParams.get(key)]));
    if (filters.asOf && !validRuleDate(filters.asOf)) {
      throw new AppError(400, 'invalid_rule_currentness_filter', 'Choose a valid date for the review.');
    }
    for (const key of ['program', 'jurisdiction']) {
      if (filters[key] && !/^[A-Za-z0-9_. -]{1,80}$/.test(filters[key])) {
        throw new AppError(400, 'invalid_rule_currentness_filter', `Use a valid ${key} code.`);
      }
    }
    if (filters.status && ![...RULE_CURRENTNESS_STATES, 'all'].includes(filters.status)) {
      throw new AppError(400, 'invalid_rule_currentness_filter', 'Choose a listed currentness status.');
    }
    if ((filters.search ?? '').length > 200) {
      throw new AppError(400, 'invalid_rule_currentness_filter', 'Search terms must be 200 characters or fewer.');
    }
    filters.asOf ??= clock().toISOString().slice(0, 10);
    filters.limit = numberFilter('limit', 40, 100);
    filters.offset = numberFilter('offset', 0, 10000);
    return { status: 200, body: await requirePlatformService().listRuleCurrentness(request.staffClerkId, filters) };
  });

  publicRoute('GET', '/api/platform/program-reference-currentness', async (_match, request) => {
    const url = new URL(request.url, 'https://platform.internal');
    const allowed = new Set(['asOf', 'program', 'jurisdiction', 'status', 'search', 'limit', 'offset']);
    for (const key of url.searchParams.keys()) {
      if (!allowed.has(key) || url.searchParams.getAll(key).length !== 1) {
        throw new AppError(400, 'invalid_program_reference_currentness_filter',
          'Use one value for each supported program-reference currentness filter.');
      }
    }
    const numberFilter = (key, fallback, maximum) => {
      const value = url.searchParams.get(key);
      if (value === null) return fallback;
      if (!/^\d{1,6}$/.test(value) || Number(value) > maximum) {
        throw new AppError(400, 'invalid_program_reference_currentness_filter', `The ${key} filter is out of range.`);
      }
      return Number(value);
    };
    const filters = Object.fromEntries(['asOf', 'program', 'jurisdiction', 'status', 'search']
      .filter((key) => url.searchParams.has(key))
      .map((key) => [key, url.searchParams.get(key)]));
    if (filters.asOf && !validRuleDate(filters.asOf)) {
      throw new AppError(400, 'invalid_program_reference_currentness_filter', 'Choose a valid date for the review.');
    }
    for (const key of ['program', 'jurisdiction']) {
      if (filters[key] && !/^[A-Za-z0-9_. -]{1,80}$/.test(filters[key])) {
        throw new AppError(400, 'invalid_program_reference_currentness_filter', `Use a valid ${key} code.`);
      }
    }
    if (filters.status && ![...RULE_CURRENTNESS_STATES, 'all'].includes(filters.status)) {
      throw new AppError(400, 'invalid_program_reference_currentness_filter', 'Choose a listed currentness status.');
    }
    if ((filters.search ?? '').length > 200) {
      throw new AppError(400, 'invalid_program_reference_currentness_filter', 'Search terms must be 200 characters or fewer.');
    }
    const platform = requirePlatformService();
    await platform.requireOwner(request.staffClerkId);
    if (!sharedProgramReferences?.currentnessRecords) {
      throw new AppError(503, 'program_reference_currentness_unavailable',
        'Published program-reference currentness is unavailable.');
    }
    filters.asOf ??= clock().toISOString().slice(0, 10);
    filters.limit = numberFilter('limit', 40, 100);
    filters.offset = numberFilter('offset', 0, 10000);
    const assessed = await sharedProgramReferences.currentnessRecords({ asOf: filters.asOf });
    const tally = new Map(RULE_CURRENTNESS_STATES.map((status) => [status, 0]));
    for (const { currentness: { status } } of assessed) tally.set(status, (tally.get(status) ?? 0) + 1);
    const counts = Object.fromEntries(tally);
    const search = (filters.search ?? '').trim().toLowerCase();
    const filtered = assessed.filter(({ reference, currentness }) => {
      const title = `${reference.program} · ${reference.key}`;
      return (!filters.program || reference.program.toLowerCase() === filters.program.toLowerCase())
        && (!filters.jurisdiction || reference.jurisdiction.toLowerCase() === filters.jurisdiction.toLowerCase())
        && (!filters.status || filters.status === 'all' || currentness.status === filters.status)
        && (!search || [reference.id, title, reference.program, reference.jurisdiction, reference.key,
          reference.authority.authority, reference.authority.citation].some((value) =>
          typeof value === 'string' && value.toLowerCase().includes(search)));
    });
    return {
      status: 200,
      body: {
        asOf: filters.asOf,
        total: filtered.length,
        counts,
        offset: filters.offset,
        limit: filters.limit,
        records: filtered.slice(filters.offset, filters.offset + filters.limit).map(({ reference, currentness }) => ({
          id: reference.id,
          title: `${reference.program} · ${reference.key}`,
          recordType: 'program-reference',
          program: reference.program,
          jurisdiction: reference.jurisdiction,
          status: currentness.status,
          effectiveStatus: currentness.effectiveStatus,
          reviewStatus: currentness.reviewStatus,
          ...reviewMark(!reference.reviewEvidence),
          conflicting: currentness.conflicting,
          effective: { from: reference.from, to: reference.through },
          value: reference.values,
          logic: null,
          evidence: {
            tier: null,
            verifiedAt: currentness.verifiedAt,
            verifiedBy: currentness.verifiedBy,
            reviewDueOn: currentness.reviewDueOn,
            sourceEvidenceStatus: currentness.sourceEvidenceStatus,
            missingReviewEvidence: !reference.reviewEvidence,
          },
          controllingSources: [{
            citation: reference.authority.citation,
            role: 'Controlling source',
            url: reference.authority.url,
          }],
          authority: reference.authority,
        })),
      },
    };
  });

  publicRoute('GET', '/api/platform/rule-sources/([a-f0-9]{64})/history', async (match, request) => ({
    status: 200,
    body: await requirePlatformService().ruleSourceHistory(request.staffClerkId, match[1]),
  }));

  publicRoute('GET', '/api/platform/program-parameter-candidates', async (_match, request) => {
    await requirePlatformService().requireOwner(request.staffClerkId);
    if (!programReferenceStore) throw new AppError(503, 'program_reference_store_unavailable', 'The staged reference records are unavailable.');
    return { status: 200, body: await programReferenceStore.staged() };
  });

  publicRoute('POST', '/api/platform/rule-sources/([a-f0-9]{64})', async (match, request) => ({
    status: 200,
    body: await requirePlatformService().updateRuleSource(request.staffClerkId, match[1], await readJson(request)),
  }));

  publicRoute('GET', '/api/platform/authority-records', async (_match, request) => {
    const url = new URL(request.url, 'https://platform.internal');
    const allowed = new Set(['search', 'program', 'jurisdiction', 'verificationTier', 'packageLevel', 'limit', 'offset']);
    for (const key of url.searchParams.keys()) {
      if (!allowed.has(key) || url.searchParams.getAll(key).length !== 1) {
        throw new AppError(400, 'invalid_authority_filter', 'Use one value for each supported authority-record filter.');
      }
    }
    const numberFilter = (key, fallback, maximum) => {
      const value = url.searchParams.get(key);
      if (value === null) return fallback;
      if (!/^\d{1,6}$/.test(value) || Number(value) > maximum) {
        throw new AppError(400, 'invalid_authority_filter', `The ${key} filter is out of range.`);
      }
      return Number(value);
    };
    const filters = Object.fromEntries([...allowed]
      .filter((key) => !['limit', 'offset'].includes(key) && url.searchParams.has(key))
      .map((key) => [key, url.searchParams.get(key)]));
    for (const [key, maximum] of [['search', 200], ['program', 100], ['jurisdiction', 100], ['verificationTier', 200]]) {
      if ((filters[key] ?? '').length > maximum) {
        throw new AppError(400, 'invalid_authority_filter', `The ${key} filter is too long.`);
      }
    }
    filters.limit = numberFilter('limit', 20, 100);
    filters.offset = numberFilter('offset', 0, 10000);
    return { status: 200, body: await requirePlatformService().listAuthorityRecords(request.staffClerkId, filters) };
  });
}

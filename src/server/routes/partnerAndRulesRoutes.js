import { AppError } from '../../errors.js';
import { actorIdentifier } from '../../audit/actorIdentity.js';
import { callTool, toolList } from '../../mcp/tools.js';
import { createSignedAgencyPartnerReport } from '../../partners/partnerAgencyReport.js';
import { requireHttpsForExternalHost } from '../httpHelpers.js';
import { registerPartnerEvaluationRoutes } from './partnerEvaluationRoutes.js';

// What a partner may report for Medicaid, or null when the agency takes no Medicaid partner records.
function medicaidPartnerRulesSummary(rules) {
  if (!rules) return null;
  const entry = (item) => ({ code: item.code, label: item.label, partnerTypes: item.partnerTypes, citation: item.citation });
  return {
    ruleSetId: rules.id,
    monthlyHoursRequired: rules.monthlyHoursRequired,
    maximumHoursInOneRecord: rules.maximumHoursInOneMonth,
    activities: rules.partnerRecords.hourActivities.map(entry),
    activityDescriptions: (rules.partnerRecords.activityDescriptions ?? []).map((item) => ({ code: item.code, label: item.label })),
    exemptions: rules.partnerRecords.exemptions.map((item) => ({ ...entry(item), result: item.result })),
  };
}

export function registerPartnerAndRulesRoutes({
  publicRoute,
  route,
  adminRoute,
  personRoute,
  snapRoute,
  snapCaseworkRoute,
  currentRuntime,
  abawdRules,
  partnerApiSpec,
  partnerRules,
  partners,
  partnerEvaluations,
  personAuth,
  rulesContext,
  readJson,
  trustProxy = false,
}) {
  if (abawdRules) {
    // The same cited-rules tools the MCP server offers, over HTTP for the rules page. Read-only; nothing is stored.
    publicRoute('GET', '/api/rules/tools', async () => {
      if (!currentRuntime().profile.programs.SNAP.enabled) {
        throw new AppError(403, 'program_not_enabled', 'SNAP tools are not enabled for this agency.');
      }
      // The rules page serves SNAP tools only; Medicaid tools stay on the MCP server, which loads their own rule file.
      const tools = toolList().filter((tool) => !tool.name.startsWith('medicaid_') && (currentRuntime().partnerRules
        || (!tool.name.startsWith('abawd_') && tool.name !== 'list_rule_sets')));
      return { status: 200, body: { tools } };
    });

    publicRoute('POST', '/api/rules/tools/([a-z_]+)', async (match, request) => {
      if (!currentRuntime().profile.programs.SNAP.enabled) {
        throw new AppError(403, 'program_not_enabled', 'SNAP tools are not enabled for this agency.');
      }
      if (!currentRuntime().partnerRules && (match[1].startsWith('abawd_') || match[1] === 'list_rule_sets')) {
        throw new AppError(403, 'program_not_enabled', 'Partner rule tools are not enabled for this agency.');
      }
      // The agency's own jurisdiction answers its rules page; a request for another jurisdiction is refused.
      const body = await readJson(request);
      const agencyJurisdiction = currentRuntime().profile.stateCode;
      if (agencyJurisdiction && body && typeof body === 'object' && !Array.isArray(body) && ['snap_limits', 'snap_benefit', 'abawd_status'].includes(match[1])) {
        if (body.jurisdiction === undefined) body.jurisdiction = agencyJurisdiction;
        else if (typeof body.jurisdiction !== 'string' || body.jurisdiction.toUpperCase() !== agencyJurisdiction.toUpperCase()) {
          return { status: 422, body: { error: 'rules_refused', message: `This agency's rules page answers for ${agencyJurisdiction} only.` } };
        }
      }
      const outcome = match[1].startsWith('medicaid_') ? undefined : callTool(match[1], body, rulesContext);
      if (!outcome) throw new AppError(404, 'unknown_tool', 'No rules tool has that name.');
      if (outcome.isError) return { status: 422, body: { error: 'rules_refused', message: outcome.text } };
      return { status: 200, body: { text: outcome.text, ...outcome.structured } };
    });
  }

  if (partners) {
    // Partner API for ABAWD hours and exemption records. Partners sign each record with their own key.
    // The admin and consent routes stand in for state staff screens and a person's consent screen.
    publicRoute('GET', '/api/partner/rules', async () => ({
      status: 200,
      body: {
        agencyId: currentRuntime().agencyId,
        ruleSetId: partnerRules.id,
        monthlyHoursRequired: partnerRules.monthlyHoursRequired,
        activities: partnerRules.hourActivities.map((a) => ({ code: a.code, label: a.label, partnerTypes: a.partnerTypes, citation: a.citation })),
        activityDescriptions: (partnerRules.activityDescriptions ?? []).map((item) => ({ code: item.code, label: item.label })),
        maximumHoursInOneRecord: partnerRules.maximumHoursInOneRecord,
        exemptions: partnerRules.exemptions.map((e) => ({ code: e.code, label: e.label, partnerTypes: e.partnerTypes, citation: e.citation })),
        removedExemptions: partnerRules.removedExemptions.map((e) => ({ code: e.code, label: e.label, removedBy: e.removedBy })),
        medicaid: medicaidPartnerRulesSummary(currentRuntime().medicaidPartnerRules),
      },
    }));

    publicRoute('GET', '/api/partner/spec', async () => {
      if (!currentRuntime().partnerRules) throw new AppError(403, 'program_not_enabled', 'Partner services are not enabled for this agency.');
      return { status: 200, body: partnerApiSpec ?? {} };
    });

    publicRoute('POST', '/api/partner/records', async (_match, request) => {
      requireHttpsForExternalHost(request, trustProxy);
      return { status: 201, body: partners.submitRecord(await readJson(request)) };
    });

    adminRoute('GET', '/api/admin/partners', async () => ({
      status: 200, body: { ...partners.listPartners(), agencyId: currentRuntime().agencyId },
    }));

    adminRoute('POST', '/api/admin/partners', async (_match, request, user) => ({
      status: 201, body: partners.registerPartner(await readJson(request), user.displayName),
    }));

    adminRoute('PUT', '/api/admin/partners/([A-Za-z0-9-]+)/contact', async (match, request, user) => ({
      status: 200, body: partners.updatePartnerContact(match[1], await readJson(request), user.displayName),
    }));

    adminRoute('POST', '/api/admin/partners/([A-Za-z0-9-]+)/status', async (match, request, user) => ({
      status: 200,
      body: partners.setPartnerStatus(match[1], (await readJson(request)).status, user.displayName),
    }));

    adminRoute('GET', '/api/admin/partners/([A-Za-z0-9-]+)/keys', async (match) => ({
      status: 200, body: partners.listPartnerKeys(match[1]),
    }));

    adminRoute('POST', '/api/admin/partners/([A-Za-z0-9-]+)/keys', async (match, request, user) => ({
      status: 201, body: partners.addPartnerKey(match[1], await readJson(request), user.displayName),
    }));

    adminRoute('POST', '/api/admin/partners/([A-Za-z0-9-]+)/keys/([0-9]+)/revoke', async (match, request, user) => ({
      status: 200, body: partners.revokePartnerKey(match[1], Number(match[2]), await readJson(request), user.displayName),
    }));

    registerPartnerEvaluationRoutes({
      route: snapCaseworkRoute, evaluations: partnerEvaluations, readJson,
      requireLegacyPerson: (id) => currentRuntime().programAccess.requireLegacyPerson(id),
    });

    // Staff review partner records for the programs they are assigned: SNAP records with SNAP access, Medicaid
    // records with Medicaid access. Staff with neither get the usual program access refusal.
    const reviewablePrograms = () => {
      const access = currentRuntime().programAccess;
      const codes = access.currentCodes() ?? [];
      const programs = [['SNAP', 'snap'], ['MEDICAID', 'medicaid']].filter(([code]) => codes.includes(code)).map(([, program]) => program);
      if (programs.length === 0) access.requireProgram('SNAP');
      return programs;
    };

    route('GET', '/api/admin/partner-records', async (_match, request) => {
      const programs = reviewablePrograms();
      const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
      return { status: 200, body: partners.listRecords(query.get('status') ?? 'pending', programs) };
    });

    route('POST', '/api/admin/partner-records/([A-Za-z0-9-]+)/([A-Za-z0-9-]+)/review', async (match, request, user) => {
      const programs = reviewablePrograms();
      const body = await readJson(request);
      return { status: 200, body: partners.reviewRecord(match[1], match[2], body, actorIdentifier(user), programs) };
    });

    route('POST', '/api/admin/people/([A-Za-z0-9-]+)/access-code', async (match, _request, user) => {
      currentRuntime().programAccess.requirePersonProgram(match[1]);
      return { status: 201, body: personAuth.issueCode(match[1], actorIdentifier(user)) };
    });

    // The person's own consents and the partners they may choose. The person ID always comes from the session, never from the request.
    personRoute('GET', '/api/person/consents', async (_match, _request, person) => ({
      status: 200,
      body: { personId: person.personId, consents: partners.consentsFor(person.personId), partners: partners.listApprovedPartners() },
    }));

    personRoute('GET', '/api/person/consents/([A-Za-z0-9-]+)/handoff', async (match, _request, person) => ({
      status: 200,
      body: partners.buildConsentHandoff({ personId: person.personId, partnerId: match[1] }),
    }));

    personRoute('POST', '/api/person/consents', async (_match, request, person) => {
      const { partnerId, expiresOn } = await readJson(request);
      if (!partners.listApprovedPartners().some((partner) => partner.id === partnerId)) throw new AppError(404, 'partner_not_available', 'That organization is not available.');
      return { status: 201, body: partners.grantConsent({ personId: person.personId, partnerId, expiresOn }, `person:${person.personId}`, 'person') };
    });

    personRoute('POST', '/api/person/consents/revoke', async (_match, request, person) => {
      const { partnerId } = await readJson(request);
      return { status: 200, body: partners.revokeConsent({ personId: person.personId, partnerId }, `person:${person.personId}`, 'person') };
    });

    route('GET', '/api/admin/consents', async (_match, request) => {
      const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
      const access = currentRuntime().programAccess;
      const codes = access.currentCodes();
      return {
        status: 200,
        body: partners.listConsents(query.get('status') ?? 'ending_soon', (id) => access.canAccessPerson(id, codes)),
      };
    });

    snapRoute('GET', '/api/admin/people/([A-Za-z0-9-]+)/ledger', async (match) => {
      currentRuntime().programAccess.requireLegacyPerson(match[1]);
      return { status: 200, body: partners.personLedger(match[1]) };
    });

    route('POST', '/api/admin/people/([A-Za-z0-9-]+)/partner-report', async (match, request, user) => {
      const runtime = currentRuntime();
      const body = await readJson(request);
      const program = body?.program ?? 'snap';
      if (!['snap', 'medicaid'].includes(program)) {
        throw new AppError(400, 'invalid_value', 'program must be snap or medicaid.');
      }
      runtime.programAccess.requireProgram(program === 'medicaid' ? 'MEDICAID' : 'SNAP');
      runtime.programAccess.requireLegacyPerson(match[1]);
      return {
        status: 200,
        body: createSignedAgencyPartnerReport({
          partners,
          db: runtime.db,
          agencyId: runtime.agencyId,
          personId: match[1],
          program,
          from: body?.from,
          to: body?.to,
          actor: actorIdentifier(user),
          signer: runtime.partnerReportSigner,
        }),
      };
    });

    for (const [path, method, status] of [['', 'grantConsent', 201], ['/revoke', 'revokeConsent', 200]]) {
      route('POST', `/api/consents${path}`, async (_match, request, user) => {
        const body = await readJson(request);
        currentRuntime().programAccess.requirePersonProgram(body.personId);
        return { status, body: partners[method](body, actorIdentifier(user), 'staff') };
      });
    }

    route('GET', '/api/medicaid/people/([A-Za-z0-9-]+)/months', async (match, request) => {
      currentRuntime().programAccess.requireProgram('MEDICAID');
      currentRuntime().programAccess.requireLegacyPerson(match[1]);
      const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
      return { status: 200, body: partners.medicaidMonthlyStatus(match[1], query.get('from'), query.get('to')) };
    });

    snapRoute('GET', '/api/abawd/people/([A-Za-z0-9-]+)/months', async (match, request) => {
      currentRuntime().programAccess.requireLegacyPerson(match[1]);
      const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
      return { status: 200, body: partners.monthlyStatus(match[1], query.get('from'), query.get('to')) };
    });
  }
}

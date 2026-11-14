import { AppError } from '../../errors.js';

export function registerSupportRoutes({
  route,
  adminRoute,
  readJson,
  support,
  communicationProviderStatus,
  aiProviderSettings,
  currentRuntime,
}) {
  route('GET', '/api/support', async (_match, _request, user) => ({
    status: 200,
    body: { ...support.overview(user), communications: await communicationProviderStatus.overview() },
  }));
  adminRoute('POST', '/api/support/guidance', async (_match, request, user) => ({
    status: 201, body: support.createGuidance(await readJson(request), user),
  }));
  adminRoute('POST', '/api/support/guidance/([a-fA-F0-9-]{36})/revisions', async (match, request, user) => ({
    status: 201, body: support.reviseGuidance(match[1], await readJson(request), user),
  }));
  adminRoute('POST', '/api/support/guidance/([a-fA-F0-9-]{36})/revisions/([a-fA-F0-9-]{36})/review', async (match, request, user) => ({
    status: 200, body: support.reviewGuidance(match[1], match[2], await readJson(request), user),
  }));
  adminRoute('POST', '/api/support/guidance/([a-fA-F0-9-]{36})/withdraw', async (match, _request, user) => ({
    status: 200, body: support.withdrawGuidance(match[1], user),
  }));
  adminRoute('PUT', '/api/support/policy', async (_match, request, user) => ({
    status: 200, body: support.updatePolicy(await readJson(request), user),
  }));
  adminRoute('PUT', '/api/support/live-contact-approvals', async (_match, request, user) => ({
    status: 200, body: support.updateLiveContactApproval(await readJson(request), user),
  }));
  adminRoute('POST', '/api/support/reply-content-policy', async (_match, request, user) => ({
    status: 201, body: support.proposeReplyContentPolicy(await readJson(request), user),
  }));
  adminRoute('POST', '/api/support/reply-content-policy/([a-fA-F0-9-]{36})/review', async (match, request, user) => ({
    status: 200, body: support.reviewReplyContentPolicy(match[1], await readJson(request), user),
  }));
  adminRoute('POST', '/api/support/reply-content-policy/disable', async (_match, _request, user) => ({
    status: 200, body: support.disableReplyContentPolicy(user),
  }));
  adminRoute('GET', '/api/support/live-contact-approval-history', async (_match, _request, user) => ({
    status: 200, body: support.liveContactApprovalHistory(user),
  }));
  adminRoute('GET', '/api/admin/ai-provider-settings', async () => ({
    status: 200, body: aiProviderSettings.read(),
  }));

  const policyControlsForRequest = () => {
    const service = currentRuntime().policyControls;
    if (!service) throw new AppError(403, 'program_not_enabled', 'SNAP policy controls are not enabled for this agency.');
    return service;
  };
  adminRoute('GET', '/api/admin/policies', async () => ({
    status: 200, body: policyControlsForRequest().list(),
  }));
  adminRoute('POST', '/api/admin/policies', async (_match, request, user) => ({
    status: 201, body: policyControlsForRequest().stage(await readJson(request), user.displayName),
  }));
  adminRoute('GET', '/api/admin/policies/([0-9a-f-]{36})', async (match) => ({
    status: 200, body: policyControlsForRequest().getRevision(match[1]),
  }));
  adminRoute('POST', '/api/admin/policies/([0-9a-f-]{36})/test', async (match, _request, user) => ({
    status: 200, body: await policyControlsForRequest().test(match[1], user.displayName),
  }));
  adminRoute('GET', '/api/admin/policy-tests/([0-9a-f-]{36})', async (match) => ({
    status: 200, body: policyControlsForRequest().getTest(match[1]),
  }));
  adminRoute('POST', '/api/admin/policies/([0-9a-f-]{36})/activate', async (match, request, user) => ({
    status: 200, body: policyControlsForRequest().activate(match[1], await readJson(request), user.displayName),
  }));

  const incomePolicyControlsForRequest = () => {
    const service = currentRuntime().incomePolicyControls;
    if (!service) throw new AppError(403, 'program_not_enabled', 'SNAP income policy controls are not enabled for this agency.');
    return service;
  };
  adminRoute('GET', '/api/admin/income-policies', async () => ({
    status: 200, body: incomePolicyControlsForRequest().list(),
  }));
  adminRoute('POST', '/api/admin/income-policies', async (_match, request, user) => ({
    status: 201, body: incomePolicyControlsForRequest().stage(await readJson(request), user.displayName),
  }));
  adminRoute('GET', '/api/admin/income-policies/([0-9a-f-]{36})', async (match) => ({
    status: 200, body: incomePolicyControlsForRequest().getRevision(match[1]),
  }));
  adminRoute('POST', '/api/admin/income-policies/([0-9a-f-]{36})/test', async (match, _request, user) => ({
    status: 200, body: await incomePolicyControlsForRequest().test(match[1], user.displayName),
  }));
  adminRoute('GET', '/api/admin/income-policy-tests/([0-9a-f-]{36})', async (match) => ({
    status: 200, body: incomePolicyControlsForRequest().getTest(match[1]),
  }));
  adminRoute('POST', '/api/admin/income-policies/([0-9a-f-]{36})/activate', async (match, request, user) => ({
    status: 200, body: incomePolicyControlsForRequest().activate(match[1], await readJson(request), user.displayName),
  }));
  const documentRetentionPolicyControlsForRequest = () => currentRuntime().documentRetentionPolicyControls;
  adminRoute('GET', '/api/admin/document-retention-policies', async () => ({
    status: 200, body: documentRetentionPolicyControlsForRequest().list(),
  }));
  adminRoute('POST', '/api/admin/document-retention-policies', async (_match, request, user) => ({
    status: 201, body: documentRetentionPolicyControlsForRequest().stage(await readJson(request), user.displayName),
  }));
  adminRoute('GET', '/api/admin/document-retention-policies/([0-9a-f-]{36})', async (match) => ({
    status: 200, body: documentRetentionPolicyControlsForRequest().getRevision(match[1]),
  }));
  adminRoute('POST', '/api/admin/document-retention-policies/([0-9a-f-]{36})/activate', async (match, request, user) => ({
    status: 200,
    body: documentRetentionPolicyControlsForRequest().activate(match[1], await readJson(request), user.displayName),
  }));
  adminRoute('PUT', '/api/admin/ai-provider-settings', async (_match, request, user) => ({
    status: 200, body: aiProviderSettings.update(await readJson(request), user),
  }));

  route('POST', '/api/support/interactions', async (_match, request, user) => ({
    status: 201, body: support.create(await readJson(request), user),
  }));
  route('GET', '/api/support/interactions/([a-fA-F0-9-]+)', async (match, _request, user) => ({
    status: 200, body: support.detail(match[1], user),
  }));
  route('GET', '/api/support/interactions/([a-fA-F0-9-]+)/reply', async (match, _request, user) => ({
    status: 200, body: support.reviewInboundReply(match[1], user),
  }));
  route('PATCH', '/api/support/interactions/([a-fA-F0-9-]+)', async (match, request, user) => ({
    status: 200, body: support.update(match[1], await readJson(request), user),
  }));
  route('POST', '/api/support/interactions/([a-fA-F0-9-]+)/calls', async (match, request, user) => ({
    status: 200, body: support.callControl(match[1], await readJson(request), user),
  }));
  route('POST', '/api/support/interactions/([a-fA-F0-9-]+)/appointments', async (match, request, user) => ({
    status: 200, body: support.appointmentControl(match[1], await readJson(request), user),
  }));
  route('POST', '/api/support/interactions/([a-fA-F0-9-]+)/verify', async (match, request, user) => ({
    status: 200, body: support.verify(match[1], await readJson(request), user),
  }));
  route('POST', '/api/support/interactions/([a-fA-F0-9-]+)/messages', async (match, request, user) => ({
    status: 201, body: support.message(match[1], await readJson(request), user),
  }));
}

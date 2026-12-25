import { AppError } from '../../errors.js';
import { programReferencePublication } from '../../rules/programReferencePublication.js';
import { evidenceHash } from '../../rules/partnerEvaluationSnapshot.js';
import { isPlainEmail } from '../plainEmail.js';
import { reviewMark } from '../../rules/shared/currentness.js';

const platformPath = '/api/platform/reviewed-references';
const agencyPath = '/api/program-reference-publication';
const grantId = '([a-f0-9-]{36})';
const agencyLayers = new Set(['state', 'city']);
const view = (row) => ({ ...row, contentHash: evidenceHash(row) });

export const canPublishAgencyReferences = (runtime, user) =>
  Boolean(runtime.referenceJournal && (user?.role === 'admin' || runtime.referencePublisherGrants.find(user?.id)));

function registerPublishing({ router, path, context, authorize, readJson }) {
  const service = (ctx) => programReferencePublication(ctx);
  router('GET', path, async (_match, request, user) => {
    const ctx = context(request);
    await authorize(ctx, user);
    const references = await ctx.references();
    const currentness = new Map((await ctx.currentness?.() ?? []).map(({ reference, currentness: status }) =>
      [reference.id, status]));
    return { status: 200, body: { references: references.map((row) => ({
      ...view(row),
      currentness: currentness.get(row.id) ?? null,
      ...reviewMark(!row.reviewEvidence),
    })), scope: ctx.scope } };
  });
  router('POST', `${path}/preview`, async (_match, request, user) => {
    const ctx = context(request);
    await authorize(ctx, user);
    return { status: 200, body: service(ctx).preview(await readJson(request)) };
  });
  router('POST', `${path}/publish`, async (_match, request, user) => {
    const ctx = context(request);
    const actor = await authorize(ctx, user);
    const body = await readJson(request);
    const confirmedActor = await authorize(ctx, user);
    return { status: 201, body: await service(ctx).publish(body, () => confirmedActor || actor) };
  });
}

export function registerProgramReferencePublicationRoutes({
  route, adminRoute, clerkRoute, agencyRuntime, agencyReferences, sharedReferences, platformIdentity,
  platformJournal, platformGrants, findVerifiedClerkAccount, clock, readJson,
  platformSuggestionQueue,
}) {
  function agencyContext() {
    const runtime = agencyRuntime();
    if (!runtime.referenceJournal) throw new AppError(503, 'reference_publication_unavailable', 'Reviewed reference publishing is unavailable.');
    return { journal: runtime.referenceJournal, runtime, scope: 'agency', clock,
      references: () => agencyReferences().filter(({ layer }) => agencyLayers.has(layer)),
      currentness: () => runtime.referenceStore.currentnessRecords({ asOf: clock().toISOString().slice(0, 10) }) };
  }
  function agencyPublisher({ runtime }, user) {
    if (!canPublishAgencyReferences(runtime, user)) {
      throw new AppError(403, 'policy_publisher_required', 'Your agency has not authorized you to publish reviewed references.');
    }
    return `staff:${user.id}`;
  }
  function platformContext(request) {
    if (!platformJournal || !platformGrants) {
      throw new AppError(503, 'reference_publication_unavailable', 'Reviewed reference publishing is unavailable.');
    }
    return { request, journal: platformJournal, references: () => sharedReferences.reviewedReferences(),
      currentness: () => sharedReferences.currentnessRecords({ asOf: clock().toISOString().slice(0, 10) }),
      scope: 'platform', clock };
  }
  async function platformPublisher({ request }, user) {
    const owner = await platformIdentity(request);
    if (owner) return `platform-owner:${owner.id}`;
    const grant = await platformGrants.find(user.clerkUserId);
    if (!grant) throw new AppError(403, 'platform_policy_publisher_required', 'An authorized platform policy publisher must sign in to use shared publishing.');
    return `platform-policy-publisher:${grant}`;
  }
  async function requirePlatformGrantManager(request) {
    platformContext(request);
    const owner = await platformIdentity(request);
    if (!owner) throw new AppError(403, 'platform_owner_required', 'Only the platform owner can assign shared publishing access.');
    return `platform-owner:${owner.id}`;
  }
  registerPublishing({ router: route, path: agencyPath, context: agencyContext, authorize: agencyPublisher, readJson });
  registerPublishing({ router: clerkRoute, path: platformPath, context: platformContext, authorize: platformPublisher, readJson });

  adminRoute('GET', `${agencyPath}/publishers`, async () => {
    const { runtime } = agencyContext();
    return { status: 200, body: { publishers: runtime.referencePublisherGrants.list(),
      eligible: runtime.staffAuth.listUsers().filter(({ role, disabled }) => role === 'caseworker' && !disabled)
        .map(({ username, displayName }) => ({ username, displayName })) } };
  });
  adminRoute('POST', `${agencyPath}/publishers`, async (_match, request, user) => {
    const { runtime } = agencyContext();
    const body = await readJson(request);
    const staff = Object.keys(body).length === 1 && runtime.staffAuth.listUsers()
      .find(({ username, disabled, role }) => username === body.username && !disabled && role === 'caseworker');
    if (!staff) throw new AppError(400, 'invalid_policy_publisher', 'Choose an active agency staff account without administrator access.');
    return { status: 201, body: runtime.referencePublisherGrants.grant(staff.id, staff.username, `staff:${user.id}`) };
  });
  adminRoute('POST', `${agencyPath}/publishers/${grantId}/revoke`, async (match, request, user) => {
    if (Object.keys(await readJson(request)).length) throw new AppError(400, 'invalid_policy_publisher', 'Do not include any extra fields.');
    return { status: 200, body: agencyContext().runtime.referencePublisherGrants.revoke(match[1], `staff:${user.id}`) };
  });
  clerkRoute('GET', `${platformPath}/publishers`, async (_match, request) => {
    await requirePlatformGrantManager(request);
    return { status: 200, body: { publishers: await platformGrants.list() } };
  });
  clerkRoute('POST', `${platformPath}/publishers`, async (_match, request) => {
    const actor = await requirePlatformGrantManager(request);
    const body = await readJson(request);
    if (Object.keys(body).sort().join() !== 'email,label'
      || typeof body.email !== 'string' || !isPlainEmail(body.email) || body.email.length > 254
      || typeof body.label !== 'string' || !/^[^\p{C}@]{3,100}$/u.test(body.label.trim())) {
      throw new AppError(400, 'invalid_policy_publisher', 'Enter the reviewer’s verified sign-in email and a short display label without an email address.');
    }
    if (!findVerifiedClerkAccount) throw new AppError(503, 'policy_identity_lookup_unavailable', 'Verified account lookup is unavailable.');
    const identity = await findVerifiedClerkAccount(body.email.trim().toLowerCase());
    if (!identity) throw new AppError(404, 'verified_publisher_not_found', 'No account has that verified primary sign-in email.');
    return { status: 201, body: await platformGrants.grant(identity, body.label.trim(), actor) };
  });
  clerkRoute('POST', `${platformPath}/publishers/${grantId}/revoke`, async (match, request) => {
    const actor = await requirePlatformGrantManager(request);
    if (Object.keys(await readJson(request)).length) throw new AppError(400, 'invalid_policy_publisher', 'Do not include any extra fields.');
    return { status: 200, body: await platformGrants.revoke(match[1], actor) };
  });
  clerkRoute('GET', `${platformPath}/access`, async (_match, request, user) => {
    const ctx = platformContext(request);
    await platformPublisher(ctx, user);
    return { status: 200, body: { canManagePublishers: Boolean(await platformIdentity(request)) } };
  });
  clerkRoute('GET', `${platformPath}/suggestions`, async (_match, request, user) => {
    await platformPublisher(platformContext(request), user);
    return { status: 200, body: { suggestions: await platformSuggestionQueue.list() } };
  });
  clerkRoute('POST', `${platformPath}/suggestions/${grantId}/review`, async (match, request, user) => {
    if (Object.keys(await readJson(request)).length) {
      throw new AppError(400, 'invalid_reference_suggestion_review', 'Do not send additional fields when marking a suggestion reviewed.');
    }
    return { status: 200, body: await platformSuggestionQueue.review(match[1], await platformPublisher(platformContext(request), user)) };
  });
}

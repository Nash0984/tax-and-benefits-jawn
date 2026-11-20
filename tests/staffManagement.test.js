import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStaffAuth } from '../src/auth/staffAuth.js';
import { appendAudit, verifyAuditLog } from '../src/audit/auditLog.js';
import { createInvitationDomainVerifierClient } from '../src/messaging/invitationDomainVerifierClient.js';
import { createResendStaffInviteSender, parseResendInvitationBindings } from '../src/messaging/resendStaffInvite.js';
import { startTestServer, TEST_PASSWORD } from './helpers/startTestServer.js';

const grant = (username, role = 'caseworker') => ({
  username, displayName: 'Synthetic Staff', role, inviteEmail: `${username}@example.invalid`, identityVerified: true,
});
const post = (body) => ({ method: 'POST', body, anonymous: true });

async function clerkApp(t, options = {}) {
  const app = await startTestServer({
    signedIn: false,
    staffAuthMode: 'clerk',
    ...options,
    rateLimits: {
      staffInvitationsPerHour: 50,
      staffInvitationPerRecipientPerHour: 50,
      ...options.rateLimits,
    },
  });
  t.after(() => app.close());
  let identity = null;
  app.server.prependListener('request', (request) => { request.staffClerkId = identity; });
  function link(auth, username, id) {
    auth.linkClerkAccount({ code: auth.issueClerkLink(username, 'synthetic operator').code }, id);
  }
  link(app.staff, 'tester', 'user_Admin');
  link(app.staff, 'worker', 'user_Worker');
  return { ...app, identity: (id) => { identity = id; }, link };
}

test('every staff management API rejects anonymous, unapproved, caseworker and disabled administrator requests', async (t) => {
  const app = await clerkApp(t);
  app.staff.createUser({ username: 'secondadmin', displayName: 'Other Admin', role: 'admin', password: TEST_PASSWORD }, 'test');
  const operations = [
    ['/api/admin/staff', { anonymous: true }],
    ['/api/admin/staff/history', { anonymous: true }],
    ['/api/admin/staff', post(grant('created'))],
    ['/api/admin/staff/worker/invite', post({ email: 'worker@example.invalid', identityVerified: true })],
    ['/api/admin/staff/worker/status', post({ disabled: true })],
    ['/api/admin/staff/worker/details', post({ displayName: 'Corrected Staff', role: 'admin' })],
  ];
  for (const [id, expected] of [[null, 401], ['user_Unapproved', 403], ['user_Worker', 403]]) {
    app.identity(id);
    for (const [path, init] of operations) assert.equal((await app.call(path, init)).status, expected);
  }
  app.identity('user_Admin');
  assert.equal((await app.call('/api/admin/staff', { anonymous: true })).status, 200);
  app.staff.setDisabled('tester', true, 'test');
  for (const [path, init] of operations) assert.equal((await app.call(path, init)).status, 403);
  assert.equal(app.staff.countUsers(), 3);
  assert.equal(app.db.prepare('SELECT disabled_at FROM staff_users WHERE username = ?').get('worker').disabled_at, null);
});

test('administrators email one-time, email-bound staff invitations without exposing codes or retaining addresses', async (t) => {
  const app = await clerkApp(t);
  app.identity('user_Admin');
  for (const body of [
    { ...grant('badowner'), isOwner: true },
    { ...grant('badid'), clerk_user_id: 'user_Admin' },
    { ...grant('badpassword'), password: TEST_PASSWORD },
    { ...grant('badrole'), role: 'owner' },
    { ...grant('unchecked'), identityVerified: false },
    { ...grant('badname'), displayName: ' ' },
  ]) assert.equal((await app.call('/api/admin/staff', post(body))).status, 400);
  assert.equal(app.staff.countUsers(), 2);
  const created = await app.call('/api/admin/staff', post(grant('newworker')));
  assert.equal(created.status, 201);
  assert.equal(created.headers.get('cache-control'), 'no-store');
  assert.equal(created.json.temporaryPassword, undefined);
  assert.equal(created.json.user.isOwner, false);
  assert.equal(created.json.user.role, 'caseworker');
  const code = app.sentStaffInvites.at(-1).code;
  assert.ok(code);
  assert.equal(created.json.invitation.sent, true);
  assert.equal(JSON.stringify(created.json).includes(code), false);
  assert.equal((await app.call('/api/admin/staff', post(grant('newworker')))).status, 409);
  const list = await app.call('/api/admin/staff', { anonymous: true });
  const row = list.json.staff.find((staff) => staff.username === 'newworker');
  assert.equal(row.linked, false);
  assert.equal(row.disabled, false);
  assert.equal(row.linkExpiresAt, created.json.invitation.expiresAt);
  assert.equal(list.text.includes(code), false);
  assert.equal(list.text.includes('newworker@example.invalid'), false);
  const storedLink = app.db.prepare('SELECT email_hash FROM staff_clerk_links').get();
  assert.match(storedLink.email_hash, /^[0-9a-f]{64}$/);
  assert.equal(storedLink.email_hash.includes('newworker@example.invalid'), false);
  assert.equal(/password_hash|code_hash|clerk_user_id/.test(list.text), false);
  assert.equal((await app.call('/api/admin/staff/newworker/invite', post({ email: 'newworker@example.invalid', identityVerified: false }))).status, 400);
  assert.equal((await app.call('/api/admin/staff/newworker/invite', post({ email: 'bad-address', identityVerified: true }))).status, 400);
  assert.equal(app.db.prepare('PRAGMA table_info(staff_users)').all().some((column) => column.name === 'inviteEmail'), false);
  const replacement = await app.call('/api/admin/staff/newworker/invite', post({ email: 'newworker@example.invalid', identityVerified: true }));
  assert.equal(replacement.status, 201);
  assert.equal(replacement.headers.get('cache-control'), 'no-store');
  assert.equal(replacement.json.sent, true);
  const replacementCode = app.sentStaffInvites.at(-1).code;
  app.identity('user_WrongRecipient');
  assert.equal((await app.call('/api/staff/link', post({ code: replacementCode }))).status, 401);
  app.identity('user_NewWorker');
  assert.equal((await app.call('/api/staff/link', post({ code }))).status, 401);
  assert.equal((await app.call('/api/staff/link', post({ code: replacementCode }))).json.user.role, 'caseworker');
  app.identity('user_Replay');
  assert.equal((await app.call('/api/staff/link', post({ code: replacementCode }))).status, 401);
  app.identity('user_Admin');
  assert.equal((await app.call('/api/admin/staff/newworker/invite', post({ email: 'newworker@example.invalid', identityVerified: true }))).status, 409);
  const after = (await app.call('/api/admin/staff', { anonymous: true })).json.staff.find((staff) => staff.username === 'newworker');
  assert.equal(after.linked, true);
  assert.equal(after.linkExpiresAt, null);
  const administrator = await app.call('/api/admin/staff', post(grant('delegatedadmin', 'admin')));
  assert.equal(administrator.status, 201);
  assert.equal(administrator.json.user.role, 'admin');
  assert.equal(administrator.json.user.isOwner, false);
  assert.equal(JSON.stringify(app.db.prepare('SELECT * FROM audit_log').all()).includes(replacementCode), false);
  assert.equal(verifyAuditLog(app.db).ok, true);
});

test('staff invitations use the exact agency branding selected by each request host', async (t) => {
  const app = await clerkApp(t, { multiAgency: true });
  const betaStaff = createStaffAuth({ db: app.agencyDbs.get('synthetic-alt') });
  betaStaff.linkClerkAccount({
    code: betaStaff.issueClerkLink('tester', 'test setup').code,
  }, 'user_Admin');
  app.identity('user_Admin');

  const brand = async (host, overrides) => {
    const current = await app.call('/api/admin/agency-branding', {
      headers: { host }, anonymous: true,
    });
    assert.equal(current.status, 200, current.text);
    const result = await app.call('/api/admin/agency-branding', {
      method: 'PUT',
      headers: { host },
      anonymous: true,
      body: {
        version: current.json.version,
        mode: current.json.mode,
        agencyDisplayName: current.json.agencyDisplayName,
        productName: current.json.productName,
        themeId: current.json.themeId,
        primaryColor: current.json.primaryColor,
        accentColor: current.json.accentColor,
        jawnAttribution: current.json.jawnAttribution,
        logoDataUrl: current.json.logoDataUrl,
        ...overrides,
      },
    });
    assert.equal(result.status, 200, result.text);
  };
  await brand('synthetic-demo.localhost', {
    mode: 'cobrand',
    agencyDisplayName: 'Alpha Public Services',
    productName: 'Food and Family Support',
    jawnAttribution: true,
  });
  await brand('synthetic-alt.localhost', {
    mode: 'white',
    agencyDisplayName: 'Beta Public Services',
    productName: 'Local Benefits',
    jawnAttribution: false,
  });

  const inviteFor = (username, host) => app.call('/api/admin/staff', {
    method: 'POST',
    headers: { host },
    anonymous: true,
    body: grant(username),
  });
  const alpha = await inviteFor('alphaworker', 'synthetic-demo.localhost');
  const beta = await inviteFor('betaworker', 'synthetic-alt.localhost');
  assert.equal(alpha.status, 201, alpha.text);
  assert.equal(beta.status, 201, beta.text);
  assert.equal(app.sentStaffInvites.length, 2);
  const [alphaInvite, betaInvite] = app.sentStaffInvites;
  assert.equal(alphaInvite.branding.agencyDisplayName, 'Alpha Public Services');
  assert.equal(alphaInvite.branding.productName, 'Food and Family Support');
  assert.equal(alphaInvite.branding.mode, 'cobrand');
  assert.equal(betaInvite.branding.agencyDisplayName, 'Beta Public Services');
  assert.equal(betaInvite.branding.productName, 'Local Benefits');
  assert.equal(betaInvite.branding.mode, 'white');
  assert.equal(alphaInvite.email, 'alphaworker@example.invalid');
  assert.equal(betaInvite.email, 'betaworker@example.invalid');
  assert.equal(alphaInvite.code.length, 43);
  assert.equal(betaInvite.code.length, 43);
  assert.equal(alphaInvite.accessUrl, 'https://synthetic-demo.localhost/staff-access');
  assert.equal(betaInvite.accessUrl, 'https://synthetic-alt.localhost/staff-access');
});

test('owner protection, exact status validation, immediate revocation and pending-code invalidation are server enforced', async (t) => {
  const app = await clerkApp(t);
  app.staff.assignOwner('tester', 'test');
  app.identity('user_Admin');
  const status = (name, body) => app.call(`/api/admin/staff/${name}/status`, post(body));
  assert.equal((await status('tester', { disabled: true })).json.error, 'owner_protected');
  for (const body of [{}, { disabled: 'false' }, { disabled: true, isOwner: false }]) {
    assert.equal((await status('worker', body)).status, 400);
  }
  assert.equal((await status('missing', { disabled: true })).status, 404);
  assert.equal((await status('worker', { disabled: true })).status, 200);
  app.identity('user_Worker');
  assert.equal((await app.call('/api/cases', { anonymous: true })).status, 403);
  app.identity('user_Admin');
  assert.equal((await status('worker', { disabled: false })).status, 200);
  app.identity('user_Worker');
  assert.equal((await app.call('/api/cases', { anonymous: true })).status, 200);
  app.identity('user_Admin');
  const created = (await app.call('/api/admin/staff', post(grant('pending')))).json;
  const pendingCode = app.sentStaffInvites.at(-1).code;
  assert.equal((await status('pending', { disabled: true })).status, 200);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM staff_clerk_links').get().n, 0);
  assert.equal((await app.call('/api/admin/staff/pending/invite', post({ email: 'pending@example.invalid', identityVerified: true }))).status, 404);
  assert.equal((await status('pending', { disabled: false })).status, 200);
  app.identity('user_Pending');
  assert.equal((await app.call('/api/staff/link', post({ code: pendingCode }))).status, 401);
  app.identity('user_Admin');
  const list = (await app.call('/api/admin/staff', { anonymous: true })).json.staff;
  assert.equal(list.find((staff) => staff.username === 'tester').isOwner, true);
  assert.equal(list.find((staff) => staff.username === 'pending').linkExpiresAt, null);
});

test('management-issued link codes expire at the exact deadline and never appear in listings again', async (t) => {
  let time = new Date('2026-11-10T12:00:00Z');
  const app = await clerkApp(t, { clock: () => time });
  app.identity('user_Admin');
  const issued = (await app.call('/api/admin/staff', post(grant('expiring')))).json.invitation;
  const code = app.sentStaffInvites.at(-1).code;
  assert.equal(issued.expiresAt, '2026-11-10T12:30:00.000Z');
  time = new Date(issued.expiresAt);
  app.identity('user_Expired');
  assert.equal((await app.call('/api/staff/link', post({ code }))).status, 401);
  app.identity('user_Admin');
  const row = (await app.call('/api/admin/staff', { anonymous: true })).json.staff.find((staff) => staff.username === 'expiring');
  assert.equal(row.linkExpiresAt, null);
});

test('a failed email delivery never exposes or leaves a usable staff link code', async (t) => {
  let failDelivery = true;
  const sent = [];
  const sender = Object.assign(async (invitation) => {
    if (failDelivery) throw new Error('synthetic provider failure');
    sent.push(invitation);
  }, { testOnlyAllowLocalHosts: true, configuredFor: () => true, verifyDomain: async () => true });
  const app = await clerkApp(t, { sendStaffInvite: sender });
  app.identity('user_Admin');
  const response = await app.call('/api/admin/staff', post(grant('deliveryfailure')));
  assert.equal(response.status, 502);
  assert.equal(response.text.includes('synthetic provider failure'), false);
  assert.equal(response.text.includes('deliveryfailure@example.invalid'), false);
  assert.equal(app.staff.countUsers(), 3, 'The role record remains available for a later invitation retry.');
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM staff_clerk_links').get().n, 0);
  assert.equal(app.staff.listUsers().find((row) => row.username === 'deliveryfailure').linked, false);
  failDelivery = false;
  const retry = await app.call('/api/admin/staff/deliveryfailure/invite', post({
    email: 'deliveryfailure@example.invalid', identityVerified: true,
  }));
  assert.equal(retry.status, 201);
  app.identity('user_DeliveryFailure');
  assert.equal((await app.call('/api/staff/link', post({ code: sent.at(-1).code }))).status, 200);
});

test('staff invitations fail closed when the email sender is not configured', async (t) => {
  const sender = Object.assign(async () => { throw new Error('must not send'); }, {
    configuredFor: () => false, verifyDomain: async () => false, testOnlyAllowLocalHosts: true,
  });
  const app = await clerkApp(t, { sendStaffInvite: sender });
  app.identity('user_Admin');
  const response = await app.call('/api/admin/staff', post(grant('disabledmail')));
  assert.equal(response.status, 503);
  assert.equal(app.staff.countUsers(), 2);
  assert.equal(app.sentStaffInvites.length, 0);
});

test('saving, verifying, approving, editing, and revoking a sender controls both invitation paths within its agency', async (t) => {
  const sent = [];
  const checks = [];
  let sendingVerified = false;
  const agencyId = 'synthetic-demo';
  const domain = 'alpha.example';
  const domainId = 'f36010a8-c16f-4adb-925f-5fac83f371b1';
  const sender = createResendStaffInviteSender({
    bindings: parseResendInvitationBindings(JSON.stringify({ [agencyId]: { domain, domainId, apiKey: 're_synthetic-send-only' } })),
    verifyDomain: createInvitationDomainVerifierClient({
      url: 'https://verification.example',
      token: 'synthetic-verifier-token-for-invitation-workflow',
      fetchImpl: async (url, init) => {
        checks.push([url, init.method]);
        return sendingVerified
          ? Response.json({ agencyId, domain, domainId, status: 'verified', sending: 'enabled' })
          : new Response(null, { status: 404 });
      },
    }),
    fetchImpl: async (url, init) => {
      assert.equal(url, 'https://api.resend.com/emails');
      assert.equal(init.method, 'POST');
      assert.equal(init.headers.authorization, 'Bearer re_synthetic-send-only');
      sent.push(JSON.parse(init.body));
      return new Response(null, { status: 200 });
    },
  });
  const app = await clerkApp(t, { multiAgency: true, sendStaffInvite: sender, seedInvitationSender: false });
  const beta = createStaffAuth({ db: app.agencyDbs.get('synthetic-alt') });
  app.link(beta, 'tester', 'user_Beta');
  app.staff.assignOwner('tester', 'synthetic operator');
  app.staff.createUser({ username: 'otheradmin', role: 'admin', displayName: 'Other Admin', password: TEST_PASSWORD }, 'synthetic operator');
  app.link(app.staff, 'otheradmin', 'user_OtherAdmin');
  const path = '/api/admin/staff-invitation-sender';
  const alphaHost = 'synthetic-demo.localhost';
  const call = (url, request = {}, host = alphaHost) => app.call(url, { anonymous: true, ...request, headers: { host } });
  const save = (body) => call(path, { method: 'PUT', body });
  const approve = (version) => call(`${path}/approval`, post({ version, approve: true, mailboxConfirmed: true }));
  const identity = { displayName: 'Alpha Agency Staff', fromEmail: 'invitations@alpha.example', replyTo: 'StaffTeam@alpha.gov' };
  const create = (username) => call('/api/admin/staff', post(grant(username)));
  const resend = () => call('/api/admin/staff/senderworkflow/invite', post({ email: 'senderworkflow@example.invalid', identityVerified: true }));
  const countLinks = () => app.db.prepare('SELECT COUNT(*) AS n FROM staff_clerk_links').get().n;

  assert.equal((await call(path)).status, 401);
  app.identity('user_Worker');
  assert.equal((await save({ version: 0, ...identity })).status, 403);
  app.identity('user_OtherAdmin');
  assert.equal((await create('unconfigured')).status, 503);
  assert.equal((await save({ version: 0, ...identity, replyTo: 'help@appliedpolicysystems.com' })).status, 400);
  assert.equal((await save({ version: 0, ...identity, approved: true })).status, 400);
  const draft = await save({ version: 0, ...identity });
  assert.equal(draft.status, 200, draft.text);
  assert.equal(draft.json.configuration, 'awaiting_approval');
  assert.equal(draft.json.canApprove, false);
  assert.equal((await approve(draft.json.version)).status, 403);
  assert.equal((await call(path, {}, 'synthetic-alt.localhost')).status, 403);
  app.identity('user_Beta');
  assert.equal((await call(path, {}, 'synthetic-alt.localhost')).json.identity, null);
  app.identity('user_Admin');
  assert.equal((await approve(draft.json.version)).json.error, 'invitation_sender_domain_unverified');
  assert.equal((await create('unapproved')).status, 503);
  assert.equal(countLinks(), 0);
  assert.equal(app.staff.countUsers(), 3);

  sendingVerified = true;
  assert.equal((await call(`${path}/approval`, post({ version: draft.json.version, approve: true }))).status, 400);
  const approved = await approve(draft.json.version);
  assert.equal(approved.json.approved, true, approved.text);
  assert.equal((await approve(draft.json.version)).status, 409);
  app.identity('user_OtherAdmin');
  const created = await create('senderworkflow');
  assert.equal(created.status, 201, created.text);
  assert.equal(sent[0].from, '"Alpha Agency Staff" <invitations@alpha.example>');
  assert.equal(sent[0].reply_to, identity.replyTo);
  assert.match(sent[0].text, /https:\/\/synthetic-demo\.localhost\/staff-access/);
  const activeCode = app.db.prepare('SELECT code_hash FROM staff_clerk_links').get().code_hash;
  sendingVerified = false;
  assert.equal((await resend()).json.error, 'invitation_sender_domain_unverified');
  assert.equal((await create('domainunverified')).json.error, 'invitation_sender_domain_unverified');
  assert.equal(app.db.prepare('SELECT code_hash FROM staff_clerk_links').get().code_hash, activeCode);
  assert.equal(sent.length, 1);
  sendingVerified = true;
  assert.equal((await resend()).status, 201);
  assert.equal(sent[1].from, sent[0].from);
  assert.equal(sent[1].reply_to, sent[0].reply_to);

  const edited = await save({ version: approved.json.version, ...identity, replyTo: 'new-team@alpha.gov' });
  assert.equal(edited.json.approved, false);
  assert.equal((await resend()).status, 503);
  app.identity('user_Admin');
  const reapproved = await approve(edited.json.version);
  assert.equal(reapproved.json.approved, true);
  assert.equal((await call(`${path}/approval`, post({ version: reapproved.json.version, approve: false }))).json.approved, false);
  assert.equal((await resend()).status, 503);
  assert.equal(sent.length, 2);
  assert.deepEqual(checks, Array.from({ length: 7 }, () => ['https://verification.example/v1/invitation-domains/synthetic-demo', 'GET']));
  assert.equal(verifyAuditLog(app.db).ok, true);
  const audit = JSON.stringify(app.db.prepare("SELECT * FROM audit_log WHERE event LIKE 'agency.invitation_sender.%'").all());
  assert.match(audit, /agency\.invitation_sender\.revoked/);
  assert.doesNotMatch(audit, /@alpha/);
});

test('rate limits block repeat invitation attempts without invalidating the existing invitation', async (t) => {
  const app = await clerkApp(t, { rateLimits: { staffInvitationsPerHour: 1, staffInvitationPerRecipientPerHour: 3 } });
  app.identity('user_Admin');
  const created = await app.call('/api/admin/staff', post(grant('limitedworker')));
  assert.equal(created.status, 201);
  const code = app.sentStaffInvites.at(-1).code;
  const blocked = await app.call('/api/admin/staff/limitedworker/invite', post({
    email: 'limitedworker@example.invalid', identityVerified: true,
  }));
  assert.equal(blocked.status, 429);
  app.identity('user_LimitedWorker');
  assert.equal((await app.call('/api/staff/link', post({ code }))).status, 200);
});

test('staff management stays within the exact-host agency, even with forged scope and forwarding headers', async (t) => {
  const app = await clerkApp(t, { multiAgency: true });
  const alternate = createStaffAuth({ db: app.agencyDbs.get('synthetic-alt') });
  app.link(alternate, 'worker', 'user_Admin');
  app.identity('user_Admin');
  const created = await app.call('/api/admin/staff', {
    ...post(grant('agencyone')), headers: { 'x-forwarded-host': 'synthetic-alt.localhost', 'x-agency-id': 'synthetic-alt' },
  });
  assert.equal(created.status, 201);
  const otherHost = { host: 'synthetic-alt.localhost' };
  assert.equal((await app.call('/api/admin/staff', { anonymous: true, headers: otherHost })).status, 403);
  assert.equal((await app.call('/api/admin/staff/worker/status', { ...post({ disabled: true }), headers: otherHost })).status, 403);
  app.link(alternate, 'tester', 'user_AltAdmin');
  app.identity('user_AltAdmin');
  const list = await app.call('/api/admin/staff?agencyId=synthetic-demo', { anonymous: true, headers: otherHost });
  assert.equal(list.status, 200);
  assert.equal(list.json.staff.some((staff) => staff.username === 'agencyone'), false);
  assert.equal((await app.call('/api/admin/staff/agencyone/invite', { ...post({ email: 'agencyone@example.invalid', identityVerified: true }), headers: otherHost })).status, 404);
  assert.equal((await app.call('/api/admin/staff/agencyone/status', { ...post({ disabled: true }), headers: otherHost })).status, 404);
  app.identity('user_Fresh');
  assert.equal((await app.call('/api/staff/link', { ...post({ code: app.sentStaffInvites.at(-1).code }), headers: otherHost })).status, 401);
  app.identity('user_Admin');
  assert.equal((await app.call('/api/admin/staff', { ...post({ ...grant('forged'), agencyId: 'synthetic-alt' }) })).status, 400);
  assert.equal((await app.call('/api/admin/staff/worker/status', {
    ...post({ disabled: true }), headers: { origin: 'https://untrusted.invalid' },
  })).status, 403);
  assert.equal(alternate.listUsers().find((staff) => staff.username === 'worker').disabled, false);
});

test('owners and administrators review only safe staff access fields without changing the audit chain', async (t) => {
  const app = await clerkApp(t);
  app.staff.assignOwner('tester', 'test');
  app.identity('user_Admin');
  const created = (await app.call('/api/admin/staff', post(grant('historyworker')))).json;
  const replacement = (await app.call('/api/admin/staff/historyworker/invite', post({ email: 'historyworker@example.invalid', identityVerified: true }))).json;
  const replacementCode = app.sentStaffInvites.at(-1).code;
  app.identity('user_HistoryWorker');
  assert.equal((await app.call('/api/staff/link', post({ code: replacementCode }))).status, 200);
  app.identity('user_Admin');
  for (const disabled of [true, false]) {
    assert.equal((await app.call('/api/admin/staff/historyworker/status', post({ disabled }))).status, 200);
  }
  const secrets = {
    code: 'sensitive-code-fixture', code_hash: 'sensitive-hash-fixture',
    clerk_user_id: 'user_PrivateFixture', household: 'private-household-fixture',
  };
  appendAudit(app.db, { actor: 'private-household-actor', event: 'household.updated', caseId: 1, details: secrets });
  appendAudit(app.db, { actor: 'private-case-actor', event: 'staff.disabled', caseId: 1, details: secrets });
  // Even extra data on a permitted event is not serialized.
  appendAudit(app.db, { actor: 'user_PrivateFixture', event: 'staff.enabled', details: { username: 'historyworker', ...secrets } });
  appendAudit(app.db, { actor: 'staff:99999', event: 'staff.clerk_link_issued', details: { userId: 99999 } });
  const before = app.db.prepare('SELECT * FROM audit_log ORDER BY seq').all();
  const response = await app.call('/api/admin/staff/history', { anonymous: true });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(Object.keys(response.json).sort(), ['history', 'nextBefore']);
  assert.equal(response.json.nextBefore, null);
  const targetHistory = response.json.history.filter((row) => row.targetAccount === 'historyworker');
  assert.deepEqual(targetHistory.slice(1).map((row) => [row.actor, row.action]), [
    ['tester', 'Staff access enabled'],
    ['tester', 'Staff access disabled'],
    ['historyworker', 'Access link consumed'],
    ['tester', 'Access link issued'],
    ['tester', 'Access link issued'],
    ['tester', 'Staff grant created'],
  ]);
  assert.equal(targetHistory[0].actor, 'Agency operator (legacy record)');
  assert.equal(response.json.history[0].targetAccount, 'Unavailable account');
  for (const row of response.json.history) {
    assert.deepEqual(Object.keys(row).sort(), ['action', 'actor', 'targetAccount', 'timestamp']);
    assert.ok(Number.isFinite(Date.parse(row.timestamp)));
  }
  for (const value of [...Object.values(secrets), app.sentStaffInvites[0].code, replacementCode, 'private-case-actor', 'private-household-actor']) {
    assert.equal(response.text.includes(value), false);
  }
  assert.equal(/details_json|previous_hash|clerk_user_id|code_hash|case_id|"hash"/.test(response.text), false);
  assert.deepEqual(app.db.prepare('SELECT * FROM audit_log ORDER BY seq').all(), before);
  assert.equal(verifyAuditLog(app.db).ok, true);
  app.staff.createUser({ username: 'reviewadmin', displayName: 'Reviewer', role: 'admin', password: TEST_PASSWORD }, 'test');
  app.link(app.staff, 'reviewadmin', 'user_ReviewAdmin');
  app.identity('user_ReviewAdmin');
  assert.equal((await app.call('/api/admin/staff/history', { anonymous: true })).status, 200);
});

test('staff history uses bounded stable newest-first pages and rejects invalid cursors', async (t) => {
  const app = await clerkApp(t);
  app.identity('user_Admin');
  const start = app.db.prepare('SELECT MAX(seq) AS n FROM audit_log').get().n;
  for (let index = 0; index < 55; index++) {
    appendAudit(app.db, {
      actor: 'staff:1', event: 'staff.enabled', details: { username: 'worker' },
      at: new Date(Date.UTC(2026, 10, 10, 12, 0, index)).toISOString(),
    });
  }
  const first = (await app.call('/api/admin/staff/history', { anonymous: true })).json;
  assert.equal(first.history.length, 50);
  assert.equal(first.history[0].timestamp, '2026-11-10T12:00:54.000Z');
  assert.equal(first.history[49].timestamp, '2026-11-10T12:00:05.000Z');
  assert.equal(first.nextBefore, start + 6);
  appendAudit(app.db, { actor: 'staff:1', event: 'staff.disabled', details: { username: 'worker' } });
  const second = (await app.call(`/api/admin/staff/history?before=${first.nextBefore}`, { anonymous: true })).json;
  assert.equal(second.history[0].timestamp, '2026-11-10T12:00:04.000Z');
  assert.equal(second.nextBefore, null);
  assert.equal(second.history.some((row) => row.action === 'Staff access disabled'), false);
  const empty = await app.call('/api/admin/staff/history?before=1', { anonymous: true });
  assert.deepEqual(empty.json, { history: [], nextBefore: null });
  for (const cursor of ['', '0', '-1', '1.5', 'NaN', '1e3', '9007199254740992', '1%20OR%201=1', '2&before=3']) {
    assert.equal((await app.call(`/api/admin/staff/history?before=${cursor}`, { anonymous: true })).status, 400);
  }
});

test('history resolves legacy actors without guessing between duplicate display names', async (t) => {
  const app = await clerkApp(t);
  app.identity('user_Admin');
  for (const actor of ['Plain Caseworker', 'staff-admin script', 'owner setup']) {
    appendAudit(app.db, { actor, event: 'staff.enabled', details: { username: 'worker' } });
  }
  let history = (await app.call('/api/admin/staff/history', { anonymous: true })).json.history;
  assert.deepEqual(history.slice(0, 3).map((row) => row.actor), ['Owner setup', 'Private staff administration', 'worker']);
  app.staff.createUser({ username: 'duplicate', displayName: 'Plain Caseworker', role: 'caseworker', password: TEST_PASSWORD }, 'staff:1');
  history = (await app.call('/api/admin/staff/history', { anonymous: true })).json.history;
  assert.equal(history.find((row) => row.action === 'Staff access enabled' && row.targetAccount === 'worker').actor, 'Owner setup');
  assert.equal(history[3].actor, 'Agency operator (legacy record)');
});

test('staff history follows exact-host agency permissions and ignores forged scope', async (t) => {
  const app = await clerkApp(t, { multiAgency: true });
  const alternateDb = app.agencyDbs.get('synthetic-alt');
  const alternate = createStaffAuth({ db: alternateDb });
  app.link(alternate, 'worker', 'user_Admin');
  app.link(alternate, 'tester', 'user_AltAdmin');
  app.staff.createClerkGrant(grant('onlydefault'), 'staff:1');
  alternate.createClerkGrant(grant('onlyalternate'), 'staff:1');
  app.identity('user_Admin');
  const forged = {
    anonymous: true, headers: { 'x-forwarded-host': 'synthetic-alt.localhost', 'x-agency-id': 'synthetic-alt' },
  };
  const primary = await app.call('/api/admin/staff/history?agencyId=synthetic-alt', forged);
  assert.equal(primary.status, 200);
  assert.equal(primary.text.includes('onlydefault'), true);
  assert.equal(primary.text.includes('onlyalternate'), false);
  const headers = { host: 'synthetic-alt.localhost', 'x-forwarded-host': 'synthetic-demo.localhost', 'x-agency-id': 'synthetic-demo' };
  assert.equal((await app.call('/api/admin/staff/history', { anonymous: true, headers })).status, 403);
  app.identity('user_AltAdmin');
  const other = await app.call('/api/admin/staff/history?agencyId=synthetic-demo', { anonymous: true, headers });
  assert.equal(other.status, 200);
  assert.equal(other.text.includes('onlyalternate'), true);
  assert.equal(other.text.includes('onlydefault'), false);
  assert.equal((await app.call('/api/admin/staff/history', { anonymous: true })).status, 403);
  assert.equal((await app.call('/api/admin/staff/history', { anonymous: true, headers: { host: 'untrusted.invalid' } })).status, 403);
  assert.equal(verifyAuditLog(app.db).ok, true);
  assert.equal(verifyAuditLog(alternateDb).ok, true);
});

test('editing a linked grant preserves IDs, credentials, case history and audit attribution while permissions change next request', async (t) => {
  const app = await clerkApp(t);
  app.identity('user_Admin');
  const before = app.db.prepare("SELECT * FROM staff_users WHERE username = 'worker'").get();
  const cases = app.db.prepare('SELECT * FROM cases ORDER BY id').all();
  const audit = app.db.prepare('SELECT * FROM audit_log ORDER BY seq').all();
  const edited = await app.call('/api/admin/staff/worker/details', post({ displayName: '  Corrected Staff  ', role: 'admin' }));
  assert.equal(edited.status, 200);
  assert.equal(edited.headers.get('cache-control'), 'no-store');
  assert.deepEqual(edited.json.user, {
    id: before.id, username: 'worker', displayName: 'Corrected Staff', role: 'admin', isOwner: false, mustChangePassword: false,
  });
  assert.equal(/password|clerk_user_id|code_hash/.test(edited.text.replace('mustChangePassword', '')), false);
  const after = app.db.prepare("SELECT * FROM staff_users WHERE username = 'worker'").get();
  assert.deepEqual({ ...after }, { ...before, display_name: 'Corrected Staff', role: 'admin' });
  assert.deepEqual(app.db.prepare('SELECT * FROM cases ORDER BY id').all(), cases);
  assert.deepEqual(app.db.prepare('SELECT * FROM audit_log ORDER BY seq LIMIT ?').all(audit.length), audit);
  const event = app.db.prepare('SELECT * FROM audit_log ORDER BY seq DESC LIMIT 1').get();
  assert.equal(event.event, 'staff.updated');
  assert.equal(event.actor, 'staff:1');
  assert.deepEqual(JSON.parse(event.details_json), {
    userId: before.id, username: 'worker',
    before: { displayName: 'Plain Caseworker', role: 'caseworker' },
    after: { displayName: 'Corrected Staff', role: 'admin' },
  });
  assert.equal(/password|clerk|code|token/.test(event.details_json), false);
  const history = await app.call('/api/admin/staff/history', { anonymous: true });
  assert.deepEqual(history.json.history[0], {
    actor: 'tester', targetAccount: 'worker', action: 'Staff details or role updated', timestamp: event.at,
  });
  assert.equal(history.text.includes('Corrected Staff'), false, 'History must not return raw before/after details');
  app.identity('user_Worker');
  assert.equal((await app.call('/api/admin/staff', { anonymous: true })).status, 200);
  assert.equal((await app.call('/api/session', { anonymous: true })).json.user.displayName, 'Corrected Staff');
  app.identity('user_Admin');
  assert.equal((await app.call('/api/admin/staff/worker/details', post({ displayName: 'Corrected Staff', role: 'caseworker' }))).status, 200);
  app.identity('user_Worker');
  assert.equal((await app.call('/api/admin/staff', { anonymous: true })).status, 403);
  assert.equal((await app.call('/api/cases', { anonymous: true })).status, 200);
  assert.equal(verifyAuditLog(app.db).ok, true);
});

test('detail edits reject invalid and extra fields atomically, including ownership, status and identity changes', async (t) => {
  const app = await clerkApp(t);
  app.identity('user_Admin');
  const input = { displayName: 'Corrected Staff', role: 'caseworker' };
  const before = app.db.prepare('SELECT * FROM staff_users').all();
  const audit = app.db.prepare('SELECT * FROM audit_log ORDER BY seq').all();
  for (const body of [
    {}, null, [], 'wrong', { ...input, role: 'owner' }, { ...input, role: null },
    { ...input, displayName: '' }, { ...input, displayName: '   ' },
    { ...input, displayName: 42 }, { ...input, displayName: 'x'.repeat(101) },
    ...['id', 'username', 'isOwner', 'is_owner', 'clerk_user_id', 'clerkUserId', 'disabled', 'agencyId', 'password', 'code'].map((key) => ({ ...input, [key]: 'forged' })),
  ]) {
    assert.equal((await app.call('/api/admin/staff/worker/details', post(body))).status, 400);
  }
  assert.equal((await app.call('/api/admin/staff/missing/details', post(input))).status, 404);
  assert.deepEqual(app.db.prepare('SELECT * FROM staff_users').all(), before);
  assert.deepEqual(app.db.prepare('SELECT * FROM audit_log ORDER BY seq').all(), audit);
  assert.equal((await app.call('/api/admin/staff/worker/details', {
    ...post(input), headers: { origin: 'https://untrusted.invalid' },
  })).status, 403);
});

test('self-demotion protects the last active admin and otherwise ends admin access on the next request', async (t) => {
  const app = await clerkApp(t);
  app.identity('user_Admin');
  const edit = () => app.call('/api/admin/staff/tester/details', post({ displayName: 'Former Admin', role: 'caseworker' }));
  assert.equal((await edit()).json.error, 'last_admin');
  app.staff.createUser({ username: 'inactiveadmin', displayName: 'Disabled Admin', role: 'admin', password: TEST_PASSWORD }, 'test');
  app.staff.setDisabled('inactiveadmin', true, 'test');
  assert.equal((await edit()).json.error, 'last_admin', 'Disabled administrators cannot satisfy the active-admin guard');
  // A disabled administrator can still have their details/role corrected without being re-enabled.
  assert.equal((await app.call('/api/admin/staff/inactiveadmin/details', post({ displayName: 'Inactive Staff', role: 'caseworker' }))).status, 200);
  assert.equal(app.staff.listUsers().find((u) => u.username === 'inactiveadmin').disabled, true);
  app.staff.createUser({ username: 'activeadmin', displayName: 'Active Admin', role: 'admin', password: TEST_PASSWORD }, 'test');
  assert.equal((await edit()).status, 200);
  assert.equal((await app.call('/api/admin/staff', { anonymous: true })).status, 403);
  assert.equal((await edit()).status, 403);
  assert.equal((await app.call('/api/cases', { anonymous: true })).status, 200);
  assert.equal((await app.call('/api/session', { anonymous: true })).json.user.role, 'caseworker');
});

test('owners can correct names but nobody can demote, transfer or remove ownership through edits', async (t) => {
  const app = await clerkApp(t);
  app.staff.assignOwner('tester', 'test');
  app.identity('user_Admin');
  assert.equal((await app.call('/api/admin/staff/worker/details', post({ displayName: 'Other Admin', role: 'admin' }))).status, 200);
  for (const identity of ['user_Admin', 'user_Worker']) {
    app.identity(identity);
    assert.equal((await app.call('/api/admin/staff/tester/details', post({ displayName: 'Owner Name', role: 'caseworker' }))).json.error, 'owner_protected');
    assert.equal((await app.call('/api/admin/staff/tester/details', post({ displayName: 'Owner Name', role: 'admin', isOwner: false }))).status, 400);
  }
  assert.equal((await app.call('/api/admin/staff/tester/details', post({ displayName: 'Owner Name', role: 'admin' }))).status, 200);
  assert.equal(app.staff.userForClerkId('user_Admin').isOwner, true);
  assert.equal(app.staff.userForClerkId('user_Worker').isOwner, false);
  assert.equal(verifyAuditLog(app.db).ok, true);
});

test('disabled and unlinked grant edits preserve status and pending codes; no-op edits create no audit event', async (t) => {
  const app = await clerkApp(t);
  app.identity('user_Admin');
  const issued = app.staff.createClerkGrant(grant('pendingedit'), 'staff:1');
  const links = app.db.prepare('SELECT * FROM staff_clerk_links').all();
  const body = { displayName: 'Pending Administrator', role: 'admin' };
  assert.equal((await app.call('/api/admin/staff/pendingedit/details', post(body))).status, 200);
  assert.deepEqual(app.db.prepare('SELECT * FROM staff_clerk_links').all(), links);
  const audit = app.db.prepare('SELECT * FROM audit_log').all();
  assert.equal((await app.call('/api/admin/staff/pendingedit/details', post(body))).status, 200);
  assert.deepEqual(app.db.prepare('SELECT * FROM audit_log').all(), audit);
  app.identity('user_PendingEdit');
  assert.equal((await app.call('/api/staff/link', post({ code: issued.link.code }))).json.user.role, 'admin');
  app.identity('user_Admin');
  app.staff.setDisabled('pendingedit', true, 'staff:1');
  const before = app.db.prepare("SELECT * FROM staff_users WHERE username = 'pendingedit'").get();
  assert.equal((await app.call('/api/admin/staff/pendingedit/details', post({ displayName: 'Still Disabled', role: 'caseworker' }))).status, 200);
  const after = app.db.prepare("SELECT * FROM staff_users WHERE username = 'pendingedit'").get();
  assert.deepEqual({ ...after }, { ...before, display_name: 'Still Disabled', role: 'caseworker' });
  app.identity('user_PendingEdit');
  assert.equal((await app.call('/api/cases', { anonymous: true })).status, 403);
  assert.equal((await app.call('/api/admin/staff/worker/details', post(body))).status, 403);
});

test('edits authorize and mutate only the exact-host agency, ignoring forged scope and metadata', async (t) => {
  const app = await clerkApp(t, { multiAgency: true });
  const altDb = app.agencyDbs.get('synthetic-alt');
  const alternate = createStaffAuth({ db: altDb });
  app.link(alternate, 'worker', 'user_Admin');
  app.link(alternate, 'tester', 'user_AltAdmin');
  app.identity('user_Admin');
  const before = altDb.prepare('SELECT * FROM staff_users').all();
  const altAudit = altDb.prepare('SELECT * FROM audit_log').all();
  const body = { displayName: 'Default Only', role: 'admin' };
  const forged = { 'x-forwarded-host': 'synthetic-alt.localhost', 'x-agency-id': 'synthetic-alt', 'x-clerk-role': 'admin' };
  assert.equal((await app.call('/api/admin/staff/worker/details?agencyId=synthetic-alt', { ...post(body), headers: forged })).status, 200);
  assert.deepEqual(altDb.prepare('SELECT * FROM staff_users').all(), before);
  assert.deepEqual(altDb.prepare('SELECT * FROM audit_log').all(), altAudit);
  const otherHost = { host: 'synthetic-alt.localhost', 'x-forwarded-host': 'synthetic-demo.localhost', 'x-clerk-role': 'admin' };
  assert.equal((await app.call('/api/admin/staff/worker/details', { ...post(body), headers: otherHost })).status, 403);
  app.staff.createClerkGrant(grant('onlyprimary'), 'staff:1');
  app.identity('user_AltAdmin');
  assert.equal((await app.call('/api/admin/staff/onlyprimary/details', { ...post(body), headers: otherHost })).status, 404);
  assert.equal((await app.call('/api/admin/staff/worker/details', { ...post({ ...body, displayName: 'Alternate Only' }), headers: otherHost })).status, 200);
  assert.equal(app.staff.listUsers().find((u) => u.username === 'worker').displayName, 'Default Only');
  assert.equal(alternate.listUsers().find((u) => u.username === 'worker').displayName, 'Alternate Only');
  assert.equal((await app.call('/api/admin/staff/worker/details', post(body))).status, 403);
  assert.equal(verifyAuditLog(app.db).ok, true);
  assert.equal(verifyAuditLog(altDb).ok, true);
});

test('legacy local sessions also pick up corrected names and permissions without replacement sessions', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const worker = await app.signIn('worker');
  assert.equal((await app.call('/api/admin/staff/worker/details', {
    method: 'POST', body: { displayName: 'Local Admin', role: 'admin' },
  })).status, 200);
  assert.equal((await app.call('/api/admin/staff', { as: worker.cookie })).status, 200);
  assert.equal((await app.call('/api/session', { as: worker.cookie })).json.user.displayName, 'Local Admin');
  assert.equal((await app.call('/api/admin/staff/worker/details', {
    method: 'POST', body: { displayName: 'Local Worker', role: 'caseworker' },
  })).status, 200);
  assert.equal((await app.call('/api/admin/staff', { as: worker.cookie })).status, 403);
  assert.equal((await app.call('/api/cases', { as: worker.cookie })).status, 200);
});

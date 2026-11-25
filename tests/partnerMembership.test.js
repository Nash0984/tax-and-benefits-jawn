import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { openDatabase } from '../src/database/openDatabase.js';
import { createPartnerMembershipService } from '../src/partners/partnerMembershipService.js';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';
import { buildRecord, importPrivateKey, recordIdFor, signRecord } from '../public/partnerImport.js';
import { startTestServer } from './helpers/startTestServer.js';

function addPartner(db, id = 'pantry-1', status = 'approved') {
  db.prepare(`INSERT INTO partners (id, name, partner_type, public_key_pem, status, registered_at)
    VALUES (?, 'Community Pantry', 'volunteer_site', 'public-key', ?, '2026-01-01T00:00:00.000Z')`)
    .run(id, status);
}

describe('partner staff membership', () => {
  test('one-time invitations bind to a verified email and never store the code or address', () => {
    const db = openDatabase(':memory:');
    try {
      addPartner(db);
      const service = createPartnerMembershipService({ db, clock: () => new Date('2026-11-01T12:00:00.000Z') });
      const invite = service.issueInvitation({
        partnerId: 'pantry-1',
        email: '  Partner.Person@example.org ',
        identityVerified: true,
        actor: 'staff:admin-1',
      });
      assert.match(invite.code, /^[A-Za-z0-9_-]{43}$/);
      const persisted = db.prepare('SELECT code_hash, email_hash FROM partner_membership_invitations WHERE id = ?').get(invite.invitationId);
      assert.notEqual(persisted.code_hash, invite.code);
      assert.notEqual(persisted.email_hash, 'partner.person@example.org');
      const auditText = db.prepare('SELECT details_json FROM audit_log').all().map((row) => row.details_json).join('\n');
      assert.ok(!auditText.includes('partner.person@example.org'));
      assert.ok(!auditText.includes(invite.code));
      assert.equal(service.membershipsForClerkUser('user_partner').length, 0);

      assert.throws(() => service.claimInvitation({
        code: invite.code, email: 'other@example.org', displayName: 'Partner Staff', clerkUserId: 'user_partner',
      }), { code: 'invalid_partner_invitation' });
      const claimed = service.claimInvitation({
        code: invite.code, email: 'PARTNER.PERSON@example.org', displayName: '  Partner   Staff ', clerkUserId: 'user_partner',
      });
      assert.equal(claimed.partnerId, 'pantry-1');
      assert.equal(service.membershipsForClerkUser('user_partner')[0].displayName, 'Partner Staff');
      assert.equal(db.prepare('SELECT email_hash FROM partner_membership_invitations WHERE id = ?').get(invite.invitationId).email_hash, '');
      assert.throws(() => service.claimInvitation({
        code: invite.code, email: 'partner.person@example.org', displayName: 'Partner Staff', clerkUserId: 'user_other',
      }), { code: 'invalid_partner_invitation' });
    } finally {
      db.close();
    }
  });

  test('expired, cancelled, and suspended invitations cannot grant access', () => {
    const db = openDatabase(':memory:');
    try {
      addPartner(db);
      let instant = new Date('2026-11-01T12:00:00.000Z');
      const service = createPartnerMembershipService({ db, clock: () => instant });
      const expired = service.issueInvitation({ partnerId: 'pantry-1', email: 'a@example.org', identityVerified: true, actor: 'staff:1' });
      instant = new Date('2026-11-01T12:31:00.000Z');
      assert.throws(() => service.claimInvitation({
        code: expired.code, email: 'a@example.org', displayName: 'A Person', clerkUserId: 'user_a',
      }), { code: 'invalid_partner_invitation' });
      assert.equal(db.prepare('SELECT email_hash FROM partner_membership_invitations WHERE id = ?')
        .get(expired.invitationId).email_hash, '', 'expired invitations discard email matching data');

      const cancelled = service.issueInvitation({ partnerId: 'pantry-1', email: 'b@example.org', identityVerified: true, actor: 'staff:1' });
      service.cancelInvitation('pantry-1', cancelled.invitationId, 'staff:1');
      assert.throws(() => service.claimInvitation({
        code: cancelled.code, email: 'b@example.org', displayName: 'B Person', clerkUserId: 'user_b',
      }), { code: 'invalid_partner_invitation' });

      const suspended = service.issueInvitation({ partnerId: 'pantry-1', email: 'c@example.org', identityVerified: true, actor: 'staff:1' });
      db.prepare("UPDATE partners SET status = 'suspended' WHERE id = ?").run('pantry-1');
      assert.throws(() => service.claimInvitation({
        code: suspended.code, email: 'c@example.org', displayName: 'C Person', clerkUserId: 'user_c',
      }), { code: 'partner_suspended' });
    } finally {
      db.close();
    }
  });

  test('disabling a partner account immediately removes portal authorization', () => {
    const db = openDatabase(':memory:');
    try {
      addPartner(db);
      const service = createPartnerMembershipService({ db, clock: () => new Date('2026-11-01T12:00:00.000Z') });
      const invite = service.issueInvitation({ partnerId: 'pantry-1', email: 'a@example.org', identityVerified: true, actor: 'staff:1' });
      const member = service.claimInvitation({
        code: invite.code, email: 'a@example.org', displayName: 'A Person', clerkUserId: 'user_a',
      });
      assert.equal(service.hasMembership('user_a', 'pantry-1'), true);
      service.setMemberStatus('pantry-1', member.memberId, 'disabled', 'staff:1');
      assert.equal(service.hasMembership('user_a', 'pantry-1'), false);
      assert.equal(service.membershipsForClerkUser('user_a').length, 0);
    } finally {
      db.close();
    }
  });
});

describe('partner account and organization signature together', () => {
  let app;
  let adminHeaders;
  let partnerHeaders;
  let signingKey;
  let issuedAt;

  before(async () => {
    const keys = generateKeyPairSync('ed25519');
    signingKey = await importPrivateKey(keys.privateKey.export({ type: 'pkcs8', format: 'pem' }));
    issuedAt = '2026-11-01T12:00:00.000Z';
    app = await startTestServer({
      signedIn: false,
      staffAuthMode: 'clerk',
      seedInvitationSender: false,
      getVerifiedClerkEmail: async (id) => ({
        user_partner: 'partner.staff@example.org',
        user_wrong: 'wrong.person@example.org',
      })[id] ?? 'agency.admin@example.org',
    });
    app.server.prependListener('request', (request) => {
      const id = request.headers['x-test-clerk-user'];
      if (typeof id === 'string') request.staffClerkId = id;
    });
    const adminId = 'user_AgencyAdmin';
    const link = app.staff.issueClerkLink('tester', 'test operator', 'agency.admin@example.org');
    app.staff.linkClerkAccount({ code: link.code }, adminId, 'agency.admin@example.org');
    adminHeaders = { 'x-test-clerk-user': adminId };
    partnerHeaders = { 'x-test-clerk-user': 'user_partner' };
    const registered = await app.call('/api/admin/partners', {
      method: 'POST',
      anonymous: true,
      headers: adminHeaders,
      body: {
        id: 'pantry-1',
        name: 'Community Pantry',
        partnerType: 'volunteer_site',
        publicKeyPem: keys.publicKey.export({ type: 'spki', format: 'pem' }),
      },
    });
    assert.equal(registered.status, 201, registered.text);
    await app.call('/api/consents', {
      method: 'POST', anonymous: true, headers: adminHeaders,
      body: { personId: 'person-1', partnerId: 'pantry-1' },
    });
  });

  after(() => app?.close());

  test('the agency admin issues an invitation, and the verified person claims it', async () => {
    const invitation = await app.call('/api/admin/partners/pantry-1/invitations', {
      method: 'POST',
      anonymous: true,
      headers: adminHeaders,
      body: { inviteEmail: 'partner.staff@example.org', identityVerified: true },
    });
    assert.equal(invitation.status, 201, invitation.text);
    assert.equal(invitation.json.agencyId, 'synthetic-demo');
    assert.equal(invitation.json.code.length, 43);

    const wrongEmail = await app.call('/api/partner/invitations/claim', {
      method: 'POST', anonymous: true, headers: { 'x-test-clerk-user': 'user_wrong' },
      body: { agencyId: 'synthetic-demo', code: invitation.json.code, displayName: 'Wrong Person' },
    });
    assert.equal(wrongEmail.status, 401);
    assert.equal(wrongEmail.json.error, 'invalid_partner_invitation');

    const accepted = await app.call('/api/partner/invitations/claim', {
      method: 'POST', anonymous: true, headers: partnerHeaders,
      body: { agencyId: 'synthetic-demo', code: invitation.json.code, displayName: 'Partner Staff' },
    });
    assert.equal(accepted.status, 200, accepted.text);
    assert.equal(accepted.json.partnerId, 'pantry-1');

    const session = await app.call('/api/partner/session', { anonymous: true, headers: partnerHeaders });
    assert.equal(session.json.clerkSignedIn, true);
    assert.equal(session.json.partnerSignedIn, true);
    assert.equal(session.json.partnerMemberships[0].partnerId, 'pantry-1');
    const unlinkedSession = await app.call('/api/partner/session', { anonymous: true, headers: { 'x-test-clerk-user': 'user_wrong' } });
    assert.equal(unlinkedSession.json.clerkSignedIn, true);
    assert.equal(unlinkedSession.json.partnerSignedIn, false);
    assert.deepEqual(unlinkedSession.json.partnerMemberships, []);
    const entry = await app.call('/api/entry', { anonymous: true, headers: partnerHeaders });
    assert.equal(entry.json.partnerMemberships[0].partnerId, 'pantry-1');
  });

  test('human portal submissions require both a partner staff account and the organization signature', async () => {
    const unauthorizedRecord = buildRecord({
      partnerId: 'pantry-1',
      row: { line: 2, personId: 'person-1', month: '2026-10', activity: 'volunteer', hours: '20' },
      recordId: 'human-record-1',
      issuedAt,
    });
    const signedUnauthorized = await signRecord(signingKey, unauthorizedRecord);
    const denied = await app.call('/api/partner/portal/records', {
      method: 'POST', anonymous: true, headers: { 'x-test-clerk-user': 'user_wrong' }, body: signedUnauthorized,
    });
    assert.equal(denied.status, 403);
    assert.equal(denied.json.error, 'partner_membership_required');

    const changedFirstCharacter = signedUnauthorized.signature.startsWith('A') ? 'B' : 'A';
    const badSignature = await app.call('/api/partner/portal/records', {
      method: 'POST',
      anonymous: true,
      headers: partnerHeaders,
      body: { ...signedUnauthorized, signature: `${changedFirstCharacter}${signedUnauthorized.signature.slice(1)}` },
    });
    assert.equal(badSignature.status, 401);
    assert.equal(badSignature.json.error, 'bad_signature');

    const submitted = await app.call('/api/partner/portal/records', {
      method: 'POST', anonymous: true, headers: partnerHeaders, body: signedUnauthorized,
    });
    assert.equal(submitted.status, 201, submitted.text);
    const humanAudit = app.db.prepare('SELECT actor, event FROM audit_log WHERE actor = ? AND event = ?').get(
      'partner_member:user_partner', 'partner.record_accepted',
    );
    assert.equal(humanAudit?.actor, 'partner_member:user_partner');
    assert.equal(humanAudit?.event, 'partner.record_accepted');

    const machineRecord = buildRecord({
      partnerId: 'pantry-1',
      row: { line: 3, personId: 'person-1', month: '2026-10', activity: 'volunteer', hours: '21' },
      recordId: 'machine-record-1',
      issuedAt,
    });
    const signedMachineRecord = await signRecord(signingKey, machineRecord);
    const machineClient = await app.call('/api/partner/records', {
      method: 'POST', anonymous: true, body: signedMachineRecord,
    });
    assert.equal(machineClient.status, 201, machineClient.text);
    assert.ok(app.db.prepare('SELECT 1 FROM audit_log WHERE actor = ? AND event = ?').get(
      'partner:pantry-1', 'partner.record_accepted',
    ));

    const unauthenticated = await app.call('/api/partner/portal/program-evidence', {
      method: 'POST', anonymous: true, body: { record: { partnerId: 'pantry-1' } },
    });
    assert.equal(unauthenticated.status, 401);
    assert.equal(unauthenticated.json.error, 'account_sign_in_required');
  });

  test('program evidence records the submitting partner staff account in the audit trail', async () => {
    const packageValue = loadPortfolioCatalog().list().find((item) => item.programCode === 'nm_medicaid');
    assert.ok(packageValue, 'the test agency has a program case package');
    const created = await app.call('/api/program-cases', {
      method: 'POST', anonymous: true, headers: adminHeaders,
      body: { packageId: packageValue.id, policyDate: '2026-11-01' },
    });
    assert.equal(created.status, 201, created.text);
    await app.call('/api/consents', {
      method: 'POST', anonymous: true, headers: adminHeaders,
      body: { personId: created.json.personId, partnerId: 'pantry-1' },
    });
    const record = {
      schemaVersion: 'program-evidence-v1',
      recordId: 'human-income-1',
      partnerId: 'pantry-1',
      caseId: created.json.id,
      programCode: created.json.programCode,
      jurisdictionCode: created.json.jurisdictionCode,
      evidenceType: 'income',
      evidenceCode: 'earned_income',
      observedOn: '2026-10-31',
      issuedAt: '2026-11-06T15:00:00.000Z',
      assertions: { magiIncome: 100000 },
    };
    const signed = await signRecord(signingKey, record);
    const submitted = await app.call('/api/partner/portal/program-evidence', {
      method: 'POST', anonymous: true, headers: partnerHeaders, body: signed,
    });
    assert.equal(submitted.status, 201, submitted.text);
    assert.equal(submitted.json.status, 'pending');
    const audit = app.db.prepare('SELECT actor, event FROM audit_log WHERE actor = ? AND event = ?')
      .get('partner_member:user_partner', 'program.partner_evidence_received');
    assert.equal(audit?.actor, 'partner_member:user_partner');
    assert.equal(audit?.event, 'program.partner_evidence_received');
  });

  test('agency admins manage partner membership and revoked access is checked again on each request', async () => {
    const roster = await app.call('/api/admin/partners/pantry-1/members', {
      anonymous: true, headers: adminHeaders,
    });
    assert.equal(roster.status, 200, roster.text);
    assert.equal(roster.json.members.length, 1);
    const memberId = roster.json.members[0].id;

    const partnerCannotManageRoster = await app.call('/api/admin/partners/pantry-1/members', {
      anonymous: true, headers: partnerHeaders,
    });
    assert.equal(partnerCannotManageRoster.status, 403);

    const disabled = await app.call(`/api/admin/partners/pantry-1/members/${memberId}/status`, {
      method: 'POST', anonymous: true, headers: adminHeaders, body: { status: 'disabled' },
    });
    assert.equal(disabled.status, 200, disabled.text);
    assert.equal((await app.call('/api/partner/session', { anonymous: true, headers: partnerHeaders })).json.partnerMemberships.length, 0);
    const denied = await app.call('/api/partner/portal/records', {
      method: 'POST',
      anonymous: true,
      headers: partnerHeaders,
      body: { record: { partnerId: 'pantry-1', recordId: 'revoked-record-1' } },
    });
    assert.equal(denied.status, 403);
    assert.equal(denied.json.error, 'partner_membership_required');

    const restored = await app.call(`/api/admin/partners/pantry-1/members/${memberId}/status`, {
      method: 'POST', anonymous: true, headers: adminHeaders, body: { status: 'active' },
    });
    assert.equal(restored.status, 200, restored.text);
  });
});

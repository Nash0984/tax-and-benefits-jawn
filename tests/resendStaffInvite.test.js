import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { createResendStaffInviteSender, normalizeStaffInviteEmail, parseResendInvitationBindings, staffAccessUrlForRequest } from '../src/messaging/resendStaffInvite.js';

const code = 'A'.repeat(43);
const domainId = 'f36010a8-c16f-4adb-925f-5fac83f371b1';
const binding = { domain: 'example.invalid', domainId, apiKey: 're_synthetic-test-key' };
const bindings = parseResendInvitationBindings(JSON.stringify({ 'sample-agency': binding }));
const provider = { bindings, domainReadKey: 'synthetic-domain-reader' };
const invite = {
  agencyId: 'sample-agency',
  identity: {
    displayName: 'Example Services, "Staff Access"',
    fromEmail: 'no-reply@example.invalid',
    replyTo: 'team@another-agency.example',
  },
  email: '  Staff.Member@example.invalid ',
  code,
  expiresAt: '2026-11-11T16:00:00.000Z',
  accessUrl: 'https://agency.example/staff-access',
  branding: {
    mode: 'white',
    agencyDisplayName: 'Example Public Services',
    productName: 'Benefits and Services',
    jawnAttribution: false,
  },
};

test('staff invite validation normalizes addresses and rejects malformed recipients', () => {
  assert.equal(normalizeStaffInviteEmail(' Staff.Member@example.invalid '), 'staff.member@example.invalid');
  for (const invalid of [null, '', 'not-an-email', 'person@localhost', 'a\r\nBcc:bad@example.invalid', 'x'.repeat(255) + '@example.invalid']) {
    assert.throws(() => normalizeStaffInviteEmail(invalid), { code: 'invalid_email' });
  }
});

test('Resend invitations send only a one-time code and never log or return provider credentials', async () => {
  let call;
  const sender = createResendStaffInviteSender({
    ...provider,
    fetchImpl: async (...args) => {
      call = args;
      return { ok: true };
    },
  });
  assert.equal(sender.configuredFor(invite.agencyId, invite.identity), true);
  await sender(invite);

  assert.equal(call[0], 'https://api.resend.com/emails');
  assert.equal(call[1].method, 'POST');
  assert.equal(call[1].headers.authorization, 'Bearer re_synthetic-test-key');
  assert.equal(call[1].headers['idempotency-key'], createHash('sha256').update(code).digest('hex'));
  const body = JSON.parse(call[1].body);
  assert.equal(body.to, 'staff.member@example.invalid');
  assert.equal(body.from, '"Example Services, \\"Staff Access\\"" <no-reply@example.invalid>');
  assert.equal(body.reply_to, 'team@another-agency.example');
  assert.doesNotMatch(`${body.from} ${body.reply_to}`, /jawn|appliedpolicysystems|resend/i);
  assert.equal(body.subject, 'Example Public Services · Benefits and Services staff access invitation');
  assert.match(body.text, /Example Public Services staff tools for Benefits and Services/);
  assert.doesNotMatch(body.text, /JAWN/);
  assert.match(body.text, new RegExp(code));
  assert.match(body.text, /https:\/\/agency\.example\/staff-access/);
  assert.equal(body.html, undefined);
});

test('staff invite branding follows JAWN, co-brand, and white-label settings', async () => {
  const sent = [];
  const sender = createResendStaffInviteSender({
    ...provider,
    fetchImpl: async (_url, options) => {
      sent.push(JSON.parse(options.body));
      return { ok: true };
    },
  });
  const base = { ...invite, branding: undefined };
  const modes = [
    {
      mode: 'jawn',
      agencyDisplayName: 'Alpha Public Services',
      productName: 'Food and Family Support',
      jawnAttribution: false,
      includes: ['JAWN', 'Alpha Public Services', 'Food and Family Support'],
      excludes: ['Beta Public Services'],
    },
    {
      mode: 'cobrand',
      agencyDisplayName: 'Alpha Public Services',
      productName: 'Food and Family Support',
      jawnAttribution: true,
      includes: ['Alpha Public Services', 'Food and Family Support', 'Powered by JAWN'],
      excludes: ['Beta Public Services'],
    },
    {
      mode: 'white',
      agencyDisplayName: 'Beta Public Services',
      productName: 'Local Benefits',
      jawnAttribution: false,
      includes: ['Beta Public Services', 'Local Benefits'],
      excludes: ['Alpha Public Services', 'JAWN'],
    },
  ];

  for (const branding of modes) await sender({ ...base, branding });
  assert.equal(sent.length, modes.length);
  for (const [index, branding] of modes.entries()) {
    const payload = sent[index];
    for (const phrase of branding.includes) {
      assert.ok(`${payload.subject}\n${payload.text}`.includes(phrase), `${branding.mode} includes ${phrase}`);
    }
    for (const phrase of branding.excludes) {
      assert.ok(!`${payload.subject}\n${payload.text}`.includes(phrase), `${branding.mode} excludes ${phrase}`);
    }
  }
});

test('staff invitations reject missing or invalid white-label branding', async () => {
  const sender = createResendStaffInviteSender({
    ...provider,
    fetchImpl: async () => ({ ok: true }),
  });
  await assert.rejects(sender({ ...invite, branding: undefined }), { code: 'invalid_invitation' });
  await assert.rejects(sender({
    ...invite,
    branding: { ...invite.branding, mode: 'white', jawnAttribution: true },
  }), { code: 'invalid_invitation' });
});

test('email delivery errors stay generic and missing sender configuration fails closed', async () => {
  const failed = createResendStaffInviteSender({
    ...provider,
    fetchImpl: async () => ({ ok: false, text: async () => 'synthetic private provider response' }),
  });
  await assert.rejects(failed(invite), (error) => {
    assert.equal(error.code, 'staff_invite_delivery_failed');
    assert.doesNotMatch(error.message, /synthetic private|example\.invalid/);
    return true;
  });

  const unconfigured = createResendStaffInviteSender({ bindings: new Map() });
  assert.equal(unconfigured.configuredFor(invite.agencyId, invite.identity), false);
  await assert.rejects(unconfigured(invite), { code: 'staff_invites_unavailable' });
});

test('only an exact, verified, enabled Resend domain passes the provider check', async () => {
  const verified = { id: domainId, name: 'example.invalid', status: 'verified', capabilities: { sending: 'enabled' } };
  const records = [
    verified,
    { ...verified, status: 'temporary_failure' },
    { ...verified, name: 'other.example' },
    { ...verified, id: 'b36010a8-c16f-4adb-925f-5fac83f371b1' },
    { ...verified, capabilities: { sending: 'disabled' } },
    null,
  ];
  const requests = [];
  const sender = createResendStaffInviteSender({
    ...provider,
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      const record = records.shift();
      return record ? Response.json(record) : new Response(null, { status: 403 });
    },
  });
  assert.equal(await sender.verifyDomain('another-agency', invite.identity), false);
  assert.equal(await sender.verifyDomain(invite.agencyId, { ...invite.identity, fromEmail: 'alerts@child.example.invalid' }), false);
  assert.equal(requests.length, 0);
  assert.equal(await sender.verifyDomain(invite.agencyId, invite.identity), true);
  for (let check = 0; check < 5; check += 1) {
    assert.equal(await sender.verifyDomain(invite.agencyId, invite.identity), false);
  }
  for (const { url, options } of requests) {
    assert.equal(url, `https://api.resend.com/domains/${domainId}`);
    assert.equal(options.headers.authorization, 'Bearer synthetic-domain-reader');
    assert.equal(options.redirect, 'error');
  }
  assert.throws(() => parseResendInvitationBindings(JSON.stringify({
    agency: binding, other: { ...binding, domain: 'other.example' },
  })), /distinct verified domain/);
});

test('white-label sender headers cannot contain platform branding or control characters', async () => {
  const sender = createResendStaffInviteSender({
    ...provider,
    fetchImpl: async () => assert.fail('An invalid sender must never contact the provider'),
  });
  for (const fields of [{ displayName: 'Powered by JAWN' }, { replyTo: 'reply@appliedpolicysystems.com' }]) {
    await assert.rejects(sender({ ...invite, identity: { ...invite.identity, ...fields } }), { code: 'staff_invites_unavailable' });
  }
  await assert.rejects(sender({
    ...invite, identity: { ...invite.identity, displayName: 'Agency\r\nBcc: external@example.invalid' },
  }), { code: 'invalid_invitation_sender' });
});

test('email links use only the configured public agency host', () => {
  const trusted = new Set(['agency.example']);
  assert.equal(
    staffAccessUrlForRequest({ headers: { host: 'agency.example' } }, trusted),
    'https://agency.example/staff-access',
  );
  assert.throws(() => staffAccessUrlForRequest({ headers: { host: 'attacker.example' } }, trusted), { code: 'staff_invites_unavailable' });
  assert.throws(() => staffAccessUrlForRequest({ headers: { host: 'localhost:5000' } }, new Set(['localhost'])), { code: 'staff_invites_unavailable' });
});

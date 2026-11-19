import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDatabase } from '../src/database/openDatabase.js';
import { createStaffAuth } from '../src/auth/staffAuth.js';
import { createSupportWorkspace } from '../src/support/supportWorkspace.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { startTestServer, TEST_PASSWORD } from './helpers/startTestServer.js';

const clock = () => new Date('2026-11-10T12:00:00.000Z');
function fixture(agencyId, currentClock = clock) {
  const db = openDatabase(':memory:');
  const auth = createStaffAuth({ db, clock: currentClock });
  const admin = auth.createUser({ username: 'admin', displayName: 'Agency Admin', role: 'admin', password: 'correct-horse-battery' }, 'test').user;
  const worker = auth.createUser({ username: 'worker', displayName: 'Agency Worker', role: 'caseworker', password: 'correct-horse-battery' }, 'test').user;
  const service = createSupportWorkspace({
    db, agencyId, agencyName: `${agencyId} Support`, clock: currentClock,
    contentEncryptionKey: 'test-only-inbound-reply-key-material-0123456789',
  });
  return { db, auth, admin, worker, service };
}

function guidance(overrides = {}) {
  return {
    kind: 'reference_article',
    title: 'Document submission steps',
    jurisdiction: 'North District',
    sourceTitle: 'North District service handbook',
    sourceUrl: 'https://agency.example.gov/service-handbook',
    reviewedOn: '2026-11-05',
    content: 'Explain the current document submission options and offer an approved accessibility alternative.',
    ...overrides,
  };
}

function createReviewer(auth) {
  return auth.createUser({
    username: 'reviewer', displayName: 'Guidance Reviewer', role: 'admin', password: 'correct-horse-battery',
  }, 'test').user;
}

test('agency guidance requires independent approval and preserves approved revision history', (t) => {
  const f = fixture('agency-guidance');
  const secondAdmin = createReviewer(f.auth);
  t.after(() => f.db.close());

  const submitted = f.service.createGuidance(guidance(), f.admin);
  assert.equal(submitted.pendingRevision.status, 'pending_review');
  assert.equal(submitted.pendingRevision.revision, 1);
  assert.equal(submitted.latestApproved, null);
  assert.equal(f.service.overview(f.worker).guidance.length, 0, 'staff must not receive unapproved content');
  assert.throws(() => f.service.createGuidance(guidance(), f.worker), { status: 403 });
  assert.throws(() => f.service.reviewGuidance(submitted.id, submitted.pendingRevision.id, { decision: 'approve' }, f.admin), {
    status: 403, code: 'support_guidance_independent_review_required',
  });
  assert.throws(() => f.service.createGuidance(guidance({ content: 'The caller said they live at 123 Main Street.' }), f.admin), {
    status: 400, code: 'support_guidance_private_content',
  });
  assert.throws(() => f.service.createGuidance(guidance({ content: 'Call the household at 215-555-0100.' }), f.admin), {
    status: 400, code: 'support_guidance_private_content',
  });
  assert.throws(() => f.service.createGuidance(guidance({ sourceUrl: 'http://agency.example.gov/guide' }), f.admin), {
    status: 400, code: 'invalid_support_guidance',
  });
  assert.throws(() => f.service.createGuidance(guidance({ sourceUrl: 'https://agency.example.gov/guide?email=caller@example.org' }), f.admin), {
    status: 400, code: 'invalid_support_guidance',
  });

  const approved = f.service.reviewGuidance(submitted.id, submitted.pendingRevision.id, { decision: 'approve' }, secondAdmin);
  assert.equal(approved.latestApproved.status, 'approved');
  assert.equal(approved.latestApproved.reviewer, 'Guidance Reviewer');
  assert.equal(approved.latestApproved.sourceTitle, 'North District service handbook');
  assert.equal(approved.latestApproved.reviewedOn, '2026-11-05');
  assert.equal(f.service.overview(f.worker).guidance[0].latestApproved.content, guidance().content);
  assert.equal(f.service.overview(f.worker).guidance[0].revisions, undefined, 'staff must not receive draft history');

  const revised = f.service.reviseGuidance(submitted.id, guidance({
    title: 'Updated document submission steps',
    content: 'Explain the approved document submission options and route program-specific questions to trained staff.',
  }), f.admin);
  assert.equal(revised.pendingRevision.revision, 2);
  assert.equal(revised.latestApproved.revision, 1, 'the current approved version stays published while a revision is pending');
  assert.throws(() => f.service.reviseGuidance(submitted.id, guidance(), f.admin), {
    status: 409, code: 'support_guidance_review_pending',
  });
  const published = f.service.reviewGuidance(submitted.id, revised.pendingRevision.id, { decision: 'approve' }, secondAdmin);
  assert.equal(published.latestApproved.revision, 2);
  assert.equal(published.revisions.length, 2);
  assert.equal(published.revisions[1].content, guidance().content);
  const rejectedDraft = f.service.createGuidance(guidance({ title: 'Alternate callback instructions' }), f.admin);
  const rejected = f.service.reviewGuidance(rejectedDraft.id, rejectedDraft.pendingRevision.id, { decision: 'reject' }, secondAdmin);
  assert.equal(rejected.pendingRevision, null);
  assert.equal(f.service.overview(f.worker).guidance.length, 1, 'rejected drafts must never appear as approved');
  const resubmitted = f.service.reviseGuidance(rejectedDraft.id, guidance({
    title: 'Alternate callback instructions',
    content: 'Offer the approved agency callback process and record no caller details in the guidance.',
  }), f.admin);
  assert.equal(resubmitted.pendingRevision.revision, 2, 'rejected guidance can be revised and submitted again');
  assert.equal(verifyAuditLog(f.db).ok, true);
  const auditContent = JSON.stringify(f.db.prepare("SELECT details_json FROM audit_log WHERE event LIKE 'support.guidance_%'").all());
  assert.equal(auditContent.includes(guidance().content), false, 'audit records must not copy article text');
});

test('agency review intervals flag overdue approved guidance and a new approval restarts its interval', (t) => {
  let currentDate = new Date('2026-11-10T12:00:00.000Z');
  const f = fixture('agency-guidance-review-due', () => currentDate);
  const reviewer = createReviewer(f.auth);
  t.after(() => f.db.close());

  const legacyPolicy = {
    timeZone: 'UTC', days: [1, 2, 3, 4, 5], opens: '09:00', closes: '17:00',
    allowedRoles: ['admin', 'caseworker'],
  };
  f.db.prepare('UPDATE support_policy SET policy_json = ? WHERE id = 1').run(JSON.stringify(legacyPolicy));
  assert.equal(f.service.overview(f.admin).policy.guidanceReviewIntervalDays, 365,
    'existing agency policies without the new setting receive the default interval');
  assert.equal(f.service.updatePolicy(legacyPolicy, f.admin).policy.guidanceReviewIntervalDays, 365,
    'older policy updates retain the default when the new setting is omitted');

  const settings = {
    timeZone: 'UTC', days: [1, 2, 3, 4, 5], opens: '09:00', closes: '17:00',
    allowedRoles: ['admin', 'caseworker'], guidanceReviewIntervalDays: 3,
  };
  assert.equal(f.service.updatePolicy(settings, f.admin).policy.guidanceReviewIntervalDays, 3);
  assert.throws(() => f.service.updatePolicy({ ...settings, guidanceReviewIntervalDays: 0 }, f.admin), {
    status: 400, code: 'invalid_support_policy',
  });
  assert.throws(() => f.service.updatePolicy({ ...settings, guidanceReviewIntervalDays: 3651 }, f.admin), {
    status: 400, code: 'invalid_support_policy',
  });

  const submitted = f.service.createGuidance(guidance(), f.admin);
  const published = f.service.reviewGuidance(submitted.id, submitted.pendingRevision.id, { decision: 'approve' }, reviewer);
  assert.equal(published.latestApproved.reviewDueOn, '2026-11-08');
  assert.equal(published.latestApproved.reviewOverdue, true);
  const staffGuidance = f.service.overview(f.worker).guidance[0];
  assert.equal(staffGuidance.latestApproved.reviewOverdue, true, 'staff must see the overdue state');
  assert.equal(staffGuidance.revisions, undefined, 'staff must not receive revision history');

  const revised = f.service.reviseGuidance(submitted.id, guidance({
    title: 'Updated document submission steps',
    reviewedOn: '2026-11-09',
    content: 'Explain current submission options and direct program-specific questions to trained staff.',
  }), f.admin);
  assert.equal(f.service.overview(f.worker).guidance[0].latestApproved.reviewOverdue, true,
    'submitting a revision must not clear the warning before independent approval');
  const republished = f.service.reviewGuidance(submitted.id, revised.pendingRevision.id, { decision: 'approve' }, reviewer);
  assert.equal(republished.latestApproved.reviewDueOn, '2026-11-12');
  assert.equal(republished.latestApproved.reviewOverdue, false, 'new approval must clear the current warning');
  assert.equal(republished.revisions.length, 2, 'approving new guidance must preserve history');
  assert.equal(republished.revisions[1].reviewOverdue, true, 'older approved revisions retain their review state');

  currentDate = new Date('2026-11-13T12:00:00.000Z');
  const overdueAgain = f.service.overview(f.worker).guidance[0].latestApproved;
  assert.equal(overdueAgain.reviewDueOn, '2026-11-12');
  assert.equal(overdueAgain.reviewOverdue, true);
});

test('agency administrators can withdraw published guidance without deleting history or auditing its content', (t) => {
  const f = fixture('agency-guidance-withdrawal');
  const secondAdmin = createReviewer(f.auth);
  t.after(() => f.db.close());

  const submitted = f.service.createGuidance(guidance(), f.admin);
  const published = f.service.reviewGuidance(submitted.id, submitted.pendingRevision.id, { decision: 'approve' }, secondAdmin);
  const pending = f.service.reviseGuidance(submitted.id, guidance({ title: 'Replacement guidance' }), f.admin);
  assert.equal(pending.latestApproved.revision, 1);
  assert.equal(f.service.overview(f.worker).guidance.length, 1);
  assert.throws(() => f.service.withdrawGuidance(submitted.id, f.worker), { status: 403 });
  assert.throws(() => f.service.withdrawGuidance('not-a-guidance-id', f.admin), {
    status: 404, code: 'support_guidance_not_found',
  });

  const withdrawn = f.service.withdrawGuidance(submitted.id, secondAdmin);
  assert.equal(withdrawn.latestApproved.id, published.latestApproved.id);
  assert.equal(withdrawn.pendingRevision.id, pending.pendingRevision.id);
  assert.deepEqual(withdrawn.withdrawal, {
    withdrawnBy: 'Guidance Reviewer', withdrawnAt: clock().toISOString(),
  });
  assert.deepEqual(f.service.overview(f.worker).guidance, [], 'staff must immediately stop receiving withdrawn guidance');
  assert.equal(withdrawn.revisions.length, 2, 'administrators retain all prior and pending revisions');
  assert.throws(() => f.service.withdrawGuidance(submitted.id, f.admin), {
    status: 409, code: 'support_guidance_already_withdrawn',
  });
  assert.throws(() => f.service.reviewGuidance(submitted.id, pending.pendingRevision.id, { decision: 'approve' }, f.admin), {
    status: 409, code: 'support_guidance_withdrawn',
  });
  assert.throws(() => f.service.reviseGuidance(submitted.id, guidance(), f.admin), {
    status: 409, code: 'support_guidance_withdrawn',
  });

  const audit = f.db.prepare("SELECT actor, at, details_json FROM audit_log WHERE event = 'support.guidance_withdrawn'").get();
  assert.equal(audit.actor, `staff:${secondAdmin.id}`);
  assert.equal(audit.at, clock().toISOString());
  assert.deepEqual(JSON.parse(audit.details_json), { agencyId: 'agency-guidance-withdrawal', guidanceId: submitted.id });
  assert.equal(audit.details_json.includes(guidance().content), false);
  assert.equal(verifyAuditLog(f.db).ok, true);
});

test('a new guidance item can replace withdrawn guidance after its own independent approval', (t) => {
  const f = fixture('agency-guidance-replacement');
  const reviewer = createReviewer(f.auth);
  t.after(() => f.db.close());

  const predecessor = f.service.createGuidance(guidance(), f.admin);
  const approvedPredecessor = f.service.reviewGuidance(
    predecessor.id, predecessor.pendingRevision.id, { decision: 'approve' }, reviewer,
  );
  f.service.withdrawGuidance(predecessor.id, reviewer);
  const activeGuidance = f.service.createGuidance(guidance({ title: 'Still active guidance' }), f.admin);

  assert.throws(() => f.service.createGuidance(guidance({
    title: 'Invalid replacement', replacesGuidanceId: 'missing-guidance',
  }), f.admin), { status: 404, code: 'support_guidance_not_found' });
  assert.throws(() => f.service.createGuidance(guidance({
    title: 'Invalid replacement', replacesGuidanceId: activeGuidance.id,
  }), f.admin), { status: 409, code: 'support_guidance_replacement_not_withdrawn' });

  const replacement = f.service.createGuidance(guidance({
    title: 'Corrected document submission steps',
    content: 'Explain the corrected submission options and offer an approved accessibility alternative.',
    replacesGuidanceId: predecessor.id,
  }), f.admin);
  assert.equal(replacement.pendingRevision.status, 'pending_review');
  assert.equal(replacement.latestApproved, null);
  assert.deepEqual(replacement.replacesGuidance, {
    id: predecessor.id, title: approvedPredecessor.latestApproved.title,
  });
  assert.deepEqual(f.service.overview(f.admin).guidance.find((item) => item.id === predecessor.id).replacedBy, [{
    id: replacement.id, title: 'Corrected document submission steps', status: 'pending_review',
  }]);
  assert.deepEqual(f.service.overview(f.worker).guidance, [],
    'neither the withdrawn predecessor nor a pending replacement is available to staff');

  assert.throws(() => f.service.reviewGuidance(
    replacement.id, replacement.pendingRevision.id, { decision: 'approve' }, f.admin,
  ), { status: 403, code: 'support_guidance_independent_review_required' });
  const publishedReplacement = f.service.reviewGuidance(
    replacement.id, replacement.pendingRevision.id, { decision: 'approve' }, reviewer,
  );
  const staffGuidance = f.service.overview(f.worker).guidance;
  assert.equal(staffGuidance.length, 1);
  assert.equal(staffGuidance[0].id, replacement.id);
  assert.equal(staffGuidance[0].latestApproved.title, 'Corrected document submission steps');
  assert.equal(staffGuidance[0].replacesGuidance, undefined,
    'replacement history is administrator-only');
  assert.equal(staffGuidance[0].revisions, undefined,
    'staff must not receive replacement or revision history');
  assert.equal(publishedReplacement.revisions.length, 1);
  const adminGuidance = f.service.overview(f.admin).guidance;
  assert.equal(adminGuidance.length, 3, 'administrators retain both linked items and other submissions');
  assert.equal(adminGuidance.some((item) => item.id === predecessor.id), true);
  assert.equal(adminGuidance.some((item) => item.id === replacement.id), true);
  assert.deepEqual(adminGuidance.find((item) => item.id === predecessor.id).replacedBy, [{
    id: replacement.id, title: 'Corrected document submission steps', status: 'approved',
  }]);
  assert.equal(adminGuidance.find((item) => item.id === replacement.id).revisions.length, 1);
  assert.equal(verifyAuditLog(f.db).ok, true);
});

test('support work is synthetic, persists history and gates sensitive details on staff-specific verification', (t) => {
  const f = fixture('agency-one');
  // Short digit sequences can legitimately occur in UUIDs and audit hashes.
  const rejectedCode = 'rejected-support-code-must-not-reach-storage';
  t.after(() => f.db.close());
  const item = f.service.create({
    channel: 'email', category: 'private_case', language: 'es', accessibility: 'large_print', contactFixture: 'email_fixture',
  }, f.worker);
  assert.equal(item.mode, undefined);
  assert.equal(item.contentLocked, true);
  assert.equal(item.contactLabel, 'Fictional email fixture');
  assert.equal(item.language, 'es');
  assert.equal(item.accessibility, 'large_print');
  assert.equal(f.service.overview(f.admin).liveEnabled, false);
  assert.equal(f.service.overview(f.admin).recordingEnabled, false);
  assert.throws(() => f.service.message(item.id, {
    templateId: 'documents', direction: 'outbound', outcome: 'simulated_delivered',
  }, f.worker), { status: 403 });
  const verified = f.service.verify(item.id, { identityVerified: true, authorityVerified: true }, f.worker);
  assert.equal(verified.contentLocked, false);
  const result = f.service.message(item.id, {
    templateId: 'documents', direction: 'outbound', outcome: 'simulated_delivered',
  }, f.worker);
  assert.equal(result.history.at(-1).outcome, 'simulated_delivered');
  assert.equal(result.history.at(-1).templateId, 'documents');
  assert.equal(f.service.detail(item.id, f.admin).contentLocked, true, 'verification must not transfer between staff');
  const databaseSnapshot = () => Object.fromEntries(
    f.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()
      .map(({ name }) => [
        name,
        f.db.prepare(`SELECT * FROM "${name.replaceAll('"', '""')}"`).all(),
      ]),
  );
  const beforeRejectedInput = databaseSnapshot();
  assert.ok(!JSON.stringify(beforeRejectedInput).includes(rejectedCode));
  assert.throws(() => f.service.create({
    channel: 'sms', category: 'general', language: 'en', accessibility: 'standard', contactFixture: 'none', body: 'case details',
  }, f.worker), { status: 400 });
  assert.throws(() => f.service.create({
    channel: 'chat', category: 'general', language: 'en', accessibility: 'standard', contactFixture: 'none', code: rejectedCode,
  }, f.worker), { status: 400 });
  assert.throws(() => f.service.create({
    channel: 'email', category: 'security_credential', language: 'en', accessibility: 'standard', contactFixture: 'none',
  }, f.worker), { status: 400 });
  assert.deepEqual(databaseSnapshot(), beforeRejectedInput, 'rejected private input must not write to any database table');
  assert.equal(verifyAuditLog(f.db).ok, true);
});

test('permissions, queues, handoff, escalation, notice gates and response hours are enforced', (t) => {
  const f = fixture('agency-two');
  t.after(() => f.db.close());
  assert.throws(() => f.service.updatePolicy({
    timeZone: 'UTC', days: [1, 2, 3, 4, 5], opens: '09:00', closes: '17:00', allowedRoles: ['caseworker'],
  }, f.admin), { status: 400 });
  assert.throws(() => f.service.create({
    channel: 'mail', category: 'legal_notice', language: 'en', accessibility: 'standard', contactFixture: 'none',
  }, f.worker), { status: 403 });
  const notice = f.service.create({
    channel: 'mail', category: 'legal_notice', language: 'en', accessibility: 'standard', contactFixture: 'mail_fixture',
  }, f.admin);
  const noticeVerified = f.service.verify(notice.id, { identityVerified: true, authorityVerified: true }, f.admin);
  assert.equal(noticeVerified.contentLocked, false);
  assert.throws(() => f.service.message(notice.id, {
    templateId: 'notice', direction: 'outbound', outcome: 'simulated_delivered',
  }, f.admin), { status: 400 });
  assert.throws(() => f.service.message(notice.id, {
    templateId: 'notice', direction: 'outbound', outcome: 'simulated_delivered', noticeApproved: true,
  }, f.worker), { status: 403 });
  const noticeResult = f.service.message(notice.id, {
    templateId: 'notice', direction: 'outbound', outcome: 'unknown', noticeApproved: true,
  }, f.admin);
  assert.equal(noticeResult.history.at(-1).outcome, 'unknown');
  assert.equal(noticeResult.history.at(-1).templateId, 'notice');
  assert.equal(f.service.detail(notice.id, f.admin).history.some((event) => event.event === 'outbound'), true);

  const item = f.service.create({
    channel: 'phone', category: 'general', language: 'en', accessibility: 'relay', contactFixture: 'phone_fixture',
  }, f.worker);
  const handed = f.service.update(item.id, { action: 'handoff', assignedTo: f.admin.id }, f.worker);
  assert.equal(handed.status, 'awaiting_human');
  assert.equal(handed.assignedTo, f.admin.id);
  assert.equal(handed.history.at(-1).event, 'handoff');
  const escalated = f.service.update(item.id, { action: 'escalate' }, f.worker);
  assert.equal(escalated.queue, 'escalation');
  assert.equal(escalated.assignedTo, null);
  assert.throws(() => f.service.update(item.id, { action: 'assign', assignedTo: f.worker.id }, f.worker), { status: 403 });
  const assigned = f.service.update(item.id, { action: 'assign', assignedTo: f.admin.id }, f.admin);
  assert.equal(assigned.status, 'open');
  assert.equal(assigned.queue, 'general');
  const hours = f.service.updatePolicy({
    timeZone: 'America/New_York', days: [1, 2, 3, 4, 5], opens: '08:30', closes: '16:30', allowedRoles: ['admin', 'caseworker'],
  }, f.admin);
  assert.equal(hours.policy.timeZone, 'America/New_York');
  assert.equal(hours.policy.opens, '08:30');
});

test('JAWN-derived phone controls are synthetic, assigned, and never record calls', (t) => {
  const f = fixture('agency-calls');
  t.after(() => f.db.close());
  const phone = f.service.create({
    channel: 'phone', category: 'general', language: 'en', accessibility: 'standard', contactFixture: 'phone_fixture',
  }, f.worker);
  assert.throws(() => f.service.callControl(phone.id, { action: 'start' }, f.worker), { status: 403 });
  assert.throws(() => f.service.callControl(phone.id, { action: 'start', destination: '+15551234567' }, f.admin), { status: 400 });

  f.service.update(phone.id, { action: 'assign', assignedTo: f.worker.id }, f.worker);
  let item = f.service.callControl(phone.id, { action: 'start' }, f.worker);
  assert.equal(item.call.state, 'practice_connected');
  assert.equal(item.call.assignedTo, f.worker.id);
  assert.equal(f.service.overview(f.admin).recordingEnabled, false);
  assert.throws(() => f.service.update(phone.id, { action: 'resolve' }, f.worker), { status: 409 });
  assert.throws(() => f.service.appointmentControl(phone.id, {
    action: 'schedule', scheduledAt: new Date(clock().getTime() + 86400000).toISOString(),
  }, f.worker), { status: 409 });
  item = f.service.callControl(phone.id, { action: 'hold' }, f.worker);
  assert.equal(item.call.state, 'practice_held');
  item = f.service.callControl(phone.id, { action: 'resume' }, f.worker);
  assert.equal(item.call.state, 'practice_connected');
  item = f.service.callControl(phone.id, { action: 'warm_transfer', assignedTo: f.admin.id }, f.worker);
  assert.equal(item.assignedTo, f.admin.id);
  assert.equal(item.call.assignedTo, f.admin.id);
  assert.equal(item.status, 'awaiting_human');
  assert.throws(() => f.service.callControl(phone.id, { action: 'end' }, f.worker), { status: 403 });
  item = f.service.callControl(phone.id, { action: 'end' }, f.admin);
  assert.equal(item.call.state, 'practice_ended');
  assert.equal(item.call.endedAt, clock().toISOString());
  f.service.create({
    channel: 'email', category: 'general', language: 'en', accessibility: 'standard', contactFixture: 'none',
  }, f.worker);
  f.service.create({
    channel: 'chat', category: 'general', language: 'en', accessibility: 'standard', contactFixture: 'none',
  }, f.worker);
  assert.deepEqual(f.service.overview(f.admin).contactCenterStats, {
    phoneInteractions: 1,
    totalInteractions: 3,
    activePracticeCalls: 0,
    awaitingHuman: 1,
    assignedStaff: 1,
    scheduledCallbacks: 0,
    interactionsByChannel: { email: 1, sms: 0, chat: 1, phone: 1, mail: 0 },
  });
  assert.deepEqual(item.history.filter((entry) => entry.event.startsWith('call_')).map((entry) => entry.event), [
    'call_start', 'call_hold', 'call_resume', 'call_warm_transfer', 'call_end',
  ]);
  const stored = JSON.stringify(f.db.prepare('SELECT * FROM support_calls').all())
    + JSON.stringify(f.db.prepare('SELECT * FROM support_history WHERE event LIKE \'call_%\'').all());
  assert.ok(!stored.includes('+15551234567'));
  assert.ok(!stored.toLowerCase().includes('transcript'));
});

test('private phone practice calls require staff-specific verification', (t) => {
  const f = fixture('agency-private-calls');
  t.after(() => f.db.close());
  const phone = f.service.create({
    channel: 'phone', category: 'private_case', language: 'en', accessibility: 'relay', contactFixture: 'phone_fixture',
  }, f.worker);
  f.service.update(phone.id, { action: 'assign', assignedTo: f.worker.id }, f.worker);
  assert.throws(() => f.service.callControl(phone.id, { action: 'start' }, f.worker), { status: 403 });
  f.service.verify(phone.id, { identityVerified: true, authorityVerified: true }, f.worker);
  assert.equal(f.service.callControl(phone.id, { action: 'start' }, f.worker).call.state, 'practice_connected');
  assert.throws(() => f.service.callControl(phone.id, { action: 'warm_transfer', assignedTo: f.worker.id }, f.worker), { status: 400 });
});

test('callback reminders are synthetic, time-bounded, assigned, and contain no caller destination', (t) => {
  const f = fixture('agency-callbacks');
  t.after(() => f.db.close());
  const phone = f.service.create({
    channel: 'phone', category: 'general', language: 'en', accessibility: 'standard', contactFixture: 'none',
  }, f.worker);
  f.service.update(phone.id, { action: 'assign', assignedTo: f.worker.id }, f.worker);
  const scheduledAt = new Date(clock().getTime() + 2 * 86400000).toISOString();
  let item = f.service.appointmentControl(phone.id, { action: 'schedule', scheduledAt }, f.worker);
  assert.equal(item.appointment.status, 'scheduled');
  assert.equal(item.appointment.scheduledAt, scheduledAt);
  assert.equal(f.service.overview(f.admin).contactCenterStats.scheduledCallbacks, 1);
  assert.throws(() => f.service.appointmentControl(phone.id, {
    action: 'schedule', scheduledAt, destination: '+15551234567',
  }, f.worker), { status: 400 });
  assert.throws(() => f.service.appointmentControl(phone.id, {
    action: 'schedule', scheduledAt: 'not-a-time',
  }, f.worker), { status: 400 });
  assert.throws(() => f.service.appointmentControl(phone.id, {
    action: 'schedule', scheduledAt: new Date(clock().getTime() + 7 * 86400000).toISOString(),
  }, f.worker), { status: 400 });
  item = f.service.appointmentControl(phone.id, { action: 'cancel' }, f.worker);
  assert.equal(item.appointment.status, 'cancelled');
  assert.equal(f.service.overview(f.admin).contactCenterStats.scheduledCallbacks, 0);
  assert.ok(!JSON.stringify(f.db.prepare('SELECT * FROM support_callback_appointments').all()).includes('+15551234567'));
});

test('separate agency stores cannot read, assign, or update another agency interaction', (t) => {
  const a = fixture('agency-alpha');
  const b = fixture('agency-beta');
  t.after(() => { a.db.close(); b.db.close(); });
  const alpha = a.service.create({
    channel: 'chat', category: 'general', language: 'en', accessibility: 'standard', contactFixture: 'none',
  }, a.worker);
  assert.throws(() => b.service.detail(alpha.id, b.admin), { status: 404 });
  assert.throws(() => b.service.update(alpha.id, { action: 'assign', assignedTo: b.worker.id }, b.admin), { status: 404 });
  assert.throws(() => b.service.verify(alpha.id, { identityVerified: true, authorityVerified: true }, b.admin), { status: 404 });
  assert.throws(() => b.service.message(alpha.id, {
    templateId: 'hours', direction: 'outbound', outcome: 'simulated_delivered',
  }, b.admin), { status: 404 });
  assert.throws(() => b.service.callControl(alpha.id, { action: 'start' }, b.admin), { status: 404 });
  assert.throws(() => b.service.appointmentControl(alpha.id, { action: 'cancel' }, b.admin), { status: 404 });
  assert.equal(b.service.overview(b.admin).interactions.length, 0);
  const article = a.service.createGuidance(guidance(), a.admin);
  const reviewer = createReviewer(a.auth);
  a.service.reviewGuidance(article.id, article.pendingRevision.id, { decision: 'approve' }, reviewer);
  a.service.updatePolicy({
    timeZone: 'UTC', days: [1, 2, 3, 4, 5], opens: '09:00', closes: '17:00',
    allowedRoles: ['admin', 'caseworker'], guidanceReviewIntervalDays: 12,
  }, a.admin);
  assert.equal(a.service.overview(a.worker).guidance.length, 1);
  assert.equal(b.service.overview(b.admin).guidance.length, 0, 'approved guidance must remain inside its agency store');
  assert.equal(a.service.overview(a.admin).policy.guidanceReviewIntervalDays, 12);
  assert.equal(b.service.overview(b.admin).policy.guidanceReviewIntervalDays, 365, 'review intervals must remain inside their agency store');
  assert.throws(() => b.service.reviseGuidance(article.id, guidance(), b.admin), { status: 404 });
});

test('authenticated HTTP routes persist support work and keep it on the agency host', async (t) => {
  const app = await startTestServer({ multiAgency: true, signedIn: false });
  t.after(() => app.close());
  const admin = await app.signIn('tester', TEST_PASSWORD, '127.0.0.1');
  const worker = await app.signIn('worker', TEST_PASSWORD, '127.0.0.1');
  const create = await app.call('/api/support/interactions', {
    method: 'POST', as: worker.cookie,
    body: { channel: 'chat', category: 'general', language: 'en', accessibility: 'standard', contactFixture: 'none' },
  });
  assert.equal(create.status, 201);
  assert.equal(create.json.history[0].event, 'created');
  assert.equal(create.json.status, 'open');

  const recordId = create.json.id;
  const [overview, detail] = await Promise.all([
    app.call('/api/support', { as: worker.cookie }),
    app.call(`/api/support/interactions/${recordId}`, { as: worker.cookie }),
  ]);
  assert.equal(overview.status, 200);
  assert.equal(overview.json.interactions.some((item) => item.id === recordId), true);
  assert.equal(overview.json.communications.providers.email.status, 'not_configured');
  assert.equal(overview.json.communications.providers.sms.status, 'not_connected');
  assert.equal(overview.json.communications.liveDeliveryEnabled, false);
  assert.equal(overview.json.communications.callRecordingEnabled, false);
  assert.equal(overview.json.communications.contactCenter.source, 'Built-in contact-center controls');
  assert.equal(overview.json.communications.contactCenter.mode, 'synthetic');
  assert.equal(overview.json.liveContactApprovals.length, 21);
  assert.equal(overview.json.liveContactApprovals.every((record) =>
    Object.values(record.approvals).every((approval) => approval.status === 'disabled')), true);
  const workerApprovalUpdate = await app.call('/api/support/live-contact-approvals', {
    method: 'PUT', as: worker.cookie,
    body: {
      channel: 'email', purpose: 'general_support', gate: 'consent', status: 'approved',
      policyVersion: 'v1', evidenceReference: 'agency-record-123',
    },
  });
  assert.equal(workerApprovalUpdate.status, 403);
  const approvalUpdate = await app.call('/api/support/live-contact-approvals', {
    method: 'PUT', as: admin.cookie,
    body: {
      channel: 'email', purpose: 'general_support', gate: 'consent', status: 'approved',
      policyVersion: 'v1', evidenceReference: 'agency-record-123',
    },
  });
  assert.equal(approvalUpdate.status, 200);
  assert.equal(approvalUpdate.json.liveEnabled, false);
  const historyAsAdmin = await app.call('/api/support/live-contact-approval-history', { as: admin.cookie });
  assert.equal(historyAsAdmin.status, 200);
  assert.equal(historyAsAdmin.json.length, 1);
  assert.deepEqual(historyAsAdmin.json[0], {
    at: '2026-11-06T15:00:00.000Z',
    actor: 'Test Caseworker',
    channel: 'email',
    channelLabel: 'Email',
    purpose: 'general_support',
    purposeLabel: 'General support',
    gate: 'consent',
    gateLabel: 'Consent',
    status: 'approved',
    policyVersion: 'v1',
    evidenceReference: 'agency-record-123',
  });
  assert.equal((await app.call('/api/support/live-contact-approval-history', { as: worker.cookie })).status, 403);
  assert.equal((await app.call('/api/support', { as: worker.cookie })).json.liveContactApprovals.find((item) =>
    item.channel === 'email' && item.purpose === 'general_support').approvals.consent.status, 'approved');
  assert.deepEqual(overview.json.guidance, []);
  const guidanceSubmission = await app.call('/api/support/guidance', {
    method: 'POST', as: admin.cookie, body: guidance(),
  });
  assert.equal(guidanceSubmission.status, 201);
  assert.equal(guidanceSubmission.json.pendingRevision.status, 'pending_review');
  const workerGuidance = await app.call('/api/support', { as: worker.cookie });
  assert.deepEqual(workerGuidance.json.guidance, [], 'pending guidance must not appear for staff');
  const forbiddenGuidance = await app.call('/api/support/guidance', {
    method: 'POST', as: worker.cookie, body: guidance(),
  });
  assert.equal(forbiddenGuidance.status, 403);
  const selfApproval = await app.call(`/api/support/guidance/${guidanceSubmission.json.id}/revisions/${guidanceSubmission.json.pendingRevision.id}/review`, {
    method: 'POST', as: admin.cookie, body: { decision: 'approve' },
  });
  assert.equal(selfApproval.status, 403);
  const reviewer = app.staff.createUser({
    username: 'guidance-reviewer', displayName: 'Guidance Reviewer', role: 'admin', password: TEST_PASSWORD,
  }, 'test setup').user;
  const reviewerSession = await app.signIn('guidance-reviewer');
  const approvedGuidance = await app.call(`/api/support/guidance/${guidanceSubmission.json.id}/revisions/${guidanceSubmission.json.pendingRevision.id}/review`, {
    method: 'POST', as: reviewerSession.cookie, body: { decision: 'approve' },
  });
  assert.equal(approvedGuidance.status, 200);
  const forbiddenWithdrawal = await app.call(`/api/support/guidance/${guidanceSubmission.json.id}/withdraw`, {
    method: 'POST', as: worker.cookie, body: {},
  });
  assert.equal(forbiddenWithdrawal.status, 403);
  const withdrawal = await app.call(`/api/support/guidance/${guidanceSubmission.json.id}/withdraw`, {
    method: 'POST', as: admin.cookie, body: {},
  });
  assert.equal(withdrawal.status, 200);
  assert.equal(withdrawal.json.withdrawal.withdrawnBy, 'Test Caseworker');
  assert.deepEqual((await app.call('/api/support', { as: worker.cookie })).json.guidance, []);
  assert.equal((await app.call('/api/support', { as: admin.cookie })).json.guidance[0].withdrawal.withdrawnAt, '2026-11-06T15:00:00.000Z');
  assert.equal(detail.status, 200);
  const patched = await app.call(`/api/support/interactions/${recordId}`, {
    method: 'PATCH', as: worker.cookie, body: { action: 'preferences', language: 'fr', accessibility: 'relay' },
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.json.language, 'fr');
  assert.equal(patched.json.accessibility, 'relay');
  const phone = await app.call('/api/support/interactions', {
    method: 'POST', as: worker.cookie,
    body: { channel: 'phone', category: 'general', language: 'en', accessibility: 'standard', contactFixture: 'phone_fixture' },
  });
  const workerSession = await app.call('/api/session', { as: worker.cookie });
  const assigned = await app.call(`/api/support/interactions/${phone.json.id}`, {
    method: 'PATCH', as: worker.cookie, body: { action: 'assign', assignedTo: workerSession.json.user.id },
  });
  assert.equal(assigned.status, 200);
  const practiceCall = await app.call(`/api/support/interactions/${phone.json.id}/calls`, {
    method: 'POST', as: worker.cookie, body: { action: 'start' },
  });
  assert.equal(practiceCall.status, 200);
  assert.equal(practiceCall.json.call.state, 'practice_connected');
  const rejectedDestination = await app.call(`/api/support/interactions/${phone.json.id}/calls`, {
    method: 'POST', as: worker.cookie, body: { action: 'start', destination: '+15551234567' },
  });
  assert.equal(rejectedDestination.status, 400);
  const endPracticeCall = await app.call(`/api/support/interactions/${phone.json.id}/calls`, {
    method: 'POST', as: worker.cookie, body: { action: 'end' },
  });
  assert.equal(endPracticeCall.status, 200);
  const callbackReminder = await app.call(`/api/support/interactions/${phone.json.id}/appointments`, {
    method: 'POST', as: worker.cookie,
    body: { action: 'schedule', scheduledAt: '2026-11-07T12:00:00.000Z' },
  });
  assert.equal(callbackReminder.status, 200);
  assert.equal(callbackReminder.json.appointment.status, 'scheduled');
  assert.equal(callbackReminder.json.appointment.scheduledAt, '2026-11-07T12:00:00.000Z');

  const policy = await app.call('/api/support/policy', {
    method: 'PUT', as: worker.cookie,
    body: { timeZone: 'UTC', days: [1, 2, 3, 4, 5], opens: '09:00', closes: '17:00', allowedRoles: ['admin'] },
  });
  assert.equal(policy.status, 403);

  const beta = await app.signIn('tester', TEST_PASSWORD, 'synthetic-alt.localhost');
  const betaOverview = await app.call('/api/support', {
    as: beta.cookie, headers: { host: 'synthetic-alt.localhost' },
  });
  const betaApprovalHistory = await app.call('/api/support/live-contact-approval-history', {
    as: beta.cookie, headers: { host: 'synthetic-alt.localhost' },
  });
  assert.equal(betaApprovalHistory.status, 200);
  assert.deepEqual(betaApprovalHistory.json, [], 'approval history must stay within the selected agency');
  assert.equal(betaOverview.json.liveContactApprovals.find((item) =>
    item.channel === 'email' && item.purpose === 'general_support').approvals.consent.status, 'disabled');
  const hidden = await app.call(`/api/support/interactions/${recordId}`, {
    as: beta.cookie, headers: { host: 'synthetic-alt.localhost' },
  });
  assert.equal(hidden.status, 404);
  const absent = await app.call('/api/support', { anonymous: true });
  assert.equal(absent.status, 401);
  assert.ok(admin.cookie);
});

test('live-contact approvals are disabled by default, agency-scoped, and reviewable by staff', (t) => {
  const alpha = fixture('approval-alpha');
  const beta = fixture('approval-beta');
  t.after(() => { alpha.db.close(); beta.db.close(); });

  const initial = alpha.service.overview(alpha.worker).liveContactApprovals;
  assert.equal(initial.length, 21);
  assert.equal(initial.every((record) => Object.values(record.approvals).every((approval) => approval.status === 'disabled')), true);
  assert.equal(alpha.db.prepare('SELECT COUNT(*) AS count FROM support_live_contact_approvals').get().count, 84);
  assert.equal(initial[0].approvals.consent.updatedBy, null);
  assert.throws(() => alpha.service.updateLiveContactApproval({
    channel: 'email', purpose: 'general_support', gate: 'consent', status: 'approved',
    policyVersion: '', evidenceReference: '',
  }, alpha.admin), { status: 400, code: 'invalid_live_contact_approval' });
  assert.throws(() => alpha.service.updateLiveContactApproval({
    channel: 'email', purpose: 'general_support', gate: 'consent', status: 'approved',
    policyVersion: 'v1', evidenceReference: 'case-123',
  }, alpha.admin), { status: 400, code: 'invalid_live_contact_approval' });
  assert.throws(() => alpha.service.updateLiveContactApproval({
    channel: 'email', purpose: 'general_support', gate: 'consent', status: 'approved',
    policyVersion: 'v1', evidenceReference: 'approval-123',
  }, alpha.worker), { status: 403 });

  const updated = alpha.service.updateLiveContactApproval({
    channel: 'email', purpose: 'general_support', gate: 'consent', status: 'approved',
    policyVersion: 'v1', evidenceReference: 'agency-record-123',
  }, alpha.admin);
  const emailGeneral = updated.liveContactApprovals.find((item) =>
    item.channel === 'email' && item.purpose === 'general_support');
  assert.equal(emailGeneral.approvals.consent.status, 'approved');
  assert.equal(emailGeneral.approvals.consent.policyVersion, 'v1');
  assert.equal(emailGeneral.approvals.consent.evidenceReference, 'agency-record-123');
  assert.equal(emailGeneral.approvals.retention.status, 'disabled');
  assert.equal(emailGeneral.approvals.identity.status, 'disabled');
  assert.equal(emailGeneral.approvals.operations.status, 'disabled');
  assert.equal(alpha.service.overview(alpha.worker).liveContactApprovals.find((item) =>
    item.channel === 'email' && item.purpose === 'general_support').approvals.consent.status, 'approved');
  assert.equal(beta.service.overview(beta.admin).liveContactApprovals.find((item) =>
    item.channel === 'email' && item.purpose === 'general_support').approvals.consent.status, 'disabled');
  assert.equal(updated.liveEnabled, false);

  const disabled = alpha.service.updateLiveContactApproval({
    channel: 'email', purpose: 'general_support', gate: 'consent', status: 'disabled',
    policyVersion: '', evidenceReference: '',
  }, alpha.admin);
  assert.equal(disabled.liveContactApprovals.find((item) =>
    item.channel === 'email' && item.purpose === 'general_support').approvals.consent.status, 'disabled');
  const auditRowsBeforeHistoryRead = alpha.db.prepare('SELECT * FROM audit_log ORDER BY seq').all();
  const history = alpha.service.liveContactApprovalHistory(alpha.admin);
  assert.equal(history.length, 2);
  assert.deepEqual(history.map((entry) => entry.status), ['approved', 'disabled']);
  assert.equal(history[0].actor, 'Agency Admin');
  assert.equal(history[0].evidenceReference, 'agency-record-123');
  assert.equal(history[1].evidenceReference, null);
  assert.deepEqual(alpha.db.prepare('SELECT * FROM audit_log ORDER BY seq').all(), auditRowsBeforeHistoryRead,
    'reading history must not rewrite or append to the audit chain');
  assert.equal(JSON.stringify(history).includes('case'), false, 'history must not contain case or message data');
  assert.throws(() => alpha.service.liveContactApprovalHistory(alpha.worker), { status: 403 });
  assert.equal(verifyAuditLog(alpha.db).ok, true);
});

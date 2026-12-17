import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ADAPTIVE_INTERVIEW_DRAFT_TTL_MS } from '../src/interviews/adaptiveInterviewDraftPolicy.js';
import { startTestServer } from './helpers/startTestServer.js';
import { createPostgresPlatformFixture } from './helpers/postgresPlatformFixture.js';

const OWNER = 'user_DraftInterviewOwner';

async function platformWithOwner(clock) {
  const fixture = await createPostgresPlatformFixture({ clock });
  const { platform } = fixture;
  const setup = await platform.issueSetup();
  await platform.claim({ code: setup.code }, OWNER);
  return { fixture, pool: fixture.pool, platform };
}

test('unified adaptive interview saves, resumes, enforces version checks, and clears drafts without an account', async () => {
  let nowMs = Date.parse('2026-12-08T12:00:00.000Z');
  const clock = () => new Date(nowMs);
  const { fixture, pool, platform } = await platformWithOwner(clock);
  const app = await startTestServer({
    signedIn: false,
    multiAgency: true,
    staffAuthMode: 'clerk',
    platformOwner: platform,
    clock,
  });
  try {
    const initial = await app.call('/api/interviews/pa', { anonymous: true });
    assert.equal(initial.status, 200);
    assert.equal(initial.json.draft, null);

    const saved = await app.call('/api/interviews/pa/draft', {
      method: 'PUT',
      anonymous: true,
      body: {
        selectedPrograms: ['snap', 'wptc'],
        step: 2,
        answers: {
          applicantAge: '34',
          householdSize: '3',
          children: '1',
        },
      },
    });
    assert.equal(saved.status, 200, saved.text);
    const setCookie = saved.headers.get('set-cookie') ?? '';
    assert.match(setCookie, /^__Host-ivs_interview_draft=[A-Za-z0-9_-]{43};/);
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Strict/);
    assert.match(setCookie, /Secure/);
    const cookie = setCookie.split(';')[0];
    const rawToken = cookie.split('=')[1];
    assert.equal(JSON.stringify(saved.json).includes(rawToken), false);

    assert.equal(saved.json.draft.mode, 'unified');
    assert.equal(saved.json.draft.jurisdictionCode, 'PA');
    assert.deepEqual(saved.json.draft.selectedPrograms, ['snap', 'wptc']);
    assert.equal(saved.json.draft.step, 2);
    assert.equal(saved.json.draft.version, 1);
    assert.deepEqual(saved.json.draft.answers, {
      applicantAge: '34',
      householdSize: '3',
      children: '1',
    });
    assert.equal(
      saved.json.draft.expiresAt,
      new Date(nowMs + ADAPTIVE_INTERVIEW_DRAFT_TTL_MS).toISOString(),
    );

    // Only a SHA-256 token hash is persisted, never the raw token.
    const { rows: savedRows } = await pool.query('SELECT token_hash FROM adaptive_interview_drafts');
    assert.match(savedRows[0].token_hash, /^[a-f0-9]{64}$/);
    assert.notEqual(savedRows[0].token_hash, rawToken);

    // Reloading with the cookie resumes the saved draft.
    const resumed = await app.call('/api/interviews/pa', {
      anonymous: true,
      headers: { cookie },
    });
    assert.equal(resumed.status, 200);
    assert.equal(resumed.json.draft.id, saved.json.draft.id);
    assert.equal(resumed.json.draft.step, 2);
    assert.deepEqual(resumed.json.draft.selectedPrograms, ['snap', 'wptc']);
    assert.deepEqual(resumed.json.draft.answers, {
      applicantAge: '34',
      householdSize: '3',
      children: '1',
    });

    // A separate browser without the cookie sees no draft.
    const otherBrowser = await app.call('/api/interviews/pa', { anonymous: true });
    assert.equal(otherBrowser.status, 200);
    assert.equal(otherBrowser.json.draft, null);

    // Updating with matching version increments version; stale version fails with 409.
    nowMs += 60 * 60 * 1000;
    const updated = await app.call('/api/interviews/pa/draft', {
      method: 'PUT',
      anonymous: true,
      headers: { cookie },
      body: {
        version: 1,
        selectedPrograms: ['snap', 'wptc'],
        step: 3,
        answers: {
          applicantAge: '34',
          householdSize: '3',
          children: '1',
          employmentStatus: 'Employed',
          grossMonthlyIncome: '2100',
        },
      },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.draft.version, 2);
    assert.equal(updated.json.draft.step, 3);
    assert.equal(updated.json.draft.answers.grossMonthlyIncome, '2100');

    const conflict = await app.call('/api/interviews/pa/draft', {
      method: 'PUT',
      anonymous: true,
      headers: { cookie },
      body: {
        version: 1,
        selectedPrograms: ['snap'],
        step: 1,
        answers: {},
      },
    });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.json.error, 'interview_draft_changed');

    // Clearing deletes the saved draft and clears the cookie when no drafts remain.
    const cleared = await app.call('/api/interviews/pa/draft', {
      method: 'DELETE',
      anonymous: true,
      headers: { cookie },
    });
    assert.equal(cleared.status, 200);
    assert.deepEqual(cleared.json, { cleared: true, hadDraft: true });
    assert.match(cleared.headers.get('set-cookie') ?? '', /__Host-ivs_interview_draft=.*Max-Age=0/);
    const { rows: clearedRows } = await pool.query('SELECT COUNT(*)::int AS count FROM adaptive_interview_drafts');
    assert.equal(clearedRows[0].count, 0);

    const afterClear = await app.call('/api/interviews/pa', {
      anonymous: true,
      headers: { cookie },
    });
    assert.equal(afterClear.status, 200);
    assert.equal(afterClear.json.draft, null);
  } finally {
    await app.close();
    await fixture.close();
  }
});

test('standalone jurisdiction and agency-service interviews isolate drafts by scope and respect authority gates', async () => {
  const { fixture, platform } = await platformWithOwner();
  const app = await startTestServer({
    signedIn: false,
    multiAgency: true,
    staffAuthMode: 'clerk',
    platformOwner: platform,
  });
  try {
    // Save a draft on agency-service standalone WIC interview.
    const wicAgencySave = await app.call('/api/agency-services/pa-health/interviews/wic/draft', {
      method: 'PUT',
      anonymous: true,
      body: {
        step: 1,
        answers: {
          applicantAge: '27',
          children: '1',
          wicAdjunctProgramEnrolled: 'Yes',
        },
      },
    });
    assert.equal(wicAgencySave.status, 200, wicAgencySave.text);
    assert.equal(wicAgencySave.json.draft.mode, 'standalone');
    assert.equal(wicAgencySave.json.draft.programCode, 'wic');
    assert.equal(wicAgencySave.json.draft.serviceKey, 'pa-health');
    const cookie = (wicAgencySave.headers.get('set-cookie') ?? '').split(';')[0];

    // Save a separate draft on standalone PACE interview using the same browser cookie.
    const paceSave = await app.call('/api/interviews/pa/pace/draft', {
      method: 'PUT',
      anonymous: true,
      headers: { cookie },
      body: {
        step: 2,
        answers: {
          applicantAge: '68',
          pacePaResidency90Days: 'Yes',
        },
      },
    });
    assert.equal(paceSave.status, 200, paceSave.text);
    assert.equal(paceSave.json.draft.programCode, 'pace');
    assert.equal(paceSave.json.draft.serviceKey, null);

    // Each interview resumes only its own scoped draft.
    const wicResumed = await app.call('/api/agency-services/pa-health/interviews/wic', {
      anonymous: true,
      headers: { cookie },
    });
    assert.equal(wicResumed.status, 200);
    assert.equal(wicResumed.json.draft.answers.wicAdjunctProgramEnrolled, 'Yes');
    assert.equal(wicResumed.json.draft.answers.pacePaResidency90Days, undefined);

    const paceResumed = await app.call('/api/interviews/pa/pace', {
      anonymous: true,
      headers: { cookie },
    });
    assert.equal(paceResumed.status, 200);
    assert.equal(paceResumed.json.draft.answers.pacePaResidency90Days, 'Yes');
    assert.equal(paceResumed.json.draft.answers.wicAdjunctProgramEnrolled, undefined);

    // Clearing PACE does not clear WIC or expire the shared cookie.
    const clearPace = await app.call('/api/interviews/pa/pace/draft', {
      method: 'DELETE',
      anonymous: true,
      headers: { cookie },
    });
    assert.equal(clearPace.status, 200);
    assert.equal(clearPace.headers.get('set-cookie'), null);

    const wicStillPresent = await app.call('/api/agency-services/pa-health/interviews/wic', {
      anonymous: true,
      headers: { cookie },
    });
    assert.equal(wicStillPresent.json.draft.answers.wicAdjunctProgramEnrolled, 'Yes');

    // Unconfirmed or mismatched agency-service interviews fail closed on draft writes.
    const unconfirmedBlocked = await app.call('/api/agency-services/pa-dhs/interviews/unconfirmed-program/draft', {
      method: 'PUT',
      anonymous: true,
      body: { step: 0, answers: {} },
    });
    assert.equal(unconfirmedBlocked.status, 404);
    assert.equal(unconfirmedBlocked.json.error, 'agency_program_authority_required');

    const crossAgencyBlocked = await app.call('/api/agency-services/pa-dhs/interviews/wic/draft', {
      method: 'DELETE',
      anonymous: true,
    });
    assert.equal(crossAgencyBlocked.status, 404);
    assert.equal(crossAgencyBlocked.json.error, 'agency_program_authority_required');
  } finally {
    await app.close();
    await fixture.close();
  }
});

test('saved adaptive interview drafts expire automatically and are purged from PostgreSQL', async () => {
  let nowMs = Date.parse('2026-12-08T12:00:00.000Z');
  const clock = () => new Date(nowMs);
  const { fixture, pool, platform } = await platformWithOwner(clock);
  const app = await startTestServer({
    signedIn: false,
    multiAgency: true,
    staffAuthMode: 'clerk',
    platformOwner: platform,
    clock,
  });
  try {
    const saved = await app.call('/api/interviews/pa/wic/draft', {
      method: 'PUT',
      anonymous: true,
      body: {
        step: 1,
        answers: { applicantAge: '29', children: '2' },
      },
    });
    assert.equal(saved.status, 200);
    const cookie = (saved.headers.get('set-cookie') ?? '').split(';')[0];

    // Still active just before expiry.
    nowMs += ADAPTIVE_INTERVIEW_DRAFT_TTL_MS - 1000;
    const beforeExpiry = await app.call('/api/interviews/pa/wic', {
      anonymous: true,
      headers: { cookie },
    });
    assert.equal(beforeExpiry.status, 200);
    assert.equal(beforeExpiry.json.draft.answers.children, '2');

    // Automatically expired and purged once the TTL elapses.
    nowMs += 2000;
    const afterExpiry = await app.call('/api/interviews/pa/wic', {
      anonymous: true,
      headers: { cookie },
    });
    assert.equal(afterExpiry.status, 200);
    assert.equal(afterExpiry.json.draft, null);
    const { rows: expiredRows } = await pool.query('SELECT COUNT(*)::int AS count FROM adaptive_interview_drafts');
    assert.equal(expiredRows[0].count, 0);

    // A fresh draft can be saved cleanly after expiry.
    const fresh = await app.call('/api/interviews/pa/wic/draft', {
      method: 'PUT',
      anonymous: true,
      headers: { cookie },
      body: {
        step: 0,
        answers: { applicantAge: '30' },
      },
    });
    assert.equal(fresh.status, 200);
    assert.equal(fresh.json.draft.version, 1);
    assert.equal(fresh.json.draft.answers.applicantAge, '30');
  } finally {
    await app.close();
    await fixture.close();
  }
});

test('adaptive interview draft endpoint rejects invalid fields, options, steps, and unknown programs', async () => {
  const { fixture, platform } = await platformWithOwner();
  const app = await startTestServer({
    signedIn: false,
    multiAgency: true,
    staffAuthMode: 'clerk',
    platformOwner: platform,
  });
  try {
    const unknownKey = await app.call('/api/interviews/pa/draft', {
      method: 'PUT',
      anonymous: true,
      body: { step: 0, answers: {}, extra: true },
    });
    assert.equal(unknownKey.status, 400);
    assert.equal(unknownKey.json.error, 'invalid_interview_draft');

    const unknownField = await app.call('/api/interviews/pa/draft', {
      method: 'PUT',
      anonymous: true,
      body: { step: 0, answers: { notARealField: 'x' } },
    });
    assert.equal(unknownField.status, 400);
    assert.equal(unknownField.json.error, 'invalid_interview_draft');

    const badOption = await app.call('/api/interviews/pa/wic/draft', {
      method: 'PUT',
      anonymous: true,
      body: { step: 0, answers: { wicAdjunctProgramEnrolled: 'Maybe' } },
    });
    assert.equal(badOption.status, 400);
    assert.equal(badOption.json.error, 'invalid_interview_draft');

    const badStep = await app.call('/api/interviews/pa/draft', {
      method: 'PUT',
      anonymous: true,
      body: { step: 99, answers: {} },
    });
    assert.equal(badStep.status, 400);
    assert.equal(badStep.json.error, 'invalid_interview_draft');

    const unknownProgram = await app.call('/api/interviews/pa/draft', {
      method: 'PUT',
      anonymous: true,
      body: { step: 0, selectedPrograms: ['unconfirmed-program'], answers: {} },
    });
    assert.equal(unknownProgram.status, 400);
    assert.equal(unknownProgram.json.error, 'invalid_interview_draft');
  } finally {
    await app.close();
    await fixture.close();
  }
});

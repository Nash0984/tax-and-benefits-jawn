import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { withPostgresTransaction } from '../database/postgresPool.js';
import {
  ADAPTIVE_INTERVIEW_DRAFT_TTL_MS,
  ADAPTIVE_INTERVIEW_DRAFT_TTL_SECONDS,
  interviewScopeKey,
} from './adaptiveInterviewDraftPolicy.js';

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const MAX_ANSWER_LENGTH = 500;
const ALLOWED_SAVE_KEYS = new Set(['selectedPrograms', 'answers', 'step', 'version']);

const hashToken = (token) => createHash('sha256').update(token).digest('hex');
const isValidToken = (token) => typeof token === 'string' && TOKEN_PATTERN.test(token);
const invalidDraft = (message) => new AppError(400, 'invalid_interview_draft', message);
const draftConflict = () => new AppError(
  409,
  'interview_draft_changed',
  'This saved interview draft changed in another tab or window. Reload the saved version before continuing.',
);

function normalizeDraftInput(body, definition) {
  if (!body || Array.isArray(body) || typeof body !== 'object') {
    throw invalidDraft('Provide a valid interview draft payload.');
  }
  if (Object.keys(body).some((key) => !ALLOWED_SAVE_KEYS.has(key))) {
    throw invalidDraft('Use only supported fields when saving an interview draft.');
  }
  const maxStep = Math.max(0, (definition.steps?.length ?? 1) - 1);
  const step = body.step === undefined ? 0 : body.step;
  if (!Number.isInteger(step) || step < 0 || step > maxStep) {
    throw invalidDraft('Specify a valid interview step.');
  }
  let version = null;
  if (body.version !== undefined && body.version !== null) {
    if (!Number.isInteger(body.version) || body.version < 1) {
      throw invalidDraft('Specify a valid draft version.');
    }
    version = body.version;
  }
  const validPrograms = new Set((definition.availablePrograms ?? []).map((program) => program.code));
  let selectedPrograms;
  if (definition.mode === 'standalone') {
    if (body.selectedPrograms !== undefined) {
      if (!Array.isArray(body.selectedPrograms)
        || body.selectedPrograms.some((code) => typeof code !== 'string' || code !== definition.programCode)) {
        throw invalidDraft('Standalone interview drafts only allow the active program.');
      }
    }
    selectedPrograms = [definition.programCode];
  } else {
    if (body.selectedPrograms !== undefined && !Array.isArray(body.selectedPrograms)) {
      throw invalidDraft('Specify selected programs as a list.');
    }
    const rawPrograms = body.selectedPrograms ?? [];
    if (rawPrograms.some((code) => typeof code !== 'string' || !validPrograms.has(code))) {
      throw invalidDraft('Selected programs must match active confirmed programs for this interview.');
    }
    selectedPrograms = [...new Set(rawPrograms)];
  }
  if (body.answers !== undefined && (!body.answers || Array.isArray(body.answers) || typeof body.answers !== 'object')) {
    throw invalidDraft('Provide interview answers as an object.');
  }
  const fieldsByKey = new Map((definition.fields ?? []).map((field) => [field.key, field]));
  const answers = {};
  for (const [key, rawValue] of Object.entries(body.answers ?? {})) {
    const field = fieldsByKey.get(key);
    if (!field) throw invalidDraft(`Unknown interview answer field: ${key}.`);
    if (rawValue === null || rawValue === undefined) continue;
    if (typeof rawValue !== 'string') throw invalidDraft(`Answer for ${key} must be text.`);
    const value = rawValue.trim();
    if (!value) continue;
    if (value.length > MAX_ANSWER_LENGTH) throw invalidDraft(`Answer for ${key} is too long.`);
    if (['choice', 'select'].includes(field.type) && Array.isArray(field.options)) {
      const options = field.options.map((option) => (
        option && typeof option === 'object' ? option.value : option
      ));
      if (!options.includes(value)) throw invalidDraft(`Answer for ${key} must match a listed option.`);
    }
    answers[key] = value;
  }
  return { selectedPrograms, answers, step, version };
}

function serializeDraftRow(row, definition) {
  const validPrograms = new Set((definition.availablePrograms ?? []).map((program) => program.code));
  const fieldsByKey = new Map((definition.fields ?? []).map((field) => [field.key, field]));
  const rawPrograms = JSON.parse(row.selected_programs_json || '[]');
  const selectedPrograms = definition.mode === 'standalone'
    ? [definition.programCode]
    : rawPrograms.filter((code) => validPrograms.has(code));
  const rawAnswers = JSON.parse(row.answers_json || '{}');
  const answers = {};
  for (const [key, value] of Object.entries(rawAnswers)) {
    if (fieldsByKey.has(key) && typeof value === 'string') answers[key] = value;
  }
  const maxStep = Math.max(0, (definition.steps?.length ?? 1) - 1);
  return {
    id: row.id,
    scopeKey: row.scope_key,
    mode: row.mode,
    jurisdictionCode: row.jurisdiction_code,
    programCode: row.program_code,
    serviceKey: row.service_key,
    selectedPrograms,
    answers,
    step: Math.min(Math.max(0, Number(row.step) || 0), maxStep),
    version: Number(row.version),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    expiresAt: row.expires_at,
  };
}

export function createPostgresAdaptiveInterviewDraftService({ pool, clock = () => new Date() }) {
  const nowDate = () => clock();
  const nowIso = () => nowDate().toISOString();
  const nextExpiry = () => new Date(nowDate().getTime() + ADAPTIVE_INTERVIEW_DRAFT_TTL_MS).toISOString();

  async function purgeExpired(client = pool) {
    await client.query('DELETE FROM adaptive_interview_drafts WHERE expires_at <= $1', [nowIso()]);
  }

  async function read({ token, definition }) {
    if (!isValidToken(token)) return null;
    await purgeExpired();
    const scopeKey = interviewScopeKey(definition);
    const { rows } = await pool.query(
      `SELECT * FROM adaptive_interview_drafts
       WHERE token_hash = $1 AND scope_key = $2 AND expires_at > $3`,
      [hashToken(token), scopeKey, nowIso()],
    );
    return rows[0] ? serializeDraftRow(rows[0], definition) : null;
  }

  async function save({ token, definition, body }) {
    const normalized = normalizeDraftInput(body, definition);
    const scopeKey = interviewScopeKey(definition);
    const activeToken = isValidToken(token) ? token : randomBytes(32).toString('base64url');
    const tokenHash = hashToken(activeToken);
    const now = nowIso();
    const expiresAt = nextExpiry();

    const row = await withPostgresTransaction(pool, async (client) => {
      await purgeExpired(client);
      const { rows } = await client.query(
        'SELECT * FROM adaptive_interview_drafts WHERE token_hash = $1 AND scope_key = $2 FOR UPDATE',
        [tokenHash, scopeKey],
      );
      const existing = rows[0] ?? null;

      if (existing) {
        if (normalized.version !== null && normalized.version !== Number(existing.version)) {
          throw draftConflict();
        }
        const nextVersion = Number(existing.version) + 1;
        const { rows: updated } = await client.query(
          `UPDATE adaptive_interview_drafts
           SET selected_programs_json = $1, answers_json = $2, step = $3, version = $4,
               updated_at = $5, expires_at = $6
           WHERE id = $7
           RETURNING *`,
          [
            JSON.stringify(normalized.selectedPrograms),
            JSON.stringify(normalized.answers),
            normalized.step,
            nextVersion,
            now,
            expiresAt,
            existing.id,
          ],
        );
        return updated[0];
      }

      if (normalized.version !== null) {
        throw draftConflict();
      }

      const id = randomUUID();
      const { rows: inserted } = await client.query(
        `INSERT INTO adaptive_interview_drafts (
          id, token_hash, scope_key, mode, jurisdiction_code, program_code, service_key,
          selected_programs_json, answers_json, step, version, created_at, updated_at, expires_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 1, $11, $12, $13)
        RETURNING *`,
        [
          id,
          tokenHash,
          scopeKey,
          definition.mode,
          definition.jurisdictionCode,
          definition.programCode ?? null,
          definition.serviceKey ?? null,
          JSON.stringify(normalized.selectedPrograms),
          JSON.stringify(normalized.answers),
          normalized.step,
          now,
          now,
          expiresAt,
        ],
      );
      return inserted[0];
    });

    return {
      token: activeToken,
      draft: serializeDraftRow(row, definition),
    };
  }

  async function clear({ token, definition }) {
    if (!isValidToken(token)) return { hadDraft: false, clearCookie: false };
    const tokenHash = hashToken(token);
    const scopeKey = interviewScopeKey(definition);
    return withPostgresTransaction(pool, async (client) => {
      await purgeExpired(client);
      const deleted = await client.query(
        'DELETE FROM adaptive_interview_drafts WHERE token_hash = $1 AND scope_key = $2',
        [tokenHash, scopeKey],
      );
      const remaining = await client.query(
        'SELECT COUNT(*)::int AS count FROM adaptive_interview_drafts WHERE token_hash = $1',
        [tokenHash],
      );
      return {
        hadDraft: (deleted.rowCount ?? 0) > 0,
        clearCookie: Number(remaining.rows[0]?.count ?? 0) === 0,
      };
    });
  }

  return Object.freeze({
    read,
    save,
    clear,
    purgeExpired,
    ttlSeconds: ADAPTIVE_INTERVIEW_DRAFT_TTL_SECONDS,
  });
}

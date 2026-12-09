import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { withTransaction } from '../database/openDatabase.js';

export const ADAPTIVE_INTERVIEW_DRAFT_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const ADAPTIVE_INTERVIEW_DRAFT_TTL_SECONDS = Math.floor(ADAPTIVE_INTERVIEW_DRAFT_TTL_MS / 1000);

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const MAX_ANSWER_LENGTH = 500;
const ALLOWED_SAVE_KEYS = new Set(['selectedPrograms', 'answers', 'step', 'version']);

const hashToken = (token) => createHash('sha256').update(token).digest('hex');
const isValidToken = (token) => typeof token === 'string' && TOKEN_PATTERN.test(token);

export function ensureAdaptiveInterviewDraftSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS adaptive_interview_drafts (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL,
    scope_key TEXT NOT NULL,
    mode TEXT NOT NULL CHECK(mode IN ('unified', 'standalone')),
    jurisdiction_code TEXT NOT NULL,
    program_code TEXT,
    service_key TEXT,
    selected_programs_json TEXT NOT NULL DEFAULT '[]',
    answers_json TEXT NOT NULL DEFAULT '{}',
    step INTEGER NOT NULL DEFAULT 0 CHECK(step >= 0),
    version INTEGER NOT NULL DEFAULT 1 CHECK(version >= 1),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS adaptive_interview_drafts_token_scope
    ON adaptive_interview_drafts (token_hash, scope_key);
  CREATE INDEX IF NOT EXISTS adaptive_interview_drafts_expiry
    ON adaptive_interview_drafts (expires_at);`);
}

const invalidDraft = (message) => new AppError(400, 'invalid_interview_draft', message);
const draftConflict = () => new AppError(
  409,
  'interview_draft_changed',
  'This saved interview draft changed in another tab or window. Reload the saved version before continuing.',
);

export function interviewScopeKey(definition) {
  if (!definition || typeof definition !== 'object') {
    throw invalidDraft('An interview definition is required.');
  }
  const slug = String(definition.jurisdictionSlug || definition.jurisdictionCode || '').trim().toLowerCase();
  if (definition.mode === 'unified') {
    return `unified:${slug}`;
  }
  const programCode = String(definition.programCode || '').trim().toLowerCase();
  if (definition.serviceKey) {
    return `agency-service:${String(definition.serviceKey).trim().toLowerCase()}:${programCode}`;
  }
  return `standalone:${slug}:${programCode}`;
}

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
    if (!field) {
      throw invalidDraft(`Unknown interview answer field: ${key}.`);
    }
    if (rawValue === null || rawValue === undefined) continue;
    if (typeof rawValue !== 'string') {
      throw invalidDraft(`Answer for ${key} must be text.`);
    }
    const value = rawValue.trim();
    if (!value) continue;
    if (value.length > MAX_ANSWER_LENGTH) {
      throw invalidDraft(`Answer for ${key} is too long.`);
    }
    if (field.type === 'choice' && Array.isArray(field.options) && !field.options.includes(value)) {
      throw invalidDraft(`Choose a listed option for ${field.label}.`);
    }
    answers[key] = value;
  }

  return { selectedPrograms, answers, step, version };
}

function serializeDraftRow(row, definition) {
  if (!row) return null;
  const validPrograms = new Set((definition.availablePrograms ?? []).map((program) => program.code));
  const rawPrograms = JSON.parse(row.selected_programs_json);
  const selectedPrograms = definition.mode === 'standalone'
    ? [definition.programCode]
    : rawPrograms.filter((code) => validPrograms.has(code));
  const maxStep = Math.max(0, (definition.steps?.length ?? 1) - 1);
  const step = Math.min(Math.max(0, row.step), maxStep);
  const fieldsByKey = new Set((definition.fields ?? []).map((field) => field.key));
  const rawAnswers = JSON.parse(row.answers_json);
  const answers = {};
  for (const [key, value] of Object.entries(rawAnswers)) {
    if (fieldsByKey.has(key) && typeof value === 'string' && value.trim() !== '') {
      answers[key] = value;
    }
  }
  return {
    id: row.id,
    mode: row.mode,
    jurisdictionCode: row.jurisdiction_code,
    programCode: row.program_code,
    serviceKey: row.service_key,
    selectedPrograms,
    answers,
    step,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    expiresAt: row.expires_at,
  };
}

export function createAdaptiveInterviewDraftService({
  db,
  clock = () => new Date(),
  ttlMs = ADAPTIVE_INTERVIEW_DRAFT_TTL_MS,
}) {
  ensureAdaptiveInterviewDraftSchema(db);
  const nowIso = () => clock().toISOString();
  const expiresIso = () => new Date(clock().getTime() + ttlMs).toISOString();

  function purgeExpired() {
    const result = db.prepare('DELETE FROM adaptive_interview_drafts WHERE expires_at <= ?').run(nowIso());
    return { purged: result.changes };
  }

  function findActive(tokenHash, scopeKey) {
    return db.prepare(`SELECT * FROM adaptive_interview_drafts
      WHERE token_hash = ? AND scope_key = ? AND expires_at > ?`)
      .get(tokenHash, scopeKey, nowIso());
  }

  function read({ token, definition }) {
    purgeExpired();
    if (!isValidToken(token)) return null;
    const scopeKey = interviewScopeKey(definition);
    const row = findActive(hashToken(token), scopeKey);
    return serializeDraftRow(row, definition);
  }

  function save({ token, definition, body }) {
    const normalized = normalizeDraftInput(body, definition);
    const scopeKey = interviewScopeKey(definition);
    const activeToken = isValidToken(token) ? token : randomBytes(32).toString('base64url');
    const tokenHash = hashToken(activeToken);

    return withTransaction(db, () => {
      purgeExpired();
      const existing = findActive(tokenHash, scopeKey);
      const updatedAt = nowIso();
      const expiresAt = expiresIso();

      if (existing) {
        if (normalized.version !== null && existing.version !== normalized.version) {
          throw draftConflict();
        }
        const updated = db.prepare(`UPDATE adaptive_interview_drafts
          SET selected_programs_json = ?, answers_json = ?, step = ?,
              updated_at = ?, expires_at = ?, version = version + 1
          WHERE id = ? AND token_hash = ? AND scope_key = ? AND version = ? AND expires_at > ?`)
          .run(
            JSON.stringify(normalized.selectedPrograms),
            JSON.stringify(normalized.answers),
            normalized.step,
            updatedAt,
            expiresAt,
            existing.id,
            tokenHash,
            scopeKey,
            existing.version,
            updatedAt,
          );
        if (!updated.changes) throw draftConflict();
        const savedRow = findActive(tokenHash, scopeKey);
        return {
          token: activeToken,
          created: false,
          draft: serializeDraftRow(savedRow, definition),
        };
      }

      if (normalized.version !== null) {
        throw draftConflict();
      }

      const id = randomUUID();
      db.prepare(`INSERT INTO adaptive_interview_drafts (
        id, token_hash, scope_key, mode, jurisdiction_code, program_code, service_key,
        selected_programs_json, answers_json, step, version, created_at, updated_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`)
        .run(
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
          updatedAt,
          updatedAt,
          expiresAt,
        );
      const savedRow = findActive(tokenHash, scopeKey);
      return {
        token: activeToken,
        created: true,
        draft: serializeDraftRow(savedRow, definition),
      };
    });
  }

  function clear({ token, definition }) {
    const scopeKey = interviewScopeKey(definition);
    return withTransaction(db, () => {
      purgeExpired();
      if (!isValidToken(token)) {
        return { cleared: true, hadDraft: false, clearCookie: false };
      }
      const tokenHash = hashToken(token);
      const deleted = db.prepare('DELETE FROM adaptive_interview_drafts WHERE token_hash = ? AND scope_key = ?')
        .run(tokenHash, scopeKey);
      const remaining = Number(
        db.prepare('SELECT COUNT(*) AS count FROM adaptive_interview_drafts WHERE token_hash = ? AND expires_at > ?')
          .get(tokenHash, nowIso()).count,
      );
      return {
        cleared: true,
        hadDraft: deleted.changes > 0,
        clearCookie: remaining === 0,
      };
    });
  }

  return {
    read,
    save,
    clear,
    purgeExpired,
    ttlMs,
    ttlSeconds: Math.floor(ttlMs / 1000),
  };
}

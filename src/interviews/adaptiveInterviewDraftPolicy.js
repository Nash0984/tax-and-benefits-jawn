import { AppError } from '../errors.js';

export const ADAPTIVE_INTERVIEW_DRAFT_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const ADAPTIVE_INTERVIEW_DRAFT_TTL_SECONDS = Math.floor(ADAPTIVE_INTERVIEW_DRAFT_TTL_MS / 1000);

export function interviewScopeKey(definition) {
  if (!definition || typeof definition !== 'object') {
    throw new AppError(400, 'invalid_interview_draft', 'An interview definition is required.');
  }
  const slug = String(definition.jurisdictionSlug || definition.jurisdictionCode || '').trim().toLowerCase();
  if (definition.mode === 'unified') return `unified:${slug}`;
  const programCode = String(definition.programCode || '').trim().toLowerCase();
  if (definition.serviceKey) return `agency-service:${String(definition.serviceKey).trim().toLowerCase()}:${programCode}`;
  return `standalone:${slug}:${programCode}`;
}

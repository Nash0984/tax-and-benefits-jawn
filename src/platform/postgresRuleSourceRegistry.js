import { appendPostgresAudit, verifyPostgresAuditLog } from '../audit/postgresAuditLog.js';
import { withPostgresTransaction } from '../database/postgresPool.js';
import { AppError } from '../errors.js';
import { RULE_SOURCE_REPOSITORIES } from './ruleSourceCatalog.js';

const fail = (status, code, message) => { throw new AppError(status, code, message); };
const REVIEW_STATUSES = new Set(['unreviewed', 'primary_source_checked', 'candidate_only', 'do_not_use']);
const TRANSFER_STATUSES = new Set(['not_started', 'selected', 'ported', 'deferred']);
const ownKeys = (value, keys) => value && !Array.isArray(value) && typeof value === 'object'
  && Object.keys(value).sort().join(',') === [...keys].sort().join(',');

function textField(value, label, { min = 0, max = 1000 } = {}) {
  if (typeof value !== 'string') fail(400, 'invalid_rule_source_update', `${label} must be text.`);
  const text = value.trim();
  if (text.length < min || text.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) {
    fail(400, 'invalid_rule_source_update', `${label} must be between ${min} and ${max} characters.`);
  }
  return text;
}

function safeSourceUrl(value) {
  const text = textField(value, 'Primary source URL', { max: 2048 });
  if (!text) return '';
  let url;
  try { url = new URL(text); } catch { fail(400, 'invalid_rule_source_update', 'Provide a complete HTTPS primary source URL.'); }
  if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) {
    fail(400, 'invalid_rule_source_update', 'Primary source citations must use HTTPS and cannot contain credentials.');
  }
  return url.href;
}

function rowToSource(row) {
  return {
    id: row.id,
    repository: row.repository,
    branch: row.branch,
    commit: row.commit_sha,
    title: row.title,
    category: row.category,
    programs: JSON.parse(row.programs_json),
    jurisdictionScope: row.jurisdiction_scope,
    paths: JSON.parse(row.paths_json),
    notes: row.notes,
    sourceReviewStatus: row.source_review_status,
    transferStatus: row.transfer_status,
    primarySourceUrl: row.primary_source_url,
    citation: row.citation,
    reviewNote: row.review_note,
    transferReference: row.transfer_reference,
    sourceReviewedAt: row.source_reviewed_at,
    updatedAt: row.updated_at,
    current: Boolean(row.is_current),
    executable: false,
  };
}

export function createPostgresRuleSourceRegistry({ pool, requireOwner, clock = () => new Date() }) {
  const now = () => clock().toISOString();

  async function repositories(clerkId) {
    await requireOwner(clerkId);
    const { rows } = await pool.query(
      `SELECT repository, COUNT(*)::int AS count
       FROM platform_rule_source
       WHERE is_current = 1
       GROUP BY repository`,
    );
    const counts = new Map(rows.map((row) => [row.repository, Number(row.count)]));
    return RULE_SOURCE_REPOSITORIES.map((repository) => ({
      ...repository,
      artifactCount: counts.get(repository.name) ?? 0,
      url: repository.sourceKind === 'github'
        ? `https://github.com/Nash0984/${repository.name}/tree/${repository.commit}`
        : null,
    }));
  }

  async function list(clerkId, filters = {}) {
    await requireOwner(clerkId);
    const repositoryInfo = new Map(RULE_SOURCE_REPOSITORIES.map((repository) => [repository.name, {
      sourceKind: repository.sourceKind,
      snapshotDate: repository.snapshotDate,
      repositoryUrl: repository.sourceKind === 'github'
        ? `https://github.com/Nash0984/${repository.name}/tree/${repository.commit}`
        : null,
    }]));
    const { rows } = await pool.query(
      `SELECT * FROM platform_rule_source
       WHERE is_current = 1
       ORDER BY lower(repository), lower(title)`,
    );
    const all = rows.map(rowToSource);
    all.forEach((source) => Object.assign(source, repositoryInfo.get(source.repository)));
    const search = typeof filters.search === 'string' ? filters.search.trim().slice(0, 200).toLocaleLowerCase() : '';
    const filtered = all.filter((source) => {
      if (filters.repository && source.repository !== filters.repository) return false;
      if (filters.category && source.category !== filters.category) return false;
      if (filters.program && !source.programs.includes(filters.program)) return false;
      if (filters.sourceReviewStatus && source.sourceReviewStatus !== filters.sourceReviewStatus) return false;
      if (filters.transferStatus && source.transferStatus !== filters.transferStatus) return false;
      if (!search) return true;
      return [
        source.title, source.repository, source.category, source.jurisdictionScope,
        source.notes, source.paths.map((path) => path.path).join(' '), source.programs.join(' '),
      ].join(' ').toLocaleLowerCase().includes(search);
    });
    const limit = Number.isInteger(filters.limit) ? Math.max(1, Math.min(filters.limit, 100)) : 40;
    const offset = Number.isInteger(filters.offset) ? Math.max(0, Math.min(filters.offset, 10000)) : 0;
    return {
      repositories: await repositories(clerkId),
      total: filtered.length,
      limit,
      offset,
      categories: [...new Set(all.map((source) => source.category))].sort(),
      programs: [...new Set(all.flatMap((source) => source.programs))].sort(),
      sources: filtered.slice(offset, offset + limit),
    };
  }

  async function update(clerkId, id, input) {
    const owner = await requireOwner(clerkId);
    if (!/^[a-f0-9]{64}$/.test(id)) fail(404, 'rule_source_not_found', 'That source record was not found.');
    const fields = ['sourceReviewStatus', 'transferStatus', 'primarySourceUrl', 'citation', 'reviewNote', 'transferReference', 'reason'];
    if (!ownKeys(input, fields)) fail(400, 'invalid_rule_source_update', 'Provide only the source review fields and reason.');
    if (!REVIEW_STATUSES.has(input.sourceReviewStatus) || !TRANSFER_STATUSES.has(input.transferStatus)) {
      fail(400, 'invalid_rule_source_update', 'Choose a listed review and transfer status.');
    }
    if (input.sourceReviewStatus === 'do_not_use') {
      fail(409, 'owner_chat_confirmation_required', 'Do not reject or suppress this rule here. Ask the platform owner for approval through the chat popup first.');
    }
    const sourceUrlValue = safeSourceUrl(input.primarySourceUrl);
    const citation = textField(input.citation, 'Citation', { max: 1200 });
    const reviewNote = textField(input.reviewNote, 'Review note', { max: 1000 });
    const transferReference = textField(input.transferReference, 'Transfer reference', { max: 500 });
    const reason = textField(input.reason, 'Reason for this update', { min: 10, max: 500 });
    if (input.sourceReviewStatus === 'primary_source_checked' && (!sourceUrlValue || citation.length < 12 || reviewNote.length < 12)) {
      fail(400, 'primary_source_evidence_required', 'A primary-source URL, specific citation, and review note are required.');
    }
    if (input.sourceReviewStatus !== 'unreviewed' && reviewNote.length < 12) {
      fail(400, 'review_note_required', 'Add a review note before recording a source review.');
    }
    if (input.transferStatus === 'ported' && transferReference.length < 3) {
      fail(400, 'transfer_evidence_required', 'Add the destination code path or other transfer reference before marking code as ported.');
    }
    const timestamp = now();
    const sourceReviewedAt = input.sourceReviewStatus === 'unreviewed' ? null : timestamp;

    return withPostgresTransaction(pool, async (client) => {
      if (!(await verifyPostgresAuditLog(client)).ok) {
        fail(503, 'platform_audit_unavailable', 'The platform audit trail needs attention before source records can change.');
      }
      const { rows } = await client.query(
        'SELECT * FROM platform_rule_source WHERE id = $1 AND is_current = 1 FOR UPDATE',
        [id],
      );
      const existing = rows[0];
      if (!existing) fail(404, 'rule_source_not_found', 'That source record was not found.');
      const { rows: updated } = await client.query(
        `UPDATE platform_rule_source SET
           source_review_status = $1, transfer_status = $2, primary_source_url = $3,
           citation = $4, review_note = $5, transfer_reference = $6,
           source_reviewed_by = $7, source_reviewed_at = $8, updated_at = $9
         WHERE id = $10 AND is_current = 1
         RETURNING *`,
        [
          input.sourceReviewStatus,
          input.transferStatus,
          sourceUrlValue,
          citation,
          reviewNote,
          transferReference,
          sourceReviewedAt ? owner.id : null,
          sourceReviewedAt,
          timestamp,
          id,
        ],
      );
      await appendPostgresAudit(client, {
        actor: `platform-owner:${owner.id}`,
        event: 'platform.rule_source.updated',
        at: timestamp,
        details: {
          sourceId: id,
          repository: existing.repository,
          previousReviewStatus: existing.source_review_status,
          reviewStatus: input.sourceReviewStatus,
          previousTransferStatus: existing.transfer_status,
          transferStatus: input.transferStatus,
          reason,
        },
      });
      return rowToSource(updated[0]);
    });
  }

  async function history(clerkId, id) {
    await requireOwner(clerkId);
    if (!/^[a-f0-9]{64}$/.test(id)) fail(404, 'rule_source_not_found', 'That source record was not found.');
    const { rows: exists } = await pool.query('SELECT 1 FROM platform_rule_source WHERE id = $1', [id]);
    if (exists.length === 0) fail(404, 'rule_source_not_found', 'That source record was not found.');
    if (!(await verifyPostgresAuditLog(pool)).ok) {
      fail(503, 'platform_audit_unavailable', 'The platform audit trail needs attention before source history can be shown.');
    }
    const { rows: events } = await pool.query(
      `SELECT seq, at, actor, details_json FROM audit_log
       WHERE event = 'platform.rule_source.updated'
       ORDER BY seq DESC LIMIT 200`,
    );
    return {
      events: events.map((event) => ({ ...event, seq: Number(event.seq), details: JSON.parse(event.details_json) }))
        .filter((event) => event.details.sourceId === id)
        .slice(0, 30)
        .map(({ seq, at, actor, details }) => ({
          seq,
          at,
          actor: actor.startsWith('platform-owner:') ? 'Platform owner' : 'Authorized operator',
          previousReviewStatus: details.previousReviewStatus,
          reviewStatus: details.reviewStatus,
          previousTransferStatus: details.previousTransferStatus,
          transferStatus: details.transferStatus,
          reason: details.reason,
        })),
    };
  }

  return Object.freeze({ list, update, history, repositories });
}

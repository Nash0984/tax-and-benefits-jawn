import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { withTransaction } from '../database/openDatabase.js';
import { digest } from './vitaReferralContract.js';
import { guide, practiceActions, practicePhase } from './vitaPracticeDefinition.js';

const unsupported = () => new AppError(403, 'vita_practice_not_available', 'VITA practice is available only to a current resident or staff account for this agency.');
const missing = () => new AppError(404, 'vita_practice_not_found', 'No matching practice return was found.');
const noAction = () => new AppError(409, 'vita_practice_action_unavailable', 'This action is not available at the current step. Reload to see the latest status.');
const shape = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
const taxRecord = (row) => ({
  taxYear: row.tax_year, annualIncome: row.annual_income, householdSize: row.household_size, children: row.children,
});

export function createVitaPracticeService({ sourceDb, tenantId, jurisdictionCode, clock, agencyName, resolveRole }) {
  sourceDb.exec(`
    CREATE TABLE IF NOT EXISTS vita_practice_cases (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      owner_key TEXT NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('assisted', 'self')),
      phase TEXT NOT NULL,
      revision INTEGER NOT NULL,
      tax_year INTEGER NOT NULL,
      annual_income INTEGER NOT NULL,
      household_size INTEGER NOT NULL,
      children INTEGER NOT NULL,
      prepared_by TEXT,
      updated_at TEXT NOT NULL,
      UNIQUE (tenant_id, owner_key, mode)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS vita_practice_notices (
      case_id TEXT NOT NULL REFERENCES vita_practice_cases(id),
      revision INTEGER NOT NULL,
      action TEXT NOT NULL,
      actor_key TEXT NOT NULL,
      notice_version TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (case_id, revision)
    ) STRICT;
  `);
  const byId = sourceDb.prepare('SELECT * FROM vita_practice_cases WHERE tenant_id = ? AND id = ?');
  const byMode = sourceDb.prepare('SELECT * FROM vita_practice_cases WHERE tenant_id = ? AND owner_key = ? AND mode = ?');
  const allOwned = sourceDb.prepare('SELECT * FROM vita_practice_cases WHERE tenant_id = ? AND owner_key = ? ORDER BY updated_at DESC, id');
  const agencyQueue = sourceDb.prepare(`SELECT * FROM vita_practice_cases WHERE tenant_id = ?
    AND phase NOT IN ('draft', 'stopped') ORDER BY updated_at DESC, id LIMIT 100`);
  const sample = sourceDb.prepare('SELECT * FROM vita_test_returns WHERE tenant_id = ?');
  const add = sourceDb.prepare(`INSERT INTO vita_practice_cases
    (id, tenant_id, owner_key, mode, phase, revision, tax_year, annual_income, household_size, children, updated_at)
    VALUES (?, ?, ?, ?, 'draft', 0, ?, ?, ?, ?, ?)`);
  const change = sourceDb.prepare(`UPDATE vita_practice_cases SET phase = ?, revision = ?, prepared_by = ?, updated_at = ?
    WHERE tenant_id = ? AND id = ? AND revision = ?`);
  const addNotice = sourceDb.prepare('INSERT INTO vita_practice_notices VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const notices = sourceDb.prepare('SELECT * FROM vita_practice_notices WHERE case_id = ? ORDER BY revision DESC');
  const event = sourceDb.prepare('SELECT * FROM vita_practice_notices WHERE case_id = ? AND revision = ?');

  async function identity(clerkId, required) {
    const role = clerkId ? await resolveRole(clerkId) : null;
    if (!['resident', 'preparer', 'reviewer', 'coordinator'].includes(role) || (required && role !== required)) {
      throw unsupported();
    }
    return { role, key: digest(`vita_practice\0${tenantId}\0${clerkId}`) };
  }

  function authorizedCase(id, actor) {
    const row = byId.get(tenantId, id);
    if (!row || (actor.role === 'resident' ? row.owner_key !== actor.key : ['draft', 'stopped'].includes(row.phase))) throw missing();
    return row;
  }

  function view(row, actor) {
    return {
      id: row.id, mode: row.mode, phase: row.phase, revision: row.revision, updatedAt: row.updated_at,
      ...practicePhase(row.phase), record: taxRecord(row),
      actions: practiceActions(row, actor.role, actor.key).map(({ id, label, confirmation, checks }) => ({ id, label, confirmation, checks })),
      notices: notices.all(row.id).map(({ action, revision, notice_version, title, body, created_at }) =>
        ({ id: `${action}:${revision}`, version: notice_version, title, body, at: created_at })),
    };
  }

  return {
    async available(clerkId) {
      return Boolean(clerkId && await resolveRole(clerkId));
    },
    async read(clerkId) {
      const actor = await identity(clerkId);
      const rows = actor.role === 'resident' ? allOwned.all(tenantId, actor.key) : agencyQueue.all(tenantId);
      return {
        role: actor.role,
        agencyName: agencyName(),
        jurisdictionCode,
        cases: rows.map((row) => view(row, actor)),
        taxRecordSourceAvailable: Boolean(sample.get(tenantId)),
        guide,
      };
    },
    async start(clerkId, input) {
      const actor = await identity(clerkId, 'resident');
      if (!shape(input, ['mode']) || !['assisted', 'self'].includes(input.mode)) {
        throw new AppError(400, 'vita_practice_invalid_mode', 'Choose assisted or self-preparation.');
      }
      return withTransaction(sourceDb, () => {
        const prior = byMode.get(tenantId, actor.key, input.mode);
        if (prior) return view(prior, actor);
        const facts = sample.get(tenantId);
        if (!facts) throw new AppError(409, 'vita_source_unavailable', 'This agency has no authorized tax-record source connected, so a practice return cannot be started.');
        const id = randomUUID();
        const now = clock().toISOString();
        add.run(id, tenantId, actor.key, input.mode, facts.tax_year, facts.annual_income, facts.household_size, facts.children, now);
        addNotice.run(id, 0, 'start', actor.key, '1.0.0', 'Practice return saved', 'Only fictional tax figures were loaded. No document, signature or real return was collected.', now);
        return view(byId.get(tenantId, id), actor);
      });
    },
    async act(clerkId, id, input) {
      const actor = await identity(clerkId);
      const fields = ['action', 'revision', 'confirmed'];
      if (input && Object.hasOwn(input, 'checks')) fields.push('checks');
      if (!shape(input, fields) || typeof input.action !== 'string'
        || !/^[a-z-]{1,40}$/.test(input.action) || !Number.isSafeInteger(input.revision) || input.revision < 0
        || typeof input.confirmed !== 'boolean') {
        throw new AppError(400, 'vita_practice_invalid_action', 'Send the expected action and record revision.');
      }
      return withTransaction(sourceDb, () => {
        const row = authorizedCase(id, actor);
        if (row.revision !== input.revision) {
          const previous = event.get(id, input.revision + 1);
          if (previous?.actor_key === actor.key && previous.action === input.action) return view(row, actor);
          throw noAction();
        }
        const step = practiceActions(row, actor.role, actor.key).find(({ id: action }) => action === input.action);
        if (!step || (step.confirmation && !input.confirmed)) throw noAction();
        if (step.checks
          ? !Array.isArray(input.checks) || input.checks.length !== step.checks.length
            || step.checks.some(({ id: check }) => !input.checks.includes(check))
          : Object.hasOwn(input, 'checks')) {
          throw new AppError(400, 'vita_practice_review_checks', 'Confirm every listed test review check before approving.');
        }
        const now = clock().toISOString();
        const next = typeof step.to === 'function' ? step.to(row.mode) : step.to;
        const preparer = next === 'review_ready' ? actor.key : row.prepared_by;
        const revision = row.revision + 1;
        if (change.run(next, revision, preparer, now, tenantId, id, row.revision).changes !== 1) throw noAction();
        addNotice.run(id, revision, step.id, actor.key, step.notice.version, step.notice.title, step.notice.body, now);
        return view(byId.get(tenantId, id), actor);
      });
    },
    async acceptedRecord(clerkId, id) {
      const actor = await identity(clerkId, 'resident');
      const row = authorizedCase(id, actor);
      if (row.phase !== 'accepted') {
        throw new AppError(409, 'vita_practice_not_accepted', 'Screening from this return requires an accepted test acknowledgment.');
      }
      return { id, record: taxRecord(row) };
    },
  };
}

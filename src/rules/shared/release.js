import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const sharedRuleHash = (value) => createHash('sha256')
  .update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
export class SharedRuleError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'SharedRuleError';
    this.code = code;
    this.details = details;
  }
}
export const ruleCode = (value) => typeof value === 'string' ? value.trim().toLowerCase() : '';
export const validRuleDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const fail = (code, message, details) => { throw new SharedRuleError(code, message, details); };
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

let installed;
export function installedSharedRules() {
  installed ??= loadSharedRuleRelease(fileURLToPath(new URL('../../../rules/shared/', import.meta.url)));
  return installed;
}

export function loadSharedRuleRelease(directory) {
  const lock = JSON.parse(readFileSync(join(directory, 'release-lock.json'), 'utf8'));
  const manifestText = readFileSync(join(directory, 'manifest.json'), 'utf8');
  if (!/^[a-f0-9]{40}$/.test(lock.revision ?? '') || sharedRuleHash(manifestText) !== lock.manifestSha256) {
    fail('release_integrity', 'The installed rules manifest does not match its release lock.');
  }
  const manifest = JSON.parse(manifestText);
  if (manifest.format !== 'jawn-shared-rule-release/1' || manifest.revision !== lock.revision
    || manifest.repository !== lock.repository || !Array.isArray(manifest.records) || !manifest.records.length) {
    fail('release_integrity', 'The installed rules release has an invalid identity.');
  }
  const records = manifest.records.map((entry) => {
    if (!/^rules\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\.json$/.test(entry.path)
      || entry.path.split('/').some((part) => ['.', '..'].includes(part))) {
      fail('release_integrity', 'The rules manifest contains an invalid source path.');
    }
    const text = readFileSync(join(directory, entry.path), 'utf8');
    if (sharedRuleHash(text) !== entry.sha256) fail('release_integrity', 'An installed rule does not match its source hash.');
    const record = JSON.parse(text);
    if (record.format !== 'rule-record/1' || record.id !== entry.id || record.program !== entry.program
      || record.jurisdiction !== entry.jurisdiction || record.versions?.length !== entry.versions) {
      fail('release_integrity', 'An installed record differs from its manifest.');
    }
    return { record, source: { repository: lock.repository, revision: lock.revision,
      path: entry.path, sha256: entry.sha256 } };
  });
  return createSharedRuleRelease(records, { ...lock, recordCount: records.length,
    versionCount: records.reduce((n, { record }) => n + record.versions.length, 0) });
}

// Parents are an explicit request/release contract, never guessed from code spelling.
export function createSharedRuleRelease(records, identity) {
  records = records.map((entry) => freeze(structuredClone(entry)));
  identity = freeze(structuredClone(identity));
  const referenced = new Set();
  function references(value) {
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
      if (['ref', 'table', 'addl', 'replaces', 'bounded_by'].includes(key) && typeof child === 'string') referenced.add(ruleCode(child));
      else references(child);
    }
  }
  records.forEach(({ record }) => references(record));
  const byProgram = new Map();
  for (const entry of records) {
    const program = ruleCode(entry.record.program);
    if (!byProgram.has(program)) byProgram.set(program, new Map());
    const names = byProgram.get(program);
    const neededNames = (entry.record.former_ids ?? []).filter((name) => referenced.has(ruleCode(name)));
    for (const name of new Set([entry.record.id, ...neededNames].map(ruleCode))) {
      if (!names.has(name)) names.set(name, []);
      names.get(name).push(entry);
    }
  }
  function resolveRule(id, scope) {
    if (!scope || !validRuleDate(scope.on) || !ruleCode(scope.program) || !ruleCode(scope.jurisdiction)) {
      fail('invalid_scope', 'Choose a program, jurisdiction and valid effective date.');
    }
    const layers = scope.jurisdictions ?? [scope.jurisdiction];
    if (!Array.isArray(layers) || layers.length < 1 || layers.length > 16
      || layers.some((code) => typeof code !== 'string' || !code.trim())
      || ruleCode(layers.at(-1)) !== ruleCode(scope.jurisdiction)
      || new Set(layers.map(ruleCode)).size !== layers.length) {
      fail('invalid_scope', 'Supply distinct ordered jurisdiction layers ending at the requested jurisdiction.');
    }
    const entries = byProgram.get(ruleCode(scope.program))?.get(ruleCode(id)) ?? [];
    let selected;
    const history = [];
    for (const jurisdiction of layers) {
      const candidates = entries.filter(({ record }) => ruleCode(record.jurisdiction) === ruleCode(jurisdiction))
        .flatMap((entry) => entry.record.versions.map((version, versionIndex) => ({ ...entry, version, versionIndex })))
        .filter(({ version }) => (version.status === 'active' || version.status === 'retired' && validRuleDate(version.effective?.to))
          && validRuleDate(version.effective?.from)
          && version.effective.from <= scope.on && (!version.effective.to
            || validRuleDate(version.effective.to) && version.effective.to >= scope.on));
      if (candidates.length > 1) fail('ambiguous_rule', 'Multiple active rule versions cover this scope and date.', { ruleId: id });
      if (!candidates.length) continue;
      const next = candidates[0];
      if (selected) {
        const authority = next.record.authority;
        const allowed = ['option', 'demonstration', 'waiver', 'jurisdiction_only', 'jurisdiction_set_fna_approved'];
        const priorNames = [selected.record.id, ...(selected.record.former_ids ?? [])].map(ruleCode);
        if (!allowed.includes(authority?.type) || !priorNames.includes(ruleCode(authority.replaces))) {
          fail('authority_required', 'A jurisdiction replacement needs an explicit authority and replacement link.', { ruleId: id });
        }
      }
      history.push({ id: next.record.id, jurisdiction: next.record.jurisdiction, authority: next.record.authority ?? null });
      selected = next;
    }
    if (!selected) fail('rule_not_available', 'No active rule covers the requested program, jurisdiction and date.', { ruleId: id });
    return { ...selected, history };
  }
  return {
    identity,
    resolve: resolveRule,
    list({ program, jurisdiction, offset = 0, limit = 50 } = {}) {
      const filtered = records.filter(({ record }) => (!program || ruleCode(record.program) === ruleCode(program))
        && (!jurisdiction || ruleCode(record.jurisdiction) === ruleCode(jurisdiction)));
      return { release: structuredClone(identity), total: filtered.length, offset,
        records: filtered.slice(offset, offset + limit).map(({ record, source }) => ({
          id: record.id, title: record.title, program: record.program, jurisdiction: record.jurisdiction,
          kind: record.kind, unit: record.unit, period: record.period, versions: record.versions.length, source,
        })) };
    },
  };
}

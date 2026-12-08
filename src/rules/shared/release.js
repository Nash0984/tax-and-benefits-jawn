import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { JurisdictionTree, parseJurisdictionTree } from './jurisdictionTree.js';
import { SharedRuleError, ruleCode } from './errors.js';
import { inspectRuleAuthorities } from './authority.js';

export const sharedRuleHash = (value) => createHash('sha256')
  .update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
export { SharedRuleError, ruleCode };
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
  const source = lock.jurisdictionSource;
  if (!source || typeof source !== 'object' || Array.isArray(source)
    || Object.keys(source).some((key) => !['repository', 'revision', 'path', 'sha256'].includes(key))
    || typeof source.repository !== 'string' || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(source.repository)
    || !/^[a-f0-9]{40}$/.test(source.revision ?? '')
    || source.path !== 'reference_data/jurisdictions.json'
    || !/^[a-f0-9]{64}$/.test(source.sha256 ?? '')) {
    fail('release_integrity', 'The jurisdiction hierarchy has no valid pinned source.');
  }
  const jurisdictionText = readFileSync(join(directory, 'jurisdictions.json'), 'utf8');
  if (sharedRuleHash(jurisdictionText) !== source.sha256) {
    fail('release_integrity', 'The installed jurisdiction hierarchy does not match its source hash.');
  }
  let jurisdictionTree;
  try {
    jurisdictionTree = parseJurisdictionTree(jurisdictionText);
  } catch {
    fail('release_integrity', 'The installed jurisdiction hierarchy is invalid.');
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
    if (!jurisdictionTree.has(record.jurisdiction)) {
      fail('release_integrity', 'An installed rule uses a jurisdiction missing from the pinned hierarchy.');
    }
    return { record, source: { repository: lock.repository, revision: lock.revision,
      path: entry.path, sha256: entry.sha256 } };
  });
  return createSharedRuleRelease(records, { ...lock, recordCount: records.length,
    versionCount: records.reduce((n, { record }) => n + record.versions.length, 0) }, jurisdictionTree);
}

export function createSharedRuleRelease(records, identity, jurisdictionTree) {
  if (!(jurisdictionTree instanceof JurisdictionTree)) {
    fail('release_integrity', 'A validated jurisdiction hierarchy is required to resolve rules.');
  }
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
  function applicableVersions(id, scope) {
    if (!scope || typeof scope !== 'object' || Array.isArray(scope)
      || Object.keys(scope).some((key) => !['program', 'jurisdiction', 'on'].includes(key))
      || !validRuleDate(scope.on) || !ruleCode(scope.program) || !ruleCode(scope.jurisdiction)) {
      fail('invalid_scope', 'Choose a program, jurisdiction and valid effective date.');
    }
    const layers = jurisdictionTree.chain(scope.jurisdiction);
    const entries = byProgram.get(ruleCode(scope.program))?.get(ruleCode(id)) ?? [];
    return layers.map(({ id: jurisdiction, distance }) => {
      const candidates = entries.filter(({ record }) => ruleCode(record.jurisdiction) === ruleCode(jurisdiction))
        .flatMap((entry) => entry.record.versions.map((version, versionIndex) => ({ ...entry, version, versionIndex })))
        .filter(({ version }) => (version.status === 'active' || version.status === 'retired' && validRuleDate(version.effective?.to))
          && validRuleDate(version.effective?.from)
          && version.effective.from <= scope.on && (!version.effective.to
            || validRuleDate(version.effective.to) && version.effective.to >= scope.on));
      return { distance, candidates };
    }).filter(({ candidates }) => candidates.length);
  }
  function inspectRule(id, scope) {
    const candidates = applicableVersions(id, scope).flatMap(({ distance, candidates }) => candidates.map((candidate) => ({
      ...candidate,
      distance,
      authorityStatus: inspectRuleAuthorities(candidate.record, candidate.version, jurisdictionTree),
    })));
    return { release: structuredClone(identity), scope: structuredClone(scope), candidates: structuredClone(candidates) };
  }
  function resolveRule(id, scope) {
    const candidateGroups = applicableVersions(id, scope);
    let selected = null;
    let prior = null;
    const history = [];
    const applicable = [];
    for (const { distance, candidates } of candidateGroups) {
      if (candidates.length > 1) fail('ambiguous_rule', 'Multiple active rule versions cover this scope and date.', { ruleId: id });
      if (candidates.length) {
        const candidate = candidates[0];
        const authorities = inspectRuleAuthorities(candidate.record, candidate.version, jurisdictionTree);
        if (authorities.invalidEntries) {
          fail('rule_authority_invalid', 'A rule authority entry has an invalid role, source or geographic scope.',
            { ruleId: id, jurisdiction: candidate.record.jurisdiction, invalidEntries: authorities.invalidEntries });
        }
        if (authorities.missingRoles.length) {
          fail('rule_authority_missing', 'The rule cannot resolve until its issuer and administrator are recorded with source references.',
            { ruleId: id, jurisdiction: candidate.record.jurisdiction, missingRoles: authorities.missingRoles });
        }
        applicable.push({ candidate, distance });
      }
    }
    for (let index = 0; index < applicable.length;) {
      const distance = applicable[index].distance;
      let end = index + 1;
      while (end < applicable.length && applicable[end].distance === distance) end++;
      if (end - index > 1) {
        fail('ambiguous_jurisdiction', 'Multiple equally close jurisdictions supply this rule.', { ruleId: id });
      }
      const next = applicable[index].candidate;
      if (prior) {
        const authority = prior.record.authority;
        const allowed = ['option', 'demonstration', 'waiver', 'jurisdiction_only', 'jurisdiction_set_fna_approved'];
        const priorNames = [next.record.id, ...(next.record.former_ids ?? [])].map(ruleCode);
        const approvedGeographicParameter = authority?.type === 'jurisdiction_set_fna_approved'
          && prior.record.kind === 'parameter' && next.record.kind === 'parameter'
          && ruleCode(prior.record.id) === ruleCode(next.record.id);
        if (!allowed.includes(authority?.type)
          || (!approvedGeographicParameter && !priorNames.includes(ruleCode(authority.replaces)))) {
          fail('authority_required', 'A jurisdiction replacement needs an explicit authority and replacement link.', { ruleId: id });
        }
      }
      history.push({ id: next.record.id, jurisdiction: next.record.jurisdiction,
        authorities: structuredClone(next.version.authorities), authority: next.record.authority ?? null });
      if (!selected) selected = next;
      prior = next;
      index = end;
    }
    if (!selected) fail('rule_not_available', 'No active rule covers the requested program, jurisdiction and date.', { ruleId: id });
    return { ...selected, history };
  }
  return {
    identity,
    inspect: inspectRule,
    resolve: resolveRule,
    jurisdictionChain: (id) => jurisdictionTree.chain(id),
    isJurisdictionWithin: (descendant, ancestor) => jurisdictionTree.isWithin(descendant, ancestor),
    list({ program, jurisdiction, offset = 0, limit = 50 } = {}) {
      const filtered = records.filter(({ record }) => (!program || ruleCode(record.program) === ruleCode(program))
        && (!jurisdiction || ruleCode(record.jurisdiction) === ruleCode(jurisdiction)));
      return { release: structuredClone(identity), total: filtered.length, offset,
        records: filtered.slice(offset, offset + limit).map(({ record, source }) => {
          const authorityChecks = record.versions.map((version) => inspectRuleAuthorities(record, version, jurisdictionTree));
          return {
            id: record.id, title: record.title, program: record.program, jurisdiction: record.jurisdiction,
            kind: record.kind, unit: record.unit, period: record.period, versions: record.versions.length, source,
            authorityStatus: authorityChecks.every((check) => check.complete) ? 'complete' : 'incomplete',
            missingAuthorityRoles: [...new Set(authorityChecks.flatMap((check) => check.missingRoles))].sort(),
            invalidAuthorityEntries: authorityChecks.reduce((count, check) => count + check.invalidEntries, 0),
          };
        }) };
    },
  };
}

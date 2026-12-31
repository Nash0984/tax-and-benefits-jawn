import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { JurisdictionTree, parseJurisdictionTree } from './jurisdictionTree.js';
import { SharedRuleError, ruleCode } from './errors.js';
import { inspectRuleSources } from './sourceEvidence.js';
import {
  assessRuleCurrentness, effectivePeriodsOverlap, reviewMark, settingMark, RULE_CURRENTNESS_STATES,
} from './currentness.js';
import { longDate, validRuleDate } from './dates.js';
import { ruleHold } from './holds.js';
import { unsettledFields } from './unsettledFields.js';
import { legalStatusFault, legalStatusOn } from './legalStatus.js';

export const sharedRuleHash = (value) => createHash('sha256')
  .update(Buffer.isBuffer(value) || typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
export { SharedRuleError, ruleCode };
export { validRuleDate } from './dates.js';
const fail = (code, message, details) => { throw new SharedRuleError(code, message, details); };
function listRuleFiles(directory, prefix = 'rules') {
  const found = [];
  for (const entry of readdirSync(join(directory, prefix), { withFileTypes: true })) {
    const relative = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) found.push(...listRuleFiles(directory, relative));
    else if (entry.isFile()) found.push(relative);
    else fail('release_integrity', 'The installed rules directory contains an unsupported file entry.');
  }
  return found;
}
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
  if (!lock || typeof lock !== 'object' || Array.isArray(lock)
    || Object.keys(lock).some((key) => !['repository', 'revision', 'manifestSha256', 'jurisdictionSource'].includes(key))
    || typeof lock.repository !== 'string' || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(lock.repository)
    || !/^[a-f0-9]{40}$/.test(lock.revision ?? '')
    || !/^[a-f0-9]{64}$/.test(lock.manifestSha256 ?? '')) {
    fail('release_integrity', 'The installed rules release lock has an invalid identity.');
  }
  const manifestBytes = readFileSync(join(directory, 'manifest.json'));
  if (sharedRuleHash(manifestBytes) !== lock.manifestSha256) {
    fail('release_integrity', 'The installed rules manifest does not match its release lock.');
  }
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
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
  const jurisdictionBytes = readFileSync(join(directory, 'jurisdictions.json'));
  if (sharedRuleHash(jurisdictionBytes) !== source.sha256) {
    fail('release_integrity', 'The installed jurisdiction hierarchy does not match its source hash.');
  }
  let jurisdictionTree;
  try {
    jurisdictionTree = parseJurisdictionTree(jurisdictionBytes.toString('utf8'));
  } catch {
    fail('release_integrity', 'The installed jurisdiction hierarchy is invalid.');
  }
  const manifestPaths = new Set();
  const records = manifest.records.map((entry) => {
    if (!/^rules\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\.json$/.test(entry.path)
      || entry.path.split('/').some((part) => ['.', '..'].includes(part))) {
      fail('release_integrity', 'The rules manifest contains an invalid source path.');
    }
    if (manifestPaths.has(entry.path)) {
      fail('release_integrity', 'The rules manifest lists the same rule path more than once.');
    }
    manifestPaths.add(entry.path);
    const bytes = readFileSync(join(directory, entry.path));
    if (sharedRuleHash(bytes) !== entry.sha256) fail('release_integrity', 'An installed rule does not match its source hash.');
    const record = JSON.parse(bytes.toString('utf8'));
    if (record.format !== 'rule-record/1' || record.id !== entry.id || record.program !== entry.program
      || record.jurisdiction !== entry.jurisdiction || record.versions?.length !== entry.versions) {
      fail('release_integrity', 'An installed record differs from its manifest.');
    }
    if (!jurisdictionTree.has(record.jurisdiction)) {
      fail('release_integrity', 'An installed rule uses a jurisdiction missing from the pinned hierarchy.');
    }
    let source = { repository: lock.repository, revision: lock.revision,
      path: entry.path, sha256: entry.sha256 };
    if (entry.source !== undefined) {
      const local = entry.source;
      if (!local || typeof local !== 'object' || Array.isArray(local)
        || Object.keys(local).some((key) => !['repository', 'revision', 'path', 'sha256'].includes(key))
        || typeof local.repository !== 'string' || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(local.repository)
        || typeof local.revision !== 'string' || !local.revision.trim() || local.revision.length > 120
        || typeof local.path !== 'string' || !local.path.startsWith('rules/shared/rules/')
        || !/^[a-f0-9]{64}$/.test(local.sha256 ?? '') || local.sha256 !== entry.sha256) {
        fail('release_integrity', 'A rule has invalid per-record source metadata.');
      }
      source = structuredClone(local);
    }
    return { record, source };
  });
  for (const diskPath of listRuleFiles(directory)) {
    if (!manifestPaths.has(diskPath)) {
      fail('release_integrity', 'The installed rules directory contains an unlisted rule file.');
    }
  }
  const localSourceRecords = manifest.records
    .filter((entry) => entry.source !== undefined)
    .map((entry) => ({ path: entry.source.path, sha256: entry.source.sha256 }));
  return createSharedRuleRelease(records, { ...lock, recordCount: records.length,
    versionCount: records.reduce((n, { record }) => n + record.versions.length, 0),
    ...(localSourceRecords.length ? { localSourceRecords } : {}) }, jurisdictionTree);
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
  for (const { record } of records) {
    for (const version of record.versions) {
      const fault = legalStatusFault(version);
      if (fault) fail('release_integrity', `The legal status of ${record.id} (${record.jurisdiction}) is not valid: ${fault}.`);
    }
  }
  const versionsById = new Map();
  for (const { record } of records) {
    const id = ruleCode(record.id).replaceAll('_', '-');
    versionsById.set(id, [...(versionsById.get(id) ?? []), ...record.versions]);
  }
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
      const versions = entries.filter(({ record }) => ruleCode(record.jurisdiction) === ruleCode(jurisdiction))
        .flatMap((entry) => entry.record.versions.map((version, versionIndex) => ({ ...entry, version, versionIndex })));
      const candidates = versions.filter(({ version }) => {
        // The rules repository keeps a superseded version active with an end date. It retires a version only when that
        // version should not have been used, so a retired version never answers, not even for a date inside its period.
        const activeForDate = version.status === 'active'
          || version.status === 'withdrawn' && validRuleDate(version.withdrawn_on) && scope.on < version.withdrawn_on;
        return activeForDate && validRuleDate(version.effective?.from)
          && version.effective.from <= scope.on && (!version.effective.to
            || validRuleDate(version.effective.to) && version.effective.to >= scope.on);
      });
      const expiredCandidates = versions.filter(({ version }) => version.status === 'active'
        && validRuleDate(version.effective?.from) && validRuleDate(version.effective?.to)
        && version.effective.to < scope.on);
      const withdrawnCandidates = versions.filter(({ version }) => version.status === 'withdrawn'
        && validRuleDate(version.withdrawn_on) && version.withdrawn_on <= scope.on);
      const unresolvedWithdrawals = versions.filter(({ version }) => version.status === 'withdrawn'
        && !validRuleDate(version.withdrawn_on));
      return { distance, candidates, expiredCandidates, withdrawnCandidates, unresolvedWithdrawals };
    }).filter(({ candidates, expiredCandidates, withdrawnCandidates, unresolvedWithdrawals }) =>
      candidates.length || expiredCandidates.length || withdrawnCandidates.length || unresolvedWithdrawals.length);
  }
  function inspectRule(id, scope, { asOf = new Date().toISOString().slice(0, 10) } = {}) {
    if (!validRuleDate(asOf)) fail('invalid_scope', 'Choose a valid source-review date.');
    const groups = applicableVersions(id, scope);
    const byDistance = new Map();
    for (const { distance, candidates } of groups) {
      if (!byDistance.has(distance)) byDistance.set(distance, []);
      byDistance.get(distance).push(...candidates);
    }
    const conflicts = new Set([...byDistance.values()]
      .filter((candidates) => candidates.length > 1)
      .flat());
    const candidates = groups.flatMap((group) =>
      [...group.candidates, ...group.expiredCandidates, ...group.withdrawnCandidates, ...group.unresolvedWithdrawals]
        .map((candidate) => ({
          ...candidate,
          distance: group.distance,
          sourceEvidence: inspectRuleSources(candidate.record, candidate.version),
          currentness: assessRuleCurrentness(candidate.record, candidate.version, {
            asOf,
            effectiveOn: scope.on,
            conflicting: conflicts.has(candidate),
          }),
        })));
    return { release: structuredClone(identity), scope: structuredClone(scope), candidates: structuredClone(candidates) };
  }
  function resolveRule(id, scope, asOf = new Date().toISOString().slice(0, 10)) {
    if (!validRuleDate(asOf)) fail('invalid_scope', 'Choose a valid currentness date.');
    const candidateGroups = applicableVersions(id, scope);
    const places = jurisdictionTree.chain(scope.jurisdiction).map((layer) => layer.id);
    let selected = null;
    let prior = null;
    const history = [];
    const applicable = [];
    // Nearest level whose version has ended. It blocks only when no level has a current one.
    let expired = null;
    for (const { distance, candidates, expiredCandidates, withdrawnCandidates, unresolvedWithdrawals } of candidateGroups) {
      if (candidates.length > 1) fail('ambiguous_rule', 'Multiple active rule versions cover this scope and date.', { ruleId: id });
      if (candidates.length) {
        const candidate = candidates[0];
        const hold = ruleHold(candidate.record, candidate.version, { on: scope.on, places });
        if (hold) {
          fail('rule_on_hold', hold.reason,
            { ruleId: id, jurisdiction: candidate.record.jurisdiction, staffReviewRequired: true, source: { ...hold.source } });
        }
        const legalStatus = legalStatusOn(candidate.version, scope.on);
        if (legalStatus.stopsAnswer) {
          fail('rule_stopped_by_court', `A court stopped this rule on ${longDate(legalStatus.since)}. Staff must review the order and the rule that applies instead.`,
            { ruleId: id, jurisdiction: candidate.record.jurisdiction, staffReviewRequired: true, legalStatus });
        }
        const sourceEvidence = inspectRuleSources(candidate.record, candidate.version);
        if (sourceEvidence.status === 'invalid') {
          fail('rule_source_invalid', 'The rule has invalid source or evidence fields.',
            { ruleId: id, jurisdiction: candidate.record.jurisdiction, sourceEvidence });
        }
        if (sourceEvidence.status === 'incomplete') {
          fail('rule_source_incomplete', 'The rule needs its required legal source evidence before it can be evaluated.',
            { ruleId: id, jurisdiction: candidate.record.jurisdiction, sourceEvidence });
        }
        const currentness = assessRuleCurrentness(candidate.record, candidate.version, { asOf, effectiveOn: scope.on });
        if (validRuleDate(currentness.reviewDueOn) && currentness.reviewDueOn <= asOf) {
          fail('rule_review_due', 'The rule’s recorded review deadline has passed. Review its source before using it for a new result.',
            { ruleId: id, jurisdiction: candidate.record.jurisdiction, reviewDueOn: currentness.reviewDueOn });
        }
        if (currentness.status === 'unresolved') {
          fail('rule_source_incomplete', 'The rule’s source review or effective period is unresolved. Review the source before using it.',
            { ruleId: id, jurisdiction: candidate.record.jurisdiction, currentness });
        }
        applicable.push({ candidate, distance, unreviewed: currentness.reviewStatus === 'not_reviewed',
          appSetting: currentness.reviewStatus === 'app_setting' });
      } else if (unresolvedWithdrawals.length) {
        fail('rule_withdrawal_unresolved', 'This rule is marked withdrawn but has no valid withdrawal date. Review its release before proceeding.',
          { ruleId: id, jurisdiction: unresolvedWithdrawals[0].record.jurisdiction });
      } else if (withdrawnCandidates.length) {
        fail('rule_withdrawn', 'This rule was withdrawn for the requested date. Review a replacement source before proceeding.',
          { ruleId: id, jurisdiction: withdrawnCandidates[0].record.jurisdiction,
            withdrawnOn: withdrawnCandidates[0].version.withdrawn_on });
      } else if (expiredCandidates.length) {
        expired ??= expiredCandidates[0];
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
        agency: next.record.agency ?? null, legalBasis: structuredClone(next.version.legal_basis),
        authority: next.record.authority ?? null, ...reviewMark(applicable[index].unreviewed),
        ...settingMark(applicable[index].appSetting) });
      if (!selected) selected = next;
      prior = next;
      index = end;
    }
    if (!selected && expired) {
      fail('rule_expired', `This rule ended on ${expired.version.effective.to}, and no newer version is loaded. Check the current official source before you decide.`,
        { ruleId: id, jurisdiction: expired.record.jurisdiction, through: expired.version.effective.to });
    }
    if (!selected) fail('rule_not_available', 'No active rule covers the requested program, jurisdiction and date.', { ruleId: id });
    return { ...selected, history, legalStatus: legalStatusOn(selected.version, asOf), ...reviewMark(applicable.some(({ unreviewed }) => unreviewed)),
      ...settingMark(applicable.some(({ appSetting }) => appSetting)) };
  }
  /** Why the rules repository retired a rule that has no version left to use, or null when it still has one. */
  function retirementReason(id) {
    const versions = versionsById.get(ruleCode(id).replaceAll('_', '-')) ?? [];
    return versions.length && versions.every(({ status }) => status === 'retired') ? versions.at(-1).change?.reason ?? '' : null;
  }
  const recordsById = new Map(records.map(({ record }) => [`${ruleCode(record.jurisdiction)}\n${ruleCode(record.id).replaceAll('_', '-')}`, record]));
  /**
   * The legal status of a rule by its id alone, for a check that this app copied from the library. `on` is the day the
   * check is for, and `asOf` is the day staff read it. `orderOnDay` is the court order in force on the day the check is
   * for, even when it was lifted later. Null when the library holds no such rule.
   */
  function legalStatus(id, jurisdiction, { on, asOf = on } = {}) {
    const record = recordsById.get(`${ruleCode(jurisdiction)}\n${ruleCode(id).replaceAll('_', '-')}`);
    if (!record) return null;
    const dated = record.versions.filter((version) => validRuleDate(version.effective?.from) && version.effective.from <= on)
      .sort((a, b) => a.effective.from.localeCompare(b.effective.from));
    const version = dated.find((item) => item.status === 'active' && (!item.effective.to || item.effective.to >= on)) ?? dated.at(-1);
    const { stopsAnswer: _stopsToday, ...status } = legalStatusOn(version, asOf);
    const then = legalStatusOn(version, on);
    return { ...status, ...(then.stopsAnswer || then.covers === 'some' ? { orderOnDay: then } : {}) };
  }
  return {
    identity,
    inspect: inspectRule,
    retirementReason,
    legalStatus,
    resolve: resolveRule,
    withReplacements({ programs, jurisdictions, entries, provenance = null }) {
      if (!Array.isArray(programs) || !programs.length || !Array.isArray(jurisdictions)
        || !jurisdictions.length || !Array.isArray(entries)) {
        fail('release_integrity', 'Rule replacements need explicit programs, jurisdictions and records.');
      }
      const programCodes = new Set(programs.map(ruleCode));
      const jurisdictionCodes = new Set(jurisdictions.map(ruleCode));
      if (programCodes.has('') || jurisdictionCodes.has('') || entries.some(({ record }) =>
        !programCodes.has(ruleCode(record?.program)) || !jurisdictionCodes.has(ruleCode(record?.jurisdiction)))) {
        fail('release_integrity', 'A replacement rule falls outside its declared program or jurisdiction scope.');
      }
      const retained = records.filter(({ record }) =>
        !programCodes.has(ruleCode(record.program)) || !jurisdictionCodes.has(ruleCode(record.jurisdiction)));
      const replaced = [...retained, ...entries];
      const nextIdentity = {
        ...identity,
        recordCount: replaced.length,
        versionCount: replaced.reduce((count, { record }) => count + record.versions.length, 0),
        ...(provenance ? { databaseProvenance: structuredClone(provenance) } : {}),
      };
      return createSharedRuleRelease(replaced, nextIdentity, jurisdictionTree);
    },
    jurisdictionName: (id) => jurisdictionTree.name(id),
    jurisdictionChain: (id) => jurisdictionTree.chain(id),
    isJurisdictionWithin: (descendant, ancestor) => jurisdictionTree.isWithin(descendant, ancestor),
    list({
      program,
      jurisdiction,
      renewalPathway,
      offset = 0,
      limit = 50,
      includeCitations = true,
      includeOrigins = true,
    } = {}) {
      const filtered = records.filter(({ record }) => (!program || ruleCode(record.program) === ruleCode(program))
        && (!jurisdiction || ruleCode(record.jurisdiction) === ruleCode(jurisdiction))
        && (!renewalPathway || record.renewalApplicability?.pathway === renewalPathway));
      return { release: structuredClone(identity), total: filtered.length, offset,
        records: filtered.slice(offset, offset + limit).map(({ record, source }) => {
          const sourceChecks = record.versions.map((version) => inspectRuleSources(record, version));
          return {
            id: record.id, title: record.title, program: record.program, jurisdiction: record.jurisdiction,
            kind: record.kind, unit: record.unit, period: record.period, versions: record.versions.length, source,
            agency: record.agency ?? null, authority: record.authority ?? null,
            ...(includeOrigins ? { origins: structuredClone(record.origin ?? []) } : {}),
            ...(includeCitations ? { citations: [...new Map(record.versions.flatMap((version) => (version.legal_basis ?? [])
              .map((basis) => ({
                citation: basis.citation,
                url: basis.url ?? null,
                locator: basis.locator ?? null,
                role: basis.role,
              })))
              .map((basis) => [`${basis.citation}\n${basis.url ?? ''}\n${basis.locator ?? ''}\n${basis.role}`, basis])).values()] } : {}),
            sourceStatus: sourceChecks.every((check) => check.status === 'valid') ? 'valid' : 'incomplete',
            sourceRoles: [...new Set(sourceChecks.flatMap((check) => check.sourceRoles))].sort(),
            incompleteSourceVersions: sourceChecks.filter((check) => check.status !== 'valid').length,
            unreviewedVersions: sourceChecks.filter((check) => check.missingReviewEvidence).length,
            ...reviewMark(sourceChecks.some((check) => check.missingReviewEvidence)),
            ...settingMark(sourceChecks.some((check) => check.appSetting)),
            ...(record.renewalApplicability ? {
              renewalApplicability: structuredClone(record.renewalApplicability),
              inputs: structuredClone(record.inputs ?? []),
            } : {}),
          };
        }) };
    },
    currentness({
      asOf = new Date().toISOString().slice(0, 10),
      program,
      jurisdiction,
      status,
      search = '',
      offset = 0,
      limit = 40,
    } = {}) {
      if (!validRuleDate(asOf) || !Number.isSafeInteger(offset) || offset < 0
        || !Number.isSafeInteger(limit) || limit < 1 || limit > 100
        || typeof search !== 'string' || search.length > 200
        || status && !RULE_CURRENTNESS_STATES.includes(status) && status !== 'all') {
        fail('invalid_currentness_filter', 'Use a valid date, status, search and bounded pagination.');
      }
      const versionRows = records.flatMap(({ record, source }) => record.versions.map((version, versionIndex) => ({
        record, source, version, versionIndex,
      }))).filter(({ record }) => (!program || ruleCode(record.program) === ruleCode(program))
        && (!jurisdiction || ruleCode(record.jurisdiction) === ruleCode(jurisdiction)));
      const relevantByRule = new Map();
      for (const row of versionRows) {
        const key = `${ruleCode(row.record.program)}\n${ruleCode(row.record.jurisdiction)}\n${ruleCode(row.record.id)}`;
        if (!relevantByRule.has(key)) relevantByRule.set(key, []);
        relevantByRule.get(key).push(row);
      }
      const conflicts = new Set();
      for (const rows of relevantByRule.values()) {
        const applicable = rows.filter(({ version }) => (version.status === 'active'
          || version.status === 'withdrawn' && validRuleDate(version.withdrawn_on) && asOf < version.withdrawn_on)
          && validRuleDate(version.effective?.from) && version.effective.from <= asOf
          && (!version.effective.to || validRuleDate(version.effective.to) && version.effective.to >= asOf));
        if (applicable.length > 1) applicable.forEach((row) => conflicts.add(row));
        for (let left = 0; left < applicable.length; left++) {
          for (let right = left + 1; right < applicable.length; right++) {
            if (effectivePeriodsOverlap(applicable[left].version, applicable[right].version)) {
              conflicts.add(applicable[left]);
              conflicts.add(applicable[right]);
            }
          }
        }
      }
      const assessed = versionRows.map((row) => ({
        ...row,
        currentness: assessRuleCurrentness(row.record, row.version, { asOf, conflicting: conflicts.has(row) }),
      }));
      const tally = new Map(RULE_CURRENTNESS_STATES.map((key) => [key, 0]));
      for (const row of assessed) tally.set(row.currentness.status, tally.get(row.currentness.status) + 1);
      const counts = Object.fromEntries(tally);
      const needle = search.trim().toLowerCase();
      const filtered = assessed.filter(({ record, version, currentness }) =>
        (!status || status === 'all' || currentness.status === status)
        && (!needle || [record.id, record.title, record.program, record.jurisdiction, record.agency,
          ...(version.legal_basis ?? []).map((source) => source.citation)].some((value) =>
          typeof value === 'string' && value.toLowerCase().includes(needle))));
      return {
        release: structuredClone(identity),
        asOf,
        total: filtered.length,
        counts,
        offset,
        limit,
        records: filtered.slice(offset, offset + limit).map(({ record, source, version, currentness }) => ({
          id: record.id,
          title: record.title,
          program: record.program,
          jurisdiction: record.jurisdiction,
          kind: record.kind,
          unit: record.unit,
          period: record.period,
          status: currentness.status,
          effectiveStatus: currentness.effectiveStatus,
          reviewStatus: currentness.reviewStatus,
          conflicting: currentness.conflicting,
          // Marked whatever the status is, so an expired or future row says it too.
          ...reviewMark(currentness.sourceEvidence.missingReviewEvidence),
          ...settingMark(currentness.sourceEvidence.appSetting),
          effective: structuredClone(version.effective ?? null),
          value: structuredClone(version.value ?? null),
          logic: structuredClone(version.logic ?? null),
          unsettled: unsettledFields(record, version),
          legalStatus: legalStatusOn(version, asOf),
          evidence: {
            tier: version.evidence?.tier ?? null,
            verifiedAt: currentness.verifiedAt,
            verifiedBy: currentness.verifiedBy,
            reviewDueOn: currentness.reviewDueOn,
            sourceEvidenceStatus: currentness.sourceEvidenceStatus,
            missingReviewEvidence: currentness.sourceEvidence.missingReviewEvidence,
          },
          controllingSources: structuredClone(version.legal_basis ?? []),
          agency: record.agency ?? null,
          authority: structuredClone(record.authority ?? null),
          source: structuredClone(source),
          ...(version.status === 'withdrawn' ? { withdrawnOn: version.withdrawn_on ?? null } : {}),
        })),
      };
    },
  };
}

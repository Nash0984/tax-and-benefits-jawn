import { evidenceHash } from './partnerEvaluationSnapshot.js';
import {
  assessProgramReferenceCurrentness, programReferenceSelector, validateProgramReferences, validPolicyDate, withoutReplaced,
} from './programReferencePolicy.js';
import { isUsableCurrentness } from './shared/currentness.js';

export const referenceScopeKey = (program, selector) => JSON.stringify(programReferenceSelector(program, selector));
export const scopeForReference = (row) => referenceScopeKey(row.program, row);

export const PROGRAM_REFERENCE_RELEASE_SCHEMA = `
CREATE TABLE IF NOT EXISTS program_reference_releases (
  sequence INTEGER PRIMARY KEY, namespace TEXT NOT NULL, scope TEXT NOT NULL,
  release_id TEXT NOT NULL UNIQUE, payload TEXT NOT NULL CHECK(json_valid(payload)), content_hash TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS program_reference_release_scope
  ON program_reference_releases(namespace, scope, sequence DESC);
`;

export function createProgramReferenceReleaseJournal(db, namespace) {
  const latest = db.prepare(`SELECT scope, release_id, payload, content_hash FROM program_reference_releases
    WHERE namespace=? AND scope=? ORDER BY sequence DESC LIMIT 1`);
  const inventory = db.prepare(`SELECT scope, release_id, payload, content_hash FROM program_reference_releases
    WHERE namespace=? AND sequence IN (
      SELECT max(sequence) FROM program_reference_releases WHERE namespace=? GROUP BY scope
    ) ORDER BY scope`);
  const insert = db.prepare(`INSERT INTO program_reference_releases(namespace,scope,release_id,payload,content_hash)
    VALUES (?,?,?,?,?)`);
  function unpack(row) {
    if (!row) return null;
    const content = JSON.parse(row.payload);
    if (content.scope !== row.scope || content.id !== row.release_id || evidenceHash(content) !== row.content_hash) {
      throw new TypeError('Program reference release integrity check failed.');
    }
    validateProgramReferences(content.records);
    if (content.records.some((record) => scopeForReference(record) !== row.scope)) {
      throw new TypeError('Program reference release contains a record in the wrong scope.');
    }
    return content;
  }
  return {
    db,
    read: (scope) => unpack(latest.get(namespace, scope)),
    list: () => inventory.all(namespace, namespace).map(unpack),
    record(release) {
      insert.run(namespace, release.scope, release.id, JSON.stringify(release), evidenceHash(release));
    },
  };
}

// A local publication replaces only its own selector. It never falls back to a
// shared row on a date it intentionally left uncovered.
export function withProgramReferenceReleases(base, journal, { clock = () => new Date() } = {}) {
  if (!base?.reviewedReferences || !journal) return base;
  function latestReleases() {
    return journal.list();
  }
  function reviewedReferences() {
    const replacements = new Map(latestReleases().map(({ scope, records }) => [scope, records]));
    return [...base.reviewedReferences().filter((row) => !replacements.has(scopeForReference(row))),
      ...[...replacements.values()].flat()];
  }
  async function currentnessRecords({ asOf = clock().toISOString().slice(0, 10) } = {}) {
    if (!validPolicyDate(asOf)) throw new TypeError('Choose a valid program reference currentness date.');
    const releases = latestReleases();
    const replacedScopes = new Set(releases.map(({ scope }) => scope));
    const baseRows = (await base.currentnessRecords({ asOf }))
      .filter(({ reference }) => !replacedScopes.has(scopeForReference(reference)));
    const releaseRows = releases.flatMap(({ records }) => records.map((reference) => ({ reference, currentness: null })));
    const rows = [...baseRows, ...releaseRows];
    const matchesAtDate = rows.filter(({ reference }) => reference.from <= asOf && asOf <= reference.through);
    const byScope = Map.groupBy(matchesAtDate.map(({ reference }) => reference), scopeForReference);
    return rows.map(({ reference, currentness }) => {
      const covering = byScope.get(scopeForReference(reference)) ?? [];
      const inForce = withoutReplaced(covering);
      const replaced = covering.includes(reference) && !inForce.includes(reference);
      const conflicting = inForce.length > 1 && inForce.includes(reference);
      return {
        reference,
        currentness: currentness ?? assessProgramReferenceCurrentness(reference, {
          asOf, conflicting, ...(replaced ? { status: 'retired' } : {}),
        }),
      };
    });
  }
  function resolve(program, selector, date) {
    if (!validPolicyDate(date)) return { status: 'invalid_date' };
    let release;
    try {
      release = journal.read(referenceScopeKey(program, selector));
    } catch {
      return { status: 'invalid_reference' };
    }
    if (!release) return base.resolve(program, selector, date);
    if (!release.records.length) return { status: 'missing_reference' };
    const matches = withoutReplaced(release.records.filter((row) => row.from <= date && date <= row.through));
    if (matches.length > 1) return { status: 'ambiguous' };
    if (!matches.length) return { status: 'outside_period' };
    const reference = { ...matches[0], contentHash: evidenceHash(matches[0]) };
    const currentness = assessProgramReferenceCurrentness(reference, {
      asOf: clock().toISOString().slice(0, 10),
      effectiveOn: date,
    });
    return isUsableCurrentness(currentness.status)
      ? { status: 'available', reference, currentness }
      : { status: currentness.status, reference, currentness };
  }
  return { ...base, reviewedReferences, currentnessRecords, resolve };
}

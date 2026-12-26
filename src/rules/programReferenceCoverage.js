import { STATE_CODES } from '../eligibility/agencyProfile.js';
import { REVIEWED_PORTFOLIO_WORKFLOWS, referenceApplicability } from './portfolioReferenceWorkflows.js';
import { programReferenceSelector, validateProgramReferences, validPolicyDate, withoutReplaced } from './programReferencePolicy.js';

const dayMs = 86_400_000;
const day = (date) => Date.parse(date) / dayMs;
const date = (value) => new Date(value * dayMs).toISOString().slice(0, 10);
const scopeOf = ({ program, key, layer, jurisdiction, basis }) => ({ program, key, layer, jurisdiction, basis });
const scopeKey = (row) => JSON.stringify(programReferenceSelector(row.program, row));
const rangeKey = (row) => JSON.stringify([scopeKey(row), row.from, row.through]);

function workflowUses() {
  const byScope = new Map();
  for (const { referenceWorkflow: workflow } of REVIEWED_PORTFOLIO_WORKFLOWS) {
    for (const state of [null, ...STATE_CODES]) {
      for (const selector of referenceApplicability(workflow, state) ?? []) {
        const key = scopeKey({ program: workflow.program, ...selector });
        if (!byScope.has(key)) byScope.set(key, new Set());
        byScope.get(key).add(workflow.title);
      }
    }
  }
  return byScope;
}

function groupByScope(records) {
  const groups = new Map();
  for (const row of records) {
    const key = scopeKey(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({
      id: row.id, start: day(row.from), end: day(row.through) + 1, untilReplaced: row.untilReplaced,
    });
  }
  return groups;
}

function envelope(rows) {
  if (!rows.length) return null;
  return {
    start: Math.min(...rows.map(({ start }) => start)),
    end: Math.max(...rows.map(({ end }) => end)),
  };
}

const inclusive = ({ start, end }) => ({ from: date(start), through: date(end - 1) });
const includes = (range, point) => range !== null && range.start <= point && point < range.end;
const idsAt = (rows, point) => withoutReplaced(rows.filter((row) => includes(row, point))).map(({ id }) => id).sort();
const unionIds = (left, right) => [...new Set([...left, ...right])].sort();

function changesForScope(prior, proposed, before, after) {
  // Compare only where a match can change. The day after an inclusive end
  // starts the next segment, so adjacent records do not overlap or leave a gap.
  const points = [...new Set([...prior, ...proposed].flatMap(({ start, end }) => [start, end]))]
    .sort((a, b) => a - b);
  const changes = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index];
    const end = points[index + 1];
    const priorReferenceIds = idsAt(prior, start);
    const proposedReferenceIds = idsAt(proposed, start);
    let kind;
    if (proposedReferenceIds.length === 0
      && (priorReferenceIds.length > 0 || (includes(after, start) && !includes(before, start)))) {
      kind = 'gap';
    } else if (proposedReferenceIds.length > 1
      && proposedReferenceIds.some((id) => !priorReferenceIds.includes(id))) {
      kind = 'overlap';
    } else continue;

    const previous = changes.at(-1);
    if (previous?.kind === kind && previous.end === start
      && previous.proposedReferenceIds.join() === proposedReferenceIds.join()) {
      previous.end = end;
      previous.priorReferenceIds = unionIds(previous.priorReferenceIds, priorReferenceIds);
    } else {
      changes.push({ kind, start, end, priorReferenceIds, proposedReferenceIds });
    }
  }
  return changes.map(({ start, end, ...change }) => ({ ...change, ...inclusive({ start, end }) }));
}

function exclusionsById(exclusions) {
  if (!Array.isArray(exclusions)) throw new TypeError('Expected a list of program reference coverage exclusions.');
  const byId = new Map();
  for (const entry of exclusions) {
    const { id, program, key, layer, jurisdiction, basis, from, through, reason, ...unknown } = entry ?? {};
    const fields = [id, program, key, layer, jurisdiction, basis, reason];
    if (fields.some((value) => typeof value !== 'string' || !value.trim())
      || !validPolicyDate(from) || !validPolicyDate(through) || from > through || Object.keys(unknown).length) {
      throw new TypeError(`Invalid program reference coverage exclusion: ${id ?? '(missing ID)'}.`);
    }
    if (byId.has(id)) throw new TypeError(`Duplicate program reference coverage exclusion ID: ${id}.`);
    byId.set(id, { id, program, key, layer, jurisdiction, basis, from, through, reason });
  }
  return byId;
}

function newlyReviewedExclusions(prior, proposed) {
  const previous = exclusionsById(prior);
  const added = new Map();
  for (const [id, entry] of exclusionsById(proposed)) {
    if (previous.has(id)) {
      if (JSON.stringify(entry) !== JSON.stringify(previous.get(id))) {
        throw new TypeError(`Coverage exclusion ${id} changed without a new review ID.`);
      }
      previous.delete(id);
      continue;
    }
    const key = rangeKey(entry);
    if (added.has(key)) throw new TypeError(`Multiple new exclusions cover the same dates: ${id}.`);
    added.set(key, entry);
  }
  if (previous.size) throw new TypeError(`Keep prior coverage reviews in the record: ${[...previous.keys()].join(', ')}.`);
  return added;
}

export function compareProgramReferenceCoverage({
  prior, proposed, priorExclusions = [], proposedExclusions = [],
}) {
  validateProgramReferences(prior);
  validateProgramReferences(proposed);
  const oldRows = groupByScope(prior);
  const newRows = groupByScope(proposed);
  const scopes = new Map([...prior, ...proposed].map((row) => [scopeKey(row), scopeOf(row)]));
  const workflows = workflowUses();
  const exclusions = newlyReviewedExclusions(priorExclusions, proposedExclusions);
  const coverage = [];
  const findings = [];
  for (const key of [...scopes.keys()].sort()) {
    const scope = scopes.get(key);
    const beforeRows = oldRows.get(key) ?? [];
    const afterRows = newRows.get(key) ?? [];
    const before = envelope(beforeRows);
    const after = envelope(afterRows);
    const workflowsUsingSelector = [...(workflows.get(key) ?? [])].sort();
    coverage.push({ scope, priorWindow: before && inclusive(before), proposedWindow: after && inclusive(after),
      workflowsUsingSelector });
    for (const change of changesForScope(beforeRows, afterRows, before, after)) {
      const exclusionKey = rangeKey({ ...scope, ...change });
      const exclusion = change.kind === 'gap' ? exclusions.get(exclusionKey) : undefined;
      if (exclusion) exclusions.delete(exclusionKey);
      findings.push({ scope, workflowsUsingSelector, ...change,
        ...(exclusion ? { disposition: 'deliberately_bounded', review: { id: exclusion.id, reason: exclusion.reason } }
          : { disposition: 'needs_review' }),
      });
    }
  }
  const unmatchedExclusions = [...exclusions.values()];
  return { ok: !unmatchedExclusions.length && findings.every(({ disposition }) => disposition !== 'needs_review'),
    findings, unmatchedExclusions, coverage };
}

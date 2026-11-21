import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { openDatabase } from '../src/database/openDatabase.js';
import { programReferenceSuggestions } from '../src/rules/programReferenceSuggestions.js';

const gap = { program: 'LIFELINE', key: 'income-authority', layer: 'federal', jurisdiction: 'US',
  basis: 'federal-poverty-percent', policyDate: '2026-11-21' };

test('repeat coverage reports share one queue slot without collapsing any other scope or a correction', (t) => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  let time = Date.parse('2026-11-21T10:00:00Z');
  const clock = () => new Date(time++);
  const queue = programReferenceSuggestions({ db, agencyId: 'agency-a', clock });
  const otherQueue = programReferenceSuggestions({ db, agencyId: 'agency-b', clock });
  const actor = 'staff:reporter';
  const distinctGaps = [
    { ...gap, program: 'ANOTHER_PROGRAM' },
    { ...gap, key: 'other-parameter' },
    { ...gap, layer: 'state' },
    { ...gap, jurisdiction: 'PA' },
    { ...gap, basis: 'other-basis' },
    { ...gap, policyDate: '2026-11-22' },
  ];
  for (const coverageGap of distinctGaps) queue.reportCoverageGap({ coverageGap, actor });
  const correction = queue.submit({ reference: { id: 'synthetic-table', contentHash: 'test-hash' },
    sourceCitation: 'Reviewed source section 1', suggestion: 'Recheck the current date range.', actor });
  const other = otherQueue.reportCoverageGap({ coverageGap: gap, actor });
  let latest;
  for (let i = 0; i < 55; i++) latest = queue.reportCoverageGap({ coverageGap: gap, actor });

  const [group, ...remainder] = queue.list();
  assert.deepEqual(group, { id: group.id, submittedAt: latest.submittedAt, reportCount: 55, coverageGap: gap });
  assert.deepEqual(remainder.map(({ coverageGap }) => coverageGap), [undefined, ...distinctGaps.toReversed()]);
  assert.equal(remainder[0].id, correction.id);
  assert.deepEqual(otherQueue.list(), [{ ...other, reportCount: 1, coverageGap: gap }]);

  assert.equal(queue.review(group.id, 'staff:reviewer', 55).reportCount, 55);
  assert.deepEqual(queue.list(), remainder);
  assert.deepEqual(otherQueue.list(), [{ ...other, reportCount: 1, coverageGap: gap }]);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM program_reference_coverage_gap_reports WHERE reviewed_at IS NOT NULL').get().count, 55);
  assert.equal(verifyAuditLog(db).ok, true);
});

test('a failed audit write rolls back acknowledgment of the entire coverage group', (t) => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  let time = Date.parse('2026-11-21T10:00:00Z');
  const queue = programReferenceSuggestions({ db, agencyId: 'agency-a', clock: () => new Date(time++) });
  queue.reportCoverageGap({ coverageGap: gap, actor: 'staff:one' });
  queue.reportCoverageGap({ coverageGap: gap, actor: 'staff:two' });
  const [group] = queue.list();
  db.exec(`CREATE TEMP TRIGGER fail_second_review_audit BEFORE INSERT ON audit_log
    WHEN NEW.event = 'program.reference_coverage_gap_reviewed'
      AND EXISTS (SELECT 1 FROM audit_log WHERE event = NEW.event)
    BEGIN SELECT RAISE(ABORT, 'synthetic audit failure'); END;`);
  assert.throws(() => queue.review(group.id, 'staff:reviewer', 2), /synthetic audit failure/);
  assert.deepEqual(queue.list(), [group]);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM audit_log').get().count, 2);
  assert.equal(verifyAuditLog(db).ok, true);
});

test('shared correction groups require the same originating agency and exact version, with individual review', (t) => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const queue = programReferenceSuggestions({ db, agencyId: 'shared', shared: true, clock: () => new Date('2026-11-21T10:00:00Z') });
  const submit = (actor, contentHash = 'test-hash') => queue.submit({ reference: { id: 'synthetic-table', contentHash },
    sourceCitation: 'Reviewed source section 2', suggestion: 'Check this distinct policy concern.', actor }).id;
  const first = submit('agency:agency-a:staff:one');
  const second = submit('agency:agency-a:staff:two');
  const otherVersion = submit('agency:agency-a:staff:one', 'different-hash');
  const otherAgency = submit('agency:agency-b:staff:one');
  const unknownAgency = submit('staff:unclear-origin');
  const byId = new Map(queue.list().map((item) => [item.id, item]));
  const group = (id) => byId.get(id).correctionGroupKey;
  assert.match(group(first), /^[a-f0-9]{64}$/);
  assert.equal(group(first), group(second));
  assert.notEqual(group(first), group(otherVersion));
  assert.notEqual(group(first), group(otherAgency));
  assert.equal(group(unknownAgency), null);
  assert.ok([...byId.values()].every((item) => !Object.hasOwn(item, 'staffId') && !Object.hasOwn(item, 'agencyId')));
  queue.review(first, 'platform:reviewer');
  assert.deepEqual(new Set(queue.list().map(({ id }) => id)), new Set([second, otherVersion, otherAgency, unknownAgency]));
  assert.equal(verifyAuditLog(db).ok, true);
});

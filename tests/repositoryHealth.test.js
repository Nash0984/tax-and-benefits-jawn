import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspectRepository, parseStatus, hasHygieneFailures } from '../scripts/repository/health.js';

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'repository-health-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, stdio: 'pipe' });
  git('init', '-b', 'main');
  git('config', 'user.name', 'Synthetic Test');
  git('config', 'user.email', 'synthetic@example.invalid');
  mkdirSync(join(cwd, 'config'));
  writeFileSync(join(cwd, 'config/repository.json'), JSON.stringify({
    entryPoints: { contributors: 'CONTRIBUTING.md' }, directories: { config: 'Configuration' },
  }));
  writeFileSync(join(cwd, 'CONTRIBUTING.md'), '# Synthetic fixture\n');
  git('add', '.');
  git('commit', '-m', 'Initialize synthetic fixture');
  return { cwd, git };
}

test('porcelain parser preserves unusual filenames and rename origins', () => {
  assert.deepEqual(parseStatus('?? file with\nnewline \0R  new name\0old name\0'), [
    { status: '??', path: 'file with\nnewline ' },
    { status: 'R ', path: 'new name', originalPath: 'old name' },
  ]);
});

test('clean state reports missing upstream honestly', t => {
  const { cwd } = fixture(t);
  const report = inspectRepository(cwd);
  assert.equal(report.workingTree.clean, true);
  assert.deepEqual(report.upstream, {
    name: null, ahead: null, behind: null, freshness: 'local-tracking-ref-only',
  });
  assert.equal(hasHygieneFailures(report), false);
});

test('untracked paths and staged whitespace fail the hygiene check', t => {
  const { cwd, git } = fixture(t);
  writeFileSync(join(cwd, 'new file.txt'), 'synthetic\n');
  writeFileSync(join(cwd, 'CONTRIBUTING.md'), '# Synthetic fixture  \n');
  git('add', 'CONTRIBUTING.md');
  const report = inspectRepository(cwd);
  assert.equal(report.workingTree.changes.length, 2);
  assert.equal(report.checks.whitespaceClean, false);
  assert.equal(hasHygieneFailures(report), true);
});

test('tracked ignored files and missing entry points are visible', t => {
  const { cwd } = fixture(t);
  writeFileSync(join(cwd, '.gitignore'), '/CONTRIBUTING.md\n');
  assert.deepEqual(inspectRepository(cwd).checks.ignoredTracked, ['CONTRIBUTING.md']);
  rmSync(join(cwd, 'CONTRIBUTING.md'));
  assert.deepEqual(inspectRepository(cwd).checks.missingPaths, ['CONTRIBUTING.md']);
});

test('non-hidden directory names use lowercase kebab-case', t => {
  const { cwd, git } = fixture(t);
  mkdirSync(join(cwd, 'BadName'));
  writeFileSync(join(cwd, 'BadName/file.txt'), 'synthetic\n');
  git('add', '.');
  git('commit', '-m', 'Add nonstandard directory');
  const report = inspectRepository(cwd);
  assert.deepEqual(report.checks.directoryNames, ['BadName']);
  assert.equal(hasHygieneFailures(report), true);
});

test('detached HEAD and pending operations are explicit', t => {
  const { cwd, git } = fixture(t);
  git('checkout', '--detach');
  writeFileSync(join(cwd, '.git/CHERRY_PICK_HEAD'), 'synthetic-fixture\n');
  const report = inspectRepository(cwd);
  assert.equal(report.branch, null);
  assert.deepEqual(report.checks.operations, ['CHERRY_PICK_HEAD']);
  assert.equal(hasHygieneFailures(report), true);
});

test('upstream ahead count does not falsely report synchronization', t => {
  const { cwd, git } = fixture(t);
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('config', 'remote.origin.url', 'https://example.invalid/synthetic.git');
  git('config', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*');
  git('config', 'branch.main.remote', 'origin');
  git('config', 'branch.main.merge', 'refs/heads/main');
  writeFileSync(join(cwd, 'second.txt'), 'synthetic\n');
  git('add', '.');
  git('commit', '-m', 'Add synthetic change');
  const report = inspectRepository(cwd);
  assert.equal(report.upstream.ahead, 1);
  assert.equal(report.upstream.behind, 0);
  assert.equal(JSON.stringify(report).includes('example.invalid'), false);
});

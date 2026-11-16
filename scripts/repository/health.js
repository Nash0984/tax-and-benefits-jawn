import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function git(cwd, ...args) {
  return execFileSync('git', args, {
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 30_000, maxBuffer: 16 * 1024 * 1024,
  }).trimEnd();
}

export function parseStatus(raw) {
  const records = raw.split('\0').filter(Boolean);
  const changes = [];
  for (let i = 0; i < records.length; i += 1) {
    const record = records[i];
    const status = record.slice(0, 2);
    const change = { status, path: record.slice(3) };
    if (/[RC]/.test(status)) change.originalPath = records[++i];
    changes.push(change);
  }
  return changes;
}

export function inspectRepository(cwd) {
  const root = git(cwd, 'rev-parse', '--show-toplevel');
  const gitDir = git(root, 'rev-parse', '--absolute-git-dir');
  const changes = parseStatus(git(root, 'status', '--porcelain=v1', '-z', '--untracked-files=all'));
  const trackedPaths = git(root, 'ls-files', '-z').split('\0').filter(Boolean);
  const directoryNames = [...new Set(trackedPaths.flatMap(path => path.split('/').slice(0, -1)))]
    .filter(name => !name.startsWith('.') && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name))
    .sort();
  let upstream = null;
  let ahead = null;
  let behind = null;
  try {
    upstream = git(root, 'rev-parse', '--abbrev-ref', '@{upstream}');
    [ahead, behind] = git(root, 'rev-list', '--left-right', '--count', 'HEAD...@{upstream}')
      .split(/\s+/).map(Number);
  } catch { /* An unconfigured upstream is reported, not treated as synchronized. */ }
  const operations = ['MERGE_HEAD', 'rebase-merge', 'rebase-apply', 'CHERRY_PICK_HEAD', 'REVERT_HEAD']
    .filter(name => existsSync(resolve(gitDir, name)));
  const ignoredTracked = git(root, 'ls-files', '-ci', '--exclude-standard', '-z')
    .split('\0').filter(Boolean);
  let whitespaceClean = true;
  try {
    git(root, 'diff', '--check');
    git(root, 'diff', '--cached', '--check');
  } catch { whitespaceClean = false; }
  const layout = JSON.parse(readFileSync(resolve(root, 'config/repository.json'), 'utf8'));
  const missingPaths = [...Object.values(layout.entryPoints), ...Object.keys(layout.directories)]
    .filter(path => !existsSync(resolve(root, path)));
  return {
    schemaVersion: 1,
    head: git(root, 'rev-parse', 'HEAD'),
    branch: git(root, 'branch', '--show-current') || null,
    upstream: { name: upstream, ahead, behind, freshness: 'local-tracking-ref-only' },
    workingTree: { clean: changes.length === 0, changes },
    checks: { operations, ignoredTracked, whitespaceClean, missingPaths, directoryNames },
    limitations: [
      'Read-only local snapshot; does not fetch, push, change files or inspect secret values.',
      'Repository hygiene does not establish application correctness, security or release readiness.',
    ],
  };
}

export function hasHygieneFailures(report) {
  return !report.workingTree.clean || !report.checks.whitespaceClean
    || report.checks.operations.length > 0 || report.checks.ignoredTracked.length > 0
    || report.checks.missingPaths.length > 0 || report.checks.directoryNames.length > 0;
}

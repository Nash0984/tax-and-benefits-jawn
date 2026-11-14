import { inspectRepository, hasHygieneFailures } from './repository/health.js';

const flags = process.argv.slice(2);
if (flags.some(flag => !['--json', '--check'].includes(flag))) {
  console.error('Usage: node scripts/repository-status.js [--json] [--check]');
  process.exitCode = 2;
} else {
  try {
    const report = inspectRepository(process.cwd());
    if (flags.includes('--json')) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`Repository: ${report.branch ?? 'detached HEAD'} @ ${report.head.slice(0, 12)}`);
      console.log(`Working tree: ${report.workingTree.clean ? 'clean' : 'has changes'}`);
      console.log(`Upstream: ${report.upstream.name ?? 'not configured'}; ahead=${report.upstream.ahead ?? 'unknown'}; behind=${report.upstream.behind ?? 'unknown'} (local reference, not a fresh remote check)`);
      console.log(`Hygiene: ${hasHygieneFailures(report) ? 'attention required' : 'pass'}`);
      for (const change of report.workingTree.changes) {
        console.log(`  ${change.status} ${JSON.stringify(change.path)}`);
      }
      console.log(JSON.stringify(report.checks, null, 2));
    }
    if (flags.includes('--check') && hasHygieneFailures(report)) process.exitCode = 1;
  } catch {
    console.error('Repository inspection failed. Run from this repository with Git installed and config/repository.json available.');
    process.exitCode = 2;
  }
}

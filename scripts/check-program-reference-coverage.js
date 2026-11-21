import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { compareProgramReferenceCoverage } from '../src/rules/programReferenceCoverage.js';
import { PROGRAM_REFERENCES } from '../src/rules/programReferenceData.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const exclusionsPath = 'config/program-reference-coverage-exclusions.json';

function readExclusions(directory, allowMissing = false) {
  try {
    return JSON.parse(readFileSync(join(directory, exclusionsPath), 'utf8'));
  } catch (error) {
    if (allowMissing && error.code === 'ENOENT') return [];
    throw error;
  }
}

function printReport({ ok, coverage, findings, unmatchedExclusions }) {
  const dates = (window) => window ? `${window.from} through ${window.through}` : 'no reviewed rows';
  const selector = ({ program, key, layer, jurisdiction, basis }) => `${program} / ${key} / ${layer} / ${jurisdiction} / ${basis}`;
  for (const { scope, priorWindow, proposedWindow } of coverage) {
    console.log(`${selector(scope)}: ${dates(priorWindow)} → ${dates(proposedWindow)}`);
  }
  for (const finding of findings) {
    const { kind, scope, disposition, review, priorReferenceIds, proposedReferenceIds, workflowsUsingSelector } = finding;
    console.log(`${disposition === 'deliberately_bounded' ? 'Deliberately bounded' : 'Needs review'}: `
      + `new ${kind}, ${selector(scope)}, ${dates(finding)}.`);
    console.log(`  Prior versions: ${priorReferenceIds.join(', ') || 'none'}; proposed versions: ${proposedReferenceIds.join(', ') || 'none'}.`);
    if (workflowsUsingSelector.length) console.log(`  Workflows using this selector: ${workflowsUsingSelector.join('; ')}.`);
    if (review) console.log(`  Review ${review.id}: ${review.reason}`);
  }
  for (const entry of unmatchedExclusions) {
    console.log(`Needs review: exclusion ${entry.id} does not match a new gap, ${selector(entry)}, ${dates(entry)}.`);
  }
  console.log(ok ? 'Program reference coverage check passed.' : 'Program reference coverage check failed.');
}

try {
  const [baselinePath, format, ...extra] = process.argv.slice(2);
  if (!baselinePath || baselinePath.startsWith('-') || (format && format !== '--json') || extra.length) {
    throw new Error('Usage: npm run references:check -- <prior-release-checkout> [--json]');
  }
  const baseline = realpathSync(baselinePath);
  if (baseline === realpathSync(root)) throw new Error('Use a separate checkout of the prior reviewed release.');
  const { PROGRAM_REFERENCES: prior } = await import(pathToFileURL(join(baseline, 'src/rules/programReferenceData.js')).href);
  const report = compareProgramReferenceCoverage({
    prior,
    proposed: PROGRAM_REFERENCES,
    priorExclusions: readExclusions(baseline, true),
    proposedExclusions: readExclusions(root),
  });
  if (format === '--json') console.log(JSON.stringify(report, null, 2));
  else printReport(report);
  if (!report.ok) process.exitCode = 1;
} catch (error) {
  console.error(`Cannot check program reference coverage: ${error.message}`);
  process.exitCode = 2;
}

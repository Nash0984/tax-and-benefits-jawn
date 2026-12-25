import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { resolve, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseJurisdictionTree } from '../src/rules/shared/jurisdictionTree.js';

// Source transfer only. The application never invokes Git or downloads policy.
// With --replace, the installed release is replaced. Records that exist only in this
// application are kept, and the installed jurisdiction hierarchy is kept unchanged.
const replace = process.argv[2] === '--replace';
const [source, revision, jurisdictionSource, jurisdictionRevision] = process.argv.slice(replace ? 3 : 2);
if (!source || !/^[a-f0-9]{40}$/.test(revision ?? '') || (!replace
  && (!jurisdictionSource || !/^[a-f0-9]{40}$/.test(jurisdictionRevision ?? '')))) {
  throw new Error('Usage: node scripts/import-shared-rules.js RULES_SOURCE FULL_COMMIT JURISDICTION_SOURCE FULL_COMMIT\n'
    + '   or: node scripts/import-shared-rules.js --replace RULES_SOURCE FULL_COMMIT');
}
function assertCheckout(root, expectedRepositories, expectedRevision) {
  const accepted = [].concat(expectedRepositories);
  const origin = execFileSync('git', ['-C', root, 'config', '--get', 'remote.origin.url'], { encoding: 'utf8' }).trim();
  const repository = /(?:github\.com[:/])([^/]+\/[^/]+?)(?:\.git)?$/.exec(origin)?.[1];
  if (!accepted.some((name) => name.toLowerCase() === repository?.toLowerCase())
    || execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() !== expectedRevision
    || execFileSync('git', ['-C', root, 'status', '--porcelain'], { encoding: 'utf8' }).trim()) {
    throw new Error(`Import requires an unchanged ${accepted[0]} checkout of the exact pinned revision.`);
  }
}
const root = resolve(source);
// The rules repository was renamed from benefit-and-tax-rules; a clone made before the rename keeps the old address.
assertCheckout(root, ['Nash0984/rules-jawn', 'Nash0984/benefit-and-tax-rules'], revision);
const destination = fileURLToPath(new URL('../rules/shared/', import.meta.url));
const installed = (path) => readFileSync(join(destination, path), 'utf8');
let jurisdictionText;
let jurisdictionLock;
if (replace) {
  jurisdictionText = installed('jurisdictions.json');
  jurisdictionLock = JSON.parse(installed('release-lock.json')).jurisdictionSource;
} else {
  const jurisdictionRoot = resolve(jurisdictionSource);
  assertCheckout(jurisdictionRoot, 'Nash0984/qc_platform', jurisdictionRevision);
  jurisdictionText = readFileSync(join(jurisdictionRoot, 'reference_data/jurisdictions.json'), 'utf8');
  if (existsSync(destination)) throw new Error('A release is already installed. Use --replace to replace it.');
}
const jurisdictionTree = parseJurisdictionTree(jurisdictionText);
const hash = (text) => createHash('sha256').update(text).digest('hex');
function files(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((item) => {
    const path = join(directory, item.name);
    if (item.isSymbolicLink()) throw new Error('Source links are not rule records.');
    return item.isDirectory() ? files(path) : item.isFile() && item.name.endsWith('.json') ? [path] : [];
  });
}
const entries = files(join(root, 'rules')).sort().map((path) => {
  const text = readFileSync(path, 'utf8');
  const record = JSON.parse(text);
  if (record.format !== 'rule-record/1' || !Array.isArray(record.versions) || !record.versions.length) {
    throw new Error(`Invalid source record: ${relative(root, path)}`);
  }
  if (!jurisdictionTree.has(record.jurisdiction)) {
    throw new Error(`Rule jurisdiction is missing from the pinned tree: ${relative(root, path)}`);
  }
  return { path: relative(root, path).replaceAll('\\', '/'), text, record };
});
// Records that exist only here: those with their own source entry, the four
// Pennsylvania programs compiled locally from official state sources, and the two
// federal Medicaid renewal group rules written for this application.
const appOnlyPaths = new Set(['rules/US/medicaid/medicaid-renewal-non-magi-medically-needy-status.json',
  'rules/US/medicaid/medicaid-renewal-non-magi-ssi-status.json']);
const upstream = new Set(entries.map(({ path }) => path));
const kept = replace ? JSON.parse(installed('manifest.json')).records
  .filter((entry) => !upstream.has(entry.path) && (entry.source !== undefined || appOnlyPaths.has(entry.path)
    || entry.jurisdiction === 'PA' && ['pace', 'ptrr', 'spbp', 'crdp'].includes(entry.program)))
  .map((entry) => ({ entry, text: installed(entry.path) })) : [];
// Records this application corrected after the pinned upstream revision it then held,
// and which the rules repository does not yet carry. The installed copy wins, and the
// manifest says where it came from. Remove a path once upstream has the correction.
const corrected = ['DC/medicaid/fr-dc-medicaid-magi-138fpl', 'IN/medicaid/fr-in-medicaid-magi-138fpl',
  'MI/medicaid/fr-mi-medicaid-magi-138fpl', 'NM/medicaid/fr-nm-medicaid-magi-138fpl',
  'UT/medicaid/fr-ut-medicaid-magi-138fpl', 'VA/medicaid/fr-va-medicaid-magi-138fpl',
  'US/medicaid/fr-fed-medicaid-magi-138', 'NYC/snap/fr-nyc-snap-bbce-flat-200fpl',
  'NYC/child-care-assistance-ccdf/workbook-ccdf-config-income-limit-basis-nyc',
  'NYC/child-care-assistance-ccdf/workbook-ccdf-config-income-limit-pct-nyc'].map((name) => `rules/${name}.json`);
const commit = replace ? execFileSync('git', ['log', '-1', '--format=%H', '--', ...corrected.map((path) => join(destination, path))],
  { encoding: 'utf8' }).trim() : null;
for (const { path, record } of replace ? entries.filter((item) => corrected.includes(item.path)) : []) {
  const entry = JSON.parse(installed('manifest.json')).records.find((item) => item.path === path);
  if (!entry || entry.id !== record.id) throw new Error(`A corrected record is not installed: ${path}`);
  kept.push({ text: installed(path), entry: { ...entry, source: entry.source ?? {
    repository: 'Nash0984/tax-and-benefits-jawn', revision: commit, path: `rules/shared/${path}`, sha256: entry.sha256,
  } } });
}
for (const { entry, text } of kept) {
  if (hash(text) !== entry.sha256) throw new Error(`A kept record changed after installation: ${entry.path}`);
}
const manifest = {
  format: 'jawn-shared-rule-release/1',
  repository: 'Nash0984/rules-jawn',
  revision,
  records: [...entries.filter(({ path }) => !kept.some(({ entry }) => entry.path === path)).map(({ path, text, record }) => ({
    path, sha256: hash(text), id: record.id, program: record.program,
    jurisdiction: record.jurisdiction, versions: record.versions.length,
  })), ...kept.map(({ entry }) => entry)].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
};
const text = `${JSON.stringify(manifest, null, 2)}\n`;
if (replace) rmSync(join(destination, 'rules'), { recursive: true });
for (const entry of [...entries.filter(({ path }) => !kept.some(({ entry: item }) => item.path === path)), ...kept.map(({ entry: { path }, text }) => ({ path, text }))]) {
  const path = join(destination, entry.path);
  mkdirSync(resolve(path, '..'), { recursive: true });
  writeFileSync(path, entry.text, { flag: 'wx' });
}
const flag = replace ? 'w' : 'wx';
if (!replace) writeFileSync(join(destination, 'jurisdictions.json'), jurisdictionText, { flag });
writeFileSync(join(destination, 'manifest.json'), text, { flag });
writeFileSync(join(destination, 'release-lock.json'), `${JSON.stringify({
  repository: manifest.repository, revision, manifestSha256: hash(text),
  jurisdictionSource: jurisdictionLock ?? {
    repository: 'Nash0984/qc_platform', revision: jurisdictionRevision,
    path: 'reference_data/jurisdictions.json', sha256: hash(jurisdictionText),
  },
}, null, 2)}\n`, { flag });
console.log(JSON.stringify({ records: manifest.records.length, kept: kept.length,
  versions: manifest.records.reduce((n, entry) => n + entry.versions, 0),
  revision, manifestSha256: hash(text) }));

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseJurisdictionTree } from '../src/rules/shared/jurisdictionTree.js';

// Source transfer only. The application never invokes Git or downloads policy.
const [source, revision, jurisdictionSource, jurisdictionRevision] = process.argv.slice(2);
if (!source || !/^[a-f0-9]{40}$/.test(revision ?? '') || !jurisdictionSource
  || !/^[a-f0-9]{40}$/.test(jurisdictionRevision ?? '')) {
  throw new Error('Usage: node scripts/import-shared-rules.js RULES_SOURCE FULL_COMMIT JURISDICTION_SOURCE FULL_COMMIT');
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
const jurisdictionRoot = resolve(jurisdictionSource);
assertCheckout(jurisdictionRoot, 'Nash0984/qc_platform', jurisdictionRevision);
const jurisdictionText = readFileSync(join(jurisdictionRoot, 'reference_data/jurisdictions.json'), 'utf8');
const jurisdictionTree = parseJurisdictionTree(jurisdictionText);
const destination = fileURLToPath(new URL('../rules/shared/', import.meta.url));
if (existsSync(destination)) throw new Error('A release is already installed. Review a release replacement explicitly.');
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
const manifest = {
  format: 'jawn-shared-rule-release/1',
  repository: 'Nash0984/rules-jawn',
  revision,
  records: entries.map(({ path, text, record }) => ({
    path, sha256: hash(text), id: record.id, program: record.program,
    jurisdiction: record.jurisdiction, versions: record.versions.length,
  })),
};
const text = `${JSON.stringify(manifest, null, 2)}\n`;
for (const entry of entries) {
  const path = join(destination, entry.path);
  mkdirSync(resolve(path, '..'), { recursive: true });
  writeFileSync(path, entry.text, { flag: 'wx' });
}
writeFileSync(join(destination, 'jurisdictions.json'), jurisdictionText, { flag: 'wx' });
writeFileSync(join(destination, 'manifest.json'), text, { flag: 'wx' });
writeFileSync(join(destination, 'release-lock.json'), `${JSON.stringify({
  repository: manifest.repository, revision, manifestSha256: hash(text),
  jurisdictionSource: {
    repository: 'Nash0984/qc_platform', revision: jurisdictionRevision,
    path: 'reference_data/jurisdictions.json', sha256: hash(jurisdictionText),
  },
}, null, 2)}\n`, { flag: 'wx' });
console.log(JSON.stringify({ records: entries.length, versions: entries.reduce((n, { record }) => n + record.versions.length, 0),
  revision, manifestSha256: hash(text) }));

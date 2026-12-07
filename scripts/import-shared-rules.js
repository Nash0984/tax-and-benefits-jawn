import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// Source transfer only. The application never invokes Git or downloads policy.
const [source, revision] = process.argv.slice(2);
if (!source || !/^[a-f0-9]{40}$/.test(revision ?? '')) {
  throw new Error('Usage: node scripts/import-shared-rules.js SOURCE_DIRECTORY FULL_COMMIT');
}
const root = resolve(source);
if (execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() !== revision
  || execFileSync('git', ['-C', root, 'status', '--porcelain'], { encoding: 'utf8' }).trim()) {
  throw new Error('Import requires an unchanged checkout of the exact pinned revision.');
}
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
  return { path: relative(root, path).replaceAll('\\', '/'), text, record };
});
const manifest = {
  format: 'jawn-shared-rule-release/1',
  repository: 'Nash0984/benefit-and-tax-rules',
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
writeFileSync(join(destination, 'manifest.json'), text, { flag: 'wx' });
writeFileSync(join(destination, 'release-lock.json'), `${JSON.stringify({
  repository: manifest.repository, revision, manifestSha256: hash(text),
}, null, 2)}\n`, { flag: 'wx' });
console.log(JSON.stringify({ records: entries.length, versions: entries.reduce((n, { record }) => n + record.versions.length, 0),
  revision, manifestSha256: hash(text) }));

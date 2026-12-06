import { createHash } from 'node:crypto';
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { resolve, join, relative } from 'node:path';
import { execFileSync } from 'node:child_process';
import { extractStaticRules } from './portfolio/staticRuleExtraction.js';

const [repositoryDirectory] = process.argv.slice(2);
if (!repositoryDirectory) throw new Error('Pass the checked-out jawnarch repository directory.');
const root = resolve(repositoryDirectory);
const revision = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error('An exact Git revision is required.');
const families = {
  governed: ['artifacts/jawn-iee/source/engine/policy/governedRules', 'ruleTypes.ts'],
  axioms: ['artifacts/jawn-iee/source/api/db/authority/sources/axiomData', 'ga.rules.ts'],
};
const familyName = process.argv[3] ?? 'governed';
if (!Object.hasOwn(families, familyName)) throw new Error('Choose governed or axioms as the source family.');
const [familyPath, constantsFile] = families[familyName];
const family = join(root, familyPath);
const digest = (text) => createHash('sha256').update(text).digest('hex');
const types = await extractStaticRules(await readFile(join(family, constantsFile), 'utf8'), constantsFile);
if (familyName === 'axioms') {
  const governed = join(root, families.governed[0]);
  const bindings = await extractStaticRules(await readFile(join(governed, 'ruleTypes.ts'), 'utf8'), 'ruleTypes.ts');
  const wic = await extractStaticRules(await readFile(join(governed, 'wicRules.ts'), 'utf8'), 'wicRules.ts', bindings.constants);
  Object.assign(types.constants, wic.constants);
}
const output = resolve('rules/portfolio');
await mkdir(output, { recursive: true });
let priorManifest = null;
try { priorManifest = JSON.parse(await readFile(join(output, 'manifest.json'), 'utf8')); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const groups = new Map();
const inspected = [];
async function inspect(directory) {
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isSymbolicLink()) throw new Error('Source symlinks are not imported.');
    const path = join(directory, entry.name);
    if (entry.isDirectory()) { await inspect(path); continue; }
    // Test files check the source rules; they are not policy sources.
    if (!entry.name.endsWith('.ts') || entry.name.endsWith('.test.ts')) continue;
    const source = await readFile(path, 'utf8');
    const sourcePath = relative(root, path).replaceAll('\\', '/');
    const parsed = await extractStaticRules(source, sourcePath, types.constants);
    const evidence = { path: sourcePath, sha256: digest(source), ruleCount: parsed.rules.length, unresolved: parsed.unresolved };
    inspected.push(evidence);
    for (const rule of parsed.rules) {
      if (!rule.programCode || !rule.jurisdictionCode || !rule.statutoryCitation) {
        evidence.unresolved.push({ ruleId: rule.id, reason: 'Scope or citation metadata needs mapping; original rule preserved.' });
      }
      const program = String(rule.programCode ?? 'UNMAPPED');
      const jurisdiction = String(rule.jurisdictionCode ?? 'UNMAPPED');
      const key = familyName === 'axioms' ? `${program}:${jurisdiction}:${rule.effectiveDate ?? 'unspecified'}` : `${program}:${jurisdiction}`;
      if (!groups.has(key)) groups.set(key, { programCode: program, jurisdictionCode: jurisdiction, rules: [] });
      const { sourceExport, ...definition } = rule;
      const ruleKey = digest(`${sourcePath}\n${JSON.stringify(definition)}`).slice(0, 24);
      const previous = groups.get(key).rules.find((item) => item.key === ruleKey);
      if (previous) {
        previous.sourceExports.push(sourceExport);
        continue;
      }
      groups.get(key).rules.push({ ...definition, sourceExports: [sourceExport],
        key: ruleKey,
        source: { repository: 'Nash0984/jawnarch', revision, path: sourcePath, sha256: evidence.sha256 },
      });
    }
  }
}
await inspect(family);
const packages = [];
for (const [key, group] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
  const identity = familyName === 'governed' ? `${revision}:${key}` : `${revision}:${familyName}:${key}:${digest(JSON.stringify(group))}`;
  const id = `portfolio-${digest(identity).slice(0, 24)}`;
  const body = { schemaVersion: 'portfolio-rules-v1', id, ...group, provenanceStatus: 'inherited-source',
    legalCoverage: 'Imported encodings and citations are preserved; execution does not establish complete or current legal coverage.' };
  const text = `${JSON.stringify(body, null, 2)}\n`;
  const filename = `${id}.json`;
  let priorText;
  try { priorText = await readFile(join(output, filename), 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (priorText !== undefined && priorText !== text) throw new Error(`Immutable package collision: ${id}. Version the extraction format explicitly rather than overwriting retained case policy.`);
  if (priorText === undefined) await writeFile(join(output, filename), text, { mode: 0o644 });
  packages.push({ id, file: filename, programCode: group.programCode, jurisdictionCode: group.jurisdictionCode,
    ruleCount: group.rules.length, sha256: digest(text) });
}
const otherCurrent = [];
const priorCurrent = new Set(priorManifest?.currentPackageIds ?? priorManifest?.packages.map((item) => item.id) ?? []);
for (const entry of priorManifest?.packages ?? []) {
  if (!priorCurrent.has(entry.id)) continue;
  const value = JSON.parse(await readFile(join(output, entry.file), 'utf8'));
  if (!value.rules.every((rule) => rule.source.path.startsWith(`${relative(root, family)}/`))) otherCurrent.push(entry.id);
}
const manifest = { schemaVersion: 'portfolio-manifest-v1', repository: 'Nash0984/jawnarch', revision,
  sourceFamily: relative(root, family), inspectionScope: 'Every nested TypeScript file in this specific source family; not the entire portfolio.',
  currentPackageIds: [...new Set([...packages.map((item) => item.id), ...otherCurrent])],
  packages: [...packages, ...(priorManifest?.packages ?? []).filter((old) => !packages.some((item) => item.id === old.id))],
  inspected,
  inspectionHistory: [...(priorManifest?.inspectionHistory ?? []),
    ...(priorManifest && (priorManifest.revision !== revision || priorManifest.sourceFamily !== relative(root, family))
      && !(priorManifest.inspectionHistory ?? []).some((item) => item.revision === priorManifest.revision && item.sourceFamily === priorManifest.sourceFamily)
      ? [{ revision: priorManifest.revision, sourceFamily: priorManifest.sourceFamily, inspected: priorManifest.inspected }] : [])],
};
await writeFile(join(output, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(JSON.stringify({ revision, inspectedFiles: inspected.length, packages: packages.length,
  rules: packages.reduce((sum, item) => sum + item.ruleCount, 0),
  unresolvedExports: inspected.reduce((sum, item) => sum + item.unresolved.length, 0) }));

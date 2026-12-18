import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classify, validatePolicy } from '../scripts/standards/policy.js';
import { validateContent } from '../scripts/standards/validate.js';
import { inspectFiles } from '../scripts/standards/check.js';

const policy = JSON.parse(readFileSync(new URL('../config/file-standards.json', import.meta.url)));
const options = JSON.parse(readFileSync(new URL('../.prettierrc.json', import.meta.url)));
const validate = (path, text) =>
  validateContent(Buffer.from(text), path, classify(path, policy), options);

test('policy requires responsibility, validation and explicit formatting rationale', () => {
  assert.doesNotThrow(() => validatePolicy(policy));
  const broken = structuredClone(policy);
  delete broken.purposes[0].responsibility;
  assert.throws(() => validatePolicy(broken), /responsibility/);
});

test('hidden, historical and generated files retain explicit accountability', () => {
  assert.equal(classify('.jules/bolt.md', policy).purpose.id, 'historical-agent-evidence');
  assert.equal(classify('package-lock.json', policy).purpose.id, 'dependency-lock');
  assert.equal(classify('config/example.toml', policy).type.id, 'toml');
  assert.equal(
    classify('src/platform/migrations/0004_example.sql', policy).purpose.id,
    'database-migrations',
  );
});

test('PNG source assets have a binary header standard', async () => {
  const path = 'docs/brand/source-exports/jawn-early-branding.png';
  const entry = classify(path, policy);
  const bytes = readFileSync(new URL(`../${path}`, import.meta.url));
  assert.equal(entry.type.validator, 'png-header');
  await assert.doesNotReject(validateContent(bytes, path, entry, options));
  await assert.rejects(validateContent(Buffer.from('not a png'), path, entry, options), /PNG/);
});

test('JPEG evidence has a binary header standard', async () => {
  const path = 'design-auth-unavailable.jpg';
  const entry = classify(path, policy);
  const bytes = readFileSync(new URL(`../${path}`, import.meta.url));
  assert.equal(entry.type.validator, 'jpeg-header');
  await assert.doesNotReject(validateContent(bytes, path, entry, options));
  await assert.rejects(validateContent(Buffer.from('not a jpeg'), path, entry, options), /JPEG/);
});

test('unknown types, unknown root files and overlapping types fail closed', () => {
  assert.throws(() => classify('src/unexplained.bin', policy), /file type/);
  assert.throws(() => classify('unexplained.json', policy), /purpose/);
  const ambiguous = structuredClone(policy);
  ambiguous.types.push({ ...policy.types[0], id: 'duplicate' });
  assert.throws(() => classify('src/example.js', ambiguous), /found 2/);
});

test('validators reject malformed structured content and merge conflicts', async () => {
  for (const [path, content] of [
    ['src/example.js', 'export const x = ;'],
    ['rules/example.json', '{"x":}'],
    ['config/example.toml', '[broken'],
    ['src/example.csv', 'a,b\none,two,three\n'],
    ['src/example.csv', 'a,a\none,two\n'],
    ['scripts/example.sh', 'if then'],
    ['docs/example.md', '<<<<<<< HEAD\nconflict\n'],
  ]) {
    await assert.rejects(validate(path, content), undefined, path);
  }
});

test('encoding and strict formatting fail without changing source content', async () => {
  const entry = classify('src/example.js', policy);
  await assert.rejects(validateContent(Buffer.from([0xff]), 'src/example.js', entry, options));
  await assert.rejects(validate('docs/example.md', 'before\0after'));
  await assert.rejects(validate('scripts/standards/example.js', 'export const x=1;'), /Formatting/);
  await assert.doesNotReject(validate('src/example.js', 'export const x=1;'));
});

test('Git inventory includes hidden tracked files, rejects unknowns and never reads untracked content', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'file-standards-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  git('init');
  mkdirSync(join(root, 'config'));
  writeFileSync(join(root, 'config/file-standards.json'), JSON.stringify(policy));
  writeFileSync(join(root, '.prettierrc.json'), `${JSON.stringify(options, null, 2)}\n`);
  writeFileSync(join(root, 'config/example.toml'), 'modules = []\n');
  writeFileSync(join(root, 'unexplained.json'), '{}\n');
  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'src/deleted.js'), 'export const deleted = true;\n');
  git('add', '.');
  rmSync(join(root, 'src/deleted.js'));
  writeFileSync(join(root, 'untracked-secret.txt'), 'synthetic-not-for-inventory');
  const report = await inspectFiles(root);
  assert.equal(report.total, 4);
  assert.ok(report.files.some((file) => file.path === 'config/example.toml'));
  assert.ok(report.files.find((file) => file.path === 'unexplained.json').errors.length);
  assert.ok(!report.files.some((file) => file.path === 'src/deleted.js'));
  assert.ok(report.files.every((file) => !file.path.includes('untracked')));
  assert.ok(!JSON.stringify(report).includes('synthetic-not-for-inventory'));
});

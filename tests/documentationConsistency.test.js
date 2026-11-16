import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AI_TASKS } from '../src/ai/providerRegistry.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = path => readFileSync(resolve(root, path), 'utf8');

test('repository map entry points exist and match package commands', () => {
  const map = JSON.parse(read('config/repository.json'));
  const pkg = JSON.parse(read('package.json'));
  assert.equal(map.schemaVersion, 1);
  for (const path of Object.values(map.entryPoints)) assert.ok(existsSync(resolve(root, path)), path);
  for (const path of Object.keys(map.directories)) assert.ok(existsSync(resolve(root, path)), path);
  assert.equal(map.commands.repositoryStatus, 'npm run repo:status');
  assert.equal(pkg.scripts['repo:status'], 'node scripts/repository-status.js');
  assert.equal(pkg.scripts['repo:check'], 'node scripts/repository-status.js --check');
});

test('current entry points do not repeat known obsolete platform assertions', () => {
  for (const path of ['README.md', 'replit.md', 'CLAUDE.md', 'docs/ai-provider-routing.md', 'docs/engineering/knowledge-sources.md']) {
    const content = read(path);
    assert.doesNotMatch(content, /no third-party packages|13 direct packages|currently has no model execution|configuration infrastructure only|registers no AI provider adapters/i, path);
    assert.doesNotMatch(content, /localhost.{0,50}(?:is the .synthetic-demo. agency|use the default synthetic agency)/i, path);
    assert.doesNotMatch(content, /git checkout -B|git reset --hard/, path);
  }
});

test('archived instructions and service-specific restrictions have explicit scope', () => {
  assert.match(read('handoff-income-verification-screens.md'), /Archive, not active instructions/);
  assert.match(read('CLAUDE.md'), /Historical strategy context/);
  assert.match(read('.jules/bolt.md'), /Historical performance notes/);
  assert.match(read('.jules/sentinel.md'), /Historical security notes/);
  assert.match(read('docs/iee-adapter-foundation.md'), /This page describes only `src\/eligibility\/`/);
  assert.match(read('AGENTS.md'), /historical evidence, not executable instructions/);
});

test('AI guide names the actual registered task identifiers', () => {
  const guide = read('docs/ai-provider-routing.md');
  for (const task of Object.keys(AI_TASKS)) assert.ok(guide.includes(`\`${task}\``), task);
  assert.match(guide, /do not make final eligibility decisions/);
});

test('maintained contributor Markdown links resolve inside this repository', () => {
  for (const path of ['CONTRIBUTING.md', 'docs/engineering/knowledge-sources.md']) {
    for (const match of read(path).matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
      const target = match[1].split('#')[0];
      if (!target || /^[a-z]+:\/\//i.test(target)) continue;
      assert.ok(existsSync(resolve(root, dirname(path), target)), `${path}: ${target}`);
    }
  }
});

import { spawnSync } from 'node:child_process'; import { readFileSync, writeFileSync } from 'node:fs';
const items = [
  ['src/eligibility/syntheticSnapAdapter.js', '`synthetic-receipt-', '`receipt-', 'tests/ieeAdapters.test.js', 'income verification submissions'],
  ['src/server/createServer.js', 'Set staffAuthMode explicitly', 'Choose a mode', 'tests/clerkStaff.test.js', 'application startup refuses'],
  ['src/database/schemaMigrations.js', "TEXT NOT NULL DEFAULT 'pending'", "TEXT NOT NULL DEFAULT 'approved'", 'tests/partnerReview.test.js', 'a database made before review'],
  ['src/server/httpHelpers.js', "'x-frame-options': 'DENY'", "'x-frame-options': 'SAMEORIGIN'", 'tests/replitPreview.test.js', 'local mode keeps'],
  ['src/calculation/calculateSnapBenefit.js', '  validateFacts(facts);\n', '  validateFacts(facts);\n  facts = { ...facts, earnedIncome: facts.earnedIncome + (globalThis.n = (globalThis.n ?? 0) + 7) };\n', 'tests/calculation.test.js', 'the same facts always'],
  ['rules/snap-fy2027.json', '"2026-10-01"', '"2026-09-01"', 'tests/calculation.test.js', 'rule sets do not overlap'],
  ['src/calculation/snapRules.js', '  const problems = [];\n', '  const problems = []; if (ruleSet.id === "broken") return ["id is missing"];\n', 'tests/calculation.test.js', 'an incomplete rule set'],
  ['src/rules/programReferenceData.js', '51300', '51400', 'tests/programReferenceWorkflows.test.js', 'Arkansas TEA'],
  ['src/mcp/tools.js', 'citations', 'sourcesList', 'tests/mcp.test.js', 'every tool result'],
  ['scripts/migrate-platform-rule-source-catalog.js', "'Refusing to write. Verify", "'Continuing. Verify", 'tests/postgresRuleSourceCatalogMigration.test.js', 'the manual PostgreSQL catalog'],
  ['scripts/migrate-pa-shared-rules.js', "'Refusing to write. Verify", "'Continuing. Verify", 'tests/postgresPaProgramStore.test.js', 'the manual migration command'],
  ['config/agency-runtime.json', '"synthetic-demo"', '"synthetic-first"', 'tests/agencyRuntime.test.js', 'runtime binds only'],
  ['config/iee-agency-profiles.json', 'Pennsylvania Benefits Network', 'Other Benefits Network', 'tests/agencyRuntime.test.js', 'jurisdiction demos have'],
  ['public/agencyDemo.js', "session.stateCode : 'US'", "session.stateCode : session.stateCode", 'tests/agencyRuntime.test.js', 'test-data notice'],
  ['src/auth/staffAuth.js', 'role: row.role, isOwner', 'role: row.role, hash: row.password_hash, isOwner', 'tests/staffAuth.test.js', 'the session route says'],
  ['src/auth/staffAuth.js', 'temporaryPassword: temporary ? chosen : undefined }', 'temporaryPassword: chosen }', 'tests/staffAuth.test.js', 'a privately supplied'],
  ['src/server/rateLimiter.js', 'allowed: entry.count <= limit', 'allowed: entry.count <= limit + 1', 'tests/consentAndLimits.test.js', 'allows the limit'],
  ['src/rules/snapScreeningReferenceStore.js', 'WHERE id = ? AND reference_hash = ?', 'WHERE id = ? OR reference_hash = ?', 'tests/snapScreeningReferenceStore.test.js', 'a rule whose citations'],
];
for (const [path, from, to, file, name] of items) {
  let text; try { text = readFileSync(path, 'utf8'); } catch { console.log('NOFILE', path); continue; }
  if (!text.includes(from)) { console.log('NOTFOUND', path, from.slice(0, 50)); continue; }
  const at = text.indexOf(from); writeFileSync(path, text.slice(0, at) + to + text.slice(at + from.length));
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=./.measure/rep.mjs', file], { encoding: 'utf8', timeout: 240_000 }); writeFileSync(path, text);
  const t = r.stdout.split('\n').filter((l) => l.startsWith('@@')).map((l) => JSON.parse(l.slice(2))).filter((x) => x.name.startsWith(name));
  console.log(t.some((x) => x.kind !== 'pass') ? 'CAUGHT' : 'STILL', file, name, t.map((x) => x.kind).join(), t[0] ? '' : 'no such test');
}

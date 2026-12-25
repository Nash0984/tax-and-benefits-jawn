import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';
import { hasReviewedReplacement } from '../src/rules/portfolioReferenceWorkflows.js';
import { runZ3 } from '../src/rules/z3Engine.js';
const require = createRequire(import.meta.url);
const catalog = loadPortfolioCatalog();
const packages = catalog.list().filter((item) => { const p = catalog.get(item.id);
  return !item.usesVerifiedReferences && (!item.executionIssue || (hasReviewedReplacement(p) && p.encodings.length > 0 && p.encodings.length <= 30)); });
console.log('packages', packages.length);
const run = async (list) => { const t = performance.now(); const c = process.cpuUsage(); const each = [];
  for (let i = 0; i < list.length; i += 6) await Promise.all(list.slice(i, i + 6).map(async (item) => {
    const facts = Object.fromEntries(item.requiredFacts.map((f) => [f.name, f.type === 'Bool' ? false : f.type === 'String' ? 'synthetic' : 100000]));
    const s = performance.now(); const r = await runZ3({ kind: 'portfolio', facts: { values: facts }, rules: { encodings: catalog.get(item.id).encodings } });
    if (r.status !== 'sat' || r.uniqueness !== 'unsat' || !r.proof) throw new Error('bad ' + item.id);
    each.push(performance.now() - s); }));
  const u = process.cpuUsage(c);
  return `n=${list.length} wall=${((performance.now() - t) / 1000).toFixed(1)}s cpu=${((u.user + u.system) / 1e6).toFixed(1)}s`; };
const sample = packages.slice(0, 48);
console.log('plain', await run(sample));
if (process.argv[2] === 'held') {
  const file = require.resolve('z3-solver/build/z3-built.wasm'); const t = performance.now();
  const held = await WebAssembly.compile(readFileSync(file));
  console.log('compile once', ((performance.now() - t) / 1000).toFixed(1));
  console.log('held', await run(sample)); console.log('held again', await run(sample));
  console.log('held all', await run(packages)); globalThis.held = held; console.log('rss MB', Math.round(process.memoryUsage().rss / 1e6));
}

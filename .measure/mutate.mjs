import { parse } from 'acorn';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const [shard, shards] = process.argv[2].split('/').map(Number);
const dirs = process.argv.slice(3);
const list = execFileSync('git', ['ls-files', '*.test.js', ':!tests/browser'], { encoding: 'utf8' }).trim().split('\n');
const heavy = ['tests/programCases.test.js', 'tests/medicaidExParteRenewals.test.js', 'tests/rulesEngine.test.js', 'tests/policyControl.test.js', 'tests/programReferenceWorkflows.test.js', 'tests/brandExpandedReview.test.js', 'tests/portfolioPolicy.test.js', 'tests/sharedRules.test.js'];
const ordered = [...heavy, ...list.filter((f) => !heavy.includes(f))];
const mine = ordered.filter((_, i) => i % shards === shard - 1);
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

function run(dir, file, { pattern, coverage, timeout }) {
  return new Promise((resolve) => {
    const cov = coverage ? mkdtempSync(join(tmpdir(), 'cov-')) : null;
    const args = ['--test', '--test-reporter=./.measure/rep.mjs', ...(pattern ? [`--test-name-pattern=/^${escape(pattern)}$/`] : []), file];
    const started = Date.now(); let out = '';
    const child = spawn(process.execPath, args, { cwd: dir, detached: true, env: { ...process.env, ...(cov ? { NODE_V8_COVERAGE: cov } : {}) }, stdio: ['ignore', 'pipe', 'ignore'] });
    child.stdout.on('data', (d) => { out += d; });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } }, timeout);
    child.on('close', () => {
      clearTimeout(timer); try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ }
      const tests = out.split('\n').filter((l) => l.startsWith('@@')).map((l) => JSON.parse(l.slice(2)));
      let covered = null;
      if (cov) { covered = readCoverage(cov, dir); rmSync(cov, { recursive: true, force: true }); }
      resolve({ tests, ms: Date.now() - started, timedOut, covered });
    });
  });
}
function readCoverage(cov, dir) {
  const scripts = new Map(); const prefix = pathToFileURL(`${dir}/`).href;
  for (const name of readdirSync(cov)) {
    let data; try { data = JSON.parse(readFileSync(join(cov, name), 'utf8')); } catch { continue; }
    for (const s of data.result) {
      if (!s.url.startsWith(prefix) || s.url.includes('node_modules')) continue;
      const path = fileURLToPath(s.url.split('?')[0]).slice(dir.length + 1);
      if (!/^(src|scripts|tests|public)\//.test(path)) continue;
      const ranges = s.functions.flatMap((f) => f.ranges).map((r) => [r.startOffset, r.endOffset, r.count]);
      (scripts.get(path) ?? scripts.set(path, []).get(path)).push(ranges);
    }
  }
  return scripts;
}
const executed = (runs, pos) => runs.some((ranges) => {
  let best = null; for (const r of ranges) if (r[0] <= pos && pos < r[1] && (!best || r[1] - r[0] <= best[1] - best[0])) best = r;
  return best && best[2] > 0;
});
const cache = new Map();
function sites(path) {
  if (cache.has(path)) return cache.get(path);
  const text = readFileSync(path, 'utf8'); const found = []; let ast;
  try { ast = parse(text, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true }); } catch { cache.set(path, { text, found }); return cache.get(path); }
  const swap = { '===': '!==', '!==': '===', '==': '!=', '!=': '==', '<': '>=', '<=': '>', '>': '<=', '>=': '<', '+': '-', '-': '+', '*': '/', '/': '*' };
  const add = (fn, start, end, to, what) => found.push({ path, fn, start, end, to, what });
  (function walk(node, fn, parent, key) {
    if (!node || typeof node.type !== 'string') return;
    if (/Function/.test(node.type)) fn = node.start;
    if (/^Import|^Export(All)/.test(node.type)) return;
    const src = (n) => text.slice(n.start, n.end);
    if (node.type === 'IfStatement' || node.type === 'ConditionalExpression') add(fn, node.test.start, node.test.end, `(!(${src(node.test)}))`, 'negate');
    if (node.type === 'BinaryExpression' && swap[node.operator]) add(fn, node.start, node.end, `(${src(node.left)} ${swap[node.operator]} ${src(node.right)})`, node.operator);
    if (node.type === 'LogicalExpression' && node.operator !== '??') add(fn, node.start, node.end, `((${src(node.left)}) ${node.operator === '&&' ? '||' : '&&'} (${src(node.right)}))`, node.operator);
    if (node.type === 'ReturnStatement' && node.argument) add(fn, node.argument.start, node.argument.end, 'undefined', 'return');
    if (node.type === 'ArrowFunctionExpression' && node.expression) add(node.start, node.body.start, node.body.end, '(undefined)', 'arrow');
    if (node.type === 'Literal' && key !== 'key' && !node.regex) {
      if (typeof node.value === 'number') add(fn, node.start, node.end, `(${node.raw}+1)`, 'number');
      else if (typeof node.value === 'boolean') add(fn, node.start, node.end, String(!node.value), 'boolean');
      else if (typeof node.value === 'string' && node.value && parent?.type !== 'ExpressionStatement') add(fn, node.start, node.end, JSON.stringify(`${node.value} MUTATED`), 'string');
    }
    for (const [k, v] of Object.entries(node)) {
      if (Array.isArray(v)) v.forEach((c) => walk(c, fn, node, k)); else if (v && typeof v === 'object' && k !== 'loc') walk(v, fn, node, k);
    }
  })(ast, -1, null, null);
  cache.set(path, { text, found }); return cache.get(path);
}
let seed = 7; const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
function plan(covered, popularity) {
  const groups = new Map();
  for (const [path, runs] of covered) {
    if (!/^(src|scripts|public)\/.*\.m?js$/.test(path)) continue;
    for (const s of sites(path).found) {
      if (!executed(runs, s.start)) continue;
      const key = `${path}#${s.fn}`; (groups.get(key) ?? groups.set(key, []).get(key)).push(s);
    }
  }
  const ranked = [...groups].map(([key, g]) => ({ rank: (popularity.get(key.split('#')[0]) ?? 1) + (key.endsWith('#-1') ? 6 : 0) + random(), g: g.map((s) => [random() + (s.what === 'string' ? 0.6 : 0), s]).sort((a, b) => a[0] - b[0]).map((x) => x[1]) })).sort((a, b) => a.rank - b.rank);
  const out = []; for (let i = 0; i < 6; i++) for (const r of ranked) if (r.g[i]) out.push(r.g[i]);
  return out;
}
async function mutant(dir, site, file, options) {
  const target = join(dir, site.path); const { text } = sites(site.path);
  writeFileSync(target, text.slice(0, site.start) + site.to + text.slice(site.end));
  try { return await run(dir, file, options); } finally { writeFileSync(target, text); }
}
async function pool(items, work) { const queue = [...items]; await Promise.all(dirs.map(async (dir) => { while (queue.length) await work(queue.shift(), dir); })); }

const base = new Map(); const popularity = new Map();
await pool(mine, async (file, dir) => {
  const r = await run(dir, file, { coverage: true, timeout: 400_000 }); base.set(file, r);
  for (const p of r.covered.keys()) popularity.set(p, (popularity.get(p) ?? 0) + 1);
  const bad = r.tests.filter((t) => t.kind !== 'pass'); if (bad.length || !r.tests.length) console.log('BASEFAIL', file, r.timedOut, JSON.stringify(bad).slice(0, 600));
  for (const t of r.tests) if (t.skip) console.log('SKIPPED', file, t.k);
  for (const [path, runs] of r.covered) {
    if (path !== file) continue; const text = readFileSync(path, 'utf8');
    const zero = runs[0].filter((x) => x[2] === 0).filter(([s, e]) => /assert/.test(text.slice(s, e)));
    for (const [s, e] of zero) if (!executed(runs, s)) console.log('UNRUN', `${file}:${text.slice(0, s).split('\n').length}`, JSON.stringify(text.slice(s, e).slice(0, 260)));
  }
});
let total = 0, mutants = 0; const weak = [];
await pool(mine, async (file, dir) => {
  const b = base.get(file); const state = new Map(b.tests.filter((t) => t.kind === 'pass').map((t) => [t.k, { t, assert: 0, error: 0, tried: 0 }]));
  total += state.size; const left = () => [...state.values()].filter((s) => !s.assert);
  const note = (r) => { mutants++; for (const t of r.tests) { const s = state.get(t.k); if (!s || t.skip) continue; s.tried++; if (t.kind === 'assert' || t.kind === 'sub') s.assert++; else if (t.kind === 'error') { s.error++; s.msg = t.msg; } } };
  let until = Date.now() + 200_000; let n = 0;
  for (const site of plan(b.covered, popularity)) { if (!left().length || Date.now() > until || n++ >= 24) break; note(await mutant(dir, site, file, { timeout: b.ms * 3 + 10_000 })); }
  for (const s of left()) {
    if (s.t.nest > 0) { weak.push([file, s, 'nested']); continue; }
    until = Date.now() + 120_000; n = 0;
    const own = await run(dir, file, { pattern: s.t.name, coverage: true, timeout: b.ms * 3 + 10_000 });
    if (!own.tests.some((t) => t.k === s.t.k && t.kind === 'pass' && !t.skip)) { weak.push([file, s, 'not alone']); continue; }
    const live = own.covered;
    for (const site of plan(live, popularity)) { if (s.assert || Date.now() > until || n++ >= 40) break; note(await mutant(dir, site, file, { pattern: s.t.name, timeout: own.ms * 3 + 10_000 })); }
    if (!s.assert) weak.push([file, s, 'survived']);
  }
  console.log('DONE', file, state.size, 'tests', left().length, 'left');
});
console.log(`TOTAL tests=${total} mutants=${mutants} weak=${weak.length}`);
for (const [file, s, why] of weak) console.log('WEAK', why, `${file}`, JSON.stringify(s.t.k), `tried=${s.tried} errors=${s.error}`, s.msg ? JSON.stringify(s.msg).slice(0, 160) : '');

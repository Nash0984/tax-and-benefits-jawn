import { parse } from 'acorn';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const [shard, shards] = process.argv[2].split('/').map(Number);
const dirs = process.argv.slice(3);
const weakList = JSON.parse(readFileSync('.measure/weak.json', 'utf8'));
const mine = Object.keys(weakList).filter((_, i) => i % shards === shard - 1);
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
const fnCount = new Map();
function groupsOf(covered) {
  const groups = new Map();
  for (const [path, runs] of covered) {
    if (!/^(src|scripts|public|tests\/helpers)\/.*\.m?js$/.test(path) || path.startsWith('tests/')) continue;
    for (const s of sites(path).found) if (executed(runs, s.start)) { const key = `${path}#${s.fn}`; (groups.get(key) ?? groups.set(key, []).get(key)).push(s); }
  }
  return groups;
}
function jsonSites(file) {
  const text = readFileSync(file, 'utf8'); const out = [];
  const names = [...new Set([...text.matchAll(/['"`](?:\.\.?\/)*((?:rules|config|spec|public|tests|sample)\/[\w./-]+\.(?:json|md|html|css|jsx|yml))['"`]/g)].map((m) => m[1]))];
  for (const [, dir, name] of text.matchAll(/['"](rules|config|public)\/?['"], ['"]([\w./-]+)['"]/g)) names.push(`${dir}/${name}`);
  for (const path of names) {
    let body; try { body = readFileSync(path, 'utf8'); } catch { continue; }
    if (body.length > 400_000) continue;
    const pieces = [...body.matchAll(path.endsWith('.json') ? /: ?("[^"\n]{1,300}"|-?\d+(?:\.\d+)?|true|false)/g : /[A-Za-z][A-Za-z -]{5,40}/g)];
    for (const m of pieces) { const v = m[1] ?? m[0]; const start = m.index + m[0].length - v.length; const to = v === 'true' ? 'false' : v === 'false' ? 'true' : v.startsWith('"') ? `${v.slice(0, -1)} MUTATED"` : /^-?\d/.test(v) ? String(Number(v) + 1) : 'XX';
      out.push({ path, fn: 0, start, end: start + v.length, to, what: 'data', text: body }); }
  }
  return out.map((s) => [random(), s]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
}
function plan(covered, file) {
  const ranked = [...groupsOf(covered)].map(([key, g]) => ({ top: key.endsWith('#-1'), rank: (fnCount.get(key) ?? 1) + random(), g: g.map((s) => [random() + (s.what === 'string' ? 0.4 : 0), s]).sort((a, b) => a[0] - b[0]).map((x) => x[1]) })).sort((a, b) => a.rank - b.rank);
  const spread = (groups, depth) => { const out = []; for (let i = 0; i < depth; i++) for (const r of groups) if (r.g[i]) out.push(r.g[i]); return out; };
  const inner = spread(ranked.filter((r) => !r.top), 8); const top = spread(ranked.filter((r) => r.top), 8); const data = jsonSites(file); const out = [];
  while (inner.length || top.length || data.length) { out.push(...inner.splice(0, 3), ...top.splice(0, 1), ...data.splice(0, inner.length ? 1 : 3)); }
  return out;
}
async function mutant(dir, site, file, options) {
  const target = join(dir, site.path); const text = site.text ?? sites(site.path).text;
  writeFileSync(target, text.slice(0, site.start) + site.to + text.slice(site.end));
  try { return await run(dir, file, options); } finally { writeFileSync(target, text); }
}
async function pool(items, work) { const queue = [...items]; await Promise.all(dirs.map(async (dir) => { while (queue.length) await work(queue.shift(), dir); })); }

const base = new Map();
await pool(mine, async (file, dir) => {
  const r = await run(dir, file, { coverage: true, timeout: 400_000 }); base.set(file, r);
  for (const key of groupsOf(r.covered).keys()) fnCount.set(key, (fnCount.get(key) ?? 0) + 1);
});
let mutants = 0; const verdicts = [];
await pool(mine, async (file, dir) => {
  const b = base.get(file); const names = new Set(weakList[file]);
  const state = new Map(b.tests.filter((t) => names.has(t.k) && t.kind === 'pass').map((t) => [t.k, { t, assert: 0, error: 0, tried: 0 }]));
  for (const n of names) if (!state.has(n)) console.log('LOST', file, n);
  const note = (r, site) => { mutants++; for (const t of r.tests) { const s = state.get(t.k); if (!s || t.skip) continue; s.tried++; if (t.kind === 'assert' || t.kind === 'sub') { s.assert++; s.by ??= `${site.path}:${site.what}`; } else if (t.kind === 'error') { s.error++; s.msg = t.msg; } } };
  const left = (nested) => [...state.values()].filter((s) => !s.assert && (nested === undefined || (s.t.nest > 0) === nested));
  let until = Date.now() + 420_000; let n = 0;
  if (left(true).length) for (const site of plan(b.covered, file)) { if (!left(true).length || Date.now() > until || n++ >= 260) break; note(await mutant(dir, site, file, { timeout: b.ms * 3 + 10_000 }), site); }
  for (const s of left(false)) {
    until = Date.now() + 200_000; n = 0;
    const own = await run(dir, file, { pattern: s.t.name, coverage: true, timeout: b.ms * 3 + 10_000 });
    const alone = own.tests.some((t) => t.k === s.t.k && t.kind === 'pass' && !t.skip); const o = alone ? own : b;
    for (const site of plan(o.covered, file)) { if (s.assert || Date.now() > until || n++ >= 130) break; note(await mutant(dir, site, file, { ...(alone ? { pattern: s.t.name } : {}), timeout: o.ms * 3 + 10_000 }), site); }
  }
  for (const s of state.values()) verdicts.push([file, s]);
  console.log('DONE', file, state.size, left().length);
});
console.log(`TOTAL second pass mutants=${mutants} tests=${verdicts.length} weak=${verdicts.filter(([, s]) => !s.assert).length}`);
for (const [file, s] of verdicts) console.log(s.assert ? 'CAUGHT' : 'WEAK', file, JSON.stringify(s.t.k), `tried=${s.tried} errors=${s.error}`, s.by ?? '', s.assert ? '' : JSON.stringify(s.msg ?? '').slice(0, 160));

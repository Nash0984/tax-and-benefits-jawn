import { parse } from 'acorn'; import { spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'; import { join } from 'node:path';
const [shard, shards] = process.argv[2].split('/').map(Number); const dir = process.cwd();
const all = readdirSync('tests/browser/scenarios').filter((f) => f !== 'design-system.js'); const mine = ['partner-evaluations.js', 'code-delivery.js'];
function run(file, log, timeout) { return new Promise((resolve) => { const started = Date.now(); let out = '';
  const c = spawn(process.execPath, [`tests/browser/scenarios/${file}`], { cwd: dir, detached: true, env: { ...process.env, ...(log ? { PAGE_LOG: log, NODE_OPTIONS: `--import=${join(dir, '.measure/pages.mjs')}` } : {}) } });
  c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
  const t = setTimeout(() => { out += 'KILLED BY TIME'; try { process.kill(-c.pid, 'SIGKILL'); } catch { /* gone */ } }, timeout);
  c.on('close', (code) => { clearTimeout(t); try { process.kill(-c.pid, 'SIGKILL'); } catch { /* gone */ } resolve({ code, out, ms: Date.now() - started }); }); }); }
function sites(path) { const text = readFileSync(path, 'utf8'); const found = []; const ast = parse(text, { ecmaVersion: 'latest', sourceType: 'module' });
  (function walk(n, fn, name) { if (!n || typeof n.type !== 'string') return; if (/Function/.test(n.type)) { fn = n.start; name = n.id?.name ?? name; }
    if (n.type === 'IfStatement' || n.type === 'ConditionalExpression') found.push({ path, fn, name, start: n.test.start, end: n.test.end, to: `(!(${text.slice(n.test.start, n.test.end)}))`, what: 'negate' });
    if (n.type === 'ExpressionStatement' && fn > -1) found.push({ path, fn, name, start: n.start, end: n.end, to: ';', what: 'drop' });
    for (const [k, v] of Object.entries(n)) if (Array.isArray(v)) v.forEach((c) => walk(c, fn, name)); else if (v && typeof v === 'object' && k !== 'loc') walk(v, fn, name); })(ast, -1, 'top'); return { text, found }; }
let seed = 11; const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
for (const file of mine) {
  const log = `/tmp/pages-${file}.txt`; rmSync(log, { force: true });
  const base = await run(file, log, 120_000); if (base.code !== 0) { console.log('BASEFAIL', file, base.out.slice(-400)); continue; }
  const only = { 'partner-evaluations.js': '/partnerEvaluations.js', 'code-delivery.js': '/codeDelivery.js' }; const paths = [...new Set(readFileSync(log, 'utf8').split('\n'))].filter((u) => u === only[file] && !/build|shared|navigation|theme/i.test(u) && existsSync(`public${u}`)).map((u) => `public${u}`);
  const list = paths.flatMap((p) => { const s = sites(p); return s.found.map((f) => ({ ...f, text: s.text, r: random() })); }).sort((a, b) => a.r - b.r);
  let caught = 0; const missed = []; let n = 0; const until = Date.now() + 260_000;
  for (const s of list) { if (n >= 25 || Date.now() > until) break; n++; writeFileSync(s.path, s.text.slice(0, s.start) + s.to + s.text.slice(s.end));
    const r = await run(file, null, base.ms * 3 + 15_000); writeFileSync(s.path, s.text);
    if (r.code === 0) missed.push(`${s.path}:${s.text.slice(0, s.start).split('\n').length} ${s.what} ${s.name} ${JSON.stringify(s.text.slice(s.start, s.end).slice(0, 90))}`); else caught++; }
  console.log(`BROWSER ${file} files=${paths.join(',')} tried=${n} caught=${caught}`); for (const m of missed) console.log('  MISSED', m);
}

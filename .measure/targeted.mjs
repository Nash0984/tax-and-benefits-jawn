import { spawnSync } from 'node:child_process'; import { readFileSync, writeFileSync } from 'node:fs';
const [shard, of] = (process.argv[2] ?? '1/1').split('/').map(Number);
const items = JSON.parse(readFileSync(new URL('./exact.json', import.meta.url), 'utf8')).filter((_, i) => i % of === shard - 1);
for (const [path, from, to, file, name, nth = 1] of items) {
  const text = readFileSync(path, 'utf8'); let at = -1; for (let i = 0; i < nth; i += 1) at = text.indexOf(from, at + 1);
  if (at < 0) { console.log('NOTFOUND', path, name); continue; }
  writeFileSync(path, text.slice(0, at) + to + text.slice(at + from.length));
  const top = readFileSync(file, 'utf8').split('\n').some((l) => l.startsWith('test(') && l.includes(name));
  const r = spawnSync(process.execPath, ['--test', ...(top ? ['--test-name-pattern', name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')] : []), '--test-reporter=./.measure/rep.mjs', file], { encoding: 'utf8', timeout: 300_000 }); writeFileSync(path, text);
  const t = r.stdout.split('\n').filter((l) => l.startsWith('@@')).map((l) => JSON.parse(l.slice(2))).filter((x) => x.name.startsWith(name));
  console.log(t.some((x) => x.kind !== 'pass') ? 'CAUGHT' : 'STILL', file, name, '|', t.map((x) => `${x.kind}: ${(x.msg ?? '').slice(0, 90).replace(/\n/g, ' ')}`).join('; ') || 'no such test');
}

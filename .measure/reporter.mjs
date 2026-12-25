export default async function* (source) {
  const files = new Map(); const warn = [];
  for await (const { type, data } of source) {
    if ((type === 'test:pass' || type === 'test:fail') && data.nesting === 0) {
      files.set(data.file, (files.get(data.file) ?? 0) + data.details.duration_ms);
      if (type === 'test:fail') yield `FAIL ${data.file} ${data.name} ${String(data.details.error?.cause?.stack ?? data.details.error?.stack ?? data.details.error).slice(0, 3000)}\n`;
      if (data.skip !== undefined) yield `SKIP ${data.name}\n`;
    }
    if (type === 'test:stderr') warn.push(data.message);
    if (type === 'test:diagnostic' && data.nesting === 0) yield `# ${data.message}\n`;
  }
  for (const [f, ms] of [...files].sort((a, b) => b[1] - a[1]).slice(0, 45)) yield `${(ms / 1000).toFixed(1)}s ${f}\n`;
  const counts = new Map(); for (const m of warn) for (const l of m.split('\n')) { const k = l.replace(/\d+/g, 'N').slice(0, 220); if (k.trim()) counts.set(k, (counts.get(k) ?? 0) + 1); }
  for (const [k, n] of [...counts].sort((a, b) => b[1] - a[1]).slice(0, 40)) yield `STDERR ${n}x ${k}\n`;
}

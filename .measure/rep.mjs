export default async function* (source) {
  for await (const { type, data } of source) {
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    if (data.details?.type === 'suite') continue;
    const e = data.details?.error; const c = e?.cause;
    const text = `${c?.code ?? ''} ${c?.name ?? ''} ${c?.stack ?? ''} ${e?.message ?? ''}`;
    const kind = type === 'test:pass' ? 'pass' : e?.failureType === 'subtestsFailed' ? 'sub'
      : /ERR_ASSERTION|AssertionError|Missing expected/.test(text) ? 'assert' : 'error';
    yield `@@${JSON.stringify({ k: `${data.name}@${data.line}`, name: data.name, nest: data.nesting, kind, skip: data.skip !== undefined, ms: Math.round(data.details?.duration_ms ?? 0), msg: type === 'test:fail' ? String(c?.message ?? e?.message).slice(0, 300) : undefined })}\n`;
  }
}

import assert from 'node:assert/strict'; import { appendFileSync } from 'node:fs';
const log = process.env.EMPTY_LOG; const seen = new Set();
const report = (kind) => { const e = {}; const old = Error.stackTraceLimit; Error.stackTraceLimit = 6; Error.captureStackTrace(e, report); Error.stackTraceLimit = old;
  const line = String(e.stack).split('\n')[2] ?? ''; const m = /(tests\/[\w./-]+\.js):(\d+)/.exec(line); if (!m || seen.has(kind + m[0])) return; seen.add(kind + m[0]); appendFileSync(log, `EMPTY ${kind} ${m[0]}\n`); };
if (log) {
  const every = Array.prototype.every; Array.prototype.every = function (...a) { if (this.length === 0) report('every'); return every.apply(this, a); };
  const inc = String.prototype.includes; String.prototype.includes = function (...a) { if (this.length === 0) report('includes'); return inc.apply(this, a); };
  const ainc = Array.prototype.includes; Array.prototype.includes = function (...a) { if (this.length === 0) report('list-includes'); return ainc.apply(this, a); };
  const some = Array.prototype.some; Array.prototype.some = function (...a) { if (this.length === 0) report('some'); return some.apply(this, a); };
  const dnm = assert.doesNotMatch; assert.doesNotMatch = function (s, ...a) { if (typeof s === 'string' && s.trim() === '') report('doesNotMatch'); return dnm.call(this, s, ...a); };
}

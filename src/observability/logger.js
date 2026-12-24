const REDACTED_KEYS = /(secret|token|password|cookie|authorization|api[_-]?key|connection[_-]?string|private[_-]?key|ssn|tax[_-]?id|dob|date[_-]?of[_-]?birth|credential|(^|[_.-])(email|phone|ip|address)([_.-]|$)|(?:email|phone)(address|number)?$|(?:ip|remoteaddress|clientip|address)$)/i;

const SEVERITY_MAP = Object.freeze({
  debug: 'DEBUG',
  info: 'INFO',
  warn: 'WARNING',
  error: 'ERROR',
});

export function redactLogValue(value, depth = 0) {
  if (depth > 5) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  }
  if (typeof value !== 'object') return value;
  if (value instanceof Error) {
    return {
      name: typeof value.name === 'string' && /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(value.name)
        ? value.name : 'Error',
      code: typeof value.code === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(value.code)
        ? value.code : undefined,
    };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => redactLogValue(item, depth + 1));
  }
  const safe = {};
  for (const [key, entry] of Object.entries(value)) {
    if (REDACTED_KEYS.test(key)) {
      safe[key] = '[REDACTED]';
    } else {
      safe[key] = redactLogValue(entry, depth + 1);
    }
  }
  return safe;
}

export function createLogger({
  format = 'json',
  service = 'tax-and-benefits-jawn',
  revision = 'local',
  stdout = process.stdout,
  stderr = process.stderr,
} = {}) {
  function write(level, event, details = {}) {
    const severity = SEVERITY_MAP[level] ?? 'INFO';
    const safeDetails = redactLogValue(details);
    const stream = level === 'error' || level === 'warn' ? stderr : stdout;
    if (format === 'json') {
      const payload = {
        timestamp: new Date().toISOString(),
        severity,
        service,
        revision,
        event,
        message: typeof safeDetails?.message === 'string' ? safeDetails.message : event,
        ...safeDetails,
      };
      stream.write(`${JSON.stringify(payload)}\n`);
      return payload;
    }
    const summary = typeof safeDetails?.message === 'string' ? safeDetails.message : event;
    const context = Object.fromEntries(Object.entries(safeDetails ?? {}).filter(([key]) => key !== 'message'));
    const fields = Object.keys(context).length ? ` ${JSON.stringify(context)}` : '';
    stream.write(`[${severity}] ${event}: ${summary}${fields}\n`);
    return { severity, event, ...safeDetails };
  }

  return Object.freeze({
    debug: (event, details) => write('debug', event, details),
    info: (event, details) => write('info', event, details),
    warn: (event, details) => write('warn', event, details),
    error: (event, details) => write('error', event, details),
  });
}

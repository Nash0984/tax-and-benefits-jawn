const REDACTED_KEYS = /(secret|token|password|cookie|authorization|apikey|api_key|connectionstring|connection_string|privatekey|private_key|ssn|dob|date_of_birth|credential)/i;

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
      name: value.name,
      code: typeof value.code === 'string' ? value.code : undefined,
      message: redactLogValue(value.message, depth + 1),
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
    stream.write(`[${severity}] ${event}: ${summary}\n`);
    return { severity, event, ...safeDetails };
  }

  return Object.freeze({
    debug: (event, details) => write('debug', event, details),
    info: (event, details) => write('info', event, details),
    warn: (event, details) => write('warn', event, details),
    error: (event, details) => write('error', event, details),
  });
}

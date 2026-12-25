const REDACTED_KEYS = /(secret|token|password|cookie|authorization|api[_-]?key|connection[_-]?string|private[_-]?key|ssn|tax[_-]?id|dob|date[_-]?of[_-]?birth|credential|(^|[_.-])(email|phone|ip|address)([_.-]|$)|(?:email|phone)(address|number)?$|(?:ip|remoteaddress|clientip|address)$)/i;

const SEVERITY_MAP = Object.freeze({
  debug: 'DEBUG',
  info: 'INFO',
  warn: 'WARNING',
  error: 'ERROR',
});

const SECRET_SETTING = /(SECRET|TOKEN|KEY|PASSWORD|PASSWD|CREDENTIAL|URL|DSN|PGUSER|PGHOST|CLOUD_SQL_INSTANCE)/;

// Each pattern removes one kind of value that must not reach a log.
const MESSAGE_CLEANERS = [
  [/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '[address]'],
  [/\b(bearer|basic)\s+\S+/gi, '$1 [redacted]'],
  [/\b([a-z_-]*(?:password|passwd|secret|token|api[_-]?key|authorization))(["']?\s*[=:]\s*)(?!bearer\b|basic\b)(?:"[^"]*"|'[^']*'|\S+)/gi,
    '$1$2[redacted]'],
  [/\b(ENOTFOUND|EAI_AGAIN)\s+\S+/g, '$1 [address]'],
  [/\b(user|role|database|host|for|account)(\s+)(["'])[^"']*\3/gi, '$1$2[redacted]'],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]'],
  [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[address]'],
  [/(?<![\w:])(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}(?![\w:])/gi, '[address]'],
  [/\b(?:[a-z0-9-]+\.){2,}[a-z]{2,}\b/gi, '[address]'],
  [/\b(?:sk|pk|rk|whsec)_[A-Za-z0-9_]{8,}/g, '[redacted]'],
  // Long mixed strings are tokens. Setting names have no digits and stay readable.
  [/\b(?=[A-Za-z0-9_+/=-]*\d)(?=[A-Za-z0-9_+/=-]*[a-z])[A-Za-z0-9_+/=-]{24,}/g, '[redacted]'],
  [/\b\d{3}-?\d{2}-?\d{4}\b/g, '[redacted]'],
];

/**
 * The first line of a failure message with secrets, people and addresses removed,
 * so an operator can see why something stopped. Use it for startup and release
 * failures, never for a failure raised while handling a person's request.
 */
export function safeErrorMessage(error, env = process.env) {
  const source = error?.message || error?.errors?.find((item) => item?.message)?.message || error?.code || '';
  let text = String(source).split(/\r?\n/)[0].slice(0, 2000);
  for (const [name, value] of Object.entries(env)) {
    if (SECRET_SETTING.test(name) && typeof value === 'string' && value.length >= 6) {
      text = text.split(value).join('[redacted]');
    }
  }
  for (const [pattern, replacement] of MESSAGE_CLEANERS) text = text.replace(pattern, replacement);
  return text.slice(0, 300).trim() || 'No message was given.';
}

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

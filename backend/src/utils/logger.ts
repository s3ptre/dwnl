const SENSITIVE_KEYS = [
  'authorization',
  'cookie',
  'x-api-key',
  'api_key',
  'apikey',
  'token',
  'secret',
  'password',
];

function redactValue(key: string, value: unknown): unknown {
  if (SENSITIVE_KEYS.some((k) => key.toLowerCase().includes(k))) {
    return '[REDACTED]';
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return redactObject(value as Record<string, unknown>);
  }
  return value;
}

function redactObject(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = redactValue(k, v);
  }
  return out;
}

function formatLog(level: 'INFO' | 'WARN' | 'ERROR' | 'DEBUG', message: string, meta?: Record<string, unknown>) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...(meta ? { meta: redactObject(meta) } : {}),
  };
  return JSON.stringify(entry);
}

export const logger = {
  info(message: string, meta?: Record<string, unknown>) {
    console.log(formatLog('INFO', message, meta));
  },
  warn(message: string, meta?: Record<string, unknown>) {
    console.warn(formatLog('WARN', message, meta));
  },
  error(message: string, meta?: Record<string, unknown>) {
    console.error(formatLog('ERROR', message, meta));
  },
  debug(message: string, meta?: Record<string, unknown>) {
    if (process.env.NODE_ENV !== 'production') {
      console.debug(formatLog('DEBUG', message, meta));
    }
  },
};

const SENSITIVE_KEY_PATTERN =
  /^(access_?token|refresh_?token|id_?token|authorization|secret|password|passwd|private_?key|flow_?private_?key|api_?key|x-api-key|client_?secret|verify_?token|webhook_?secret|x-hub-signature-256|x-notifyiq-signature-256|decryptedtoken)$/i;

const MAX_STRING_LENGTH = 4000;
const MAX_ARRAY_LENGTH = 40;
const MAX_OBJECT_KEYS = 60;
const MAX_DEPTH = 7;

export function sanitizeStringSecrets(value: string): string {
  let sanitized = value
    .replace(/(access_token|token|secret|api_key|apikey)=([^&\s]+)/gi, '$1=[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]');

  if (sanitized.length > MAX_STRING_LENGTH) {
    sanitized = `${sanitized.slice(0, MAX_STRING_LENGTH)}... [truncated ${value.length - MAX_STRING_LENGTH} chars]`;
  }
  return sanitized;
}

export function sanitizeTracePayload(value: unknown, depth = 0, seen?: WeakSet<object>): any {
  try {
    if (value === undefined || value === null) return null;

    if (typeof value === 'string') {
      return sanitizeStringSecrets(value);
    }

    if (typeof value === 'number' || typeof value === 'boolean') {
      return value;
    }

    if (typeof value === 'bigint') {
      return value.toString();
    }

    if (value instanceof Date) {
      return value.toISOString();
    }

    if (Buffer.isBuffer(value)) {
      return `<Buffer length=${value.length}>`;
    }

    if (typeof value === 'function') {
      return '[Function]';
    }

    if (depth >= MAX_DEPTH) {
      return '[MaxDepthExceeded]';
    }

    if (typeof value === 'object') {
      const tracker = seen ?? new WeakSet<object>();
      if (tracker.has(value)) {
        return '[Circular]';
      }
      tracker.add(value);

      if (value instanceof Error) {
        return {
          name: value.name,
          message: sanitizeStringSecrets(value.message || ''),
          stack: value.stack
            ? value.stack.split('\n').slice(0, 6).join('\n')
            : undefined,
        };
      }

      if (Array.isArray(value)) {
        const sliced = value.slice(0, MAX_ARRAY_LENGTH);
        const mapped = sliced.map((item) => sanitizeTracePayload(item, depth + 1, tracker));
        if (value.length > MAX_ARRAY_LENGTH) {
          mapped.push(`... +${value.length - MAX_ARRAY_LENGTH} more items`);
        }
        return mapped;
      }

      const plain =
        typeof (value as any).toObject === 'function'
          ? (value as any).toObject({ depopulate: true })
          : (value as Record<string, any>);

      const result: Record<string, any> = {};
      const entries = Object.entries(plain);
      const limitedEntries = entries.slice(0, MAX_OBJECT_KEYS);

      for (const [key, val] of limitedEntries) {
        if (SENSITIVE_KEY_PATTERN.test(key)) {
          result[key] = val ? '[REDACTED]' : null;
        } else {
          result[key] = sanitizeTracePayload(val, depth + 1, tracker);
        }
      }

      if (entries.length > MAX_OBJECT_KEYS) {
        result.__truncatedKeys = entries.length - MAX_OBJECT_KEYS;
      }

      return result;
    }

    return String(value);
  } catch {
    return '[UnserializablePayload]';
  }
}

export function sanitizeUrl(url: string): string {
  if (!url) return '';
  return url.replace(/(access_token|token|secret|key)=([^&\s]+)/gi, '$1=[REDACTED]');
}

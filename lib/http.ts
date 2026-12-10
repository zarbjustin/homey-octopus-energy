'use strict';

export function parseRetryAfter(value: string | null): number | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;

  if (/^\d+$/.test(trimmed)) {
    const milliseconds = Number(trimmed) * 1000;
    return Number.isSafeInteger(milliseconds) ? milliseconds : undefined;
  }

  const retryAt = Date.parse(trimmed);
  return Number.isFinite(retryAt) ? Math.max(0, retryAt - Date.now()) : undefined;
}

/** Decoded response bytes, including chunked or transparently decompressed bodies. */
export interface JsonBody<T> { value: T; bytes: number }

export class ResponseLimitError extends Error {}

export async function readJson<T>(res: Response, limit: number): Promise<JsonBody<T>> {
  if (Number(res.headers.get('content-length')) > limit) {
    if (res.body) res.body.cancel().catch(() => {});
    throw new ResponseLimitError('API response exceeds the byte limit.');
  }
  if (!res.body) throw new SyntaxError('API returned an empty JSON body.');
  const reader = res.body.getReader();
  // A single growing buffer also bounds the overhead of many tiny chunks.
  let buffer = Buffer.alloc(0);
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const end = bytes + value.byteLength;
      if (end > limit) {
        reader.cancel().catch(() => {});
        throw new ResponseLimitError('API response exceeds the byte limit.');
      }
      if (end > buffer.length) {
        const grown = Buffer.allocUnsafe(Math.min(limit, Math.max(end, 4096, buffer.length * 2)));
        buffer.copy(grown, 0, 0, bytes);
        buffer = grown;
      }
      buffer.set(value, bytes);
      bytes = end;
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return { value: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, bytes))) as T, bytes };
  } catch {
    // Native JSON errors can include a fragment of private account data.
    throw new SyntaxError('API returned invalid JSON.');
  }
}

/** Bound the whole HTTP exchange, including decoding the response body. Merely
 * timing fetch() leaves a stalled body holding a refresh lock indefinitely. */
export async function withResponseTimeout<T>(
  fetchImpl: typeof fetch, url: string, init: RequestInit, timeoutMs: number,
  consume: (response: Response) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof globalThis.setTimeout>;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = globalThis.setTimeout(() => {
      controller.abort();
      const error = new Error('HTTP response timed out.');
      error.name = 'AbortError';
      reject(error);
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      fetchImpl(url, { ...init, signal: controller.signal }).then(consume),
      timeout,
    ]);
  } finally {
    clearTimeout(timer!);
    controller.abort(); // Release unread data on an HTTP error, limit or timeout.
  }
}

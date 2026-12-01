import { APIUserAbortError } from "./errors.js";

/** Sleep that rejects with {@link APIUserAbortError} if the signal aborts. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new APIUserAbortError({ cause: signal.reason }));
    const onAbort = () => {
      clearTimeout(timer);
      reject(new APIUserAbortError({ cause: signal?.reason }));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export interface BackoffOptions {
  /** Delay before the first retry, in ms. */
  initialDelay: number;
  /** Upper bound for any single delay, in ms. */
  maxDelay: number;
}

/**
 * Exponential backoff with "full jitter": a random delay between 50% and 100%
 * of `initialDelay * 2^attempt`, capped at `maxDelay`.
 */
export function backoffDelay(attempt: number, { initialDelay, maxDelay }: BackoffOptions): number {
  const exp = Math.min(maxDelay, initialDelay * 2 ** attempt);
  return Math.round(exp * (0.5 + Math.random() * 0.5));
}

/**
 * Parse `Retry-After` / `retry-after-ms` headers. The SubQ API does not currently
 * send them, but honouring them costs nothing if it starts to.
 */
export function retryAfterMs(headers: Headers | undefined): number | undefined {
  if (!headers) return undefined;
  const ms = headers.get("retry-after-ms");
  if (ms && !Number.isNaN(Number(ms))) return Number(ms);
  const ra = headers.get("retry-after");
  if (!ra) return undefined;
  const secs = Number(ra);
  if (!Number.isNaN(secs)) return secs * 1000;
  const date = Date.parse(ra);
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}

/** A minimal counting semaphore used to cap concurrent requests. */
export class Semaphore {
  private active = 0;
  private readonly queue: Array<() => void> = [];

  constructor(private readonly limit: number) {}

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) {
      // The releasing caller hands its slot straight to us, so `active` is unchanged.
      await new Promise<void>((resolve) => this.queue.push(resolve));
    } else {
      this.active++;
    }
    try {
      return await fn();
    } finally {
      const next = this.queue.shift();
      if (next) next();
      else this.active--;
    }
  }
}

/** Read an environment variable in Node/Bun/Deno without breaking browsers. */
export function readEnv(name: string): string | undefined {
  const g = globalThis as {
    process?: { env?: Record<string, string | undefined> };
    Deno?: { env?: { get(n: string): string | undefined } };
  };
  try {
    return g.process?.env?.[name]?.trim() || g.Deno?.env?.get(name)?.trim() || undefined;
  } catch {
    return undefined;
  }
}

export function isBrowser(): boolean {
  const g = globalThis as { window?: unknown; document?: unknown };
  return typeof g.window !== "undefined" && typeof g.document !== "undefined";
}

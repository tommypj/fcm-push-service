/**
 * Runtime configuration, overridable via `PUSH_` environment variables.
 */

export interface Config {
  /** Max delivery attempts per message (1 = no retries). */
  maxAttempts: number;
  /** Base delay for exponential retry backoff, in ms. */
  retryBaseDelayMs: number;
  /** Days a token may go unseen before `pruneStale()` removes it. */
  staleTokenDays: number;
  /** Deep-link prefix, e.g. "myapp:/" or "/app". */
  deepLinkPrefix: string;
  /** Log level: debug | info | warn | error. */
  logLevel: string;
}

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function str(name: string, fallback: string): string {
  const raw = process.env[name];
  return raw === undefined || raw.trim() === "" ? fallback : raw;
}

let cached: Config | undefined;

/** Return the process-wide configuration (parsed once). */
export function getConfig(): Config {
  if (cached) return cached;
  cached = {
    maxAttempts: Math.max(1, num("PUSH_MAX_ATTEMPTS", 3)),
    retryBaseDelayMs: Math.max(1, num("PUSH_RETRY_BASE_DELAY_MS", 200)),
    staleTokenDays: Math.max(1, num("PUSH_STALE_TOKEN_DAYS", 60)),
    deepLinkPrefix: str("PUSH_DEEP_LINK_PREFIX", "app:/"),
    logLevel: str("PUSH_LOG_LEVEL", "info"),
  };
  return cached;
}

/** Reset cached config (tests that override env). */
export function resetConfigForTests(): void {
  cached = undefined;
}

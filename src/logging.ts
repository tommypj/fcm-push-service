/**
 * Structured JSON logging to stderr. Operational metadata only — never notification
 * bodies, tokens in full, or credentials.
 */

import { getConfig } from "./config.js";

const LEVELS: Record<string, number> = { debug: 10, info: 20, warn: 30, error: 40 };

function threshold(): number {
  return LEVELS[getConfig().logLevel] ?? LEVELS.info!;
}

function emit(level: string, message: string, fields: Record<string, unknown>): void {
  if ((LEVELS[level] ?? 20) < threshold()) return;
  process.stderr.write(
    JSON.stringify({ ts: new Date().toISOString(), level, message, ...fields }) + "\n",
  );
}

export const log = {
  debug: (m: string, f: Record<string, unknown> = {}) => emit("debug", m, f),
  info: (m: string, f: Record<string, unknown> = {}) => emit("info", m, f),
  warn: (m: string, f: Record<string, unknown> = {}) => emit("warn", m, f),
  error: (m: string, f: Record<string, unknown> = {}) => emit("error", m, f),
};

/** Redact a token for logs — keep a short prefix, never the full value. */
export function maskToken(token: string): string {
  return token.length <= 6 ? "***" : `${token.slice(0, 6)}…`;
}

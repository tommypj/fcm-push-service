/**
 * The device-token registry.
 *
 * In-memory and swappable behind this class. Registering an existing token is an
 * idempotent upsert that refreshes `lastSeenAt`, so a client can re-register on every
 * launch without creating duplicates. Tokens are keyed by their value (globally unique
 * per FCM), and a token can move between users (device handed off / re-login).
 */

import type { Platform, TokenRecord } from "./types.js";

export class TokenStore {
  private readonly byToken = new Map<string, TokenRecord>();

  constructor(private readonly now: () => number = Date.now) {}

  /** Upsert a device token; refreshes `lastSeenAt` and reassigns user/topics. */
  register(token: string, userId: string, platform: Platform, topics: string[] = []): TokenRecord {
    const ts = this.now();
    const existing = this.byToken.get(token);
    const record: TokenRecord = {
      token,
      userId,
      platform,
      topics: [...new Set(topics)],
      createdAt: existing?.createdAt ?? ts,
      lastSeenAt: ts,
    };
    this.byToken.set(token, record);
    return record;
  }

  /** Remove a token (e.g. after FCM reports it unregistered). Returns whether it existed. */
  remove(token: string): boolean {
    return this.byToken.delete(token);
  }

  get(token: string): TokenRecord | undefined {
    return this.byToken.get(token);
  }

  /** All tokens belonging to a user (one user, many devices). */
  byUser(userId: string): TokenRecord[] {
    return [...this.byToken.values()].filter((r) => r.userId === userId);
  }

  /** All tokens subscribed to a topic. */
  byTopic(topic: string): TokenRecord[] {
    return [...this.byToken.values()].filter((r) => r.topics.includes(topic));
  }

  /** Refresh a token's `lastSeenAt`; returns false if unknown. */
  touch(token: string): boolean {
    const r = this.byToken.get(token);
    if (!r) return false;
    r.lastSeenAt = this.now();
    return true;
  }

  /** Remove tokens not seen within `maxAgeMs`. Returns the count pruned. */
  pruneStale(maxAgeMs: number): number {
    const cutoff = this.now() - maxAgeMs;
    let pruned = 0;
    for (const [token, r] of this.byToken) {
      if (r.lastSeenAt < cutoff) {
        this.byToken.delete(token);
        pruned++;
      }
    }
    return pruned;
  }

  get size(): number {
    return this.byToken.size;
  }
}

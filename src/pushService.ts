/**
 * The push pipeline orchestrator.
 *
 * Ties the pieces together: resolve a target to device tokens, build one message per
 * token, deliver them through the sender with **retry + backoff** on transient FCM
 * errors, **prune tokens** FCM reports as unregistered, and **record every outcome**
 * for observability. Partial success is first-class — one dead token never fails the
 * whole fan-out.
 */

import { getConfig, type Config } from "./config.js";
import { DeliveryStore } from "./deliveryStore.js";
import { log, maskToken } from "./logging.js";
import { classifyError, type FcmSender } from "./sender.js";
import { TokenStore } from "./tokenStore.js";
import type {
  DeliveryRecord,
  Notification,
  Platform,
  PushMessage,
  SendReport,
  SendResult,
  Target,
  TokenRecord,
} from "./types.js";

interface DeliveryOutcome {
  result: SendResult;
  attempts: number;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

interface PushServiceOptions {
  config?: Config;
  tokens?: TokenStore;
  deliveries?: DeliveryStore;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export class PushService {
  readonly tokens: TokenStore;
  readonly deliveries: DeliveryStore;
  private readonly config: Config;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;

  constructor(
    private readonly sender: FcmSender,
    opts: PushServiceOptions = {},
  ) {
    this.config = opts.config ?? getConfig();
    this.tokens = opts.tokens ?? new TokenStore(opts.now);
    this.deliveries = opts.deliveries ?? new DeliveryStore();
    this.sleep = opts.sleep ?? defaultSleep;
    this.now = opts.now ?? Date.now;
  }

  /** Register (upsert) a device token for a user. */
  registerToken(
    token: string,
    userId: string,
    platform: Platform,
    topics: string[] = [],
  ): TokenRecord {
    const record = this.tokens.register(token, userId, platform, topics);
    log.info("token_registered", { user: userId, platform, token: maskToken(token) });
    return record;
  }

  /** Explicitly unregister a token (e.g. on logout). */
  unregisterToken(token: string): boolean {
    return this.tokens.remove(token);
  }

  /** Remove tokens not seen within the configured staleness window. */
  pruneStaleTokens(): number {
    const pruned = this.tokens.pruneStale(this.config.staleTokenDays * 86_400_000);
    if (pruned > 0) log.info("stale_tokens_pruned", { count: pruned });
    return pruned;
  }

  /** Deliver a notification to a target (a user's devices, one token, or a topic). */
  async send(notification: Notification, target: Target): Promise<SendReport> {
    const records = this.resolveTarget(target);
    if (records.length === 0) {
      return { requested: 0, delivered: 0, failed: 0, pruned: 0, results: [] };
    }

    const userByToken = new Map(records.map((r) => [r.token, r.userId]));
    const messages = records.map((r) => this.buildMessage(notification, r.token));
    const outcomes = await this.deliver(messages);

    let delivered = 0;
    let failed = 0;
    let pruned = 0;
    const results: DeliveryRecord[] = [];

    for (const { result, attempts } of outcomes) {
      const userId = userByToken.get(result.token) ?? "";
      const cls = classifyError(result.ok ? undefined : result.errorCode);
      let status: DeliveryRecord["status"];
      if (result.ok) {
        status = "sent";
        delivered++;
      } else if (cls === "invalid_token") {
        this.tokens.remove(result.token);
        status = "dropped";
        pruned++;
        log.warn("token_pruned", { token: maskToken(result.token), code: result.errorCode });
      } else {
        status = "failed";
        failed++;
      }
      const record: DeliveryRecord = {
        token: result.token,
        userId,
        kind: notification.kind,
        status,
        messageId: result.messageId,
        errorCode: result.errorCode,
        attempts,
        at: this.now(),
      };
      this.deliveries.record(record);
      results.push(record);
    }

    log.info("send_complete", {
      kind: notification.kind,
      requested: records.length,
      delivered,
      failed,
      pruned,
    });
    return { requested: records.length, delivered, failed, pruned, results };
  }

  /** Convenience: deliver to every device a user has registered. */
  sendToUser(userId: string, notification: Notification): Promise<SendReport> {
    return this.send(notification, { type: "user", userId });
  }

  stats(): { tokens: number; delivery: ReturnType<DeliveryStore["stats"]> } {
    return { tokens: this.tokens.size, delivery: this.deliveries.stats() };
  }

  // --- internals ---

  private resolveTarget(target: Target): TokenRecord[] {
    switch (target.type) {
      case "user":
        return this.tokens.byUser(target.userId);
      case "topic":
        return this.tokens.byTopic(target.topic);
      case "token": {
        const existing = this.tokens.get(target.token);
        return existing ? [existing] : [];
      }
    }
  }

  private buildMessage(notification: Notification, token: string): PushMessage {
    const data: Record<string, string> = {
      ...(notification.data ?? {}),
      kind: notification.kind,
    };
    if (notification.deepLink) data.deepLink = notification.deepLink;
    return { token, title: notification.title, body: notification.body, data };
  }

  /**
   * Deliver messages with bounded retries: only `retryable`-classified failures are
   * re-sent (with exponential backoff); `invalid_token` and `permanent` failures resolve
   * immediately. Returns the final result per token plus the attempt count.
   */
  private async deliver(messages: PushMessage[]): Promise<DeliveryOutcome[]> {
    const byToken = new Map(messages.map((m) => [m.token, m]));
    const finals = new Map<string, SendResult>();
    const attemptsByToken = new Map<string, number>();
    let pending = messages;
    let attempt = 0;

    while (pending.length > 0 && attempt < this.config.maxAttempts) {
      attempt++;
      const results = await this.sender.send(pending);
      const retry: PushMessage[] = [];
      for (const result of results) {
        attemptsByToken.set(result.token, attempt);
        const cls = classifyError(result.ok ? undefined : result.errorCode);
        if (result.ok || cls !== "retryable" || attempt >= this.config.maxAttempts) {
          finals.set(result.token, result);
        } else {
          retry.push(byToken.get(result.token)!);
        }
      }
      pending = retry;
      if (pending.length > 0) {
        await this.sleep(this.config.retryBaseDelayMs * 2 ** (attempt - 1));
      }
    }

    return [...finals.values()].map((result) => ({
      result,
      attempts: attemptsByToken.get(result.token) ?? attempt,
    }));
  }
}

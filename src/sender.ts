/**
 * The transport seam and FCM error classification.
 *
 * `PushService` depends on the `FcmSender` interface, not on Firebase, so the whole
 * pipeline runs offline in tests with `FakeSender`. `FirebaseSender` wraps a real
 * `admin.messaging()` instance (passed in — `firebase-admin` is an optional peer
 * dependency, never imported here), so this package has zero hard Firebase coupling.
 */

import type { PushMessage, SendResult } from "./types.js";

export interface FcmSender {
  /** Deliver a batch of messages and report a per-message result. */
  send(messages: PushMessage[]): Promise<SendResult[]>;
}

export type ErrorClass = "ok" | "retryable" | "invalid_token" | "permanent";

const INVALID_TOKEN_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
  "messaging/invalid-argument",
  "messaging/mismatched-credential",
]);

const RETRYABLE_CODES = new Set([
  "messaging/internal-error",
  "messaging/server-unavailable",
  "messaging/unavailable",
  "messaging/quota-exceeded",
  "messaging/too-many-requests",
]);

/** Classify an FCM error code so the service knows whether to retry or prune. */
export function classifyError(errorCode: string | undefined): ErrorClass {
  if (!errorCode) return "ok";
  if (INVALID_TOKEN_CODES.has(errorCode)) return "invalid_token";
  if (RETRYABLE_CODES.has(errorCode)) return "retryable";
  return "permanent";
}

// --- Fake sender (tests + demo) ---------------------------------------------

interface FakeBehavior {
  /** Error code to return. With `failTimes`, returned only for the first N attempts. */
  errorCode?: string;
  /** Number of leading attempts that fail before succeeding (for retry tests). */
  failTimes?: number;
}

/** A deterministic in-memory sender. No behavior entry for a token = it succeeds. */
export class FakeSender implements FcmSender {
  private readonly attempts = new Map<string, number>();
  sentCount = 0;

  constructor(private readonly behaviors: Record<string, FakeBehavior> = {}) {}

  async send(messages: PushMessage[]): Promise<SendResult[]> {
    return messages.map((m) => {
      const n = (this.attempts.get(m.token) ?? 0) + 1;
      this.attempts.set(m.token, n);
      const b = this.behaviors[m.token];
      if (b?.errorCode && b.failTimes === undefined) {
        return { token: m.token, ok: false, errorCode: b.errorCode };
      }
      if (b?.failTimes && n <= b.failTimes) {
        return { token: m.token, ok: false, errorCode: b.errorCode ?? "messaging/unavailable" };
      }
      this.sentCount++;
      return { token: m.token, ok: true, messageId: `fake-${n}-${m.token.slice(0, 6)}` };
    });
  }
}

// --- Firebase sender --------------------------------------------------------

/** The slice of `admin.messaging()` we use — structural, so we never import firebase-admin. */
export interface FcmMessaging {
  sendEach(messages: object[]): Promise<{
    responses: Array<{ success: boolean; messageId?: string; error?: { code?: string } }>;
  }>;
}

/** Adapts a real `admin.messaging()` instance to the `FcmSender` interface. */
export class FirebaseSender implements FcmSender {
  constructor(private readonly messaging: FcmMessaging) {}

  async send(messages: PushMessage[]): Promise<SendResult[]> {
    const payload = messages.map((m) => ({
      token: m.token,
      notification: { title: m.title, body: m.body },
      data: m.data,
    }));
    const batch = await this.messaging.sendEach(payload);
    return batch.responses.map((r, i) =>
      r.success
        ? { token: messages[i]!.token, ok: true, messageId: r.messageId }
        : { token: messages[i]!.token, ok: false, errorCode: r.error?.code },
    );
  }
}

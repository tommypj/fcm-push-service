/**
 * Shared types for the push pipeline.
 *
 * FCM-style error codes are surfaced as plain strings so callers can branch on them
 * without importing the Firebase SDK; the service classifies them (see `sender.ts`).
 */

export type Platform = "ios" | "android" | "web";

/** A registered device token. */
export interface TokenRecord {
  token: string;
  userId: string;
  platform: Platform;
  /** Topics this device is subscribed to (for fan-out by interest). */
  topics: string[];
  createdAt: number;
  lastSeenAt: number;
}

/** A notification to deliver — transport-agnostic. */
export interface Notification {
  title: string;
  body: string;
  /** A stable category, e.g. "order.shipped" — used for client-side routing/analytics. */
  kind: string;
  /** A deep link the client opens when the notification is tapped. */
  deepLink?: string;
  /** Extra string key/values delivered in the FCM `data` payload. */
  data?: Record<string, string>;
}

/** One concrete message bound to a single device token. */
export interface PushMessage {
  token: string;
  title: string;
  body: string;
  data: Record<string, string>;
}

/** The result of attempting to deliver one message. */
export interface SendResult {
  token: string;
  ok: boolean;
  messageId?: string;
  /** FCM-style error code, present when `ok` is false. */
  errorCode?: string;
}

export type DeliveryStatus = "sent" | "failed" | "dropped";

/** A persisted record of a delivery attempt's final outcome. */
export interface DeliveryRecord {
  token: string;
  userId: string;
  kind: string;
  status: DeliveryStatus;
  messageId?: string;
  errorCode?: string;
  attempts: number;
  at: number;
}

/** Where to deliver a notification. */
export type Target =
  | { type: "user"; userId: string }
  | { type: "token"; token: string }
  | { type: "topic"; topic: string };

/** Summary of a send operation; partial success is first-class. */
export interface SendReport {
  requested: number;
  delivered: number;
  failed: number;
  pruned: number;
  results: DeliveryRecord[];
}

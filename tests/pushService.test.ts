import { describe, expect, it } from "vitest";

import { PushService } from "../src/pushService.js";
import { FakeSender } from "../src/sender.js";
import type { Config } from "../src/config.js";
import type { Notification } from "../src/types.js";

const NOTE: Notification = { title: "Hi", body: "body", kind: "order.status_changed" };

function config(overrides: Partial<Config> = {}): Config {
  return {
    maxAttempts: 3,
    retryBaseDelayMs: 1,
    staleTokenDays: 60,
    deepLinkPrefix: "app:/",
    logLevel: "error",
    ...overrides,
  };
}

function service(behaviors = {}, cfg: Partial<Config> = {}) {
  return new PushService(new FakeSender(behaviors), {
    config: config(cfg),
    sleep: async () => {}, // no real delay in tests
  });
}

describe("PushService", () => {
  it("fans out to all of a user's devices", async () => {
    const svc = service();
    svc.registerToken("t1", "u1", "ios");
    svc.registerToken("t2", "u1", "android");
    const report = await svc.sendToUser("u1", NOTE);
    expect(report.requested).toBe(2);
    expect(report.delivered).toBe(2);
    expect(report.failed).toBe(0);
  });

  it("prunes a token FCM reports as unregistered", async () => {
    const svc = service({ dead: { errorCode: "messaging/registration-token-not-registered" } });
    svc.registerToken("good", "u1", "ios");
    svc.registerToken("dead", "u1", "ios");
    const report = await svc.sendToUser("u1", NOTE);
    expect(report.delivered).toBe(1);
    expect(report.pruned).toBe(1);
    expect(svc.tokens.get("dead")).toBeUndefined(); // pruned
    expect(svc.tokens.get("good")).toBeDefined();
    const dropped = report.results.find((r) => r.token === "dead")!;
    expect(dropped.status).toBe("dropped");
  });

  it("retries a transient failure then succeeds", async () => {
    const svc = service({ flaky: { errorCode: "messaging/unavailable", failTimes: 1 } });
    svc.registerToken("flaky", "u1", "web");
    const report = await svc.sendToUser("u1", NOTE);
    expect(report.delivered).toBe(1);
    const r = report.results[0]!;
    expect(r.status).toBe("sent");
    expect(r.attempts).toBe(2); // failed once, succeeded on retry
  });

  it("does not retry or prune a permanent error", async () => {
    const svc = service({ t: { errorCode: "messaging/third-party-auth-error" } });
    svc.registerToken("t", "u1", "ios");
    const report = await svc.sendToUser("u1", NOTE);
    expect(report.failed).toBe(1);
    expect(report.pruned).toBe(0);
    expect(svc.tokens.get("t")).toBeDefined(); // not pruned
  });

  it("gives up after maxAttempts on a persistently transient token", async () => {
    const svc = service(
      { t: { errorCode: "messaging/unavailable", failTimes: 99 } },
      { maxAttempts: 2 },
    );
    svc.registerToken("t", "u1", "ios");
    const report = await svc.sendToUser("u1", NOTE);
    expect(report.failed).toBe(1);
    expect(report.results[0]!.attempts).toBe(2);
  });

  it("is partial-success: one bad token never fails the batch", async () => {
    const svc = service({ dead: { errorCode: "messaging/invalid-argument" } });
    svc.registerToken("ok1", "u1", "ios");
    svc.registerToken("dead", "u1", "ios");
    svc.registerToken("ok2", "u1", "android");
    const report = await svc.sendToUser("u1", NOTE);
    expect(report.requested).toBe(3);
    expect(report.delivered).toBe(2);
    expect(report.pruned).toBe(1);
  });

  it("returns an empty report for a target with no devices", async () => {
    const svc = service();
    const report = await svc.sendToUser("nobody", NOTE);
    expect(report).toEqual({ requested: 0, delivered: 0, failed: 0, pruned: 0, results: [] });
  });

  it("records deliveries and exposes coherent stats", async () => {
    const svc = service({ dead: { errorCode: "messaging/registration-token-not-registered" } });
    svc.registerToken("ok", "u1", "ios");
    svc.registerToken("dead", "u1", "ios");
    await svc.sendToUser("u1", NOTE);
    const s = svc.stats();
    expect(s.tokens).toBe(1); // dead pruned
    expect(s.delivery.total).toBe(2);
    expect(s.delivery.sent).toBe(1);
    expect(s.delivery.dropped).toBe(1);
    expect(s.delivery.deliveryRate).toBe(0.5);
  });

  it("sends to a single token target", async () => {
    const svc = service();
    svc.registerToken("solo", "u1", "ios");
    const report = await svc.send(NOTE, { type: "token", token: "solo" });
    expect(report.delivered).toBe(1);
  });
});

import { describe, expect, it } from "vitest";

import { TokenStore } from "../src/tokenStore.js";

describe("TokenStore", () => {
  it("registers and looks up by user", () => {
    const s = new TokenStore();
    s.register("t1", "u1", "ios", ["orders"]);
    s.register("t2", "u1", "android");
    s.register("t3", "u2", "web");
    expect(
      s
        .byUser("u1")
        .map((r) => r.token)
        .sort(),
    ).toEqual(["t1", "t2"]);
    expect(s.byUser("u2")).toHaveLength(1);
    expect(s.size).toBe(3);
  });

  it("upsert refreshes lastSeen and keeps createdAt", () => {
    let now = 1000;
    const s = new TokenStore(() => now);
    const first = s.register("t", "u", "ios");
    now = 5000;
    const second = s.register("t", "u", "ios");
    expect(s.size).toBe(1); // no duplicate
    expect(second.createdAt).toBe(first.createdAt);
    expect(second.lastSeenAt).toBe(5000);
  });

  it("reassigns a token to a new user on re-register", () => {
    const s = new TokenStore();
    s.register("t", "u1", "ios");
    s.register("t", "u2", "ios");
    expect(s.byUser("u1")).toHaveLength(0);
    expect(s.byUser("u2")).toHaveLength(1);
  });

  it("looks up by topic", () => {
    const s = new TokenStore();
    s.register("t1", "u1", "ios", ["news", "orders"]);
    s.register("t2", "u2", "web", ["news"]);
    expect(s.byTopic("orders").map((r) => r.token)).toEqual(["t1"]);
    expect(s.byTopic("news")).toHaveLength(2);
  });

  it("prunes stale tokens", () => {
    let now = 0;
    const s = new TokenStore(() => now);
    s.register("old", "u", "ios");
    now = 100;
    s.register("fresh", "u", "ios");
    now = 150;
    const pruned = s.pruneStale(100); // cutoff = 50; "old" (seen at 0) is stale
    expect(pruned).toBe(1);
    expect(s.get("old")).toBeUndefined();
    expect(s.get("fresh")).toBeDefined();
  });
});

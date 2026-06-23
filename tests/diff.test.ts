import { describe, expect, it } from "vitest";

import { diffSnapshots, type Entity } from "../src/diff.js";

const opts = { entityType: "order" };

describe("diffSnapshots", () => {
  it("detects created and deleted entities", () => {
    const prev: Entity[] = [{ id: "a" }, { id: "b" }];
    const curr: Entity[] = [{ id: "b" }, { id: "c" }];
    const events = diffSnapshots(prev, curr, opts);
    // Events are sorted by entity id: "a" (deleted) before "c" (created).
    expect(events).toEqual([
      { type: "deleted", entityType: "order", entityId: "a" },
      { type: "created", entityType: "order", entityId: "c" },
    ]);
  });

  it("detects status changes with from/to", () => {
    const events = diffSnapshots(
      [{ id: "1", status: "processing" }],
      [{ id: "1", status: "shipped" }],
      opts,
    );
    expect(events).toEqual([
      {
        type: "status_changed",
        entityType: "order",
        entityId: "1",
        from: "processing",
        to: "shipped",
      },
    ]);
  });

  it("status change takes precedence over a field update", () => {
    const events = diffSnapshots(
      [{ id: "1", status: "a", total: 10 }],
      [{ id: "1", status: "b", total: 20 }],
      { entityType: "order", trackFields: ["total"] },
    );
    expect(events).toHaveLength(1);
    expect(events[0]!.type).toBe("status_changed");
  });

  it("emits updated only for tracked fields", () => {
    const events = diffSnapshots(
      [{ id: "1", status: "a", total: 10, note: "x" }],
      [{ id: "1", status: "a", total: 20, note: "y" }],
      { entityType: "order", trackFields: ["total"] },
    );
    expect(events).toEqual([
      { type: "updated", entityType: "order", entityId: "1", changedFields: ["total"] },
    ]);
  });

  it("returns nothing for identical snapshots", () => {
    const snap = [{ id: "1", status: "a" }];
    expect(diffSnapshots(snap, snap, opts)).toEqual([]);
  });

  it("orders events deterministically by id", () => {
    const events = diffSnapshots([], [{ id: "z" }, { id: "a" }, { id: "m" }], opts);
    expect(events.map((e) => e.entityId)).toEqual(["a", "m", "z"]);
  });
});

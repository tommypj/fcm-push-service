import { describe, expect, it } from "vitest";

import { classifyError, FakeSender, FirebaseSender } from "../src/sender.js";
import type { PushMessage } from "../src/types.js";

function msg(token: string): PushMessage {
  return { token, title: "t", body: "b", data: {} };
}

describe("classifyError", () => {
  it("classifies the FCM error families", () => {
    expect(classifyError(undefined)).toBe("ok");
    expect(classifyError("messaging/registration-token-not-registered")).toBe("invalid_token");
    expect(classifyError("messaging/invalid-argument")).toBe("invalid_token");
    expect(classifyError("messaging/unavailable")).toBe("retryable");
    expect(classifyError("messaging/internal-error")).toBe("retryable");
    expect(classifyError("messaging/third-party-auth-error")).toBe("permanent");
  });
});

describe("FakeSender", () => {
  it("succeeds for tokens with no behavior", async () => {
    const s = new FakeSender();
    const [r] = await s.send([msg("t")]);
    expect(r!.ok).toBe(true);
    expect(r!.messageId).toContain("fake");
  });

  it("returns a persistent error when failTimes is unset", async () => {
    const s = new FakeSender({ bad: { errorCode: "messaging/invalid-argument" } });
    expect((await s.send([msg("bad")]))[0]!.ok).toBe(false);
    expect((await s.send([msg("bad")]))[0]!.ok).toBe(false); // still failing
  });

  it("fails failTimes then succeeds", async () => {
    const s = new FakeSender({ flaky: { errorCode: "messaging/unavailable", failTimes: 2 } });
    expect((await s.send([msg("flaky")]))[0]!.ok).toBe(false); // attempt 1
    expect((await s.send([msg("flaky")]))[0]!.ok).toBe(false); // attempt 2
    expect((await s.send([msg("flaky")]))[0]!.ok).toBe(true); // attempt 3
  });
});

describe("FirebaseSender", () => {
  it("adapts admin.messaging().sendEach() results", async () => {
    const messaging = {
      async sendEach() {
        return {
          responses: [
            { success: true, messageId: "m-1" },
            { success: false, error: { code: "messaging/registration-token-not-registered" } },
          ],
        };
      },
    };
    const results = await new FirebaseSender(messaging).send([msg("a"), msg("b")]);
    expect(results[0]).toEqual({ token: "a", ok: true, messageId: "m-1" });
    expect(results[1]).toEqual({
      token: "b",
      ok: false,
      errorCode: "messaging/registration-token-not-registered",
    });
  });
});

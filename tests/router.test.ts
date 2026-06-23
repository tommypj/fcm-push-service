import { describe, expect, it } from "vitest";

import { DeepLinkRouter } from "../src/router.js";

describe("DeepLinkRouter", () => {
  it("builds entity links with a configurable prefix", () => {
    const r = new DeepLinkRouter("app:/");
    expect(r.link("order", "123")).toBe("app://orders/123");
  });

  it("supports a trailing action and list links", () => {
    const r = new DeepLinkRouter("/app");
    expect(r.link("order", "9", "review")).toBe("/app/orders/9/review");
    expect(r.list("order")).toBe("/app/orders");
  });

  it("handles irregular plurals", () => {
    const r = new DeepLinkRouter("x:/");
    expect(r.link("company", "5")).toBe("x://companies/5");
    expect(r.link("person", "7")).toBe("x://people/7");
  });

  it("accepts custom plural overrides", () => {
    const r = new DeepLinkRouter("x:/", { mouse: "mice" });
    expect(r.link("mouse", "1")).toBe("x://mice/1");
  });

  it("url-encodes the entity id", () => {
    const r = new DeepLinkRouter("x:/");
    expect(r.link("order", "a/b 1")).toBe("x://orders/a%2Fb%201");
  });
});

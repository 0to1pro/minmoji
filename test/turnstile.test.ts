import { describe, expect, it } from "vitest";
import { judgeSiteverify, TURNSTILE_ACTION, verifyTurnstile } from "../src/safety";

const hosts = ["minmoji.com"];

describe("judgeSiteverify", () => {
  const real = { success: true, action: TURNSTILE_ACTION, hostname: "minmoji.com" };

  it("accepts a real token for our action and hostname", () => {
    expect(judgeSiteverify(real, hosts)).toEqual({ ok: true });
  });

  it("rejects failures, other actions, other hostnames", () => {
    expect(judgeSiteverify({ success: false, "error-codes": ["timeout-or-duplicate"] }, hosts)).toMatchObject({
      ok: false,
      reason: expect.stringContaining("timeout-or-duplicate"), // e.g. a replayed token
    });
    expect(judgeSiteverify({ ...real, action: "login" }, hosts).ok).toBe(false);
    expect(judgeSiteverify({ ...real, action: undefined }, hosts).ok).toBe(false);
    expect(judgeSiteverify({ ...real, hostname: "evil.example" }, hosts).ok).toBe(false);
    expect(judgeSiteverify({ ...real, hostname: undefined }, hosts).ok).toBe(false);
  });

  it("waives the action only for Cloudflare test-key results", () => {
    const test = { success: true, hostname: "example.com", metadata: { result_with_testing_key: true } };
    expect(judgeSiteverify(test, ["example.com"])).toEqual({ ok: true });
    expect(judgeSiteverify(test, hosts).ok).toBe(false); // still hostname-checked
    expect(judgeSiteverify({ ...test, action: "login" }, ["example.com"]).ok).toBe(false);
  });
});

describe("verifyTurnstile config", () => {
  it("is off without a site key", async () => {
    expect(await verifyTurnstile({ hostnames: hosts }, undefined, null)).toEqual({ ok: true });
  });

  it("fails closed with a site key but no secret", async () => {
    const v = await verifyTurnstile({ siteKey: "0xabc", hostnames: hosts }, "tok", null);
    expect(v).toMatchObject({ ok: false, reason: expect.stringContaining("misconfigured") });
  });

  it("requires a token when configured", async () => {
    const v = await verifyTurnstile({ siteKey: "0xabc", secret: "s", hostnames: hosts }, "", null);
    expect(v).toMatchObject({ ok: false, reason: "missing token" });
  });
});

import { describe, expect, it } from "vitest";
import { signWebhook, verifyWebhook, WEBHOOK_TOLERANCE_SECONDS } from "../src/stripe";

// A made-up secret for these tests, not a real Stripe one.
const secret = "whsec_unit_test_only";
const body = JSON.stringify({ id: "evt_1", type: "checkout.session.completed" });
const now = 1_800_000_000;
const header = async (payload = body, t = now, key = secret) => `t=${t},v1=${await signWebhook(payload, t, key)}`;

describe("verifyWebhook", () => {
  it("accepts a fresh, correctly signed payload", async () => {
    expect(await verifyWebhook(body, await header(), secret, now)).toBe(true);
  });

  it("rejects a tampered body or the wrong secret", async () => {
    expect(await verifyWebhook(body.replace("evt_1", "evt_2"), await header(), secret, now)).toBe(false);
    expect(await verifyWebhook(body, await header(body, now, "whsec_other"), secret, now)).toBe(false);
  });

  it("rejects replays outside the tolerance window", async () => {
    const old = now - WEBHOOK_TOLERANCE_SECONDS - 1;
    expect(await verifyWebhook(body, await header(body, old), secret, now)).toBe(false);
  });

  it("accepts any matching v1 while a secret is being rolled", async () => {
    const good = await signWebhook(body, now, secret);
    expect(await verifyWebhook(body, `t=${now},v1=${"0".repeat(64)},v1=${good}`, secret, now)).toBe(true);
  });

  it("rejects missing or malformed headers", async () => {
    expect(await verifyWebhook(body, null, secret, now)).toBe(false);
    expect(await verifyWebhook(body, "garbage", secret, now)).toBe(false);
    expect(await verifyWebhook(body, `t=${now}`, secret, now)).toBe(false);
    expect(await verifyWebhook(body, await header(), "", now)).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { parseVanity, prices, productName, TIERS } from "../src/vanity";

describe("parseVanity", () => {
  it("wants exactly 3 emojis for rigged and 2 for rare", () => {
    expect(parseVanity("rigged", "🦊🍕🚀")).toEqual({ code: "🦊🍕🚀" });
    expect(parseVanity("rare", "🦊🍕")).toEqual({ code: "🦊🍕" });
    expect(parseVanity("rigged", "🦊🍕")).toHaveProperty("error");
    expect(parseVanity("rare", "🦊🍕🚀")).toHaveProperty("error");
    expect(parseVanity("rare", "🦖")).toHaveProperty("error"); // legendary isn't for sale
  });

  it("normalizes like any code, and refuses emojis outside the set", () => {
    expect(parseVanity("rare", "⭐️⚡️")).toEqual({ code: "⭐⚡" });
    expect(parseVanity("rigged", "🦊🍕🔫")).toHaveProperty("error");
    expect(parseVanity("rigged", 42)).toHaveProperty("error");
  });
});

describe("tiers and prices", () => {
  it("sells rigged once and rents rare yearly", () => {
    expect(TIERS.rigged).toMatchObject({ length: 3, mode: "payment" });
    expect(TIERS.rare).toMatchObject({ length: 2, mode: "subscription", interval: "year" });
  });

  it("reads prices from vars", () => {
    expect(prices({ VANITY_CURRENCY: "USD", VANITY_RIGGED_CENTS: "300", VANITY_RARE_CENTS: "1500" })).toEqual({
      currency: "usd",
      rigged: 300,
      rare: 1500,
    });
  });

  it("puts the yearly price in a rare code's name, for Stripe's renewal emails", () => {
    const p = { currency: "usd", rigged: 300, rare: 1500 };
    expect(productName("rare", "🦊🍕", p)).toBe("Rare minmoji 🦊🍕 ($15 per year)");
    expect(productName("rare", "🦊🍕", { ...p, rare: 1250 })).toBe("Rare minmoji 🦊🍕 ($12.50 per year)");
    expect(productName("rigged", "🦊🍕🚀", p)).toBe("Rigged minmoji 🦊🍕🚀");
  });
});

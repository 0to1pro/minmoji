import { describe, expect, it } from "vitest";
import { ALPHABET, GROUPS, MAX_LENGTH, MIN_LENGTH, parseCode, randomCode } from "../src/emoji";

describe("ALPHABET", () => {
  it("is single-codepoint, emoji-presentation, and unique", () => {
    for (const e of ALPHABET) {
      expect(Array.from(e)).toHaveLength(1);
      expect(e).toMatch(/^\p{Emoji_Presentation}$/u);
    }
    expect(new Set(ALPHABET).size).toBe(ALPHABET.length);
  });

  it("is exactly the picker's groups, in order", () => {
    expect(GROUPS.flatMap((g) => g.emojis)).toEqual(ALPHABET);
    expect(ALPHABET).toHaveLength(348); // append-only: this only ever grows
  });

  it("is big enough for short codes", () => {
    expect(ALPHABET.length ** MIN_LENGTH).toBeGreaterThan(30_000_000);
  });
});

describe("randomCode", () => {
  it("returns the requested number of alphabet emojis", () => {
    for (let len = MIN_LENGTH; len <= MAX_LENGTH; len++) {
      const code = randomCode(len);
      expect(Array.from(code)).toHaveLength(len);
      expect(parseCode(code)).toBe(code);
    }
  });

  it("uses the whole alphabet", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 5000; i++) for (const c of randomCode(3)) seen.add(c);
    expect(seen.size).toBe(ALPHABET.length);
  });
});

describe("parseCode", () => {
  it("accepts raw and percent-encoded codes", () => {
    expect(parseCode("🦊🍕🚀")).toBe("🦊🍕🚀");
    expect(parseCode(encodeURIComponent("🦊🍕🚀"))).toBe("🦊🍕🚀");
  });

  it("tolerates variation selectors, whitespace and a trailing slash", () => {
    expect(parseCode("⭐️⚡️☕/")).toBe("⭐⚡☕");
    expect(parseCode(" 🦊 🍕 🚀 ")).toBe("🦊🍕🚀");
  });

  it("accepts the short vanity lengths (they're sold, never random)", () => {
    expect(parseCode("🦊🍕")).toBe("🦊🍕");
    expect(parseCode("🦖")).toBe("🦖");
  });

  it("rejects anything else", () => {
    expect(parseCode("")).toBeNull();
    expect(parseCode("abc")).toBeNull();
    expect(parseCode("🦊".repeat(MAX_LENGTH + 1))).toBeNull();
    expect(parseCode("🦊🍕🔫")).toBeNull(); // not in alphabet
    expect(parseCode("🦊🍕🚀.png")).toBeNull();
    expect(parseCode("%E0%A4%A")).toBeNull(); // malformed escape
  });
});

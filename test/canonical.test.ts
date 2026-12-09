import { describe, expect, it } from "vitest";
import { canonicalRedirect } from "../src/canonical";

const canonical = new URL("https://minmoji.com");
const go = (u: string) => canonicalRedirect(new URL(u), canonical);

describe("canonicalRedirect", () => {
  it("sends www and http to https://minmoji.com, keeping path and query", () => {
    expect(go("https://www.minmoji.com/")).toBe("https://minmoji.com/");
    expect(go("http://www.minmoji.com/%F0%9F%A6%8A%F0%9F%8D%95%F0%9F%9A%80?x=1")).toBe(
      "https://minmoji.com/%F0%9F%A6%8A%F0%9F%8D%95%F0%9F%9A%80?x=1",
    );
    expect(go("http://minmoji.com/about")).toBe("https://minmoji.com/about");
  });

  it("leaves canonical and unrelated hosts alone", () => {
    expect(go("https://minmoji.com/x")).toBeNull();
    expect(go("http://localhost:8787/")).toBeNull();
    expect(go("https://evilminmoji.com/")).toBeNull();
  });
});
